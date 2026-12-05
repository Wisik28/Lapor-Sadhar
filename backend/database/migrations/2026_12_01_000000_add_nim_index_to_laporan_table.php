<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('laporan') || ! Schema::hasColumn('laporan', 'nim')) {
            return;
        }

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('CREATE INDEX IF NOT EXISTS laporan_nim_idx ON laporan (nim)');
        } else {
            Schema::table('laporan', function (Blueprint $table) {
                $table->index('nim', 'laporan_nim_idx');
            });
        }
    }

    public function down(): void
    {
        if (! Schema::hasTable('laporan')) {
            return;
        }

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX IF EXISTS laporan_nim_idx');
        } else {
            Schema::table('laporan', function (Blueprint $table) {
                $table->dropIndex('laporan_nim_idx');
            });
        }
    }
};

