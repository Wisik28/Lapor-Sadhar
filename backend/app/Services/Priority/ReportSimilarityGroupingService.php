<?php

namespace App\Services\Priority;

use App\Models\Laporan;
use App\Models\LaporanGroup;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * Orkestrator deteksi laporan serupa (Hybrid: Pre-filter DB Lokal + Verifikasi AI Multimodal),
 * pengelompokan tiket ke tabel laporan_groups, dan eskalasi prioritas otomatis (>= 3 pelapor unik).
 */
class ReportSimilarityGroupingService
{
    private LocationDetailNormalizer $locationNormalizer;
    private GeminiSimilarityVerifier $geminiVerifier;
    private PriorityScoringService $scoringService;

    public function __construct(
        ?LocationDetailNormalizer $locationNormalizer = null,
        ?GeminiSimilarityVerifier $geminiVerifier = null,
        ?PriorityScoringService $scoringService = null
    ) {
        $this->locationNormalizer = $locationNormalizer ?? new LocationDetailNormalizer();
        $this->geminiVerifier = $geminiVerifier ?? new GeminiSimilarityVerifier();
        $this->scoringService = $scoringService ?? app(PriorityScoringService::class);
    }

    /**
     * Periksa apakah skema grouping tersedia pada database aktif.
     */
    public function hasGroupingSchema(): bool
    {
        try {
            return Schema::hasTable('laporan_groups') && Schema::hasColumn('laporan', 'group_id');
        } catch (\Throwable) {
            return false;
        }
    }

