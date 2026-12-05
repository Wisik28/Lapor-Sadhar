<?php

namespace App\Services\Priority;

use App\Models\SeverityKeyword;

class AiSeverityAssessor
{
    /**
     * Cache hasil analisis AI di memori untuk menghindari pemindaian string berulang
     *
     * @var array<string, array>
     */
    private static array $assessCache = [];

    /**
     * Bersihkan cache hasil analisis di memori (dipanggil otomatis saat aturan di database berubah).
     */
    public static function clearCache(): void
    {
        self::$assessCache = [];
    }

    /**
     * Lakukan analisis laporan dan usulkan penilaian tingkat kerusakan & sinyal dimensi.
     *
     * @param string $kategori 'Fasilitas' | 'Kebersihan'
     * @param string $deskripsi
     * @param string $lokasi
     * @param bool   $hasPhoto
     * @return array
     */
    public function assess(string $kategori, string $deskripsi, string $lokasi = '', bool $hasPhoto = false): array
    {
        $cacheKey = strtolower($kategori) . '|' . ($hasPhoto ? '1|' : '0|') . $deskripsi;
        if (isset(self::$assessCache[$cacheKey])) {
            return self::$assessCache[$cacheKey];
        }

        if (count(self::$assessCache) >= 512) {
            self::$assessCache = [];
        }

        $rules = SeverityKeyword::getActiveRules();
        $descLower = mb_strtolower($deskripsi, 'UTF-8');
        $reasons = [];
        $safetyFlags = [];
        $confidence = 0.82;

        // 1. Deteksi upaya manipulasi instruksi (Prompt Injection Protection)
        $injectionDetected = $this->matchesAnyEntry($rules['injection'] ?? [], $deskripsi, $descLower);

        if ($injectionDetected) {
            $reasons[] = 'Deskripsi mengandung pola kalimat instruksi/manipulasi prioritas.';
            $confidence = min($confidence, 0.45);
        }

        // 2. Deteksi Safety Flags
        foreach (($rules['safety_flags'] ?? []) as $flag => $entries) {
            if ($this->matchesAnyEntry($entries, $deskripsi, $descLower)) {
                $safetyFlags[] = $flag;
            }
        }

        $isFasilitas = strcasecmp($kategori, 'fasilitas') === 0;

        if ($isFasilitas) {
            $result = $this->assessFasilitas(
                $deskripsi,
                $descLower,
                $safetyFlags,
                $hasPhoto,
                $lokasi,
                $rules['keywords']['fasilitas']['berat'] ?? [],
                $rules['keywords']['fasilitas']['sedang'] ?? []
            );
        } else {
            $result = $this->assessKebersihan(
                $deskripsi,
                $descLower,
                $safetyFlags,
                $hasPhoto,
                $lokasi,
                $rules['keywords']['kebersihan']['berat'] ?? [],
                $rules['keywords']['kebersihan']['sedang'] ?? []
            );
        }

        // Gabungkan alasan
        $allReasons = array_merge($reasons, $result['reasons']);
        if (count($safetyFlags) > 0) {
            $allReasons[] = 'Terdeteksi sinyal bahaya keselamatan (' . implode(', ', $safetyFlags) . ').';
        }

        return self::$assessCache[$cacheKey] = [
            'subcategory'            => $result['subcategory'],
            'suggested_severity'     => $result['severity'],
            'dimensions'             => $result['dimensions'],
            'safety_flags'           => array_values(array_unique($safetyFlags)),
            'confidence'             => $injectionDetected ? 0.45 : $confidence,
            'reasons'                => array_slice($allReasons, 0, 4),
            'needs_review'           => true, // Tetap ditandai 'perlu dikonfirmasi'
            'photo_relevant'         => true,
            'photo_text_consistent'  => true,
            'source'                 => 'ai',
        ];
    }

