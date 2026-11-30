<?php

namespace App\Services;

use App\Models\CaiRange;
use App\Models\Customer;
use App\Models\Location;
use App\Models\Setting;
use App\Models\Specimen;
use Carbon\Carbon;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Shared\Date as ExcelDate;
use SplFileObject;

class SpecimenExcelImportService
{
    private const STORAGE_DIRECTORY = 'imports/specimens';

    /**
     * Parse an uploaded spreadsheet into a line-delimited JSON file for fast chunked processing.
     *
     * @return array{
     *     token: string,
     *     headers: array<int, string>,
     *     total_rows: int,
     *     preview_rows: array<int, array<int, string|null>>,
     * }
     */
    public function prepareUpload(UploadedFile $file): array
    {
        $realPath = $file->getRealPath();
        $reader = IOFactory::createReaderForFile($realPath);

        if (method_exists($reader, 'setReadDataOnly')) {
            $reader->setReadDataOnly(true);
        }

        $spreadsheet = $reader->load($realPath);
        $worksheet = $spreadsheet->getActiveSheet();

        $token = (string) Str::uuid();
        $relativePath = $this->getTokenPath($token);
        Storage::disk('local')->makeDirectory(self::STORAGE_DIRECTORY);
        $fullPath = Storage::disk('local')->path($relativePath);

        $handle = fopen($fullPath, 'wb');
        if ($handle === false) {
            throw new \RuntimeException('No se pudo crear el archivo temporal de importación.');
        }

        $headers = null;
        $totalRows = 0;
        $previewRows = [];

        try {
            foreach ($worksheet->getRowIterator() as $row) {
                $cellIterator = $row->getCellIterator();
                $cellIterator->setIterateOnlyExistingCells(false);

                $rowData = [];
                $hasNonEmpty = false;

                foreach ($cellIterator as $cell) {
                    $raw = $cell->getValue();
                    $val = $raw === null ? null : trim((string) $raw);
                    if ($val !== null && $val !== '') {
                        $hasNonEmpty = true;
                    }
                    $rowData[] = $val;
                }

                if (! $hasNonEmpty) {
                    continue;
                }

                if ($headers === null) {
                    $headers = array_map(
                        fn (?string $h): string => trim((string) $h),
                        $rowData,
                    );

                    continue;
                }

                // Pad or normalize row length to match headers count
                $headerCount = count($headers);
                if (count($rowData) < $headerCount) {
                    $rowData = array_pad($rowData, $headerCount, null);
                } elseif (count($rowData) > $headerCount) {
                    $rowData = array_slice($rowData, 0, $headerCount);
                }

                fwrite($handle, json_encode($rowData, JSON_UNESCAPED_UNICODE)."\n");
                $totalRows++;

                if (count($previewRows) < 5) {
                    $previewRows[] = $rowData;
                }
            }
        } finally {
            fclose($handle);
            $spreadsheet->disconnectWorksheets();
            unset($spreadsheet);
        }

        if ($headers === null || $totalRows === 0) {
            Storage::disk('local')->delete($relativePath);
            throw new \InvalidArgumentException('El archivo está vacío o no contiene filas de datos válidas.');
        }

        return [
            'token' => $token,
            'headers' => $headers,
            'total_rows' => $totalRows,
            'preview_rows' => $previewRows,
        ];
    }

