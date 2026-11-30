<?php

namespace Tests\Feature;

use App\Http\Middleware\AuthenticateAdminSession;
use App\Http\Middleware\AuthenticateUserSession;
use App\Mail\VerificationCodeMail;
use App\Models\Admin;
use App\Models\AdminSession;
use App\Models\Laporan;
use App\Models\Pelapor;
use App\Models\UserMahasiswa;
use App\Models\UserSession;
use Database\Seeders\AdminSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class PerformanceOptimizationTest extends TestCase
{
    use RefreshDatabase;

    private function createStudentWithSession(
        string $nim,
        string $plainToken,
        string $email = 'student.cache@example.com'
    ): UserMahasiswa {
        Pelapor::firstOrCreate(
            ['nomor_identitas' => $nim],
            ['tipe_user' => 'mahasiswa']
        );

        $student = UserMahasiswa::firstOrCreate(
            ['nim' => $nim],
            [
                'nama' => 'Mahasiswa Cache Test',
                'email' => $email,
                'no_handphone' => '081234567890',
                'password' => Hash::make('password123'),
            ]
        );

        UserSession::create([
            'account_type' => 'mahasiswa',
            'account_id' => $nim,
            'token_hash' => hash('sha256', $plainToken),
            'expires_at' => now()->addHour(),
        ]);

        return $student;
    }

    private function createAdminWithSession(
        string $plainToken,
        string $username = 'admin.cache.test',
        string $email = 'admin.cache@example.com'
    ): Admin {
        $admin = Admin::firstOrCreate(
            ['username' => $username],
            [
                'nama_admin' => 'Admin Cache Test',
                'email' => $email,
                'password' => Hash::make('Admin-pass-123'),
                'role' => 'BPS',
                'campus' => 'Kampus 1',
                'jabatan' => 'kepala_bagian_bps_1',
            ]
        );

        AdminSession::create([
            'admin_id' => $admin->admin_id,
            'token_hash' => hash('sha256', $plainToken),
            'expires_at' => now()->addHour(),
        ]);

        return $admin;
    }

    public function test_user_session_is_cached_and_immediately_invalidated_on_profile_update_password_change_and_logout(): void
    {
        $nim = '235314701';
        $primaryToken = 'user-primary-cache-token';
        $secondaryToken = 'user-secondary-cache-token';

        $this->createStudentWithSession($nim, $primaryToken, 'user.cache1@example.com');
        $this->createStudentWithSession($nim, $secondaryToken, 'user.cache1@example.com');

        // Permintaan pertama mengisi cache lokal sesi.
        $this->withToken($primaryToken)
            ->getJson('/api/profile/me')
            ->assertOk()
            ->assertJsonPath('user.nama', 'Mahasiswa Cache Test');

        // Permintaan kedua harus hit cache tanpa query ke user_sessions atau user_mahasiswa.
        DB::flushQueryLog();
        DB::enableQueryLog();

        $this->withToken($primaryToken)
            ->getJson('/api/profile/me')
            ->assertOk()
            ->assertJsonPath('user.nama', 'Mahasiswa Cache Test');

        $queries = collect(DB::getQueryLog())->pluck('query')->implode("\n");
        DB::disableQueryLog();

        $this->assertStringNotContainsString('user_sessions', $queries);
        $this->assertStringNotContainsString('user_mahasiswa', $queries);

        // Hangatkan cache sesi kedua juga.
        $this->withToken($secondaryToken)
            ->getJson('/api/profile/me')
            ->assertOk();

        // Update profil harus langsung menginvalidasi cache sesi.
        $this->withToken($primaryToken)
            ->putJson('/api/profile', [
                'nama' => 'Mahasiswa Updated Name',
                'no_handphone' => '081299998888',
            ])
            ->assertOk()
            ->assertJsonPath('user.nama', 'Mahasiswa Updated Name');

        $this->withToken($primaryToken)
            ->getJson('/api/profile/me')
            ->assertOk()
            ->assertJsonPath('user.nama', 'Mahasiswa Updated Name');

        // Ganti sandi harus langsung menginvalidasi sesi lain yang sedang ter-cache.
        $this->withToken($primaryToken)
            ->putJson('/api/profile/password', [
                'current_password' => 'password123',
                'password' => 'newpass123',
                'password_confirmation' => 'newpass123',
            ])
            ->assertOk();

        $this->withToken($secondaryToken)
            ->getJson('/api/profile/me')
            ->assertUnauthorized();

        // Logout harus langsung menginvalidasi token yang sedang aktif.
        $this->withToken($primaryToken)
            ->postJson('/api/logout')
            ->assertOk();

        $this->withToken($primaryToken)
            ->getJson('/api/profile/me')
            ->assertUnauthorized();
    }

    public function test_admin_session_is_cached_and_immediately_invalidated_on_profile_update_password_change_and_logout(): void
    {
        $primaryToken = 'admin-primary-cache-token';
        $secondaryToken = 'admin-secondary-cache-token';

        $this->createAdminWithSession($primaryToken);
        $this->createAdminWithSession($secondaryToken);

        // Permintaan pertama mengisi cache lokal sesi admin.
        $this->withToken($primaryToken)
            ->getJson('/api/admin/me')
            ->assertOk()
            ->assertJsonPath('user.nama', 'Admin Cache Test');

        // Permintaan kedua harus hit cache tanpa query ke admin_sessions atau tabel admin.
        DB::flushQueryLog();
        DB::enableQueryLog();

        $this->withToken($primaryToken)
            ->getJson('/api/admin/me')
            ->assertOk()
            ->assertJsonPath('user.nama', 'Admin Cache Test');

        $queries = collect(DB::getQueryLog())->pluck('query')->implode("\n");
        DB::disableQueryLog();

        $this->assertStringNotContainsString('admin_sessions', $queries);
        $this->assertStringNotContainsString('from "admin"', $queries);

        // Hangatkan cache sesi kedua juga.
        $this->withToken($secondaryToken)
            ->getJson('/api/admin/me')
            ->assertOk();

        // Update profil admin harus langsung menginvalidasi cache.
        $this->withToken($primaryToken)
            ->putJson('/api/admin/profile', [
                'nama' => 'Admin Updated Name',
            ])
            ->assertOk()
            ->assertJsonPath('user.nama', 'Admin Updated Name');

        $this->withToken($primaryToken)
            ->getJson('/api/admin/me')
            ->assertOk()
            ->assertJsonPath('user.nama', 'Admin Updated Name');

        // Ganti sandi admin harus langsung mencabut & menginvalidasi sesi admin lain.
        $this->withToken($primaryToken)
            ->putJson('/api/admin/password', [
                'current_password' => 'Admin-pass-123',
                'password' => 'NewAdminPass123!',
                'password_confirmation' => 'NewAdminPass123!',
            ])
            ->assertOk();

        $this->withToken($secondaryToken)
            ->getJson('/api/admin/me')
            ->assertUnauthorized();

        // Logout admin harus langsung menginvalidasi cache sesi aktif.
        $this->withToken($primaryToken)
            ->postJson('/api/admin/logout')
            ->assertOk();

        $this->withToken($primaryToken)
            ->getJson('/api/admin/me')
            ->assertUnauthorized();
    }

    public function test_session_cache_works_with_file_store_when_serializable_classes_is_disabled(): void
    {
        $userToken = 'file-store-user-token';
        $adminToken = 'file-store-admin-token';
        $userHash = hash('sha256', $userToken);
        $adminHash = hash('sha256', $adminToken);

        $this->createStudentWithSession('235314702', $userToken, 'file.cache.user@example.com');
        $this->createAdminWithSession($adminToken, 'admin.file.cache', 'file.cache.admin@example.com');

        $previousStore = config('cache.default');
        $previousSerializable = config('cache.serializable_classes');

        config([
            'cache.default' => 'file',
            'cache.serializable_classes' => false,
        ]);

        try {
            // Warm file cache for both user and admin sessions.
            $this->withToken($userToken)->getJson('/api/profile/me')->assertOk();
            $this->withToken($adminToken)->getJson('/api/admin/me')->assertOk();

            // Second calls read & rehydrate from file cache store with zero session DB queries.
            DB::flushQueryLog();
            DB::enableQueryLog();

            $this->withToken($userToken)
                ->getJson('/api/profile/me')
                ->assertOk()
                ->assertJsonPath('user.nim', '235314702');

            $this->withToken($adminToken)
                ->getJson('/api/admin/me')
                ->assertOk()
                ->assertJsonPath('user.jabatan', 'kepala_bagian_bps_1');

            $queries = collect(DB::getQueryLog())->pluck('query')->implode("\n");
            DB::disableQueryLog();

            $this->assertStringNotContainsString('user_sessions', $queries);
            $this->assertStringNotContainsString('admin_sessions', $queries);
        } finally {
            AuthenticateUserSession::forgetTokenHash($userHash);
            AuthenticateAdminSession::forgetTokenHash($adminHash);
            config([
                'cache.default' => $previousStore,
                'cache.serializable_classes' => $previousSerializable,
            ]);
        }
    }

    public function test_password_reset_immediately_invalidates_cached_user_and_admin_sessions(): void
    {
        Mail::fake();

        $userToken = 'user-reset-cache-token';
        $adminToken = 'admin-reset-cache-token';

        $this->createStudentWithSession('235314703', $userToken, 'reset.user@example.com');
        $this->createAdminWithSession($adminToken, 'admin.reset.cache', 'reset.admin@example.com');

        // Hangatkan cache kedua sesi.
        $this->withToken($userToken)->getJson('/api/profile/me')->assertOk();
        $this->withToken($adminToken)->getJson('/api/admin/me')->assertOk();

        // Reset sandi user.
        $this->postJson('/api/password/forgot', [
            'email' => 'reset.user@example.com',
        ])->assertOk();

        $userCode = Mail::sent(VerificationCodeMail::class)->last()->code;

        $this->postJson('/api/password/reset', [
            'email' => 'reset.user@example.com',
            'code' => $userCode,
            'password' => 'ResetUser123!',
            'password_confirmation' => 'ResetUser123!',
        ])->assertOk();

        $this->withToken($userToken)
            ->getJson('/api/profile/me')
            ->assertUnauthorized();

        // Reset sandi admin.
        $this->postJson('/api/admin/password/forgot', [
            'username' => 'admin.reset.cache',
            'jabatan' => 'kepala_bagian_bps_1',
        ])->assertOk();

        $adminCode = Mail::sent(VerificationCodeMail::class)->last()->code;

        $this->postJson('/api/admin/password/reset', [
            'username' => 'admin.reset.cache',
            'jabatan' => 'kepala_bagian_bps_1',
            'code' => $adminCode,
            'password' => 'ResetAdmin1234!',
            'password_confirmation' => 'ResetAdmin1234!',
        ])->assertOk();

        $this->withToken($adminToken)
            ->getJson('/api/admin/me')
            ->assertUnauthorized();
    }

    public function test_include_foto_zero_omits_foto_with_has_foto_flag_and_admin_show_enforces_scoping(): void
    {
        $this->app->make(AdminSeeder::class)->run();

        $nim = '235314704';
        $userToken = 'user-foto-opt-token';
        $this->createStudentWithSession($nim, $userToken, 'foto.opt@example.com');

        $bpsKampus1 = Admin::where('jabatan', 'kepala_bagian_bps_1')->firstOrFail();
        $bpsToken = 'admin-bps-k1-foto-token';
        AdminSession::create([
            'admin_id' => $bpsKampus1->admin_id,
            'token_hash' => hash('sha256', $bpsToken),
            'expires_at' => now()->addHour(),
        ]);

        $withFoto = $this->withToken($userToken)->postJson('/api/laporan', [
            'nim' => $nim,
            'kategori_laporan' => 'Fasilitas',
            'deskripsi' => 'Kursi patah di ruang kuliah',
            'tanggal_kejadian' => now()->toDateString(),
            'lokasi_kampus' => 'Kampus 1',
            'lokasi' => 'Ruang K.101',
            'foto' => 'https://example.com/foto-bukti.jpg',
        ])->assertCreated();

        $withoutFoto = $this->withToken($userToken)->postJson('/api/laporan', [
            'nim' => $nim,
            'kategori_laporan' => 'Kebersihan',
            'deskripsi' => 'Tempat sampah penuh',
            'tanggal_kejadian' => now()->toDateString(),
            'lokasi_kampus' => 'Kampus 2',
            'lokasi' => 'Koridor Lt 2',
        ])->assertCreated();

        $withFotoId = $withFoto->json('data.id_laporan');
        $withoutFotoId = $withoutFoto->json('data.id_laporan');

        // User list dengan include_foto=0 menyembunyikan payload foto tapi tetap memberi has_foto akurat.
        $userListNoFoto = $this->withToken($userToken)
            ->getJson('/api/laporan?nim=' . $nim . '&include_foto=0')
            ->assertOk();

        $itemsById = collect($userListNoFoto->json('data'))->keyBy('id_laporan');
        $this->assertNull($itemsById[$withFotoId]['foto']);
        $this->assertTrue($itemsById[$withFotoId]['has_foto']);
        $this->assertNull($itemsById[$withoutFotoId]['foto']);
        $this->assertFalse($itemsById[$withoutFotoId]['has_foto']);

        // Default user list tetap menyertakan foto (backward-compatible).
        $userListDefault = $this->withToken($userToken)
            ->getJson('/api/laporan?nim=' . $nim)
            ->assertOk();
        $defaultById = collect($userListDefault->json('data'))->keyBy('id_laporan');
        $this->assertSame('https://example.com/foto-bukti.jpg', $defaultById[$withFotoId]['foto']);

        // Admin list dengan include_foto=0 menyembunyikan payload foto namun menyertakan has_foto.
        $adminListNoFoto = $this->withToken($bpsToken)
            ->getJson('/api/admin/laporan?include_foto=0')
            ->assertOk();
        $adminItems = collect($adminListNoFoto->json('data'))->keyBy('id_laporan');
        $this->assertTrue($adminItems->has($withFotoId));
        $this->assertFalse($adminItems->has($withoutFotoId));
        $this->assertNull($adminItems[$withFotoId]['foto']);
        $this->assertTrue($adminItems[$withFotoId]['has_foto']);

        // Admin detail endpoint mengembalikan foto untuk laporan dalam cakupan, 403 di luar cakupan, 404 tidak ada.
        $this->withToken($bpsToken)
            ->getJson('/api/admin/laporan/' . $withFotoId)
            ->assertOk()
            ->assertJsonPath('data.id_laporan', $withFotoId)
            ->assertJsonPath('data.foto', 'https://example.com/foto-bukti.jpg')
            ->assertJsonPath('data.has_foto', true);

        $this->withToken($bpsToken)
            ->getJson('/api/admin/laporan/' . $withoutFotoId)
            ->assertForbidden();

        $this->withToken($bpsToken)
            ->getJson('/api/admin/laporan/999999')
            ->assertNotFound();
    }

    public function test_user_laporan_single_query_etag_returns_304_and_updates_on_status_change(): void
    {
        $this->app->make(AdminSeeder::class)->run();

        $nim = '235314705';
        $userToken = 'user-etag-opt-token';
        $this->createStudentWithSession($nim, $userToken, 'etag.opt@example.com');

        $bpsKampus1 = Admin::where('jabatan', 'kepala_bagian_bps_1')->firstOrFail();
        $bpsToken = 'admin-bps-k1-etag-token';
        AdminSession::create([
            'admin_id' => $bpsKampus1->admin_id,
            'token_hash' => hash('sha256', $bpsToken),
            'expires_at' => now()->addHour(),
        ]);

        $created = $this->withToken($userToken)->postJson('/api/laporan', [
            'nim' => $nim,
            'kategori_laporan' => 'Fasilitas',
            'deskripsi' => 'AC ruang kelas bocor',
            'tanggal_kejadian' => now()->toDateString(),
            'lokasi_kampus' => 'Kampus 1',
            'lokasi' => 'Ruang K.202',
        ])->assertCreated();

        $reportId = $created->json('data.id_laporan');

        $firstResponse = $this->withToken($userToken)
            ->getJson('/api/laporan?nim=' . $nim . '&include_foto=0')
            ->assertOk();

        $etag = $firstResponse->headers->get('ETag');
        $this->assertNotEmpty($etag);

        // Permintaan ulang dengan If-None-Match yang sama harus mengembalikan 304.
        $this->withToken($userToken)
            ->withHeaders(['If-None-Match' => $etag])
            ->getJson('/api/laporan?nim=' . $nim . '&include_foto=0')
            ->assertStatus(304);

        // Perubahan status oleh admin harus mengubah ETag dan mengembalikan 200 dengan status baru.
        $this->withToken($bpsToken)
            ->patchJson('/api/admin/laporan/' . $reportId . '/status', [
                'status_laporan' => 'Sedang Diverifikasi',
                'pesan_tanggapan' => 'Akan segera diperiksa teknisi.',
            ])
            ->assertOk();

        $updatedResponse = $this->withToken($userToken)
            ->withHeaders(['If-None-Match' => $etag])
            ->getJson('/api/laporan?nim=' . $nim . '&include_foto=0')
            ->assertOk()
            ->assertJsonPath('data.0.status_terkini', 'Sedang Diverifikasi');

        $this->assertNotSame($etag, $updatedResponse->headers->get('ETag'));
    }

    public function test_sessions_prune_expired_command_deletes_only_expired_sessions(): void
    {
        $nim = '235314706';
        $this->createStudentWithSession($nim, 'active-user-prune-token', 'prune.user@example.com');
        $admin = $this->createAdminWithSession('active-admin-prune-token', 'admin.prune.test', 'prune.admin@example.com');

        $expiredUserHash = hash('sha256', 'expired-user-prune-token');
        $expiredAdminHash = hash('sha256', 'expired-admin-prune-token');

        UserSession::create([
            'account_type' => 'mahasiswa',
            'account_id' => $nim,
            'token_hash' => $expiredUserHash,
            'expires_at' => now()->subMinute(),
        ]);

        AdminSession::create([
            'admin_id' => $admin->admin_id,
            'token_hash' => $expiredAdminHash,
            'expires_at' => now()->subMinute(),
        ]);

        $this->artisan('sessions:prune-expired')
            ->assertSuccessful();

        $this->assertDatabaseMissing('user_sessions', ['token_hash' => $expiredUserHash]);
        $this->assertDatabaseMissing('admin_sessions', ['token_hash' => $expiredAdminHash]);

        $this->assertDatabaseHas('user_sessions', ['token_hash' => hash('sha256', 'active-user-prune-token')]);
        $this->assertDatabaseHas('admin_sessions', ['token_hash' => hash('sha256', 'active-admin-prune-token')]);
    }
}
