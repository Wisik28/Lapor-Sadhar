<?php

namespace Database\Seeders;

use App\Models\SeverityKeyword;
use Illuminate\Database\Seeder;

class SeverityKeywordSeeder extends Seeder
{
    public function run(): void
    {
        $now = now();

        // 1. Normalisasi data eksisting khusus type = 'keyword':
        //    - selain 'fasilitas' (termasuk NULL, string kosong, atau nilai lain) -> 'kebersihan'
        //    - varian huruf besar/kecil 'fasilitas' (mis. 'Fasilitas') -> 'fasilitas'
        //    Catatan: type 'injection' dan 'safety_flag' tidak disentuh.
        SeverityKeyword::query()
            ->where('type', SeverityKeyword::TYPE_KEYWORD)
            ->where(static function ($query): void {
                $query->whereNull('category')
                    ->orWhereRaw("LOWER(TRIM(category)) <> 'fasilitas'");
            })
            ->where(static function ($query): void {
                $query->whereNull('category')
                    ->orWhere('category', '<>', 'kebersihan');
            })
            ->update([
                'category' => 'kebersihan',
                'updated_at' => $now,
            ]);

        SeverityKeyword::query()
            ->where('type', SeverityKeyword::TYPE_KEYWORD)
            ->whereNotNull('category')
            ->whereRaw("LOWER(TRIM(category)) = 'fasilitas'")
            ->where('category', '<>', 'fasilitas')
            ->update([
                'category' => 'fasilitas',
                'updated_at' => $now,
            ]);

        // 2. Muat kunci unik yang sudah ada agar seeding tetap idempotent tanpa menduplikasi data
        //    (termasuk menjaga baris safety_flag/injection yang kolom category-nya sudah disesuaikan).
        $existingKeys = SeverityKeyword::query()
            ->select(['type', 'category', 'severity', 'group_key', 'term', 'is_regex'])
            ->get()
            ->mapWithKeys(static fn (SeverityKeyword $row): array => [
                self::compositeKey(
                    (string) $row->type,
                    $row->category !== null ? (string) $row->category : null,
                    $row->severity !== null ? (string) $row->severity : null,
                    $row->group_key !== null ? (string) $row->group_key : null,
                    (string) $row->term,
                    (bool) $row->is_regex
                ) => true,
            ])
            ->all();

        foreach (SeverityKeyword::defaultRuleRecords() as $record) {
            $key = self::compositeKey(
                $record['type'],
                $record['category'],
                $record['severity'],
                $record['group_key'],
                $record['term'],
                $record['is_regex']
            );

            if (isset($existingKeys[$key])) {
                continue;
            }

            $existingKeys[$key] = true;

            SeverityKeyword::firstOrCreate(
                [
                    'type' => $record['type'],
                    'category' => $record['category'],
                    'severity' => $record['severity'],
                    'group_key' => $record['group_key'],
                    'term' => $record['term'],
                ],
                [
                    'is_regex' => $record['is_regex'],
                    'is_active' => $record['is_active'],
                ]
            );
        }

        // 3. Pastikan seluruh cache (termasuk SeverityKeyword::CACHE_KEY) bersih setelah normalisasi & seeding
        SeverityKeyword::clearRulesCache();
    }

    private static function compositeKey(
        string $type,
        ?string $category,
        ?string $severity,
        ?string $groupKey,
        string $term,
        bool $isRegex
    ): string {
        $normalizedTerm = $isRegex ? trim($term) : mb_strtolower(trim($term), 'UTF-8');

        if ($type === SeverityKeyword::TYPE_KEYWORD) {
            return implode("\0", [
                $type,
                mb_strtolower(trim((string) ($category ?? '')), 'UTF-8'),
                mb_strtolower(trim((string) ($severity ?? '')), 'UTF-8'),
                $normalizedTerm,
            ]);
        }

        if ($type === SeverityKeyword::TYPE_SAFETY_FLAG) {
            return implode("\0", [
                $type,
                trim((string) ($groupKey ?? '')),
                $normalizedTerm,
            ]);
        }

        return implode("\0", [
            $type,
            $normalizedTerm,
        ]);
    }
}
