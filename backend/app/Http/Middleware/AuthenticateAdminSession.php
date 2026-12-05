<?php

namespace App\Http\Middleware;

use App\Models\Admin;
use App\Models\AdminSession;
use Closure;
use Illuminate\Contracts\Cache\Repository as CacheRepository;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

class AuthenticateAdminSession
{
    private const CACHE_TTL_SECONDS = 60;
    private const CACHE_KEY_PREFIX = 'auth:admin_session:';

    public static function cacheKey(string $tokenHash): string
    {
        return self::CACHE_KEY_PREFIX . $tokenHash;
    }

    private static function cacheStore(): CacheRepository
    {
        $defaultStore = (string) config('cache.default', 'file');

        return $defaultStore === 'database'
            ? Cache::store('file')
            : Cache::store($defaultStore);
    }

    public static function forgetTokenHash(?string $tokenHash): void
    {
        if (! is_string($tokenHash) || $tokenHash === '') {
            return;
        }

        self::cacheStore()->forget(self::cacheKey($tokenHash));
    }

    /**
     * @param  iterable<int, string>  $tokenHashes
     */
    public static function forgetTokenHashes(iterable $tokenHashes): void
    {
        $store = self::cacheStore();

        foreach ($tokenHashes as $hash) {
            if (is_string($hash) && $hash !== '') {
                $store->forget(self::cacheKey($hash));
            }
        }
    }

    public static function forgetForAdmin(int $adminId): void
    {
        $hashes = AdminSession::query()
            ->where('admin_id', $adminId)
            ->pluck('token_hash');

        self::forgetTokenHashes($hashes);
    }

    public function handle(Request $request, Closure $next): Response
    {
        $plainToken = $request->bearerToken();

        if (! $plainToken) {
            return response()->json(['message' => 'Sesi admin diperlukan.'], 401);
        }

        $tokenHash = hash('sha256', $plainToken);
        $cacheKey = self::cacheKey($tokenHash);
        $cache = self::cacheStore();

        $session = null;
        $admin = null;
        $fromCache = false;

        $cached = $cache->get($cacheKey);
        if (
            is_array($cached)
            && isset($cached['session'], $cached['admin'])
            && is_array($cached['session'])
            && is_array($cached['admin'])
        ) {
            $hydratedSession = (new AdminSession())->newFromBuilder($cached['session']);
            if ($hydratedSession->expires_at && $hydratedSession->expires_at->isFuture()) {
                $hydratedAdmin = (new Admin())->newFromBuilder($cached['admin']);
                $hydratedSession->setRelation('admin', $hydratedAdmin);
                $session = $hydratedSession;
                $admin = $hydratedAdmin;
                $fromCache = true;
            } else {
                $cache->forget($cacheKey);
            }
        }

        if (! $session || ! $admin) {
            $session = AdminSession::with('admin')
                ->where('token_hash', $tokenHash)
                ->where('expires_at', '>', now())
                ->first();

            $admin = $session?->admin;
        }

        if (
            ! $session
            || ! $admin
            || ! in_array($admin->role, ['BLU', 'BPS', 'BOTH'], true)
            || ! array_key_exists($admin->jabatan, Admin::POSITIONS)
            || Admin::POSITIONS[$admin->jabatan]['role'] !== $admin->role
        ) {
            if ($fromCache) {
                $cache->forget($cacheKey);
            }

            return response()->json(['message' => 'Sesi admin tidak valid atau sudah berakhir.'], 401);
        }

        if (! $fromCache) {
            $ttlSeconds = min(
                self::CACHE_TTL_SECONDS,
                max(1, (int) now()->diffInSeconds($session->expires_at, false))
            );

            $cache->put($cacheKey, [
                'session' => $session->getAttributes(),
                'admin' => $admin->getAttributes(),
            ], $ttlSeconds);
        }

        $request->attributes->set('admin_session', $session);

        return $next($request);
    }
}
