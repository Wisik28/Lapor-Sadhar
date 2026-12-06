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

        // ETag harus berubah setelah status baca diperbarui dan notifikasi yang sudah dibaca langsung tidak ditampilkan
        $afterSingleRead = $this->withToken($blu3Token)
            ->withHeader('If-None-Match', (string) $etag)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 1)
            ->assertJsonPath('visible_count', 1)
            ->assertJsonCount(1, 'data');

        $this->assertNotContains(
            $bluNotificationId,
            array_column($afterSingleRead->json('data'), 'id')
        );
        $this->assertNotSame($etag, $afterSingleRead->headers->get('ETag'));

        // Tandai semua sebagai sudah dibaca -> daftar notifikasi langsung kosong
        $this->withToken($blu3Token)
            ->patchJson('/api/admin/notifications/read-all')
            ->assertOk()
            ->assertJsonPath('unread_count', 0)
            ->assertJsonPath('updated_count', 1);

        $this->withToken($blu3Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 0)
            ->assertJsonPath('visible_count', 0)
            ->assertJsonCount(0, 'data');

        // WR II tetap memiliki 2 notifikasi belum dibaca (terisolasi per admin)
        $this->withToken($wr2Token)
            ->getJson('/api/admin/notifications')
            ->assertOk()
            ->assertJsonPath('unread_count', 2)
            ->assertJsonCount(2, 'data');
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

    public function test_notification_visibility_shows_only_unread_and_hides_all_read_notifications(): void
    {
        $this->app->make(AdminSeeder::class)->run();
        [$nim, $userToken] = $this->createUserWithToken('235314704', 'Fajar Nugroho');
        [$bps1, $bps1Token] = $this->createAdminWithToken('kepala_bagian_bps_1');
        [, $kepalaBpsToken] = $this->createAdminWithToken('kepala_bps');
        [, $wr2Token] = $this->createAdminWithToken('wakil_rektor_ii');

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

            // Kepala Biro BPS & WR II juga tidak boleh lagi melihat notifikasi setelah ditandai dibaca
            foreach ([$kepalaBpsToken, $wr2Token] as $roleToken) {
                $this->withToken($roleToken)
                    ->getJson('/api/admin/notifications')
                    ->assertOk()
                    ->assertJsonPath('unread_count', 1)
                    ->assertJsonCount(1, 'data');

                $this->withToken($roleToken)
                    ->patchJson('/api/admin/notifications/read-all')
                    ->assertOk()
                    ->assertJsonPath('unread_count', 0);

                $this->withToken($roleToken)
                    ->getJson('/api/admin/notifications')
                    ->assertOk()
                    ->assertJsonPath('unread_count', 0)
                    ->assertJsonPath('visible_count', 0)
                    ->assertJsonCount(0, 'data');
            }

            // Susun skenario campuran unread & read (lama dan hari ini) pada admin BPS 1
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

            // 2. Sudah dibaca kemarin -> HARUS tersembunyi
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

            // 3. Sudah dibaca hari ini -> HARUS tersembunyi juga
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

            // 4. Belum dibaca hari ini -> HARUS tampil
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

            // Verifikasi daftar awal: hanya 2 item belum dibaca (oldUnread + todayUnread) yang tampil
            $initialRes = $this->withToken($bps1Token)
                ->getJson('/api/admin/notifications')
                ->assertOk()
                ->assertJsonPath('unread_count', 2)
                ->assertJsonPath('visible_count', 2)
                ->assertJsonCount(2, 'data');

            $returnedIds = array_column($initialRes->json('data'), 'id');
            $this->assertEqualsCanonicalizing(
                [$oldUnread->id, $todayUnread->id],
                $returnedIds
            );
            $this->assertNotContains($yesterdayRead->id, $returnedIds);
            $this->assertNotContains($todayRead->id, $returnedIds);

            // Tandai dibaca notifikasi lama (oldUnread) -> langsung hilang, tersisa todayUnread saja
            $this->withToken($bps1Token)
                ->patchJson("/api/admin/notifications/{$oldUnread->id}/read")
                ->assertOk()
                ->assertJsonPath('unread_count', 1);

            $afterOldRead = $this->withToken($bps1Token)
                ->getJson('/api/admin/notifications')
                ->assertOk()
                ->assertJsonPath('unread_count', 1)
                ->assertJsonPath('visible_count', 1)
                ->assertJsonCount(1, 'data');

            $this->assertSame(
                [$todayUnread->id],
                array_column($afterOldRead->json('data'), 'id')
            );
            $etagBeforeReadAll = (string) $afterOldRead->headers->get('ETag');

            // Tandai semua dibaca -> seluruh notifikasi langsung tersembunyi (0 tampil, unread_count = 0)
            $this->withToken($bps1Token)
                ->patchJson('/api/admin/notifications/read-all')
                ->assertOk()
                ->assertJsonPath('unread_count', 0);

            $afterAllRead = $this->withToken($bps1Token)
                ->withHeader('If-None-Match', $etagBeforeReadAll)
                ->getJson('/api/admin/notifications')
                ->assertOk()
                ->assertJsonPath('unread_count', 0)
                ->assertJsonPath('visible_count', 0)
                ->assertJsonCount(0, 'data');

            $this->assertNotSame($etagBeforeReadAll, $afterAllRead->headers->get('ETag'));
        } finally {
            Carbon::setTestNow();
        }
    }
}

