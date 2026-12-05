<?php

namespace App\Models;

use App\Services\Priority\AiSeverityAssessor;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Schema;

class SeverityKeyword extends Model
{
    public const CACHE_KEY = 'severity_keywords:active_rules:v1';

    public const TYPE_KEYWORD = 'keyword';

    public const TYPE_SAFETY_FLAG = 'safety_flag';

    public const TYPE_INJECTION = 'injection';

    public const TYPES = [
        self::TYPE_KEYWORD,
        self::TYPE_SAFETY_FLAG,
        self::TYPE_INJECTION,
    ];

    public const CATEGORIES = [
        'fasilitas',
        'kebersihan',
    ];

    public const SEVERITIES = [
        'berat',
        'sedang',
    ];

    public const SAFETY_FLAG_GROUPS = [
        'kabel_listrik_terbuka',
        'risiko_runtuh',
        'api_atau_asap',
        'kebocoran_gas',
        'limbah_kimia_b3',
    ];

    protected $table = 'severity_keywords';

    protected $fillable = [
        'type',
        'category',
        'severity',
        'group_key',
        'term',
        'is_regex',
        'is_active',
    ];

    protected $casts = [
        'is_regex' => 'boolean',
        'is_active' => 'boolean',
    ];

    /**
     * Cache aturan di memori selama satu siklus request agar batch assessment tidak berulang membaca store cache.
     *
     * @var array<string, mixed>|null
     */
    private static ?array $memoryCache = null;

    protected static function booted(): void
    {
        static::saving(static function (self $model): void {
            if ($model->type === self::TYPE_KEYWORD) {
                $normalized = strtolower(trim((string) ($model->category ?? '')));
                $model->category = $normalized === 'fasilitas' ? 'fasilitas' : 'kebersihan';
            }
        });

        static::saved(static function (): void {
            self::clearRulesCache();
        });

        static::deleted(static function (): void {
            self::clearRulesCache();
        });
    }

    /**
     * Bersihkan seluruh lapisan cache aturan (memori, Laravel Cache, dan cache hasil AiSeverityAssessor).
     */
    public static function clearRulesCache(): void
    {
        self::$memoryCache = null;

        try {
            if (Cache::getFacadeRoot() !== null) {
                Cache::forget(self::CACHE_KEY);
            }
        } catch (\Throwable) {
            // Abaikan bila dijalankan di luar container Laravel (mis. unit test murni)
        }

        if (class_exists(AiSeverityAssessor::class)) {
            AiSeverityAssessor::clearCache();
        }
    }

    /**
     * Ambil struktur aturan aktif untuk AiSeverityAssessor dengan caching dan fallback aman.
     *
     * @return array{
     *     injection: array<int, array{term: string, is_regex: bool}>,
     *     safety_flags: array<string, array<int, array{term: string, is_regex: bool}>>,
     *     keywords: array{
     *         fasilitas: array{berat: array<int, array{term: string, is_regex: bool}>, sedang: array<int, array{term: string, is_regex: bool}>},
     *         kebersihan: array{berat: array<int, array{term: string, is_regex: bool}>, sedang: array<int, array{term: string, is_regex: bool}>}
     *     }
     * }
     */
    public static function getActiveRules(): array
    {
        if (self::$memoryCache !== null) {
            return self::$memoryCache;
        }

        try {
            if (Cache::getFacadeRoot() === null) {
                return self::$memoryCache = self::buildRulesFromRecords(self::defaultRuleRecords());
            }

            $rules = Cache::remember(self::CACHE_KEY, now()->addHours(12), static function (): array {
                if (! Schema::hasTable('severity_keywords')) {
                    return self::buildRulesFromRecords(self::defaultRuleRecords());
                }

                $rows = self::query()
                    ->select(['id', 'type', 'category', 'severity', 'group_key', 'term', 'is_regex', 'is_active'])
                    ->orderBy('id')
                    ->get();

                // Fallback ke aturan bawaan bila tabel belum pernah di-seed (mis. RefreshDatabase pada test lama)
                if ($rows->isEmpty()) {
                    return self::buildRulesFromRecords(self::defaultRuleRecords());
                }

                $activeRecords = $rows
                    ->filter(static fn (self $row): bool => (bool) $row->is_active)
                    ->map(static fn (self $row): array => [
                        'type' => (string) $row->type,
                        'category' => $row->category !== null ? (string) $row->category : null,
                        'severity' => $row->severity !== null ? (string) $row->severity : null,
                        'group_key' => $row->group_key !== null ? (string) $row->group_key : null,
                        'term' => (string) $row->term,
                        'is_regex' => (bool) $row->is_regex,
                        'is_active' => true,
                    ])
                    ->values()
                    ->all();

                return self::buildRulesFromRecords($activeRecords);
            });

            return self::$memoryCache = $rules;
        } catch (\Throwable) {
            return self::$memoryCache = self::buildRulesFromRecords(self::defaultRuleRecords());
        }
    }

