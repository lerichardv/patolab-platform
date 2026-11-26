<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Role;
use App\Models\Setting;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Services\DeliveryReportQueryService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Worksheet\Drawing;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

class DeliveryReportController extends Controller
{
    public const MAX_XLSX_ROWS = 15000;

    public function __construct(
        public DeliveryReportQueryService $queryService,
    ) {}

    /**
     * Display the specimen delivery report page.
     */
    public function index(Request $request)
    {
        Gate::authorize('reports.delivery.view');

        $filters = $this->queryService->resolveFilters($request);

        $cachedReport = null;
        $resolveReport = function () use (&$cachedReport, $request, $filters): array {
            return $cachedReport ??= $this->queryService->resolveReportData($request, $filters);
        };

        $shouldLoadSync = app()->runningUnitTests()
            && ! $request->hasHeader('X-Inertia-Partial-Data')
            && ! $request->has('test_defer');

        $syncReport = $shouldLoadSync ? $resolveReport() : null;

        $selectedCustomer = null;
        $filteredCustomerId = $request->get('customer_id');
        if ($filteredCustomerId && $filteredCustomerId !== 'all') {
            $selectedCustomer = Customer::where('id', $filteredCustomerId)
                ->select('id', 'name', 'id_number')
                ->first();
        }

        $specimenTypes = SpecimenType::where('active', true)
            ->orderBy('name', 'asc')
            ->get(['id', 'name']);

        $examinations = SpecimenTypeExamination::where('active', true)
            ->get(['id', 'specimen_type', 'name']);

        $pathologistRoleId = Setting::where('setting_key', 'pathologist_role_id')->value('setting_value');
        if ($pathologistRoleId) {
            $assistantRole = Role::where('slug', 'assistant_pathologist')->first();
            $pathologistRoleIds = array_filter([$pathologistRoleId, $assistantRole?->id]);
        } else {
            $pathologistRoleIds = Role::whereIn('slug', ['pathologist', 'assistant_pathologist'])->pluck('id')->toArray();
        }

        $pathologists = User::where('active', true)
            ->when(! empty($pathologistRoleIds), fn ($q) => $q->whereIn('role_id', $pathologistRoleIds))
            ->orderBy('name', 'asc')
            ->get(['id', 'name']);

        return Inertia::render('reports/delivery/index', [
            'specimens' => $syncReport !== null
                ? $syncReport['specimens']
                : Inertia::defer(fn () => $resolveReport()['specimens']),
            'summary' => $syncReport !== null
                ? $syncReport['summary']
                : Inertia::defer(fn () => $resolveReport()['summary']),
            'filters' => array_merge(
                $request->only(['search', 'customer_id', 'specimen_type_id', 'examination_id', 'pathologist_id', 'internal_date_from', 'internal_date_to']),
                [
                    'date_from' => $filters['date_from'],
                    'date_to' => $filters['date_to'],
                    'per_page' => $filters['per_page'],
                ]
            ),
            'selectedCustomer' => $selectedCustomer,
            'specimenTypes' => $specimenTypes,
            'examinations' => $examinations,
            'pathologists' => $pathologists,
            'maxXlsxRows' => self::MAX_XLSX_ROWS,
        ]);
    }

    /**
     * Export the delivery report as a chunked Excel (.xlsx) spreadsheet or streamed CSV.
     */
    public function export(Request $request)
    {
        Gate::authorize('reports.delivery.view');

        $format = strtolower((string) $request->get('format', 'xlsx'));
        $filters = $this->queryService->resolveFilters($request);
        $resolved = $this->queryService->resolveMatchingIdsAndSummaryCounts($filters);
        $matchingIds = $resolved['ids'];

        $statusLabels = [
            'received' => 'Recibida',
            'macroscopic_review' => 'Rev. Macroscópica',
            'processing' => 'En Proceso',
            'microscopic_review' => 'Rev. Microscópica',
            'finalized' => 'Finalizada',
            'delivered' => 'Entregada',
            'cancelled' => 'Cancelada',
        ];

        if ($format === 'csv') {
            return $this->streamCsvExport($matchingIds, $statusLabels);
        }

        if (count($matchingIds) > self::MAX_XLSX_ROWS) {
            if ($request->expectsJson()) {
                return response()->json([
                    'error' => 'El volumen de registros supera el límite para Excel ('.number_format(self::MAX_XLSX_ROWS).' filas). Use la exportación CSV.',
                ], 422);
            }

            return redirect()->back()->with(
                'error',
                'El volumen de registros ('.number_format(count($matchingIds)).') supera el límite para Excel ('.number_format(self::MAX_XLSX_ROWS).' filas). Utilice la exportación CSV.'
            );
        }

        return $this->buildXlsxExport($matchingIds, $resolved['exam_counts'], $filters, $statusLabels);
    }