    /**
     * @param array<int, array{term: string, is_regex: bool}> $entries
     */
    private function matchesAnyEntry(array $entries, string $originalText, string $lowerText): bool
    {
        foreach ($entries as $entry) {
            $term = (string) ($entry['term'] ?? '');
            if ($term === '') {
                continue;
            }

            if (! empty($entry['is_regex'])) {
                if (@preg_match($term, $originalText) === 1) {
                    return true;
                }
            } elseif (str_contains($lowerText, $term)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param array<int, array{term: string, is_regex: bool}> $beratKeywords
     * @param array<int, array{term: string, is_regex: bool}> $sedangKeywords
     */
    private function assessFasilitas(
        string $originalText,
        string $text,
        array $safetyFlags,
        bool $hasPhoto,
        string $lokasi,
        array $beratKeywords,
        array $sedangKeywords
    ): array {
        $hasBeratKeyword = $this->matchesAnyEntry($beratKeywords, $originalText, $text);
        $hasSedangKeyword = $this->matchesAnyEntry($sedangKeywords, $originalText, $text);

        if (count($safetyFlags) > 0 || $hasBeratKeyword) {
            $severity = 'berat';
            $dimensions = [
                'safety_risk'        => count($safetyFlags) > 0 ? 0.95 : 0.85,
                'damage_level'       => 0.85,
                'operational_impact' => 0.85,
            ];
            $reasons = [
                'Terindikasi kerusakan fasilitas berat yang berpotensi membahayakan keselamatan atau menghentikan aktivitas kampus.',
            ];
            $subcategory = count($safetyFlags) > 0 ? 'kelistrikan' : 'atap_plafon';
        } elseif ($hasSedangKeyword) {
            $severity = 'sedang';
            $dimensions = [
                'safety_risk'        => 0.25,
                'damage_level'       => 0.55,
                'operational_impact' => 0.55,
            ];
            $reasons = [
                'Kerusakan fasilitas sedang yang mengganggu kenyamanan atau sebagian fungsi operasional.',
            ];
            $subcategory = 'perabot_peralatan';
        } else {
            $severity = 'ringan';
            $dimensions = [
                'safety_risk'        => 0.10,
                'damage_level'       => 0.25,
                'operational_impact' => 0.20,
            ];
            $reasons = [
                'Kerusakan minor/kosmetik yang belum mengganggu kelancaran kegiatan utama.',
            ];
            $subcategory = 'lainnya';
        }

        return [
            'severity'    => $severity,
            'dimensions'  => $dimensions,
            'reasons'     => $reasons,
            'subcategory' => $subcategory,
        ];
    }

    /**
     * @param array<int, array{term: string, is_regex: bool}> $beratKeywords
     * @param array<int, array{term: string, is_regex: bool}> $sedangKeywords
     */
    private function assessKebersihan(
        string $originalText,
        string $text,
        array $safetyFlags,
        bool $hasPhoto,
        string $lokasi,
        array $beratKeywords,
        array $sedangKeywords
    ): array {
        $hasBeratKeyword = $this->matchesAnyEntry($beratKeywords, $originalText, $text);
        $hasSedangKeyword = $this->matchesAnyEntry($sedangKeywords, $originalText, $text);

        if (count($safetyFlags) > 0 || $hasBeratKeyword) {
            $severity = 'berat';
            $dimensions = [
                'health_risk'    => 0.90,
                'volume_area'    => 0.85,
                'pollution_type' => 0.85,
            ];
            $reasons = [
                'Kondisi kebersihan berisiko kesehatan tinggi atau mencemari area penting kampus.',
            ];
            $subcategory = 'limbah_kimia_b3';
        } elseif ($hasSedangKeyword) {
            $severity = 'sedang';
            $dimensions = [
                'health_risk'    => 0.55,
                'volume_area'    => 0.50,
                'pollution_type' => 0.50,
            ];
            $reasons = [
                'Penumpukan kotoran/sampah sedang yang mengganggu kebersihan dan kenyamanan lingkungan.',
            ];
            $subcategory = 'sampah_menumpuk';
        } else {
            $severity = 'ringan';
            $dimensions = [
                'health_risk'    => 0.20,
                'volume_area'    => 0.20,
                'pollution_type' => 0.20,
            ];
            $reasons = [
                'Kebersihan ringan yang dapat ditangani dalam jadwal pembersihan rutin.',
            ];
            $subcategory = 'area_kotor_umum';
        }

        return [
            'severity'    => $severity,
            'dimensions'  => $dimensions,
            'reasons'     => $reasons,
            'subcategory' => $subcategory,
        ];
    }
}
