<?php

namespace App\Services;

use App\Models\Location;
use App\Models\Setting;
use Carbon\Carbon;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Spatie\Browsershot\Browsershot;

/**
 * Genera exportaciones en Excel (planilla oficial + dispersión bancaria) y PDF
 * para el módulo de planilla quincenal y honorarios.
 */
class PayrollExportService
{
    /**
     * Construye el archivo Excel (.xlsx) con el formato oficial de planilla y hoja de dispersión bancaria.
     *
     * @param  array<string, mixed>  $summary
     */
    public function generateExcel(array $summary, string $dateFrom, string $dateTo): string
    {
        $spreadsheet = new Spreadsheet;

        // Sheet 1: Planilla Oficial
        $sheet = $spreadsheet->getActiveSheet();
        $sheet->setTitle('Planilla Quincenal');

        $periodTitle = $summary['period']['name']
            ?? 'Planilla del '.Carbon::parse($dateFrom)->translatedFormat('d \d\e F').' al '.Carbon::parse($dateTo)->translatedFormat('d \d\e F Y');

        $deductionColumns = $summary['deduction_columns'] ?? [];
        $hasPresets = count($deductionColumns) > 0;
        $showUnmappedOther = ! $hasPresets || ((float) ($summary['totals']['unmapped_other_deductions'] ?? 0) > 0);

        $headers = [
            'No.',
            'Nombre del Empleado',
            'Código',
            'Sueldo Quincenal',
            'Horas Extras',
            'Vacaciones / Comisiones',
            'Subtotal',
        ];

        $dedStartColIdx = count($headers) + 1; // H = 8

        if ($hasPresets) {
            foreach ($deductionColumns as $col) {
                $headers[] = $col['name'];
            }
        } else {
            $headers[] = 'IHSS';
            $headers[] = 'I.S.R.';
            $headers[] = 'RAP';
        }

        $headers[] = 'Préstamo / Anticipo';
        if ($showUnmappedOther) {
            $headers[] = 'Otras Ded.';
        }
        $headers[] = 'Total Deducciones';
        $dedEndColIdx = count($headers);

        $headers[] = 'Total a Pagar';
        $headers[] = 'Cuenta Bancaria';

        $lastColLetter = Coordinate::stringFromColumnIndex(count($headers));
        $dedStartLetter = Coordinate::stringFromColumnIndex($dedStartColIdx);
        $dedEndLetter = Coordinate::stringFromColumnIndex($dedEndColIdx);

        $sheet->setCellValue('A1', 'PatoLab — '.$periodTitle);
        $sheet->mergeCells("A1:{$lastColLetter}1");
        $sheet->getStyle('A1')->getFont()->setBold(true)->setSize(14);

        // Grouped header row 3 & column headers row 4
        $sheet->setCellValue("{$dedStartLetter}3", 'DEDUCCIONES');
        $sheet->mergeCells("{$dedStartLetter}3:{$dedEndLetter}3");
        $sheet->getStyle("{$dedStartLetter}3:{$dedEndLetter}3")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_CENTER);
        $sheet->getStyle("{$dedStartLetter}3:{$dedEndLetter}3")->getFont()->setBold(true);

