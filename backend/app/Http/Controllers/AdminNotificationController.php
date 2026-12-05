<?php

namespace App\Http\Controllers;

use App\Models\AdminNotification;
use App\Services\AdminNotificationService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Support\Facades\DB;

class AdminNotificationController extends Controller
{
    private const DEFAULT_LIMIT = 40;
    private const MAX_LIMIT = 100;
    private const DEFAULT_DISPLAY_TIMEZONE = 'Asia/Jakarta';

    public function __construct(
        private readonly AdminNotificationService $notificationService
    ) {}

    /**
     * GET /api/admin/notifications
     * Daftar notifikasi admin saat ini beserta jumlah belum dibaca dan dukungan ETag (304) untuk pembaruan real-time ringan.
     */
    public function index(Request $request): HttpResponse|JsonResponse
    {
        $admin = $request->attributes->get('admin_session')?->admin;
        if (! $admin) {
            return response()->json([
                'status'  => 'error',
                'message' => 'Sesi admin tidak valid.',
            ], 401);
        }

        if (! $this->notificationService->hasTable()) {
            return response()->json([
                'status'       => 'success',
                'unread_count' => 0,
                'latest_id'    => 0,
                'server_time'  => now()->toIso8601String(),
                'data'         => [],
            ]);
        }

        $limit = min(
            self::MAX_LIMIT,
            max(1, (int) $request->input('limit', self::DEFAULT_LIMIT))
        );
        $unreadOnly = $request->boolean('unread_only', false);
        $sinceId = max(0, (int) $request->input('since_id', 0));

        $timezone = $this->resolveDisplayTimezone($request);
        $nowLocal = Carbon::now($timezone);
        $todayDateKey = $nowLocal->toDateString();
        $startOfTodayAppTz = $nowLocal
            ->copy()
            ->startOfDay()
            ->setTimezone((string) config('app.timezone', 'UTC'));
        $startOfTodayStr = $startOfTodayAppTz->toDateTimeString();

        $stats = DB::table('admin_notifications')
            ->where('admin_id', $admin->admin_id)
            ->selectRaw(
                'COUNT(*) AS total,
                 SUM(CASE WHEN is_read = false THEN 1 ELSE 0 END) AS unread_count,
                 SUM(CASE WHEN is_read = false OR created_at >= ? THEN 1 ELSE 0 END) AS visible_count,
                 MAX(id) AS max_id,
                 MAX(read_at) AS max_read_at,
                 MAX(updated_at) AS max_updated_at',
                [$startOfTodayStr]
            )
            ->first();

        $total = (int) ($stats->total ?? 0);
        $unreadCount = (int) ($stats->unread_count ?? 0);
        $visibleCount = (int) ($stats->visible_count ?? 0);
        $latestId = (int) ($stats->max_id ?? 0);

        $etag = '"' . sha1(implode('|', [
            (string) $admin->admin_id,
            (string) $total,
            (string) $unreadCount,
            (string) $visibleCount,
            (string) $latestId,
            (string) ($stats->max_read_at ?? ''),
            (string) ($stats->max_updated_at ?? ''),
            (string) $limit,
            $unreadOnly ? 'u1' : 'u0',
            (string) $sinceId,
            $timezone,
            $todayDateKey,
        ])) . '"';

        if ($this->ifNoneMatchMatches($request->header('If-None-Match'), $etag)) {
            return response('', 304)
                ->header('ETag', $etag)
                ->header('Cache-Control', 'private, no-cache');
        }

        // Aturan tampilan notifikasi:
        // 1. Semua notifikasi belum dibaca (is_read = false) selalu ditampilkan tanpa batasan tanggal.
        // 2. Notifikasi sudah dibaca (is_read = true) hanya ditampilkan jika masuk pada HARI INI (timezone lokal).
        $unreadQuery = AdminNotification::query()
            ->where('admin_id', $admin->admin_id)
            ->where('is_read', false)
            ->orderByDesc('id');

        if ($sinceId > 0) {
            $unreadQuery->where('id', '>', $sinceId);
        }

        $unreadItems = $unreadQuery->get();

        if ($unreadOnly) {
            $mergedItems = $unreadItems;
        } else {
            $readTodayQuery = AdminNotification::query()
                ->where('admin_id', $admin->admin_id)
                ->where('is_read', true)
                ->where('created_at', '>=', $startOfTodayAppTz)
                ->orderByDesc('id')
                ->limit($limit);

            if ($sinceId > 0) {
                $readTodayQuery->where('id', '>', $sinceId);
            }

            $readTodayItems = $readTodayQuery->get();

            $mergedItems = $unreadItems
                ->concat($readTodayItems)
                ->sortByDesc('id')
                ->values();
        }

        $items = $mergedItems->map(
            fn (AdminNotification $item) => $item->toApiArray()
        );

        return response()->json([
            'status'        => 'success',
            'unread_count'  => $unreadCount,
            'visible_count' => $items->count(),
            'latest_id'     => $latestId,
            'server_time'   => now()->toIso8601String(),
            'timezone'      => $timezone,
            'data'          => $items,
        ])
            ->header('ETag', $etag)
            ->header('Cache-Control', 'private, no-cache');
    }