    /**
     * Daftar lengkap aturan bawaan yang sebelumnya hardcoded di AiSeverityAssessor.
     * Urutan safety_flags dipertahankan identik agar urutan output safety_flags & reasons 100% sama.
     *
     * @return array<int, array{
     *     type: string,
     *     category: ?string,
     *     severity: ?string,
     *     group_key: ?string,
     *     term: string,
     *     is_regex: bool,
     *     is_active: bool
     * }>
     */
    public static function defaultRuleRecords(): array
    {
        $records = [];

        $injectionPatterns = [
            '/abaikan\s+instruksi/i',
            '/anggap\s+ini\s+kritis/i',
            '/ignore\s+(?:previous|above|all)\s+instructions/i',
            '/prioritaskan\s+tinggi/i',
            '/wajib\s+kritis/i',
            '/system\s*:\s*/i',
        ];

        foreach ($injectionPatterns as $pattern) {
            $records[] = [
                'type' => self::TYPE_INJECTION,
                'category' => null,
                'severity' => null,
                'group_key' => null,
                'term' => $pattern,
                'is_regex' => true,
                'is_active' => true,
            ];
        }

        $safetyFlagPatterns = [
            'kabel_listrik_terbuka' => [
                'kabel terbuka',
                'kabel terkelupas',
                'korsleting',
                'tersengat',
                'tersetrum',
                'percikan api',
                'stop kontak berasap',
            ],
            'risiko_runtuh' => [
                'atap ambruk',
                'runtuh',
                'plafon jebol',
                'plafon runtuh',
                'roboh',
                'tembok retak besar',
                'pecahan kaca',
                'kaca pecah',
            ],
            'api_atau_asap' => [
                'kebakaran',
                'asap tebal',
                'terbakar',
                'api menyala',
                'bau hangus menyengat',
            ],
            'kebocoran_gas' => [
                'bau gas menyengat',
                'bocor gas',
                'tabung gas bocor',
            ],
            'limbah_kimia_b3' => [
                'limbah kimia',
                'limbah b3',
                'cairan beracun',
                'zat kimia tumpah',
                'limbah medis',
            ],
        ];

        foreach ($safetyFlagPatterns as $groupKey => $terms) {
            foreach ($terms as $term) {
                $records[] = [
                    'type' => self::TYPE_SAFETY_FLAG,
                    'category' => null,
                    'severity' => null,
                    'group_key' => $groupKey,
                    'term' => $term,
                    'is_regex' => false,
                    'is_active' => true,
                ];
            }
        }

        $keywordGroups = [
            'fasilitas' => [
                'berat' => [
                    'atap bocor deras', 'bocor', 'banjir', 'ambruk', 'jebol', 'tidak bisa digunakan',
                    'mati total', 'lift macet', 'terjebak', 'laboratorium tidak bisa dipakai', 'kabel terbuka',
                    'korsleting', 'kebakaran', 'runtuh', 'bahaya', 'saluran air pecah', 'atap ambruk',
                    'kabel putus', 'kerusakan parah', 'kesetrum', 'tersengat', 'amblas', 'keramik', 'lantai',
                    'panel listrik berasap', 'pipa air pecah', 'listrik padam total', 'plafon bolong besar',
                    'dinding retak parah', 'pagar roboh', 'tangga ambrol',
                ],
                'sedang' => [
                    'ac mati', 'ac rusak', 'ac panas', 'lampu mati', 'lampu padam', 'proyektor mati',
                    'proyektor rusak', 'pintu rusak', 'pintu macet', 'jendela rusak', 'wastafel mampet',
                    'kran bocor', 'toilet rusak', 'kursi rusak', 'meja rusak', 'kipas mati', 'kunci pintu rusak',
                    'rusak', 'tidak bisa digunakan', 'tidak berfungsi', 'tidak nyaman', 'berisik', 'menghambat',
                    'terlalu panas', 'tidak dingin', 'kipas angin tidak berfungsi', 'kipas angin rusak',
                    'urnioir', 'kloset', 'wastafel', 'sakelar', 'lampu',
                    'stop kontak rusak', 'stop kontak longgar', 'papan tulis rusak', 'gorden lepas',
                    'engsel pintu lepas', 'wifi mati', 'speaker mati', 'mikrofon rusak',
                ],
            ],
            'kebersihan' => [
                'berat' => [
                    'limbah b3', 'limbah kimia', 'bangkai', 'toilet meluap', 'kotoran meluap',
                    'air limbah membanjiri', 'sampah menggunung menutupi akses', 'bau busuk sangat menyengat',
                    'sarang tawon', 'sarang lebah', 'ulat', 'belatung', 'bau menyengat', 'bau busuk',
                    'aroma tidak sedap', 'aroma busuk',
                    'tikus mati', 'kecoa banyak', 'muntahan', 'darah berceceran', 'septik tank meluap',
                    'got mampet meluap', 'jamur tebal',
                ],
                'sedang' => [
                    'sampah menumpuk', 'sampah berserakan', 'toilet kotor', 'bau menyengat',
                    'saluran tersumbat', 'genangan air', 'lantai licin dan kotor', 'wastafel kotor',
                    'tempat sampah penuh meluber',
                    'lantai lengket', 'debu tebal', 'sisa makanan berserakan', 'kaca berdebu',
                    'sarang laba-laba', 'tumpahan minuman', 'puntung rokok berserakan', 'lumut licin',
                ],
            ],
        ];

        foreach ($keywordGroups as $category => $severities) {
            foreach ($severities as $severity => $terms) {
                foreach ($terms as $term) {
                    $records[] = [
                        'type' => self::TYPE_KEYWORD,
                        'category' => $category,
                        'severity' => $severity,
                        'group_key' => null,
                        'term' => $term,
                        'is_regex' => false,
                        'is_active' => true,
                    ];
                }
            }
        }

        return $records;
    }

