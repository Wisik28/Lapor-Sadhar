<?php

namespace App\Http\Controllers;

use App\Http\Middleware\AuthenticateAdminSession;
use App\Models\Admin;
use App\Models\AdminSession;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class AdminAuthController extends Controller
{
    private const SESSION_TTL_HOURS = 8;

    public function login(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'username' => 'required|string|max:255',
            'password' => 'required|string',
            'jabatan' => ['required', 'string', 'in:'.implode(',', array_keys(Admin::POSITIONS))],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'status' => 'error',
                'message' => $validator->errors()->first(),
                'errors' => $validator->errors(),
            ], 422);
        }

        $username = trim($request->username);

        $admin = Admin::where('jabatan', $request->jabatan)
            ->where(function ($query) use ($username) {
                $query->where('username', $username)
                    ->orWhereRaw('LOWER(username) = ?', [strtolower($username)])
                    ->orWhereRaw('LOWER(email) = ?', [strtolower($username)]);
            })
            ->first();

        if (
            ! $admin
            || ! isset(Admin::POSITIONS[$admin->jabatan])
            || Admin::POSITIONS[$admin->jabatan]['role'] !== $admin->role
            || ! Hash::check($request->password, $admin->password)
        ) {
            return response()->json([
                'status' => 'error',
                'message' => 'Username atau kata sandi admin tidak valid.',
            ], 401);
        }

        $plainToken = Str::random(80);
        $expiresAt = now()->addHours(self::SESSION_TTL_HOURS);
        AdminSession::create([
            'admin_id' => $admin->admin_id,
            'token_hash' => hash('sha256', $plainToken),
            'expires_at' => $expiresAt,
        ]);

        return response()->json([
            'status' => 'success',
            'message' => 'Login admin berhasil.',
            'token' => $plainToken,
            'expires_at' => $expiresAt->toIso8601String(),
            'user' => $this->adminData($admin),
            'redirect_to' => $admin->isReadOnlyAdmin() ? '/admin/prioritas' : '/admin/dashboard',
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        $session = $request->attributes->get('admin_session');

        return response()->json([
            'status' => 'success',
            'expires_at' => $session->expires_at?->toIso8601String(),
            'user' => $this->adminData($session->admin),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $session = $request->attributes->get('admin_session');
        $tokenHash = $session?->token_hash;
        $session->delete();
        AuthenticateAdminSession::forgetTokenHash($tokenHash);

        return response()->json([
            'status' => 'success',
            'message' => 'Berhasil keluar dari akun admin.',
        ]);
    }

    public function changePassword(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'current_password' => 'required|string',
            'password' => 'required|string|min:12|confirmed',
        ], [
            'password.min' => 'Kata sandi baru minimal 12 karakter.',
            'password.confirmed' => 'Konfirmasi kata sandi tidak cocok.',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'status' => 'error',
                'message' => $validator->errors()->first(),
                'errors' => $validator->errors(),
            ], 422);
        }

        $session = $request->attributes->get('admin_session');
        $admin = $session->admin;

        if (! Hash::check($request->current_password, $admin->password)) {
            return response()->json([
                'status' => 'error',
                'message' => 'Kata sandi saat ini tidak sesuai.',
            ], 422);
        }

        $tokenHashesToInvalidate = AdminSession::where('admin_id', $admin->admin_id)
            ->pluck('token_hash')
            ->all();

        $admin->update(['password' => Hash::make($request->password)]);
        AdminSession::where('admin_id', $admin->admin_id)
            ->where('id', '!=', $session->id)
            ->delete();

        AuthenticateAdminSession::forgetTokenHashes($tokenHashesToInvalidate);
        AuthenticateAdminSession::forgetTokenHash($session->token_hash);

        return response()->json([
            'status' => 'success',
            'message' => 'Kata sandi berhasil diubah.',
        ]);
    }

    private function adminData(Admin $admin): array
    {
        return [
            'admin_id' => $admin->admin_id,
            'username' => $admin->username,
            'nama' => $admin->nama_admin,
            'role' => 'Admin',
            'role_detail' => $admin->role,
            'campus' => $admin->resolvedCampus(),
            'jabatan' => $admin->jabatan,
            'jabatan_label' => Admin::POSITIONS[$admin->jabatan]['label'] ?? null,
            'email' => $admin->email,
        ];
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'nama' => 'required|string|max:255',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'status' => 'error',
                'message' => $validator->errors()->first(),
                'errors' => $validator->errors(),
            ], 422);
        }

        $session = $request->attributes->get('admin_session');
        $admin = $session->admin;
        $admin->update(['nama_admin' => trim($request->nama)]);

        AuthenticateAdminSession::forgetForAdmin((int) $admin->admin_id);
        AuthenticateAdminSession::forgetTokenHash($session->token_hash);

        return response()->json([
            'status' => 'success',
            'message' => 'Profil admin berhasil diperbarui.',
            'user' => $this->adminData($admin->fresh()),
        ]);
    }
}