    /**
     * Process a slice of rows from the prepared JSONL file without triggering emails or creating invoices.
     *
     * @param  array{
     *     specimen_type_id: int,
     *     examination_id: int,
     *     specimen_category_id: int,
     *     referrer_id: int,
     *     priority_id: int,
     *     status: string,
     *     duplicate_mode?: string|null,
     *     skip_duplicates?: bool,
     *     skip_inactive: bool,
     *     use_excel_date_for_created_at: bool,
     *     mapping: array{
     *         sequence_code: int,
     *         customer_name: int,
     *         customer_rtn?: int|null,
     *         customer_type?: int|null,
     *         date?: int|null,
     *         row_status?: int|null,
     *     },
     * }  $config
     * @return array{
     *     processed: int,
     *     created_customers: int,
     *     matched_customers: int,
     *     created_specimens: int,
     *     updated_specimens: int,
     *     skipped_duplicates: int,
     *     skipped_inactive: int,
     *     failed_rows: int,
     *     issues: array<int, array{row: int, type: string, sequence_code: string, customer_name: string, message: string}>,
     * }
     */
    public function processChunk(string $token, int $offset, int $limit, array $config): array
    {
        $relativePath = $this->getTokenPath($token);
        if (! Storage::disk('local')->exists($relativePath)) {
            throw new \RuntimeException('La sesión de importación expiró o no existe. Suba el archivo nuevamente.');
        }

        $fullPath = Storage::disk('local')->path($relativePath);
        $file = new SplFileObject($fullPath, 'rb');
        $file->seek($offset);

        $chunkRows = [];
        while (! $file->eof() && count($chunkRows) < $limit) {
            $line = $file->fgets();
            if ($line === false || trim($line) === '') {
                continue;
            }
            $decoded = json_decode($line, true);
            if (is_array($decoded)) {
                $chunkRows[] = [
                    'row_number' => $offset + count($chunkRows) + 2, // 1-based Excel row (header = row 1)
                    'cells' => $decoded,
                ];
            }
        }

        if (empty($chunkRows)) {
            return [
                'processed' => 0,
                'created_customers' => 0,
                'matched_customers' => 0,
                'created_specimens' => 0,
                'updated_specimens' => 0,
                'skipped_duplicates' => 0,
                'skipped_inactive' => 0,
                'failed_rows' => 0,
                'issues' => [],
            ];
        }

        $mapping = $config['mapping'];
        $duplicateMode = (string) ($config['duplicate_mode'] ?? (($config['skip_duplicates'] ?? true) ? 'skip' : 'error'));
        $skipInactive = (bool) ($config['skip_inactive'] ?? false);
        $useExcelDateForCreatedAt = (bool) ($config['use_excel_date_for_created_at'] ?? true);

        $stats = [
            'processed' => count($chunkRows),
            'created_customers' => 0,
            'matched_customers' => 0,
            'created_specimens' => 0,
            'updated_specimens' => 0,
            'skipped_duplicates' => 0,
            'skipped_inactive' => 0,
            'failed_rows' => 0,
            'issues' => [],
        ];

        $candidates = [];
        $chunkCodes = [];
        $chunkRtns = [];
        $chunkLowerNames = [];

        foreach ($chunkRows as $entry) {
            $cells = $entry['cells'];
            $rowNumber = $entry['row_number'];

            $sequenceCode = $this->getCellValue($cells, $mapping['sequence_code']);
            $customerName = $this->getCellValue($cells, $mapping['customer_name']);
            $customerRtn = isset($mapping['customer_rtn']) ? $this->getCellValue($cells, $mapping['customer_rtn']) : '';
            $rawCustomerType = isset($mapping['customer_type']) ? $this->getCellValue($cells, $mapping['customer_type']) : '';
            $rawDate = isset($mapping['date']) ? $this->getCellValue($cells, $mapping['date']) : '';
            $rawRowStatus = isset($mapping['row_status']) ? $this->getCellValue($cells, $mapping['row_status']) : '';

            if ($skipInactive && $this->isInactiveStatus($rawRowStatus)) {
                $stats['skipped_inactive']++;

                continue;
            }

            if ($sequenceCode === '') {
                $stats['failed_rows']++;
                $stats['issues'][] = [
                    'row' => $rowNumber,
                    'type' => 'error',
                    'sequence_code' => '',
                    'customer_name' => $customerName,
                    'message' => 'El número de muestra está vacío.',
                ];

                continue;
            }

            if ($customerName === '') {
                $stats['failed_rows']++;
                $stats['issues'][] = [
                    'row' => $rowNumber,
                    'type' => 'error',
                    'sequence_code' => $sequenceCode,
                    'customer_name' => '',
                    'message' => 'El nombre del cliente/paciente está vacío.',
                ];

                continue;
            }

            $chunkCodes[] = $sequenceCode;

            if ($customerRtn !== '') {
                $chunkRtns[] = $customerRtn;
            }

            $chunkLowerNames[] = $this->normalizeLower($customerName);

            $candidates[] = [
                'row_number' => $rowNumber,
                'sequence_code' => $sequenceCode,
                'customer_name' => $customerName,
                'customer_rtn' => $customerRtn,
                'customer_type' => $this->resolveCustomerType($rawCustomerType),
                'parsed_date' => $this->parseExcelDate($rawDate),
            ];
        }

        if (empty($candidates)) {
            return $stats;
        }

        DB::transaction(function () use (
            $candidates,
            $chunkCodes,
            $chunkRtns,
            $chunkLowerNames,
            $config,
            $duplicateMode,
            $useExcelDateForCreatedAt,
            &$stats
        ): void {
            $existingSpecimensByCode = Specimen::query()
                ->whereIn('sequence_code', array_values(array_unique($chunkCodes)))
                ->pluck('id', 'sequence_code')
                ->all();

            $customersByRtn = [];
            $customersByNormRtn = [];
            $customersByName = [];

            $uniqueRtns = array_values(array_unique(array_filter($chunkRtns)));
            $uniqueNames = array_values(array_unique(array_filter($chunkLowerNames)));

            if (! empty($uniqueRtns) || ! empty($uniqueNames)) {
                $existingCustomers = Customer::query()
                    ->where(function ($q) use ($uniqueRtns, $uniqueNames): void {
                        if (! empty($uniqueRtns)) {
                            $q->whereIn('id_number', $uniqueRtns);
                        }
                        if (! empty($uniqueNames)) {
                            $placeholders = implode(',', array_fill(0, count($uniqueNames), '?'));
                            $q->orWhereRaw("LOWER(TRIM(name)) IN ({$placeholders})", $uniqueNames);
                        }
                    })
                    ->get(['id', 'name', 'id_number']);

                foreach ($existingCustomers as $customer) {
                    $trimmedRtn = trim((string) $customer->id_number);
                    if ($trimmedRtn !== '' && ! isset($customersByRtn[$trimmedRtn])) {
                        $customersByRtn[$trimmedRtn] = $customer->id;
                    }
                    $normRtn = $this->normalizeAlphanumeric($trimmedRtn);
                    if ($normRtn !== '' && ! isset($customersByNormRtn[$normRtn])) {
                        $customersByNormRtn[$normRtn] = $customer->id;
                    }
                    $lowerName = $this->normalizeLower((string) $customer->name);
                    if ($lowerName !== '' && ! isset($customersByName[$lowerName])) {
                        $customersByName[$lowerName] = $customer->id;
                    }
                }
            }

            $locationId = $this->resolveLocationId();
            $now = now();
            $nowString = $now->toDateTimeString();
            $status = (string) ($config['status'] ?? 'finalized');
            $statusDateColumn = Specimen::STATUS_DATE_COLUMNS[$status] ?? null;

            $seenCodesInChunk = [];
            $specimensToInsert = [];
            $specimensToUpdate = [];

            foreach ($candidates as $item) {
                $code = $item['sequence_code'];
                $isExistingInDb = isset($existingSpecimensByCode[$code]);
                $isSeenInChunk = isset($seenCodesInChunk[$code]);

                if ($duplicateMode !== 'update' && ($isExistingInDb || $isSeenInChunk)) {
                    if ($duplicateMode === 'skip') {
                        $stats['skipped_duplicates']++;
                        $stats['issues'][] = [
                            'row' => $item['row_number'],
                            'type' => 'duplicate',
                            'sequence_code' => $code,
                            'customer_name' => $item['customer_name'],
                            'message' => 'Código de muestra duplicado (ya existe).',
                        ];
                    } else {
                        $stats['failed_rows']++;
                        $stats['issues'][] = [
                            'row' => $item['row_number'],
                            'type' => 'error',
                            'sequence_code' => $code,
                            'customer_name' => $item['customer_name'],
                            'message' => 'Código de muestra duplicado (ya existe).',
                        ];
                    }

                    continue;
                }

                // Resolve customer by RTN first, then exact name (case-insensitive trimmed)
                $rtn = $item['customer_rtn'];
                $normRtn = $this->normalizeAlphanumeric($rtn);
                $lowerName = $this->normalizeLower($item['customer_name']);

                $customerId = null;
                if ($rtn !== '' && isset($customersByRtn[$rtn])) {
                    $customerId = $customersByRtn[$rtn];
                } elseif ($normRtn !== '' && isset($customersByNormRtn[$normRtn])) {
                    $customerId = $customersByNormRtn[$normRtn];
                } elseif ($lowerName !== '' && isset($customersByName[$lowerName])) {
                    $customerId = $customersByName[$lowerName];
                }

                if ($customerId !== null) {
                    $stats['matched_customers']++;
                } else {
                    $customerId = DB::table('customers')->insertGetId([
                        'name' => Str::limit($item['customer_name'], 255, ''),
                        'id_number' => $rtn !== '' ? Str::limit($rtn, 255, '') : 'S/N',
                        'type' => $item['customer_type'],
                        'age_unit' => 'years',
                        'portal_access' => false,
                        'active' => true,
                        'created_at' => $nowString,
                        'updated_at' => $nowString,
                    ]);

                    if ($rtn !== '') {
                        $customersByRtn[$rtn] = $customerId;
                    }
                    if ($normRtn !== '') {
                        $customersByNormRtn[$normRtn] = $customerId;
                    }
                    if ($lowerName !== '') {
                        $customersByName[$lowerName] = $customerId;
                    }

                    $stats['created_customers']++;
                }

                if ($isExistingInDb) {
                    $specimensToUpdate[(int) $existingSpecimensByCode[$code]] = $customerId;

                    continue;
                }

                if ($isSeenInChunk) {
                    $specimensToInsert[$seenCodesInChunk[$code]]['customer'] = $customerId;

                    continue;
                }

                $parsedDate = $item['parsed_date'];
                $collectionDate = $parsedDate ? $parsedDate->toDateString() : $now->toDateString();
                $receivedAt = $parsedDate ? $parsedDate->format('Y-m-d 00:00:00') : $nowString;
                $createdAt = ($useExcelDateForCreatedAt && $parsedDate)
                    ? $parsedDate->format('Y-m-d 00:00:00')
                    : $nowString;

                $row = [
                    'sequence_code' => Str::limit($code, 255, ''),
                    'customer' => $customerId,
                    'location_id' => $locationId,
                    'specimen_type' => (int) $config['specimen_type_id'],
                    'specimen_type_examination' => (int) $config['examination_id'],
                    'specimen_category' => (int) $config['specimen_category_id'],
                    'referrer' => (int) $config['referrer_id'],
                    'priority_id' => (int) $config['priority_id'],
                    'status' => $status,
                    'sample_collection_date' => $collectionDate,
                    'sample_collection_date_na' => false,
                    'received_at' => $receivedAt,
                    'auto_received_at' => false,
                    'is_group' => false,
                    'active' => true,
                    'access_token' => Str::random(32),
                    'delivery_token' => Str::random(32),
                    'created_at' => $createdAt,
                    'updated_at' => $nowString,
                ];

                if ($statusDateColumn && $statusDateColumn !== 'received_at') {
                    $row[$statusDateColumn] = $nowString;
                }

                $insertIndex = count($specimensToInsert);
                $specimensToInsert[] = $row;
                $seenCodesInChunk[$code] = $insertIndex;
            }

            if (! empty($specimensToUpdate)) {
                foreach (array_chunk($specimensToUpdate, 250, true) as $updateBatch) {
                    $ids = array_keys($updateBatch);
                    $cases = [];
                    $bindings = [];

                    foreach ($updateBatch as $specimenId => $customerId) {
                        $cases[] = 'WHEN ? THEN ?';
                        $bindings[] = $specimenId;
                        $bindings[] = $customerId;
                    }

                    $placeholders = implode(',', array_fill(0, count($ids), '?'));
                    $sqlCases = implode(' ', $cases);
                    $bindings[] = $nowString;
                    $bindings = array_merge($bindings, $ids);

                    DB::update(
                        "UPDATE specimen SET customer = CASE id {$sqlCases} ELSE customer END, updated_at = ? WHERE id IN ({$placeholders})",
                        $bindings,
                    );
                }

                $stats['updated_specimens'] = count($specimensToUpdate);
            }

            if (! empty($specimensToInsert)) {
                foreach (array_chunk($specimensToInsert, 250) as $batch) {
                    DB::table('specimen')->insert($batch);
                }

                $insertedCodes = array_column($specimensToInsert, 'sequence_code');
                $insertedIds = DB::table('specimen')
                    ->whereIn('sequence_code', $insertedCodes)
                    ->pluck('id');

                $examinationId = (int) $config['examination_id'];
                $pivotRows = $insertedIds->map(fn (int $id): array => [
                    'specimen_id' => $id,
                    'examination_id' => $examinationId,
                    'created_at' => $nowString,
                    'updated_at' => $nowString,
                ])->all();

                foreach (array_chunk($pivotRows, 250) as $pivotBatch) {
                    DB::table('specimen_examinations')->insert($pivotBatch);
                }

                $stats['created_specimens'] = count($specimensToInsert);
            }
        });

        return $stats;
    }