    /**
     * Stream a memory-constant CSV export by hydrating matching specimens in chunks of 500.
     *
     * @param  array<int, int>  $matchingIds
     * @param  array<string, string>  $statusLabels
     */
    private function streamCsvExport(array $matchingIds, array $statusLabels)
    {
        $filename = 'hoja_de_entrega_muestras_'.date('Y_m_d_His').'.csv';

        return response()->streamDownload(function () use ($matchingIds, $statusLabels): void {
            $output = fopen('php://output', 'w');
            if ($output === false) {
                return;
            }

            // UTF-8 BOM for Excel compatibility
            fprintf($output, chr(0xEF).chr(0xBB).chr(0xBF));

            fputcsv($output, [
                'Cliente/Empresa',
                'ID/RTN',
                'Tipo de Muestra-Análisis',
                'Categoría',
                'Código de la Muestra',
                'Patólogos',
                'Estado',
                'Fecha de Finalización',
                'Fecha de Ingreso',
                'Fecha Estimada Interna',
                'Fecha Estimada de Entrega',
                'Total',
            ]);

            foreach (array_chunk($matchingIds, 500) as $chunkIds) {
                $chunkSpecimens = $this->queryService->hydrateSpecimensByIds($chunkIds, hideStatusAccessors: true);

                foreach ($chunkSpecimens as $specimen) {
                    $formatted = $this->formatSpecimenExportRow($specimen, $statusLabels);

                    fputcsv($output, [
                        $formatted['customer_name'],
                        $formatted['customer_id_number'],
                        $formatted['service'],
                        $formatted['category'],
                        $formatted['sequence_code'],
                        $formatted['pathologists'],
                        $formatted['status'],
                        $formatted['finalized_at'],
                        $formatted['created_at'],
                        $formatted['expected_internal'],
                        $formatted['expected_delivery'],
                        1,
                    ]);
                }

                unset($chunkSpecimens);
            }

            fclose($output);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => "attachment; filename=\"{$filename}\"",
        ]);
    }

    /**
     * Build a styled XLSX spreadsheet by hydrating specimens in chunks and applying range-level styles.
     *
     * @param  array<int, int>  $matchingIds
     * @param  array<string, int>  $examCounts
     * @param  array<string, mixed>  $filters
     * @param  array<string, string>  $statusLabels
     */
    private function buildXlsxExport(array $matchingIds, array $examCounts, array $filters, array $statusLabels)
    {
        $spreadsheet = new Spreadsheet;
        $sheet = $spreadsheet->getActiveSheet();
        $sheet->setTitle('Hoja de Entrega');

        $dateFromText = $this->formatDateSpanish($filters['date_from'] ?? null);
        $dateToText = $this->formatDateSpanish($filters['date_to'] ?? null);
        $dateSubtitle = ($dateFromText && $dateToText) ? "Del {$dateFromText} al {$dateToText}" : 'Todo el Historial';

        $columnWidths = [
            'A' => 28,
            'B' => 16,
            'C' => 32,
            'D' => 24,
            'E' => 22,
            'F' => 24,
            'G' => 18,
            'H' => 18,
            'I' => 24,
            'J' => 26,
            'K' => 22,
            'L' => 10,
        ];
        foreach ($columnWidths as $col => $width) {
            $sheet->getColumnDimension($col)->setWidth($width);
        }

        $logoPath = public_path('images/PATOLABLOGO.png');
        if (file_exists($logoPath)) {
            $drawing = new Drawing;
            $drawing->setName('Logo');
            $drawing->setPath($logoPath);
            $drawing->setHeight(150);

            [$imgWidth, $imgHeight] = getimagesize($logoPath);
            $logoWidth = ($imgWidth / $imgHeight) * 150;

            $totalWidthPx = array_sum($columnWidths) * 7.5;
            $centerPx = $totalWidthPx / 2;
            $leftEdgePx = $centerPx - ($logoWidth / 2);

            $currentPx = 0;
            $targetCol = 'A';
            $offsetX = 0;

            foreach ($columnWidths as $col => $width) {
                $colWidthPx = $width * 7.5;
                if ($currentPx + $colWidthPx > $leftEdgePx) {
                    $targetCol = $col;
                    $offsetX = $leftEdgePx - $currentPx;
                    break;
                }
                $currentPx += $colWidthPx;
            }

            $drawing->setCoordinates($targetCol.'1');
            $drawing->setOffsetX((int) $offsetX);
            $drawing->setOffsetY(30);
            $drawing->setWorksheet($sheet);
        }

        $sheet->mergeCells('A5:L5');
        $sheet->setCellValue('A5', 'PATOLAB - HOJA DE ENTREGA DE MUESTRAS');
        $sheet->getStyle('A5')->getFont()->setBold(true)->setSize(16)->setName('Calibri');
        $sheet->getStyle('A5')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);

