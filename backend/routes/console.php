<?php

use App\Http\Middleware\AuthenticateAdminSession;
use App\Http\Middleware\AuthenticateUserSession;
use App\Models\AdminSession;
use App\Models\UserSession;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('sessions:prune-expired', function () {
    $now = now();

    $expiredUserHashes = UserSession::query()
        ->where('expires_at', '<=', $now)
        ->pluck('token_hash')
        ->all();

    $deletedUserSessions = UserSession::query()
        ->where('expires_at', '<=', $now)
        ->delete();

    AuthenticateUserSession::forgetTokenHashes($expiredUserHashes);

    $expiredAdminHashes = AdminSession::query()
        ->where('expires_at', '<=', $now)
        ->pluck('token_hash')
        ->all();

    $deletedAdminSessions = AdminSession::query()
        ->where('expires_at', '<=', $now)
        ->delete();

    AuthenticateAdminSession::forgetTokenHashes($expiredAdminHashes);

    $this->info(
        "Pembersihan sesi kedaluwarsa selesai. user_sessions dihapus: {$deletedUserSessions}, admin_sessions dihapus: {$deletedAdminSessions}."
    );
})->purpose('Hapus baris user_sessions dan admin_sessions yang telah kedaluwarsa.');

Schedule::command('sessions:prune-expired')
    ->daily()
    ->withoutOverlapping();