    /**
     * Remove the temporary prepared import file.
     */
    public function cleanup(string $token): void
    {
        if (! Str::isUuid($token)) {
            return;
        }

        Storage::disk('local')->delete($this->getTokenPath($token));
    }

    private function getTokenPath(string $token): string
    {
        if (! Str::isUuid($token)) {
            throw new \InvalidArgumentException('Token de importación inválido.');
        }

        return self::STORAGE_DIRECTORY.'/'.$token.'.jsonl';
    }

    /**
     * @param  array<int, string|null>  $cells
     */
    private function getCellValue(array $cells, int $index): string
    {
        return trim((string) ($cells[$index] ?? ''));
    }

    private function normalizeLower(string $value): string
    {
        return trim((string) preg_replace('/\s+/', ' ', mb_strtolower($value, 'UTF-8')));
    }

    private function normalizeAlphanumeric(string $value): string
    {
        return preg_replace('/[^a-zA-Z0-9]/', '', $value) ?? '';
    }

    private function resolveCustomerType(string $rawType): string
    {
        $normalized = mb_strtolower(trim($rawType), 'UTF-8');

        if ($normalized === 'empresa' || $normalized === 'company') {
            return 'empresa';
        }

        return 'cliente';
    }

    private function isInactiveStatus(string $rawStatus): bool
    {
        $normalized = mb_strtolower(trim($rawStatus), 'UTF-8');

        return in_array($normalized, ['inactivo', 'inactive', '0', 'no'], true);
    }

    private function parseExcelDate(string $raw): ?Carbon
    {
        if ($raw === '') {
            return null;
        }

        if (is_numeric($raw) && (float) $raw > 20000 && (float) $raw < 100000) {
            try {
                return Carbon::instance(ExcelDate::excelToDateTimeObject((float) $raw));
            } catch (\Throwable) {
                // Fall through to string parsing
            }
        }

        try {
            if (preg_match('/^\d{1,2}\/\d{1,2}\/\d{2,4}$/', $raw)) {
                return Carbon::createFromFormat(
                    strlen(explode('/', $raw)[2]) === 2 ? 'm/d/y' : 'm/d/Y',
                    $raw,
                ) ?: Carbon::parse($raw);
            }

            return Carbon::parse($raw);
        } catch (\Throwable) {
            return null;
        }
    }

    private function resolveLocationId(): int
    {
        $activeCaiLocation = CaiRange::where('status', 'active')->value('location_id');
        if ($activeCaiLocation) {
            return (int) $activeCaiLocation;
        }

        $defaultLocation = Setting::where('setting_key', 'default_location_id')->value('setting_value');
        if ($defaultLocation) {
            return (int) $defaultLocation;
        }

        return (int) (Location::value('id') ?? 1);
    }
}
