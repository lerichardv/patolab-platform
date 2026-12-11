<?php

namespace App\Services;

use App\Models\CaiRange;
use App\Models\Location;
use App\Models\Sequence;
use App\Models\Setting;
use App\Models\Specimen;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SpecimenSequenceService
{
    /**
     * Reserve and return the next available sequence code for a given Specimen Type atomically.
     *
     * @param  array<int, string>  $excludeCodes
     */
    public static function reserveNextCode(
        int $specimenTypeId,
        ?int $locationId = null,
        array $excludeCodes = []
    ): string {
        $excludedLookup = array_fill_keys(
            array_values(array_filter(array_map('trim', $excludeCodes))),
            true
        );

        return DB::transaction(function () use ($specimenTypeId, $locationId, $excludedLookup) {
            $resolvedLocationId = self::resolveLocationId($locationId);

            $sequence = Sequence::where('location_id', $resolvedLocationId)
                ->where('specimen_type', $specimenTypeId)
                ->where('active', true)
                ->lockForUpdate()
                ->first();

            if (! $sequence) {
                throw new \Exception('No hay una secuencia de numeración activa configurada para esta sucursal y tipo de muestra.');
            }

            $currentMonth = now()->format('m');
            $currentYear = now()->format('Y');

            do {
                $paddedSeq = str_pad((string) $sequence->current_sequence, $sequence->fill ?? 4, '0', STR_PAD_LEFT);
                $paddedMonth = str_pad($currentMonth, 2, '0', STR_PAD_LEFT);
                $sequenceCode = $sequence->prefix.$sequence->separator.$paddedSeq.$sequence->separator.$paddedMonth.$sequence->separator.$currentYear;

                $existsInDb = Specimen::where('sequence_code', $sequenceCode)->exists();
                $isExcluded = isset($excludedLookup[$sequenceCode]);

                if ($existsInDb || $isExcluded) {
                    $sequence->increment('current_sequence');
                }
            } while ($existsInDb || $isExcluded);

            $sequence->increment('current_sequence');

            return $sequenceCode;
        });
    }

    /**
     * Resolve the location ID using the explicit value, active CAI range, default setting, or first location.
     */
    public static function resolveLocationId(?int $locationId = null): int
    {
        if ($locationId) {
            return $locationId;
        }

        $caiRange = CaiRange::where('status', 'active')->lockForUpdate()->first();
        if ($caiRange) {
            return (int) $caiRange->location_id;
        }

        $defaultLocationId = Setting::where('setting_key', 'default_location_id')->value('setting_value');
        if ($defaultLocationId) {
            return (int) $defaultLocationId;
        }

        return (int) (Location::first()?->id ?? 1);
    }

    /**
     * Build a clear user-facing Spanish error message when a reserved sequence code is already taken.
     */
    public static function duplicateCodeMessage(?string $code = null): string
    {
        if ($code !== null && trim($code) !== '') {
            return "El código de muestra ({$code}) ya fue asignado a otra muestra. Haga clic en el botón \"Regenerar código\" junto al código reservado para obtener uno nuevo e intente guardar nuevamente.";
        }

        return 'Uno de los códigos de muestra reservados ya fue asignado a otra muestra. Haga clic en el botón "Regenerar código" junto al código reservado para obtener uno nuevo e intente guardar nuevamente.';
    }

    /**
     * Verify inside an active transaction that a sequence code is not duplicated in DB or in the current batch.
     *
     * @param  array<int, string>  $assignedInBatch
     *
     * @throws ValidationException
     */
    public static function assertCodeAvailableOrFail(
        string $sequenceCode,
        array &$assignedInBatch,
        string $errorKey = 'reserved_code',
        ?int $ignoreSpecimenId = null
    ): void {
        $alreadyInBatch = in_array($sequenceCode, $assignedInBatch, true);
        $existsInDb = Specimen::where('sequence_code', $sequenceCode)
            ->when($ignoreSpecimenId, fn ($q) => $q->where('id', '!=', $ignoreSpecimenId))
            ->lockForUpdate()
            ->exists();

        if ($alreadyInBatch || $existsInDb) {
            throw ValidationException::withMessages([
                $errorKey => [self::duplicateCodeMessage($sequenceCode)],
            ]);
        }

        $assignedInBatch[] = $sequenceCode;
    }

    /**
     * Detect whether a database exception was caused by a duplicate specimen sequence_code unique constraint.
     */
    public static function isSequenceCodeUniqueViolation(\Throwable $e): bool
    {
        if (! ($e instanceof UniqueConstraintViolationException) && ! ($e instanceof QueryException)) {
            return false;
        }

        $message = $e->getMessage();

        return str_contains($message, 'specimen_sequence_code_unique')
            || str_contains($message, 'specimen.sequence_code')
            || (str_contains($message, '1062') && str_contains($message, 'sequence_code'));
    }

    /**
     * Extract the conflicting sequence code from a MySQL duplicate entry exception if available.
     */
    public static function extractConflictingCodeFromException(\Throwable $e): ?string
    {
        if (preg_match("/Duplicate entry '([^']+)'/", $e->getMessage(), $matches)) {
            return $matches[1];
        }

        return null;
    }
}