    /**
     * Jalankan deteksi hybrid untuk laporan baru setelah transaksi pembuatan laporan commit.
     * Tidak pernah melempar exception agar pengiriman laporan pelapor tetap berhasil.
     */
    public function processNewLaporan(Laporan $newLaporan, bool $onlyEarlierCandidates = false): ?LaporanGroup
    {
        try {
            if (! $this->hasGroupingSchema()) {
                Log::warning('Similarity grouping skipped because grouping schema is unavailable.', [
                    'id_laporan' => $newLaporan->id_laporan ?? null,
                ]);

                return null;
            }

            if ($newLaporan->group_id !== null) {
                return LaporanGroup::find($newLaporan->group_id);
            }

            $windowDays = max(1, (int) config('services.gemini.candidate_window_days', 14));

            // Tahap 1 — Pre-filter lokal di database (tanpa AI)
            $representatives = $this->findStageOneRepresentatives($newLaporan, $onlyEarlierCandidates);

            Log::info('Similarity Stage 1 pre-filter completed.', [
                'id_laporan'       => $newLaporan->id_laporan,
                'kategori_laporan' => $newLaporan->kategori_laporan,
                'lokasi_kampus'    => $newLaporan->lokasi_kampus,
                'lokasi'           => $newLaporan->lokasi,
                'window_days'      => $windowDays,
                'candidate_count'  => $representatives->count(),
                'candidate_ids'    => $representatives->pluck('id_laporan')->values()->all(),
            ]);

            if ($representatives->isEmpty()) {
                return null;
            }

            // Tahap 2 — Verifikasi kemiripan via AI Multimodal (Gemini)
            $threshold = (float) config('services.gemini.similarity_threshold', 0.75);

            foreach ($representatives as $candidate) {
                $verification = $this->geminiVerifier->verifySimilarity($newLaporan, $candidate);

                // Fallback wajib: jika API AI gagal / timeout / rate limit / belum dikonfigurasi,
                // hentikan verifikasi tanpa menggagalkan penyimpanan laporan.
                if ($verification === null) {
                    Log::warning('Similarity Stage 2 stopped due to Gemini fallback/unavailable response.', [
                        'new_laporan_id'       => $newLaporan->id_laporan,
                        'candidate_laporan_id' => $candidate->id_laporan,
                    ]);

                    return null;
                }

                $isMatched = $verification['is_similar'] === true && $verification['confidence'] >= $threshold;

                Log::info('Similarity Stage 2 candidate evaluated.', [
                    'new_laporan_id'       => $newLaporan->id_laporan,
                    'candidate_laporan_id' => $candidate->id_laporan,
                    'is_similar'           => $verification['is_similar'],
                    'confidence'           => $verification['confidence'],
                    'threshold'            => $threshold,
                    'matched'              => $isMatched,
                    'reason'               => $verification['reason'],
                ]);

                if ($isMatched) {
                    $group = $this->attachToGroup(
                        $newLaporan,
                        $candidate,
                        $verification['confidence'],
                        $verification['reason']
                    );

                    Log::info('Report attached to similarity group.', [
                        'new_laporan_id'        => $newLaporan->id_laporan,
                        'matched_candidate_id'  => $candidate->id_laporan,
                        'group_id'              => $group->id,
                        'primary_laporan_id'    => $group->primary_laporan_id,
                        'total_laporan_count'   => $group->total_laporan_count,
                        'unique_reporter_count' => $group->unique_reporter_count,
                        'is_escalated'          => $group->is_escalated,
                    ]);

                    return $group;
                }
            }

            return null;
        } catch (\Throwable $e) {
            Log::warning('Hybrid similarity grouping failed safely; report kept ungrouped.', [
                'id_laporan' => $newLaporan->id_laporan ?? null,
                'error'      => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * Tahap 1 — Pre-filter lokal di database (tanpa memanggil AI).
     * Kriteria kandidat yang dilonggarkan agar redaksi detail lokasi manual tetap dapat dinilai Gemini:
     * 1. Status belum selesai (bukan Selesai & bukan Ditolak).
     * 2. Kategori laporan sama.
     * 3. Area/Lokasi kampus sama.
     * 4. Pelapor berbeda (nim berbeda).
     * 5. Masuk rentang waktu terbaru (default 14 hari terakhir).
     * 6. Deduplikasi per grup: ambil hanya 1 tiket representatif (tiket utama) per grup,
     *    lalu prioritaskan kandidat dengan kemiripan teks lokasi lebih dekat dan terbaru.
     *
     * @return Collection<int, Laporan>
     */
    public function findStageOneRepresentatives(Laporan $newLaporan, bool $onlyEarlierCandidates = false): Collection
    {
        $targetCampus = Laporan::normalizeCampus($newLaporan->lokasi_kampus)
            ?? Laporan::inferCampusFromLokasi($newLaporan->lokasi, null);

        $windowDays = max(1, (int) config('services.gemini.candidate_window_days', 14));
        $referenceTime = $newLaporan->tanggal_buat
            ? Carbon::parse($newLaporan->tanggal_buat)
            : now();
        $windowStart = $referenceTime->copy()->subDays($windowDays);

        $query = Laporan::query()
            ->where('laporan.id_laporan', $onlyEarlierCandidates ? '<' : '<>', $newLaporan->id_laporan)
            ->whereRaw('LOWER(laporan.kategori_laporan) = ?', [strtolower((string) $newLaporan->kategori_laporan)])
            ->where('laporan.nim', '<>', (string) $newLaporan->nim)
            ->where('laporan.tanggal_buat', '>=', $windowStart)
            ->whereRaw(
                "LOWER(TRIM(COALESCE((SELECT s.status_laporan FROM status s WHERE s.id_laporan = laporan.id_laporan ORDER BY s.tanggal_merubah DESC, s.id_status DESC LIMIT 1), 'Terkirim'))) NOT IN ('selesai', 'ditolak')"
            )
            ->orderByDesc('laporan.tanggal_buat')
            ->orderByDesc('laporan.id_laporan');

        if ($targetCampus !== null) {
            $query->where(function ($q) use ($targetCampus): void {
                $q->where('laporan.lokasi_kampus', $targetCampus)
                    ->orWhereNull('laporan.lokasi_kampus')
                    ->orWhere('laporan.lokasi_kampus', '');
            });
        }

        $candidates = $query->get();
        if ($candidates->isEmpty()) {
            return collect();
        }

        // Pastikan konsistensi kampus termasuk untuk data lama yang belum memiliki lokasi_kampus baku
        if ($targetCampus !== null) {
            $candidates = $candidates->filter(static function (Laporan $candidate) use ($targetCampus): bool {
                $candidateCampus = Laporan::normalizeCampus($candidate->lokasi_kampus)
                    ?? Laporan::inferCampusFromLokasi($candidate->lokasi, null);

                return $candidateCampus === $targetCampus;
            })->values();
        }

        if ($candidates->isEmpty()) {
            return collect();
        }

        // Deduplikasi kandidat per grup: 1 tiket representatif (primary_laporan_id) per grup
        $groupIds = $candidates->pluck('group_id')->filter()->unique()->values();
        $groupsMap = $groupIds->isNotEmpty()
            ? LaporanGroup::whereIn('id', $groupIds)->get()->keyBy('id')
            : collect();

        $primaryIdsToFetch = [];
        foreach ($groupsMap as $group) {
            if ($group->primary_laporan_id !== null) {
                $primaryIdsToFetch[] = (int) $group->primary_laporan_id;
            }
        }

        $primaryLaporansMap = $primaryIdsToFetch !== []
            ? Laporan::whereIn('id_laporan', array_values(array_unique($primaryIdsToFetch)))
                ->get()
                ->keyBy('id_laporan')
            : collect();

        $representatives = collect();
        $seenGroupIds = [];
        $seenLaporanIds = [];

        foreach ($candidates as $candidate) {
            if ($candidate->group_id !== null) {
                $gid = (int) $candidate->group_id;
                if (isset($seenGroupIds[$gid])) {
                    continue;
                }
                $seenGroupIds[$gid] = true;

                $group = $groupsMap->get($gid);
                $primary = ($group && $group->primary_laporan_id)
                    ? $primaryLaporansMap->get((int) $group->primary_laporan_id)
                    : null;

                $rep = $primary ?? $candidate;
                if (! isset($seenLaporanIds[$rep->id_laporan])) {
                    $seenLaporanIds[$rep->id_laporan] = true;
                    $representatives->push($rep);
                }

                continue;
            }

            if (! isset($seenLaporanIds[$candidate->id_laporan])) {
                $seenLaporanIds[$candidate->id_laporan] = true;
                $representatives->push($candidate);
            }
        }

        // Prioritaskan kandidat dengan kemiripan teks lokasi lebih dekat dan terbaru,
        // tanpa menggugurkan kandidat dengan redaksi lokasi berbeda.
        $targetNormLocation = $this->locationNormalizer->normalize($newLaporan->lokasi);
        $maxCandidates = max(1, (int) config('services.gemini.max_candidates', 10));

        return $representatives
            ->sort(function (Laporan $a, Laporan $b) use ($targetNormLocation): int {
                $scoreA = $this->computeSoftLocationScore($targetNormLocation, $a->lokasi);
                $scoreB = $this->computeSoftLocationScore($targetNormLocation, $b->lokasi);

                if (abs($scoreA - $scoreB) > 0.001) {
                    return $scoreB <=> $scoreA;
                }

                $timeCmp = strcmp((string) $b->tanggal_buat, (string) $a->tanggal_buat);
                if ($timeCmp !== 0) {
                    return $timeCmp;
                }

                return (int) $b->id_laporan <=> (int) $a->id_laporan;
            })
            ->take($maxCandidates)
            ->values();
    }

    /**
     * Hitung skor relevansi lokasi lunak (0.0 - 1.0) hanya untuk mengurutkan kandidat Tahap 1.
     */
    private function computeSoftLocationScore(string $targetNormLocation, ?string $candidateLocation): float
    {
        $candNorm = $this->locationNormalizer->normalize($candidateLocation);
        if ($targetNormLocation === '' || $candNorm === '') {
            return 0.0;
        }

        if ($targetNormLocation === $candNorm) {
            return 1.0;
        }

        $targetTokens = array_values(array_unique(array_filter(explode(' ', $targetNormLocation))));
        $candTokens = array_values(array_unique(array_filter(explode(' ', $candNorm))));

        $tokenScore = 0.0;
        if ($targetTokens !== [] && $candTokens !== []) {
            $intersection = count(array_intersect($targetTokens, $candTokens));
            $minLen = min(count($targetTokens), count($candTokens));
            $tokenScore = $minLen > 0 ? ($intersection / $minLen) : 0.0;
        }

        similar_text($targetNormLocation, $candNorm, $percent);
        $textScore = $percent / 100.0;

        return round((0.6 * $tokenScore) + (0.4 * $textScore), 4);
    }

    /**
     * Gabungkan laporan baru ke grup kandidat (atau buat grup baru) lalu hitung ulang eskalasi prioritas.
     */
    public function attachToGroup(
        Laporan $newLaporan,
        Laporan $matchedCandidate,
        float $confidence,
        string $reason
    ): LaporanGroup {
        $group = DB::transaction(function () use ($newLaporan, $matchedCandidate, $confidence, $reason): LaporanGroup {
            $freshCandidate = Laporan::findOrFail($matchedCandidate->id_laporan);
            $freshNew = Laporan::findOrFail($newLaporan->id_laporan);

            $group = null;
            if ($freshCandidate->group_id !== null) {
                $group = LaporanGroup::lockForUpdate()->find($freshCandidate->group_id);
            }

            if (! $group) {
                $campus = Laporan::normalizeCampus($freshCandidate->lokasi_kampus)
                    ?? Laporan::inferCampusFromLokasi($freshCandidate->lokasi, null);

                $group = LaporanGroup::create([
                    'primary_laporan_id'    => $freshCandidate->id_laporan,
                    'kategori_laporan'      => $freshCandidate->kategori_laporan,
                    'lokasi_kampus'         => $campus,
                    'normalized_location'   => $this->locationNormalizer->normalize($freshCandidate->lokasi),
                    'unique_reporter_count' => 1,
                    'total_laporan_count'   => 1,
                    'is_escalated'          => false,
                    'similarity_confidence' => $confidence,
                    'similarity_reason'     => $reason,
                ]);

                $freshCandidate->group_id = $group->id;
                $freshCandidate->saveQuietly();
            }

            $freshNew->group_id = $group->id;
            $freshNew->similarity_confidence = $confidence;
            $freshNew->similarity_reason = $reason;
            $freshNew->saveQuietly();

            return $this->refreshGroupMetrics($group, $confidence, $reason);
        });

        // Sinkronkan skor & status eskalasi prioritas ke seluruh laporan anggota grup
        $this->scoringService->syncGroupPriority($group);

        // Perbarui instance model in-memory milik pemanggil
        $newLaporan->group_id = $group->id;
        $newLaporan->similarity_confidence = $confidence;
        $newLaporan->similarity_reason = $reason;

        return $group;
    }

    /**
     * Hitung ulang metrik grup setelah ada anggota yang dihapus atau dipindahkan kategorinya.
     */
    public function recomputeGroupAfterMemberChange(?int $groupId): void
    {
        if ($groupId === null || ! $this->hasGroupingSchema()) {
            return;
        }

        $detachedSingle = null;
        $updatedGroup = null;

        DB::transaction(function () use ($groupId, &$detachedSingle, &$updatedGroup): void {
            $group = LaporanGroup::lockForUpdate()->find($groupId);
            if (! $group) {
                return;
            }

            $members = Laporan::query()
                ->where('group_id', $group->id)
                ->orderBy('tanggal_buat', 'asc')
                ->orderBy('id_laporan', 'asc')
                ->get();

            if ($members->isEmpty()) {
                $group->delete();

                return;
            }

            if ($members->count() === 1) {
                $remaining = $members->first();
                $remaining->group_id = null;
                $remaining->similarity_confidence = null;
                $remaining->similarity_reason = null;
                $remaining->saveQuietly();

                $group->delete();
                $detachedSingle = $remaining;

                return;
            }

            $updatedGroup = $this->refreshGroupMetrics($group);
        });

        if ($detachedSingle instanceof Laporan) {
            $this->scoringService->assessAndSave($detachedSingle, true);
        } elseif ($updatedGroup instanceof LaporanGroup) {
            $this->scoringService->syncGroupPriority($updatedGroup);
        }
    }

    /**
     * Perbarui primary_laporan_id (tiket paling awal), COUNT(DISTINCT nim), total anggota,
     * dan status eskalasi grup di dalam transaksi aktif.
     */
    private function refreshGroupMetrics(
        LaporanGroup $group,
        ?float $confidence = null,
        ?string $reason = null
    ): LaporanGroup {
        $members = Laporan::query()
            ->where('group_id', $group->id)
            ->orderBy('tanggal_buat', 'asc')
            ->orderBy('id_laporan', 'asc')
            ->get(['id_laporan', 'nim', 'tanggal_buat']);

        $primaryLaporan = $members->first();
        $totalCount = $members->count();
        $uniqueReporterCount = $members
            ->pluck('nim')
            ->filter(static fn ($nim): bool => is_string($nim) && trim($nim) !== '')
            ->map(static fn (string $nim): string => trim($nim))
            ->unique()
            ->count();

        $minReporters = max(2, (int) config('priority.group_escalation.min_unique_reporters', 3));
        $isEscalated = $uniqueReporterCount >= $minReporters;

        $group->primary_laporan_id = $primaryLaporan?->id_laporan;
        $group->total_laporan_count = $totalCount;
        $group->unique_reporter_count = max(1, $uniqueReporterCount);
        $group->is_escalated = $isEscalated;
        $group->escalated_at = $isEscalated
            ? ($group->escalated_at ?? now())
            : null;

        if ($confidence !== null) {
            $group->similarity_confidence = $confidence;
        }
        if ($reason !== null) {
            $group->similarity_reason = $reason;
        }

        $group->save();

        return $group;
    }
}