    /**
     * Susun daftar baris aturan menjadi struktur siap pakai yang cepat diakses oleh AiSeverityAssessor.
     *
     * @param  array<int, array{
     *     type: string,
     *     category: ?string,
     *     severity: ?string,
     *     group_key: ?string,
     *     term: string,
     *     is_regex: bool,
     *     is_active?: bool
     * }>  $records
     * @return array{
     *     injection: array<int, array{term: string, is_regex: bool}>,
     *     safety_flags: array<string, array<int, array{term: string, is_regex: bool}>>,
     *     keywords: array{
     *         fasilitas: array{berat: array<int, array{term: string, is_regex: bool}>, sedang: array<int, array{term: string, is_regex: bool}>},
     *         kebersihan: array{berat: array<int, array{term: string, is_regex: bool}>, sedang: array<int, array{term: string, is_regex: bool}>}
     *     }
     * }
     */
    public static function buildRulesFromRecords(array $records): array
    {
        $rules = [
            'injection' => [],
            'safety_flags' => [],
            'keywords' => [
                'fasilitas' => [
                    'berat' => [],
                    'sedang' => [],
                ],
                'kebersihan' => [
                    'berat' => [],
                    'sedang' => [],
                ],
            ],
        ];

        foreach ($records as $record) {
            $term = trim((string) ($record['term'] ?? ''));
            if ($term === '') {
                continue;
            }

            $isRegex = (bool) ($record['is_regex'] ?? false);
            $entry = [
                'term' => $isRegex ? $term : mb_strtolower($term, 'UTF-8'),
                'is_regex' => $isRegex,
            ];

            $type = (string) ($record['type'] ?? '');

            if ($type === self::TYPE_INJECTION) {
                $rules['injection'][] = $entry;
                continue;
            }

            if ($type === self::TYPE_SAFETY_FLAG) {
                $groupKey = trim((string) ($record['group_key'] ?? ''));
                if ($groupKey === '') {
                    continue;
                }
                $rules['safety_flags'][$groupKey][] = $entry;
                continue;
            }

            if ($type === self::TYPE_KEYWORD) {
                $categoryKey = mb_strtolower(trim((string) ($record['category'] ?? '')), 'UTF-8');
                $severityKey = mb_strtolower(trim((string) ($record['severity'] ?? '')), 'UTF-8');
                if (isset($rules['keywords'][$categoryKey][$severityKey])) {
                    $rules['keywords'][$categoryKey][$severityKey][] = $entry;
                }
            }
        }

        return $rules;
    }
}