    /**
     * PATCH /api/admin/notifications/{id}/read
     * Tandai satu notifikasi milik admin saat ini sebagai sudah dibaca.
     */
    public function markAsRead(Request $request, $id): JsonResponse
    {
        $admin = $request->attributes->get('admin_session')?->admin;
        if (! $admin) {
            return response()->json([
                'status'  => 'error',
                'message' => 'Sesi admin tidak valid.',
            ], 401);
        }

        if (! $this->notificationService->hasTable()) {
            return response()->json([
                'status'       => 'success',
                'unread_count' => 0,
            ]);
        }

        $notification = AdminNotification::query()
            ->where('admin_id', $admin->admin_id)
            ->where('id', (int) $id)
            ->first();

        if (! $notification) {
            return response()->json([
                'status'  => 'error',
                'message' => 'Notifikasi tidak ditemukan.',
            ], 404);
        }

        if (! $notification->is_read) {
            $notification->is_read = true;
            $notification->read_at = now();
            $notification->save();
        }

        $unreadCount = AdminNotification::query()
            ->where('admin_id', $admin->admin_id)
            ->where('is_read', false)
            ->count();

        return response()->json([
            'status'       => 'success',
            'message'      => 'Notifikasi ditandai sudah dibaca.',
            'unread_count' => $unreadCount,
            'data'         => $notification->toApiArray(),
        ]);
    }

    /**
     * PATCH /api/admin/notifications/read-all
     * Tandai seluruh notifikasi milik admin saat ini sebagai sudah dibaca.
     */
    public function markAllAsRead(Request $request): JsonResponse
    {
        $admin = $request->attributes->get('admin_session')?->admin;
        if (! $admin) {
            return response()->json([
                'status'  => 'error',
                'message' => 'Sesi admin tidak valid.',
            ], 401);
        }

        if (! $this->notificationService->hasTable()) {
            return response()->json([
                'status'        => 'success',
                'unread_count'  => 0,
                'updated_count' => 0,
            ]);
        }

        $now = now();
        $updatedCount = AdminNotification::query()
            ->where('admin_id', $admin->admin_id)
            ->where('is_read', false)
            ->update([
                'is_read'    => true,
                'read_at'    => $now,
                'updated_at' => $now,
            ]);

        return response()->json([
            'status'        => 'success',
            'message'       => 'Seluruh notifikasi ditandai sudah dibaca.',
            'unread_count'  => 0,
            'updated_count' => $updatedCount,
        ]);
    }

    private function resolveDisplayTimezone(Request $request): string
    {
        $requested = trim((string) $request->query('tz', ''));
        if ($requested !== '' && in_array($requested, timezone_identifiers_list(), true)) {
            return $requested;
        }

        $configured = trim((string) env('APP_DISPLAY_TIMEZONE', self::DEFAULT_DISPLAY_TIMEZONE));
        if ($configured !== '' && in_array($configured, timezone_identifiers_list(), true)) {
            return $configured;
        }

        return self::DEFAULT_DISPLAY_TIMEZONE;
    }

    private function ifNoneMatchMatches(?string $header, string $etag): bool
    {
        if (! $header) {
            return false;
        }

        $normalizedTarget = ltrim(trim($etag), 'W/');
        foreach (explode(',', $header) as $candidate) {
            $trimmed = trim($candidate);
            if ($trimmed === '*' || ltrim($trimmed, 'W/') === $normalizedTarget) {
                return true;
            }
        }

        return false;
    }
}

