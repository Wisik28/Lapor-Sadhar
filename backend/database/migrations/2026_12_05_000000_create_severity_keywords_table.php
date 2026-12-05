<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('severity_keywords')) {
            return;
        }

        Schema::create('severity_keywords', function (Blueprint $table) {
            $table->id();
            $table->string('type', 30); // keyword | safety_flag | injection
            $table->string('category', 50)->nullable(); // Fasilitas | Kebersihan | null
            $table->string('severity', 20)->nullable(); // berat | sedang | null
            $table->string('group_key', 80)->nullable(); // grup safety_flag (mis. kabel_listrik_terbuka)
            $table->string('term', 255);
            $table->boolean('is_regex')->default(false);
            $table->boolean('is_active')->default(true);
            $table->timestamps();

            $table->index(['is_active', 'type', 'category', 'severity'], 'severity_keywords_lookup_idx');
            $table->index(['type', 'group_key'], 'severity_keywords_type_group_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('severity_keywords');
    }
};

