<?php

namespace App\Console\Commands;

use App\Models\Laporan;
use App\Services\Priority\ReportSimilarityGroupingService;
use Illuminate\Console\Command;

class GroupSimilarLaporans extends Command
{
    protected $signature = 'laporan:group-similar
        {--ids= : Daftar ID laporan dipisahkan koma (mis. 49,50,51)}
        {--days=14 : Batasi laporan aktif yang dibuat dalam N hari terakhir (bila --ids tidak diisi)}';

    protected $description = 'Menjalankan ulang deteksi kemiripan hybrid (Tahap 1 + Gemini AI Tahap 2) dan eskalasi prioritas untuk laporan aktif yang belum tergabung dalam grup.';

    public function handle(ReportSimilarityGroupingService $groupingService): int
    {
        if (! $groupingService->hasGroupingSchema()) {
            $this->error('Skema tabel laporan_groups atau kolom laporan.group_id belum tersedia. Jalankan php artisan migrate terlebih dahulu.');

            return self::FAILURE;
        }

        $query = Laporan::query()
            ->whereNull('group_id')
            ->whereRaw(
                "LOWER(TRIM(COALESCE((SELECT s.status_laporan FROM status s WHERE s.id_laporan = laporan.id_laporan ORDER BY s.tanggal_merubah DESC, s.id_status DESC LIMIT 1), 'Terkirim'))) NOT IN ('selesai', 'ditolak')"
            )
            ->orderBy('tanggal_buat', 'asc')
            ->orderBy('id_laporan', 'asc');

        $idsOption = trim((string) $this->option('ids'));
        if ($idsOption !== '') {
            $ids = array_values(array_filter(
                array_map(static fn (string $val): int => (int) trim($val), explode(',', $idsOption)),
                static fn (int $id): bool => $id > 0
            ));

            if ($ids === []) {
                $this->error('Parameter --ids tidak valid. Contoh: --ids=49,50,51');

                return self::FAILURE;
            }

            $query->whereIn('id_laporan', $ids);
        } else {
            $days = max(1, (int) $this->option('days'));
            $query->where('tanggal_buat', '>=', now()->subDays($days));
        }

        $laporans = $query->get();
        if ($laporans->isEmpty()) {
            $this->info('Tidak ada laporan aktif tanpa grup yang perlu diproses.');

            return self::SUCCESS;
        }

        $this->info(sprintf('Memproses %d laporan aktif secara kronologis...', $laporans->count()));

        $groupedCount = 0;
        foreach ($laporans as $laporan) {
            $fresh = $laporan->fresh();
            if (! $fresh || $fresh->group_id !== null) {
                continue;
            }

            $group = $groupingService->processNewLaporan($fresh, true);
            if ($group !== null) {
                $groupedCount++;
                $this->line(sprintf(
                    '  [GROUPED] ID #%03d -> group_id=%d (primary=#%03d, total=%d, pelapor_unik=%d, eskalasi=%s)',
                    $fresh->id_laporan,
                    $group->id,
                    (int) $group->primary_laporan_id,
                    $group->total_laporan_count,
                    $group->unique_reporter_count,
                    $group->is_escalated ? 'YA' : 'TIDAK'
                ));
            } else {
                $this->line(sprintf(
                    '  [SINGLE]  ID #%03d tidak menemukan laporan serupa yang memenuhi ambang batas.',
                    $fresh->id_laporan
                ));
            }
        }

        $this->info("Selesai. Laporan yang digabungkan: {$groupedCount} dari {$laporans->count()}.");

        return self::SUCCESS;
    }
}