        foreach ($headers as $colIndex => $label) {
            $colLetter = Coordinate::stringFromColumnIndex($colIndex + 1);
            $sheet->setCellValue($colLetter.'4', $label);
            $sheet->getStyle($colLetter.'4')->getFont()->setBold(true);
            $sheet->getStyle($colLetter.'4')->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setARGB('FFEFEFEF');
            $sheet->getStyle($colLetter.'4')->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN);
        }

        $rowIdx = 5;
        $totalColCount = count($headers);
        $bankColIdx = $totalColCount;

        foreach ($summary['rows'] as $row) {
            $vacAndComm = round((float) $row['vacation_amount'] + (float) $row['commissions_amount'], 2);
            $bankDisplay = trim(($row['bank_name'] ? $row['bank_name'].' · ' : '').($row['bank_account_number'] ?? ''));

            $rowValues = [
                $row['row_number'],
                $row['name'],
                $row['employee_code'] ?? '',
                $row['biweekly_salary'],
                $row['overtime_amount'],
                $vacAndComm,
                $row['subtotal'],
            ];

            if ($hasPresets) {
                $presetMap = $row['preset_deductions'] ?? [];
                foreach ($deductionColumns as $col) {
                    $rowValues[] = round((float) ($presetMap[$col['id']] ?? 0), 2);
                }
            } else {
                $rowValues[] = $row['ihss_deduction'];
                $rowValues[] = $row['isr_deduction'];
                $rowValues[] = $row['rap_deduction'];
            }

            $rowValues[] = $row['loan_advance_deduction'] + $row['late_deduction'];
            if ($showUnmappedOther) {
                $rowValues[] = $hasPresets ? ($row['unmapped_other_deductions'] ?? 0) : ($row['other_deductions'] ?? 0);
            }
            $rowValues[] = $row['total_deductions'];
            $rowValues[] = $row['net_pay'];
            $rowValues[] = $bankDisplay;

            foreach ($rowValues as $idx => $val) {
                $colNum = $idx + 1;
                $colLetter = Coordinate::stringFromColumnIndex($colNum);
                $sheet->setCellValue($colLetter.$rowIdx, $val);
                if ($colNum >= 4 && $colNum < $bankColIdx) {
                    $sheet->getStyle($colLetter.$rowIdx)->getNumberFormat()->setFormatCode('#,##0.00');
                }
            }
            $sheet->getStyle("A{$rowIdx}:{$lastColLetter}{$rowIdx}")->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN);

            $rowIdx++;
        }

        // Totals Row
        $totals = $summary['totals'];
        $totalValues = [
            4 => $totals['biweekly_salary'],
            5 => $totals['overtime_amount'],
            6 => round($totals['vacation_amount'] + $totals['commissions_amount'], 2),
            7 => $totals['subtotal'],
        ];
        $colCursor = 8;
        if ($hasPresets) {
            $presetTotals = $totals['preset_deductions'] ?? [];
            foreach ($deductionColumns as $col) {
                $totalValues[$colCursor++] = round((float) ($presetTotals[$col['id']] ?? 0), 2);
            }
        } else {
            $totalValues[$colCursor++] = $totals['ihss_deduction'];
            $totalValues[$colCursor++] = $totals['isr_deduction'];
            $totalValues[$colCursor++] = $totals['rap_deduction'];
        }
        $totalValues[$colCursor++] = round($totals['loan_advance_deduction'] + $totals['late_deduction'], 2);
        if ($showUnmappedOther) {
            $totalValues[$colCursor++] = $hasPresets ? ($totals['unmapped_other_deductions'] ?? 0) : ($totals['other_deductions'] ?? 0);
        }
        $totalValues[$colCursor++] = $totals['total_deductions'];
        $totalValues[$colCursor] = $totals['net_pay'];

        $sheet->setCellValue('B'.$rowIdx, 'TOTALES');
        foreach ($totalValues as $colNum => $val) {
            $colLetter = Coordinate::stringFromColumnIndex($colNum);
            $sheet->setCellValue($colLetter.$rowIdx, $val);
            $sheet->getStyle($colLetter.$rowIdx)->getNumberFormat()->setFormatCode('#,##0.00');
        }

        $sheet->getStyle("A{$rowIdx}:{$lastColLetter}{$rowIdx}")->getFont()->setBold(true);
        $sheet->getStyle("A{$rowIdx}:{$lastColLetter}{$rowIdx}")->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_MEDIUM);

        // Footnotes
        $rowIdx += 2;
        $footnotes = $summary['footnotes'];
        $notesLines = [
            '* Lps. '.number_format((float) $footnotes['overtime_total'], 2).' Pago de Trabajo Extra del período',
        ];
        if ($hasPresets) {
            $presetTotals = $totals['preset_deductions'] ?? [];
            foreach ($deductionColumns as $col) {
                $presetAmt = round((float) ($presetTotals[$col['id']] ?? 0), 2);
                if ($presetAmt > 0 || in_array($col['type'], ['ihss', 'isr', 'rap'], true)) {
                    $notesLines[] = '* Lps. '.number_format($presetAmt, 2).' Deducción Planilla — '.$col['name'];
                }
            }
        } else {
            $notesLines[] = '* Lps. '.number_format((float) $footnotes['ihss_total'], 2).' Deducción Planilla del IHSS a Empleados';
            $notesLines[] = '* Lps. '.number_format((float) $footnotes['rap_total'], 2).' Deducción Planilla del RAP a Empleados';
            $notesLines[] = '* Lps. '.number_format((float) $footnotes['isr_total'], 2).' Deducción Retención en la Fuente (I.S.R.) Empleados';
        }
        foreach ($footnotes['deduction_items'] as $item) {
            $notesLines[] = '* Lps. '.number_format((float) $item['amount'], 2).' Deducción a '.$item['user_name'].' por '.$item['label'].($item['date_formatted'] ? ' el día '.$item['date_formatted'] : '');
        }
        foreach ($notesLines as $line) {
            $sheet->setCellValue('B'.$rowIdx, $line);
            $sheet->getStyle('B'.$rowIdx)->getFont()->setBold(true)->setSize(10);
            $rowIdx++;
        }

        for ($c = 1; $c <= $totalColCount; $c++) {
            $sheet->getColumnDimension(Coordinate::stringFromColumnIndex($c))->setAutoSize(true);
        }

        // Sheet 2: Dispersión Bancaria
        $bankSheet = $spreadsheet->createSheet();
        $bankSheet->setTitle('Dispersión Bancaria');
        $bankHeaders = ['No.', 'Empleado', 'Código', 'Banco', 'Tipo de Cuenta', 'Número de Cuenta', 'Total a Depositar'];
        foreach ($bankHeaders as $i => $h) {
            $col = Coordinate::stringFromColumnIndex($i + 1);
            $bankSheet->setCellValue($col.'1', $h);
            $bankSheet->getStyle($col.'1')->getFont()->setBold(true);
        }

        $bRow = 2;
        foreach ($summary['rows'] as $row) {
            $bankSheet->setCellValue('A'.$bRow, $row['row_number']);
            $bankSheet->setCellValue('B'.$bRow, $row['name']);
            $bankSheet->setCellValue('C'.$bRow, $row['employee_code'] ?? '');
            $bankSheet->setCellValue('D'.$bRow, $row['bank_name'] ?? 'Sin banco');
            $bankSheet->setCellValue('E'.$bRow, $row['bank_account_type'] ?? 'N/A');
            $bankSheet->setCellValue('F'.$bRow, $row['bank_account_number'] ?? '');
            $bankSheet->setCellValue('G'.$bRow, $row['net_pay']);
            $bankSheet->getStyle('G'.$bRow)->getNumberFormat()->setFormatCode('#,##0.00');
            $bRow++;
        }

        foreach (range('A', 'G') as $col) {
            $bankSheet->getColumnDimension($col)->setAutoSize(true);
        }

        $tempFile = tempnam(sys_get_temp_dir(), 'payroll_').'.xlsx';
        $writer = new Xlsx($spreadsheet);
        $writer->save($tempFile);

        return $tempFile;
    }

    /**
     * Genera la exportación CSV (UTF-8 con BOM) de la planilla del rango seleccionado.
     *
     * @param  array<string, mixed>  $summary
     */
    public function generateCsv(array $summary): string
    {
        $tempFile = tempnam(sys_get_temp_dir(), 'payroll_csv_').'.csv';
        $handle = fopen($tempFile, 'w');
        fwrite($handle, "\xEF\xBB\xBF");

        $deductionColumns = $summary['deduction_columns'] ?? [];
        $hasPresets = count($deductionColumns) > 0;
        $showUnmappedOther = ! $hasPresets || ((float) ($summary['totals']['unmapped_other_deductions'] ?? 0) > 0);

        $csvHeaders = [
            'No.',
            'Empleado',
            'Código',
            'Sueldo Quincenal',
            'Horas Extras',
            'Vacaciones',
            'Comisiones',
            'Subtotal',
        ];

        if ($hasPresets) {
            foreach ($deductionColumns as $col) {
                $csvHeaders[] = $col['name'];
            }
        } else {
            $csvHeaders[] = 'IHSS';
            $csvHeaders[] = 'I.S.R.';
            $csvHeaders[] = 'RAP';
        }

        $csvHeaders[] = 'Préstamo / Anticipo';
        if ($showUnmappedOther) {
            $csvHeaders[] = 'Otras Ded.';
        }
        $csvHeaders = array_merge($csvHeaders, [
            'Tardanzas',
            'Total Deducciones',
            'Total a Pagar',
            'Banco',
            'Tipo Cuenta',
            'Número de Cuenta',
        ]);

        fputcsv($handle, $csvHeaders);

        foreach ($summary['rows'] as $row) {
            $csvRow = [
                $row['row_number'],
                $row['name'],
                $row['employee_code'] ?? '',
                number_format((float) $row['biweekly_salary'], 2, '.', ''),
                number_format((float) $row['overtime_amount'], 2, '.', ''),
                number_format((float) $row['vacation_amount'], 2, '.', ''),
                number_format((float) $row['commissions_amount'], 2, '.', ''),
                number_format((float) $row['subtotal'], 2, '.', ''),
            ];

            if ($hasPresets) {
                $presetMap = $row['preset_deductions'] ?? [];
                foreach ($deductionColumns as $col) {
                    $csvRow[] = number_format((float) ($presetMap[$col['id']] ?? 0), 2, '.', '');
                }
            } else {
                $csvRow[] = number_format((float) $row['ihss_deduction'], 2, '.', '');
                $csvRow[] = number_format((float) $row['isr_deduction'], 2, '.', '');
                $csvRow[] = number_format((float) $row['rap_deduction'], 2, '.', '');
            }

            $csvRow[] = number_format((float) $row['loan_advance_deduction'], 2, '.', '');
            if ($showUnmappedOther) {
                $csvRow[] = number_format((float) ($hasPresets ? ($row['unmapped_other_deductions'] ?? 0) : ($row['other_deductions'] ?? 0)), 2, '.', '');
            }
            $csvRow = array_merge($csvRow, [
                number_format((float) $row['late_deduction'], 2, '.', ''),
                number_format((float) $row['total_deductions'], 2, '.', ''),
                number_format((float) $row['net_pay'], 2, '.', ''),
                $row['bank_name'] ?? '',
                $row['bank_account_type'] ?? '',
                $row['bank_account_number'] ?? '',
            ]);

            fputcsv($handle, $csvRow);
        }

        fclose($handle);

        return $tempFile;
    }

    /**
     * Genera el PDF de la planilla general oficial usando Spatie Browsershot.
     *
     * @param  array<string, mixed>  $summary
     */
    public function generateSummaryPdf(array $summary, string $dateFrom, string $dateTo): string
    {
        $defaultLocationId = Setting::query()->where('setting_key', 'default_location_id')->value('setting_value');
        $location = $defaultLocationId ? Location::find($defaultLocationId) : Location::first();

        $periodTitle = $summary['period']['name']
            ?? 'Planilla del '.Carbon::parse($dateFrom)->format('d/m/Y').' al '.Carbon::parse($dateTo)->format('d/m/Y');

        $htmlContent = view('pdf.payroll_summary', [
            'summary' => $summary,
            'periodTitle' => $periodTitle,
            'dateFrom' => $dateFrom,
            'dateTo' => $dateTo,
            'location' => $location,
        ])->render();

        return $this->renderHtmlToPdf($htmlContent, true);
    }

    /**
     * Genera el PDF de la boleta de pago individual de un colaborador.
     *
     * @param  array<string, mixed>  $row
     * @param  array<int, array<string, mixed>>  $deductionColumns
     */
    public function generatePayslipPdf(array $row, string $dateFrom, string $dateTo, array $deductionColumns = []): string
    {
        $defaultLocationId = Setting::query()->where('setting_key', 'default_location_id')->value('setting_value');
        $location = $defaultLocationId ? Location::find($defaultLocationId) : Location::first();

        $htmlContent = view('pdf.payroll_payslip', [
            'row' => $row,
            'deductionColumns' => $deductionColumns,
            'dateFrom' => $dateFrom,
            'dateTo' => $dateTo,
            'location' => $location,
        ])->render();

        return $this->renderHtmlToPdf($htmlContent, false);
    }

    protected function renderHtmlToPdf(string $htmlContent, bool $landscape): string
    {
        $browsershot = Browsershot::html($htmlContent);

        if (app()->environment('production')) {
            $browsershot->setIncludePath(env('BROWSERSHOT_INCLUDE_PATH', '$PATH:/usr/local/bin:/usr/bin'))
                ->setNodeBinary(env('BROWSERSHOT_NODE_BINARY', '/usr/local/bin/node'))
                ->setNpmBinary(env('BROWSERSHOT_NPM_BINARY', '/usr/local/bin/npm'))
                ->setChromePath(env('BROWSERSHOT_CHROME_PATH', '/usr/bin/google-chrome-stable'));
        } elseif (env('PUPPETEER_EXECUTABLE_PATH')) {
            $browsershot->setChromePath(env('PUPPETEER_EXECUTABLE_PATH'));
        }

        $browsershot->addChromiumArguments([
            'disable-crash-reporter',
            'disable-dev-shm-usage',
            'no-sandbox',
        ])
            ->noSandbox()
            ->margins(10, 10, 10, 10)
            ->format('Letter');

        if ($landscape) {
            $browsershot->landscape();
        }

        return $browsershot->pdf();
    }
}
