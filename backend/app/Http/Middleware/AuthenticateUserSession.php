<?php

namespace App\Http\Middleware;

use App\Models\UserMahasiswa;
use App\Models\UserPegawai;
use App\Models\UserSession;
use Closure;
use Illuminate\Contracts\Cache\Repository as CacheRepository;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

class AuthenticateUserSession
{
    private const CACHE_TTL_SECONDS = 60;
    private const CACHE_KEY_PREFIX = 'auth:user_session:';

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

    public static function forgetForAccount(string $accountType, string $accountId): void
    {
        $hashes = UserSession::query()
            ->where('account_type', $accountType)
            ->where('account_id', $accountId)
            ->pluck('token_hash');

        self::forgetTokenHashes($hashes);
    }

    public function handle(Request $request, Closure $next): Response
    {
        $plainToken = $request->bearerToken();

        if (! $plainToken) {
            return response()->json(['message' => 'Sesi pengguna diperlukan.'], 401);
        }

        $tokenHash = hash('sha256', $plainToken);
        $cacheKey = self::cacheKey($tokenHash);
        $cache = self::cacheStore();

        $session = null;
        $user = null;

        $cached = $cache->get($cacheKey);
        if (
            is_array($cached)
            && isset($cached['account_type'], $cached['session'], $cached['user'])
            && is_array($cached['session'])
            && is_array($cached['user'])
        ) {
            $hydratedSession = (new UserSession())->newFromBuilder($cached['session']);
            if ($hydratedSession->expires_at && $hydratedSession->expires_at->isFuture()) {
                $session = $hydratedSession;
                $userModel = $cached['account_type'] === 'karyawan'
                    ? new UserPegawai()
                    : new UserMahasiswa();
                $user = $userModel->newFromBuilder($cached['user']);
            } else {
                $cache->forget($cacheKey);
            }
        }

        if (! $session || ! $user) {
            $session = UserSession::query()
                ->where('token_hash', $tokenHash)
                ->where('expires_at', '>', now())
                ->first();

            $user = match ($session?->account_type) {
                'mahasiswa' => UserMahasiswa::find($session->account_id),
                'karyawan' => UserPegawai::find($session->account_id),
                default => null,
            };

            if (! $session || ! $user) {
                return response()->json(['message' => 'Sesi pengguna tidak valid atau sudah berakhir.'], 401);
            }

            $ttlSeconds = min(
                self::CACHE_TTL_SECONDS,
                max(1, (int) now()->diffInSeconds($session->expires_at, false))
            );

            $cache->put($cacheKey, [
                'account_type' => $session->account_type,
                'session' => $session->getAttributes(),
                'user' => $user->getAttributes(),
            ], $ttlSeconds);
        }

        $request->attributes->set('user_session', $session);
        $request->attributes->set('authenticated_user', $user);

        return $next($request);
    }
}