        $sheet->mergeCells('A6:L6');
        $sheet->setCellValue('A6', $dateSubtitle);
        $sheet->getStyle('A6')->getFont()->setBold(true)->setSize(14)->setName('Calibri');
        $sheet->getStyle('A6')->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);

        foreach (range(1, 4) as $r) {
            $sheet->getRowDimension($r)->setRowHeight(35);
        }
        $sheet->getRowDimension(5)->setRowHeight(30);
        $sheet->getRowDimension(6)->setRowHeight(25);
        $sheet->getRowDimension(7)->setRowHeight(15);
        $sheet->getRowDimension(8)->setRowHeight(28);

        $headers = [
            'Cliente/Empresa',
            'ID/RTN',
            'Tipo de Muestra-Análisis',
            'Categoría',
            'Código de la Muestra',
            'Patólogos',
            'Estado',
            'Fecha de Finalización',
            'Fecha de Ingreso',
            'Fecha Estimada Interna',
            'Fecha Estimada de Entrega',
            'Total',
        ];

        foreach ($headers as $idx => $headerText) {
            $colLetter = chr(65 + $idx);
            $cell = $colLetter.'8';
            $sheet->setCellValue($cell, $headerText);

            $sheet->getStyle($cell)->getFont()->setBold(true)->setSize(11)->setName('Calibri');
            $sheet->getStyle($cell)->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER)->setVertical(Alignment::VERTICAL_CENTER);
            $sheet->getStyle($cell)->getBorders()->getTop()->setBorderStyle(Border::BORDER_THIN);
            $sheet->getStyle($cell)->getBorders()->getBottom()->setBorderStyle(Border::BORDER_DOUBLE);

            if ($headerText === 'Fecha Estimada de Entrega') {
                $sheet->getStyle($cell)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setARGB('FFFF00');
            }
        }

        $firstDataRow = 9;
        $currentRow = $firstDataRow;

        foreach (array_chunk($matchingIds, 500) as $chunkIds) {
            $chunkSpecimens = $this->queryService->hydrateSpecimensByIds($chunkIds, hideStatusAccessors: true);

            foreach ($chunkSpecimens as $specimen) {
                $formatted = $this->formatSpecimenExportRow($specimen, $statusLabels);

                $sheet->setCellValue('A'.$currentRow, $formatted['customer_name']);
                $sheet->setCellValue('B'.$currentRow, $formatted['customer_id_number']);
                $sheet->setCellValue('C'.$currentRow, $formatted['service']);
                $sheet->setCellValue('D'.$currentRow, $formatted['category']);
                $sheet->setCellValue('E'.$currentRow, $formatted['sequence_code']);
                $sheet->setCellValue('F'.$currentRow, $formatted['pathologists']);
                $sheet->setCellValue('G'.$currentRow, $formatted['status']);
                $sheet->setCellValue('H'.$currentRow, $formatted['finalized_at']);
                $sheet->setCellValue('I'.$currentRow, $formatted['created_at']);
                $sheet->setCellValue('J'.$currentRow, $formatted['expected_internal']);
                $sheet->setCellValue('K'.$currentRow, $formatted['expected_delivery']);
                $sheet->setCellValue('L'.$currentRow, 1);

                $currentRow++;
            }

            unset($chunkSpecimens);
        }

        $lastDataRow = $currentRow - 1;
        if ($lastDataRow >= $firstDataRow) {
            $sheet->getStyle("A{$firstDataRow}:D{$lastDataRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_LEFT);
            $sheet->getStyle("E{$firstDataRow}:K{$lastDataRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);
            $sheet->getStyle("L{$firstDataRow}:L{$lastDataRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_RIGHT);
            $sheet->getStyle("A{$firstDataRow}:L{$lastDataRow}")->getFont()->setSize(10)->setName('Calibri');
            $sheet->getStyle("K{$firstDataRow}:K{$lastDataRow}")->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setARGB('FFFFE0');
        }

        // Totals Row
        $sheet->getRowDimension($currentRow)->setRowHeight(24);
        $sheet->mergeCells("A{$currentRow}:K{$currentRow}");
        $sheet->setCellValue("A{$currentRow}", 'Total');
        $sheet->getStyle("A{$currentRow}")->getFont()->setBold(true)->setSize(10)->setName('Calibri');
        $sheet->getStyle("A{$currentRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_RIGHT);

        $sheet->setCellValue("L{$currentRow}", $lastDataRow >= $firstDataRow ? "=SUM(L{$firstDataRow}:L{$lastDataRow})" : 0);
        $sheet->getStyle("L{$currentRow}")->getFont()->setBold(true)->setSize(10)->setName('Calibri');
        $sheet->getStyle("L{$currentRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_RIGHT);
        $sheet->getStyle("A{$currentRow}:L{$currentRow}")->getBorders()->getTop()->setBorderStyle(Border::BORDER_THIN);
        $sheet->getStyle("A{$currentRow}:L{$currentRow}")->getBorders()->getBottom()->setBorderStyle(Border::BORDER_DOUBLE);

        $currentRow += 3;

        // Summary Title
        $sheet->getRowDimension($currentRow)->setRowHeight(24);
        $sheet->mergeCells("A{$currentRow}:C{$currentRow}");
        $sheet->setCellValue("A{$currentRow}", 'Resumen por tipo de Muestra y Análisis');
        $sheet->getStyle("A{$currentRow}")->getFont()->setBold(true)->setSize(11)->setName('Calibri');
        $sheet->getStyle("A{$currentRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);
        $sheet->getStyle("A{$currentRow}:C{$currentRow}")->getBorders()->getBottom()->setBorderStyle(Border::BORDER_THIN);

        $currentRow++;

        // Summary Headers
        $sheet->getRowDimension($currentRow)->setRowHeight(22);
        $sheet->setCellValue('A'.$currentRow, 'Tipo de Muestra');
        $sheet->setCellValue('B'.$currentRow, 'Tipo de Análisis');
        $sheet->setCellValue('C'.$currentRow, 'Total');

        $sheet->getStyle("A{$currentRow}:C{$currentRow}")->getFont()->setBold(true)->setSize(10)->setName('Calibri');
        $sheet->getStyle('A'.$currentRow)->getAlignment()->setHorizontal(Alignment::HORIZONTAL_LEFT);
        $sheet->getStyle('B'.$currentRow)->getAlignment()->setHorizontal(Alignment::HORIZONTAL_LEFT);
        $sheet->getStyle('C'.$currentRow)->getAlignment()->setHorizontal(Alignment::HORIZONTAL_RIGHT);
        $sheet->getStyle("A{$currentRow}:C{$currentRow}")->getBorders()->getBottom()->setBorderStyle(Border::BORDER_THIN);

        $summaryStartRow = $currentRow + 1;
        $currentRow++;

        $summaryRows = $this->queryService->formatSummary($examCounts)->filter(fn (array $item): bool => $item['total'] > 0);

        foreach ($summaryRows as $item) {
            $sheet->setCellValue('A'.$currentRow, $item['specimen_type_name']);
            $sheet->setCellValue('B'.$currentRow, $item['examination_name']);
            $sheet->setCellValue('C'.$currentRow, $item['total']);
            $currentRow++;
        }

        $lastSummaryRow = $currentRow - 1;
        if ($lastSummaryRow >= $summaryStartRow) {
            $sheet->getStyle("A{$summaryStartRow}:C{$lastSummaryRow}")->getFont()->setSize(10)->setName('Calibri');
            $sheet->getStyle("A{$summaryStartRow}:B{$lastSummaryRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_LEFT);
            $sheet->getStyle("C{$summaryStartRow}:C{$lastSummaryRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_RIGHT);
        }

        $sheet->getRowDimension($currentRow)->setRowHeight(22);
        $sheet->mergeCells("A{$currentRow}:B{$currentRow}");
        $sheet->setCellValue("A{$currentRow}", 'Total');
        $sheet->getStyle("A{$currentRow}")->getFont()->setBold(true)->setSize(10)->setName('Calibri');
        $sheet->getStyle("A{$currentRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_RIGHT);

        $sheet->setCellValue("C{$currentRow}", $lastSummaryRow >= $summaryStartRow ? "=SUM(C{$summaryStartRow}:C{$lastSummaryRow})" : 0);
        $sheet->getStyle("C{$currentRow}")->getFont()->setBold(true)->setSize(10)->setName('Calibri');
        $sheet->getStyle("C{$currentRow}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_RIGHT);
        $sheet->getStyle("A{$currentRow}:C{$currentRow}")->getBorders()->getTop()->setBorderStyle(Border::BORDER_THIN);
        $sheet->getStyle("A{$currentRow}:C{$currentRow}")->getBorders()->getBottom()->setBorderStyle(Border::BORDER_DOUBLE);

        $writer = new Xlsx($spreadsheet);
        $writer->setPreCalculateFormulas(false);
        $filename = 'hoja_de_entrega_muestras_'.date('Y_m_d_His').'.xlsx';

        return response()->streamDownload(function () use ($writer): void {
            $writer->save('php://output');
        }, $filename, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => "attachment; filename=\"{$filename}\"",
        ]);
    }

    /**
     * Format a hydrated Specimen row into normalized display strings for CSV/XLSX export.
     *
     * @param  array<string, string>  $statusLabels
     * @return array{
     *     customer_name: string,
     *     customer_id_number: string,
     *     service: string,
     *     category: string,
     *     sequence_code: string,
     *     pathologists: string,
     *     status: string,
     *     finalized_at: string,
     *     created_at: string,
     *     expected_internal: string,
     *     expected_delivery: string,
     * }
     */
    private function formatSpecimenExportRow($specimen, array $statusLabels): array
    {
        $examItems = $specimen->getAttribute('examination_items') ?? [];
        if (! empty($examItems)) {
            $examsFormatted = collect($examItems)->map(function (array $item): string {
                return $item['quantity'] > 1
                    ? "{$item['name']} (x{$item['quantity']})"
                    : $item['name'];
            })->join(', ');
            $service = ($specimen->type?->name ?? 'N/A').' - '.$examsFormatted;
        } else {
            $service = ($specimen->type?->name ?? 'N/A').' - '.($specimen->examination?->name ?? 'N/A');
        }

        $categoryName = $specimen->category?->name ?? 'N/A';
        $overrides = [];
        if ($specimen->is_manual_delivery_date_enabled && $specimen->delivery_date_quantity) {
            $overrides[] = "Cli: {$specimen->delivery_date_quantity} {$specimen->delivery_date_unit}";
        }
        if ($specimen->is_manual_delivery_date_intern_enabled && $specimen->delivery_date_intern_quantity) {
            $overrides[] = "Int: {$specimen->delivery_date_intern_quantity} {$specimen->delivery_date_intern_unit}";
        }
        if (! empty($overrides)) {
            $categoryName .= ' (Manual: '.implode(', ', $overrides).')';
        }

        return [
            'customer_name' => $specimen->customerRelation?->name ?? 'N/A',
            'customer_id_number' => $specimen->customerRelation?->id_number ?? 'N/A',
            'service' => $service,
            'category' => $categoryName,
            'sequence_code' => $specimen->sequence_code ?? 'N/A',
            'pathologists' => ($specimen->users && $specimen->users->isNotEmpty())
                ? $specimen->users->pluck('name')->join(', ')
                : 'Sin asignar',
            'status' => $statusLabels[$specimen->status] ?? $specimen->status,
            'finalized_at' => $specimen->finalized_at ? $specimen->finalized_at->format('d/m/Y') : 'N/A',
            'created_at' => $specimen->created_at ? $specimen->created_at->format('d/m/Y') : 'N/A',
            'expected_internal' => $specimen->expected_internal_finalization_date
                ? $specimen->expected_internal_finalization_date->format('d/m/Y')
                : 'N/A',
            'expected_delivery' => $specimen->expected_finalization_date
                ? $specimen->expected_finalization_date->format('d/m/Y')
                : 'N/A',
        ];
    }

    /**
     * Format a date into Spanish text representation.
     */
    private function formatDateSpanish(?string $dateString): ?string
    {
        if (! $dateString) {
            return null;
        }

        $date = Carbon::parse($dateString);
        $months = [
            1 => 'Enero', 2 => 'Febrero', 3 => 'Marzo', 4 => 'Abril',
            5 => 'Mayo', 6 => 'Junio', 7 => 'Julio', 8 => 'Agosto',
            9 => 'Septiembre', 10 => 'Octubre', 11 => 'Noviembre', 12 => 'Diciembre',
        ];

        return $date->day.' de '.$months[$date->month];
    }
}
