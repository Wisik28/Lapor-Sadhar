<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Models\AdminNotification;
use App\Models\AdminSession;
use App\Models\Laporan;
use App\Models\Pelapor;
use App\Models\UserMahasiswa;
use App\Models\UserSession;
use Carbon\Carbon;
use Database\Seeders\AdminSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AdminNotificationTest extends TestCase
{
    use RefreshDatabase;

    private function createUserWithToken(string $nim = '235314701', string $nama = 'Budi Santoso'): array
    {
        Pelapor::firstOrCreate(
            ['nomor_identitas' => $nim],
            ['tipe_user' => 'mahasiswa']
        );

        UserMahasiswa::firstOrCreate(
            ['nim' => $nim],
            [
                'nama'         => $nama,
                'email'        => "notif{$nim}@usd.ac.id",
                'password'     => Hash::make('password123'),
                'no_handphone' => '081234567890',
            ]
        );

        $plainToken = 'user-notif-token-' . $nim;
        UserSession::create([
            'account_type' => 'mahasiswa',
            'account_id'   => $nim,
            'token_hash'   => hash('sha256', $plainToken),
            'expires_at'   => now()->addHours(12),
        ]);

        return [$nim, $plainToken];
    }

    private function createAdminWithToken(string $jabatan): array
    {
        $admin = Admin::where('jabatan', $jabatan)->firstOrFail();
        $plainToken = 'admin-notif-token-' . $jabatan;

        AdminSession::create([
            'admin_id'   => $admin->admin_id,
            'token_hash' => hash('sha256', $plainToken),
            'expires_at' => now()->addHours(8),
        ]);

        return [$admin, $plainToken];
    }

    public function test_new_and_revised_laporan_generate_scoped_admin_notifications(): void
    {
        $this->app->make(AdminSeeder::class)->run();
        [$nim, $userToken] = $this->createUserWithToken('235314701', 'Clara Wijaya');
        [$bps1, $bps1Token] = $this->createAdminWithToken('kepala_bagian_bps_1');
        [, $bps2Token] = $this->createAdminWithToken('kepala_bagian_bps_2');
        [, $blu1Token] = $this->createAdminWithToken('kepala_bagian_blu_1');
        [, $kepalaBpsToken] = $this->createAdminWithToken('kepala_bps');
        [, $wr2Token] = $this->createAdminWithToken('wakil_rektor_ii');

        // 1. Pelapor kirim laporan baru (Fasilitas, Kampus 1)
        $created = $this->withToken($userToken)
            ->postJson('/api/laporan', [
                'nim'              => $nim,
                'kategori_laporan' => 'Fasilitas',
                'deskripsi'        => 'Proyektor kelas mati total sebelum kuliah',
                'tanggal_kejadian' => now()->toDateString(),
                'lokasi_kampus'    => 'Kampus 1',
                'lokasi'           => 'Kampus I, Ruang K.201',
            ])
            ->assertCreated();

        $laporanId = (int) $created->json('data.id_laporan');

        // Admin BPS Kampus 1, Kepala Biro BPS, dan WR II harus menerima notifikasi Laporan Baru
        foreach ([$bps1Token, $kepalaBpsToken, $wr2Token] as $token) {
            $res = $this->withToken($token)
                ->getJson('/api/admin/notifications')
                ->assertOk()
                ->assertJsonPath('unread_count', 1);

            $items = $res->json('data');
            $this->assertCount(1, $items);
            $this->assertSame($laporanId, $items[0]['id_laporan']);
            $this->assertSame('laporan_baru', $items[0]['jenis_aktivitas']);
            $this->assertSame('Laporan Baru', $items[0]['label_aktivitas']);
            $this->assertSame('Clara Wijaya', $items[0]['nama_pelapor']);
            $this->assertFalse($items[0]['is_read']);
        }

        // Admin di luar cakupan (BPS Kampus 2 & BLU Kampus 1) tidak boleh menerima notifikasi
        $this->withToken($bps2Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 0)
            ->assertJsonCount(0, 'data');

        $this->withToken($blu1Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 0)
            ->assertJsonCount(0, 'data');

        // 2. Pelapor merevisi pengajuan laporan tersebut
        $this->withToken($userToken)
            ->putJson("/api/laporan/{$laporanId}", [
                'deskripsi' => 'Proyektor kelas mati total dan kabel HDMI putus',
                'lokasi'    => 'Kampus I, Ruang K.202',
            ])
            ->assertOk();

        $afterRevise = $this->withToken($bps1Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 2);

        $bpsItems = $afterRevise->json('data');
        $this->assertCount(2, $bpsItems);
        $this->assertSame('revisi_laporan', $bpsItems[0]['jenis_aktivitas']);
        $this->assertSame('Revisi Pengajuan', $bpsItems[0]['label_aktivitas']);
        $this->assertStringContainsString('lokasi', strtolower($bpsItems[0]['pesan']));
        $this->assertStringContainsString('deskripsi', strtolower($bpsItems[0]['pesan']));
        $this->assertSame('laporan_baru', $bpsItems[1]['jenis_aktivitas']);

        // Pastikan baris notifikasi milik admin BPS 1 benar-benar tersimpan
        $this->assertSame(
            2,
            AdminNotification::where('admin_id', $bps1->admin_id)->count()
        );
    }

    public function test_admin_can_mark_single_and_all_notifications_as_read_with_isolation_and_etag(): void
    {
        $this->app->make(AdminSeeder::class)->run();
        [$nim, $userToken] = $this->createUserWithToken('235314702', 'Dimas Pratama');
        [, $blu3Token] = $this->createAdminWithToken('kepala_bagian_blu_3');
        [, $wr2Token] = $this->createAdminWithToken('wakil_rektor_ii');

        $first = $this->withToken($userToken)
            ->postJson('/api/laporan', [
                'nim'              => $nim,
                'kategori_laporan' => 'Kebersihan',
                'deskripsi'        => 'Tempat sampah di koridor penuh',
                'tanggal_kejadian' => now()->toDateString(),
                'lokasi_kampus'    => 'Kampus 3',
                'lokasi'           => 'Kampus III, Koridor Gedung Drost',
            ])
            ->assertCreated();

        $laporanId = (int) $first->json('data.id_laporan');

        $this->withToken($userToken)
            ->putJson("/api/laporan/{$laporanId}", [
                'deskripsi' => 'Tempat sampah di koridor penuh dan berbau tidak sedap',
            ])
            ->assertOk();

        // Uji ETag 304 Not Modified untuk polling real-time ringan
        $listRes = $this->withToken($blu3Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 2);

        $etag = $listRes->headers->get('ETag');
        $this->assertNotEmpty($etag);

        $this->withToken($blu3Token)
            ->withHeader('If-None-Match', (string) $etag)
            ->getJson('/api/admin/notifications')
            ->assertStatus(304);

        $bluNotificationId = (int) $listRes->json('data.0.id');

        // WR II tidak boleh menandai notifikasi milik BLU 3 sebagai dibaca (404)
        $this->withToken($wr2Token)
            ->patchJson("/api/admin/notifications/{$bluNotificationId}/read")
            ->assertNotFound();

        // BLU 3 menandai 1 notifikasi sebagai sudah dibaca
        $this->withToken($blu3Token)
            ->patchJson("/api/admin/notifications/{$bluNotificationId}/read")
            ->assertOk()
            ->assertJsonPath('unread_count', 1)
            ->assertJsonPath('data.is_read', true);

        // ETag harus berubah setelah status baca diperbarui
        $afterSingleRead = $this->withToken($blu3Token)
            ->withHeader('If-None-Match', (string) $etag)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 1);

        $this->assertNotSame($etag, $afterSingleRead->headers->get('ETag'));

        // Tandai semua sebagai sudah dibaca
        $this->withToken($blu3Token)
            ->patchJson('/api/admin/notifications/read-all')
            ->assertOk()
            ->assertJsonPath('unread_count', 0)
            ->assertJsonPath('updated_count', 1);

        // WR II tetap memiliki 2 notifikasi belum dibaca (terisolasi per admin)
        $this->withToken($wr2Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 2);
    }

    public function test_deleting_laporan_cascades_related_admin_notifications(): void
    {
        $this->app->make(AdminSeeder::class)->run();
        [$nim, $userToken] = $this->createUserWithToken('235314703', 'Eka Putri');
        [, $bps1Token] = $this->createAdminWithToken('kepala_bagian_bps_1');

        $created = $this->withToken($userToken)
            ->postJson('/api/laporan', [
                'nim'              => $nim,
                'kategori_laporan' => 'Fasilitas',
                'deskripsi'        => 'Kursi kelas patah',
                'tanggal_kejadian' => now()->toDateString(),
                'lokasi_kampus'    => 'Kampus 1',
                'lokasi'           => 'Kampus I, Ruang K.101',
            ])
            ->assertCreated();

        $laporanId = (int) $created->json('data.id_laporan');
        $this->assertGreaterThan(0, AdminNotification::where('id_laporan', $laporanId)->count());

        // Pelapor menghapus laporannya saat status masih Terkirim -> notifikasi terkait ikut terhapus
        $this->withToken($userToken)
            ->deleteJson("/api/laporan/{$laporanId}")
            ->assertOk();

        $this->assertSame(0, AdminNotification::where('id_laporan', $laporanId)->count());
        $this->withToken($bps1Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 0)
            ->assertJsonCount(0, 'data');
    }

    public function test_notification_visibility_keeps_all_unread_and_hides_read_before_today_in_local_timezone(): void
    {
        $this->app->make(AdminSeeder::class)->run();
        [$nim, $userToken] = $this->createUserWithToken('235314704', 'Fajar Nugroho');
        [$bps1, $bps1Token] = $this->createAdminWithToken('kepala_bagian_bps_1');

        // Simulasikan waktu lokal 2026-12-06 01:00 WIB (= 2026-12-05 18:00 UTC)
        // Awal hari lokal WIB adalah 2026-12-06 00:00 WIB (= 2026-12-05 17:00 UTC)
        Carbon::setTestNow(Carbon::parse('2026-12-05 18:00:00', 'UTC'));

        try {
            $created = $this->withToken($userToken)
                ->postJson('/api/laporan', [
                    'nim'              => $nim,
                    'kategori_laporan' => 'Fasilitas',
                    'deskripsi'        => 'Lampu ruang kuliah padam',
                    'tanggal_kejadian' => '2026-12-05',
                    'lokasi_kampus'    => 'Kampus 1',
                    'lokasi'           => 'Kampus I, Ruang K.301',
                ])
                ->assertCreated();

            $laporanId = (int) $created->json('data.id_laporan');

            // Hapus notifikasi auto-create untuk admin BPS 1 agar kita bisa menyusun skenario tanggal secara presisi
            AdminNotification::where('admin_id', $bps1->admin_id)->delete();

            // 1. Belum dibaca dari 2 hari lalu -> HARUS tetap tampil
            $oldUnread = AdminNotification::create([
                'admin_id'         => $bps1->admin_id,
                'id_laporan'       => $laporanId,
                'jenis_aktivitas'  => AdminNotification::TYPE_NEW_REPORT,
                'judul'            => 'Old Unread',
                'pesan'            => 'Notifikasi lama belum dibaca',
                'nama_pelapor'     => 'Fajar Nugroho',
                'nim_pelapor'      => $nim,
                'kategori_laporan' => 'Fasilitas',
                'lokasi_kampus'    => 'Kampus 1',
                'lokasi'           => 'Kampus I, Ruang K.301',
                'is_read'          => false,
                'read_at'          => null,
            ]);
            AdminNotification::where('id', $oldUnread->id)->update([
                'created_at' => Carbon::parse('2026-12-03 10:00:00', 'UTC'),
                'updated_at' => Carbon::parse('2026-12-03 10:00:00', 'UTC'),
            ]);

            // 2. Sudah dibaca kemarin malam WIB (2026-12-05 23:30 WIB = 2026-12-05 16:30 UTC) -> HARUS tersembunyi
            $yesterdayRead = AdminNotification::create([
                'admin_id'         => $bps1->admin_id,
                'id_laporan'       => $laporanId,
                'jenis_aktivitas'  => AdminNotification::TYPE_NEW_REPORT,
                'judul'            => 'Yesterday Read',
                'pesan'            => 'Notifikasi kemarin sudah dibaca',
                'nama_pelapor'     => 'Fajar Nugroho',
                'nim_pelapor'      => $nim,
                'kategori_laporan' => 'Fasilitas',
                'lokasi_kampus'    => 'Kampus 1',
                'lokasi'           => 'Kampus I, Ruang K.301',
                'is_read'          => true,
                'read_at'          => Carbon::parse('2026-12-05 16:40:00', 'UTC'),
            ]);
            AdminNotification::where('id', $yesterdayRead->id)->update([
                'created_at' => Carbon::parse('2026-12-05 16:30:00', 'UTC'),
                'updated_at' => Carbon::parse('2026-12-05 16:40:00', 'UTC'),
            ]);

            // 3. Sudah dibaca hari ini WIB (2026-12-06 00:30 WIB = 2026-12-05 17:30 UTC) -> HARUS tetap tampil
            $todayRead = AdminNotification::create([
                'admin_id'         => $bps1->admin_id,
                'id_laporan'       => $laporanId,
                'jenis_aktivitas'  => AdminNotification::TYPE_NEW_REPORT,
                'judul'            => 'Today Read',
                'pesan'            => 'Notifikasi hari ini sudah dibaca',
                'nama_pelapor'     => 'Fajar Nugroho',
                'nim_pelapor'      => $nim,
                'kategori_laporan' => 'Fasilitas',
                'lokasi_kampus'    => 'Kampus 1',
                'lokasi'           => 'Kampus I, Ruang K.301',
                'is_read'          => true,
                'read_at'          => Carbon::parse('2026-12-05 17:35:00', 'UTC'),
            ]);
            AdminNotification::where('id', $todayRead->id)->update([
                'created_at' => Carbon::parse('2026-12-05 17:30:00', 'UTC'),
                'updated_at' => Carbon::parse('2026-12-05 17:35:00', 'UTC'),
            ]);

            // 4. Belum dibaca hari ini WIB -> HARUS tampil
            $todayUnread = AdminNotification::create([
                'admin_id'         => $bps1->admin_id,
                'id_laporan'       => $laporanId,
                'jenis_aktivitas'  => AdminNotification::TYPE_REVISED_REPORT,
                'judul'            => 'Today Unread',
                'pesan'            => 'Notifikasi hari ini belum dibaca',
                'nama_pelapor'     => 'Fajar Nugroho',
                'nim_pelapor'      => $nim,
                'kategori_laporan' => 'Fasilitas',
                'lokasi_kampus'    => 'Kampus 1',
                'lokasi'           => 'Kampus I, Ruang K.301',
                'is_read'          => false,
                'read_at'          => null,
            ]);
            AdminNotification::where('id', $todayUnread->id)->update([
                'created_at' => Carbon::parse('2026-12-05 17:45:00', 'UTC'),
                'updated_at' => Carbon::parse('2026-12-05 17:45:00', 'UTC'),
            ]);

            // Verifikasi daftar awal: 3 item tampil (oldUnread + todayRead + todayUnread), unread_count = 2
            $initialRes = $this->withToken($bps1Token)
                ->getJson('/api/admin/notifications?tz=Asia/Jakarta')
                ->assertOk()
                ->assertJsonPath('unread_count', 2)
                ->assertJsonPath('visible_count', 3);

            $returnedIds = array_column($initialRes->json('data'), 'id');
            $this->assertEqualsCanonicalizing(
                [$oldUnread->id, $todayRead->id, $todayUnread->id],
                $returnedIds
            );
            $this->assertNotContains($yesterdayRead->id, $returnedIds);

            // Tandai dibaca notifikasi lama (oldUnread) -> langsung hilang dari daftar
            $this->withToken($bps1Token)
                ->patchJson("/api/admin/notifications/{$oldUnread->id}/read")
                ->assertOk()
                ->assertJsonPath('unread_count', 1);

            $afterOldRead = $this->withToken($bps1Token)
                ->getJson('/api/admin/notifications?tz=Asia/Jakarta')
                ->assertOk()
                ->assertJsonPath('unread_count', 1)
                ->assertJsonPath('visible_count', 2);

            $this->assertEqualsCanonicalizing(
                [$todayRead->id, $todayUnread->id],
                array_column($afterOldRead->json('data'), 'id')
            );

            // Tandai semua dibaca -> notifikasi hari ini tetap tampil (2), unread_count = 0
            $this->withToken($bps1Token)
                ->patchJson('/api/admin/notifications/read-all')
                ->assertOk()
                ->assertJsonPath('unread_count', 0);

            $afterAllRead = $this->withToken($bps1Token)
                ->getJson('/api/admin/notifications?tz=Asia/Jakarta')
                ->assertOk()
                ->assertJsonPath('unread_count', 0)
                ->assertJsonPath('visible_count', 2);

            $etagToday = (string) $afterAllRead->headers->get('ETag');
            $this->assertEqualsCanonicalizing(
                [$todayRead->id, $todayUnread->id],
                array_column($afterAllRead->json('data'), 'id')
            );

            // Saat berganti hari berikutnya (2026-12-07 00:05 WIB = 2026-12-06 17:05 UTC),
            // ETag otomatis berubah dan seluruh notifikasi sudah dibaca hari sebelumnya disembunyikan
            Carbon::setTestNow(Carbon::parse('2026-12-06 17:05:00', 'UTC'));
            AdminSession::where('admin_id', $bps1->admin_id)->update([
                'expires_at' => now()->addHours(8),
            ]);

            $nextDayRes = $this->withToken($bps1Token)
                ->withHeader('If-None-Match', $etagToday)
                ->getJson('/api/admin/notifications?tz=Asia/Jakarta')
                ->assertOk()
                ->assertJsonPath('unread_count', 0)
                ->assertJsonPath('visible_count', 0)
                ->assertJsonCount(0, 'data');

            $this->assertNotSame($etagToday, $nextDayRes->headers->get('ETag'));
        } finally {
            Carbon::setTestNow();
        }
    }
}

