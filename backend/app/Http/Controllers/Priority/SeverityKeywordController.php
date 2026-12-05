<?php

namespace App\Http\Controllers\Priority;

use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Models\SeverityKeyword;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class SeverityKeywordController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        if ($denied = $this->denyIfReadOnly($request)) {
            return $denied;
        }

        $query = SeverityKeyword::query();

        $type = trim((string) $request->query('type', ''));
        if ($type !== '' && in_array($type, SeverityKeyword::TYPES, true)) {
            $query->where('type', $type);
        }

        $category = strtolower(trim((string) $request->query('category', '')));
        if ($category !== '' && in_array($category, SeverityKeyword::CATEGORIES, true)) {
            $query->whereRaw('LOWER(category) = ?', [$category]);
        }

        $severity = trim((string) $request->query('severity', ''));
        if ($severity !== '' && in_array($severity, SeverityKeyword::SEVERITIES, true)) {
            $query->where('severity', $severity);
        }

        $groupKey = trim((string) $request->query('group_key', ''));
        if ($groupKey !== '' && in_array($groupKey, SeverityKeyword::SAFETY_FLAG_GROUPS, true)) {
            $query->where('group_key', $groupKey);
        }

        $activeParam = $request->query('is_active');
        if ($activeParam !== null && $activeParam !== '') {
            $isActive = filter_var($activeParam, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            if ($isActive !== null) {
                $query->where('is_active', $isActive);
            }
        }

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            $escaped = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_strtolower($search, 'UTF-8'));
            $like = "%{$escaped}%";
            $query->where(function ($sub) use ($like) {
                $sub->whereRaw('LOWER(term) LIKE ?', [$like])
                    ->orWhereRaw("LOWER(COALESCE(group_key, '')) LIKE ?", [$like])
                    ->orWhereRaw("LOWER(COALESCE(category, '')) LIKE ?", [$like]);
            });
        }

        $items = $query->orderByDesc('id')->get();

        return response()->json([
            'status' => 'success',
            'data' => $items,
            'counts' => $this->buildCounts(),
            'meta' => [
                'types' => SeverityKeyword::TYPES,
                'categories' => SeverityKeyword::CATEGORIES,
                'severities' => SeverityKeyword::SEVERITIES,
                'safety_flag_groups' => SeverityKeyword::SAFETY_FLAG_GROUPS,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if ($denied = $this->denyIfReadOnly($request)) {
            return $denied;
        }

        $validated = $this->validatePayload($request);
        if ($validated instanceof JsonResponse) {
            return $validated;
        }

        $keyword = SeverityKeyword::create($validated);

        return response()->json([
            'status' => 'success',
            'message' => 'Aturan kata kunci berhasil ditambahkan.',
            'data' => $keyword,
            'counts' => $this->buildCounts(),
        ], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->denyIfReadOnly($request)) {
            return $denied;
        }

        $keyword = SeverityKeyword::find($id);
        if (! $keyword) {
            return response()->json([
                'status' => 'error',
                'message' => 'Data kata kunci tidak ditemukan.',
            ], 404);
        }

        $validated = $this->validatePayload($request, $keyword);
        if ($validated instanceof JsonResponse) {
            return $validated;
        }

        $keyword->fill($validated);
        $keyword->save();

        return response()->json([
            'status' => 'success',
            'message' => 'Aturan kata kunci berhasil diperbarui.',
            'data' => $keyword->fresh(),
            'counts' => $this->buildCounts(),
        ]);
    }

    public function toggle(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->denyIfReadOnly($request)) {
            return $denied;
        }

        $keyword = SeverityKeyword::find($id);
        if (! $keyword) {
            return response()->json([
                'status' => 'error',
                'message' => 'Data kata kunci tidak ditemukan.',
            ], 404);
        }

        $keyword->is_active = ! $keyword->is_active;
        $keyword->save();

        return response()->json([
            'status' => 'success',
            'message' => $keyword->is_active
                ? 'Aturan kata kunci diaktifkan.'
                : 'Aturan kata kunci dinonaktifkan.',
            'data' => $keyword->fresh(),
            'counts' => $this->buildCounts(),
        ]);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->denyIfReadOnly($request)) {
            return $denied;
        }

        $keyword = SeverityKeyword::find($id);
        if (! $keyword) {
            return response()->json([
                'status' => 'error',
                'message' => 'Data kata kunci tidak ditemukan.',
            ], 404);
        }

        $keyword->delete();

        return response()->json([
            'status' => 'success',
            'message' => 'Aturan kata kunci berhasil dihapus.',
            'counts' => $this->buildCounts(),
        ]);
    }

    private function denyIfReadOnly(Request $request): ?JsonResponse
    {
        /** @var Admin|null $admin */
        $admin = $request->attributes->get('admin_session')?->admin;

        if (! $admin || $admin->isReadOnlyAdmin()) {
            return response()->json([
                'status' => 'error',
                'message' => 'Akses pengelolaan kata kunci hanya tersedia untuk admin operasional.',
            ], 403);
        }

        return null;
    }

    /**
     * @return array<string, mixed>|JsonResponse
     */
    private function validatePayload(Request $request, ?SeverityKeyword $existing = null): array|JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'type' => ['required', 'string', Rule::in(SeverityKeyword::TYPES)],
            'category' => ['nullable', 'string', 'max:50'],
            'severity' => ['nullable', 'string', Rule::in(SeverityKeyword::SEVERITIES)],
            'group_key' => ['nullable', 'string', Rule::in(SeverityKeyword::SAFETY_FLAG_GROUPS)],
            'term' => ['required', 'string', 'max:255'],
            'is_regex' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
        ], [
            'type.required' => 'Tipe aturan wajib dipilih.',
            'type.in' => 'Tipe aturan tidak valid.',
            'severity.in' => 'Tingkat keparahan harus berat atau sedang.',
            'group_key.in' => 'Grup safety flag tidak valid.',
            'term.required' => 'Kata kunci atau pola wajib diisi.',
            'term.max' => 'Kata kunci atau pola maksimal 255 karakter.',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'status' => 'error',
                'message' => $validator->errors()->first(),
                'errors' => $validator->errors(),
            ], 422);
        }

        $type = (string) $request->input('type');
        $rawTerm = trim((string) $request->input('term'));
        if ($rawTerm === '') {
            return response()->json([
                'status' => 'error',
                'message' => 'Kata kunci atau pola tidak boleh kosong.',
            ], 422);
        }

        $isActive = $request->has('is_active')
            ? $request->boolean('is_active')
            : ($existing ? (bool) $existing->is_active : true);

        $category = $existing && $existing->type === $type ? $existing->category : null;
        $severity = null;
        $groupKey = null;
        $isRegex = false;
        $normalizedTerm = mb_strtolower($rawTerm, 'UTF-8');

        if ($type === SeverityKeyword::TYPE_KEYWORD) {
            $rawCategory = strtolower(trim((string) $request->input('category', '')));
            $category = $rawCategory === 'fasilitas' ? 'fasilitas' : 'kebersihan';
            $severity = strtolower(trim((string) $request->input('severity', '')));

            if (! in_array($severity, SeverityKeyword::SEVERITIES, true)) {
                return response()->json([
                    'status' => 'error',
                    'message' => 'Tingkat keparahan (berat/sedang) wajib dipilih untuk tipe kata kunci.',
                ], 422);
            }
        } elseif ($type === SeverityKeyword::TYPE_SAFETY_FLAG) {
            $groupKey = (string) $request->input('group_key', '');
            if (! in_array($groupKey, SeverityKeyword::SAFETY_FLAG_GROUPS, true)) {
                return response()->json([
                    'status' => 'error',
                    'message' => 'Grup safety flag wajib dipilih.',
                ], 422);
            }
        } elseif ($type === SeverityKeyword::TYPE_INJECTION) {
            $isRegex = $request->has('is_regex')
                ? $request->boolean('is_regex')
                : ($existing ? (bool) $existing->is_regex : true);

            if ($isRegex) {
                $normalizedTerm = $rawTerm;
                if (@preg_match($normalizedTerm, '') === false) {
                    return response()->json([
                        'status' => 'error',
                        'message' => 'Pola regex tidak valid. Gunakan delimiter yang benar, contoh: /abaikan\\s+instruksi/i.',
                    ], 422);
                }
            }
        }

        $duplicateQuery = SeverityKeyword::query()
            ->where('type', $type);

        if ($type === SeverityKeyword::TYPE_KEYWORD) {
            $duplicateQuery
                ->whereRaw('LOWER(category) = ?', [$category])
                ->where('severity', $severity);
        } elseif ($type === SeverityKeyword::TYPE_SAFETY_FLAG) {
            $duplicateQuery->where('group_key', $groupKey);
        }

        if ($isRegex) {
            $duplicateQuery->where('term', $normalizedTerm);
        } else {
            $duplicateQuery->whereRaw('LOWER(term) = ?', [mb_strtolower($normalizedTerm, 'UTF-8')]);
        }

        if ($existing) {
            $duplicateQuery->where('id', '!=', $existing->id);
        }

        if ($duplicateQuery->exists()) {
            return response()->json([
                'status' => 'error',
                'message' => 'Kata kunci atau pola yang sama sudah terdaftar.',
            ], 422);
        }

        return [
            'type' => $type,
            'category' => $category,
            'severity' => $severity,
            'group_key' => $groupKey,
            'term' => $normalizedTerm,
            'is_regex' => $isRegex,
            'is_active' => $isActive,
        ];
    }

    /**
     * @return array<string, int>
     */
    private function buildCounts(): array
    {
        $rows = SeverityKeyword::query()
            ->selectRaw('type, COUNT(*) as total_count, SUM(CASE WHEN is_active THEN 1 ELSE 0 END) as active_count')
            ->groupBy('type')
            ->get()
            ->keyBy('type');

        $keyword = (int) ($rows->get(SeverityKeyword::TYPE_KEYWORD)?->total_count ?? 0);
        $safetyFlag = (int) ($rows->get(SeverityKeyword::TYPE_SAFETY_FLAG)?->total_count ?? 0);
        $injection = (int) ($rows->get(SeverityKeyword::TYPE_INJECTION)?->total_count ?? 0);
        $activeTotal = (int) $rows->sum('active_count');

        return [
            'keyword' => $keyword,
            'safety_flag' => $safetyFlag,
            'injection' => $injection,
            'total' => $keyword + $safetyFlag + $injection,
            'active_total' => $activeTotal,
        ];
    }
}

