<?php

namespace App\Http\Controllers;

use App\Services\SpecimenSequenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SpecimenSequenceController extends Controller
{
    /**
     * Reserve a specimen sequence code.
     */
    public function reserve(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'specimen_type_id' => 'required|integer|exists:specimen_type,id',
            'location_id' => 'nullable|integer|exists:locations,id',
            'exclude_codes' => 'nullable|array',
            'exclude_codes.*' => 'string|max:64',
        ]);

        try {
            $code = SpecimenSequenceService::reserveNextCode(
                (int) $validated['specimen_type_id'],
                isset($validated['location_id']) ? (int) $validated['location_id'] : null,
                $validated['exclude_codes'] ?? []
            );

            return response()->json([
                'code' => $code,
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Request a fresh available specimen sequence code directly from the database,
     * excluding the previous code and any other codes currently reserved in the form.
     */
    public function regenerate(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'specimen_type_id' => 'required|integer|exists:specimen_type,id',
            'location_id' => 'nullable|integer|exists:locations,id',
            'previous_code' => 'nullable|string|max:64',
            'exclude_codes' => 'nullable|array',
            'exclude_codes.*' => 'string|max:64',
        ]);

        $excludeCodes = $validated['exclude_codes'] ?? [];
        if (! empty($validated['previous_code'])) {
            $excludeCodes[] = $validated['previous_code'];
        }

        try {
            $code = SpecimenSequenceService::reserveNextCode(
                (int) $validated['specimen_type_id'],
                isset($validated['location_id']) ? (int) $validated['location_id'] : null,
                $excludeCodes
            );

            return response()->json([
                'code' => $code,
                'previous_code' => $validated['previous_code'] ?? null,
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'message' => $e->getMessage(),
            ], 422);
        }
    }
}
