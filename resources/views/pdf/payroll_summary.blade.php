<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <style>
        body { font-family: Arial, sans-serif; font-size: 10px; color: #111827; margin: 0; padding: 10px; }
        .header { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 12px; border-bottom: 2px solid #1A3A8A; padding-bottom: 8px; }
        .brand { font-size: 20px; font-weight: 800; color: #1A3A8A; }
        .subtitle { font-size: 10px; color: #4B5563; }
        .title { font-size: 14px; font-weight: 700; text-decoration: underline; margin-top: 6px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th, td { border: 1px solid #374151; padding: 5px 4px; }
        th { background-color: #F3F4F6; font-weight: 700; text-align: center; font-size: 9.5px; }
        .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .center { text-align: center; }
        .bold { font-weight: 700; }
        .signature-col { width: 120px; min-width: 120px; }
        .signature-cell { vertical-align: bottom; padding: 4px 6px; height: 26px; }
        .signature-line { border-bottom: 1px solid #9CA3AF; height: 18px; width: 100%; }
        .totals-row td { background-color: #F9FAFB; font-weight: 700; border-top: 2px solid #111827; border-bottom: 2px solid #111827; }
        .footnotes { margin-top: 14px; font-size: 10px; line-height: 1.5; }
        .footnotes p { margin: 2px 0; font-weight: 700; }
    </style>
</head>
<body>
    <div class="header">
        <div>
            <div class="brand">PatoLab</div>
            <div class="subtitle">{{ $location?->name ?? 'Laboratorio de Patología & Citología' }}</div>
            <div class="title">{{ $periodTitle }}</div>
        </div>
        <div class="subtitle">
            Generado el {{ now()->format('d/m/Y h:i A') }}
        </div>
    </div>

    @php
        $deductionColumns = $summary['deduction_columns'] ?? [];
        $hasPresets = count($deductionColumns) > 0;
        $t = $summary['totals'];
        $showUnmappedOther = ! $hasPresets || ((float) ($t['unmapped_other_deductions'] ?? 0) > 0);
        $deductionColspan = ($hasPresets ? count($deductionColumns) : 3) + 1 + ($showUnmappedOther ? 1 : 0) + 1;
    @endphp
    <table>
        <thead>
            <tr>
                <th rowspan="2" style="width: 28px;">No.</th>
                <th rowspan="2">Nombre del Empleado</th>
                <th rowspan="2">Sueldo Quincenal</th>
                <th rowspan="2">Horas Extras</th>
                <th rowspan="2">Vac. / Comis.</th>
                <th rowspan="2">Subtotal</th>
                <th colspan="{{ $deductionColspan }}">DEDUCCIONES</th>
                <th rowspan="2">Total a Pagar</th>
                <th rowspan="2">Cuenta Bancaria</th>
                <th rowspan="2" class="signature-col">Firma del Empleado</th>
            </tr>
            <tr>
                @if ($hasPresets)
                    @foreach ($deductionColumns as $col)
                        <th>{{ $col['name'] }}</th>
                    @endforeach
                @else
                    <th>IHSS</th>
                    <th>I.S.R.</th>
                    <th>RAP</th>
                @endif
                <th>Prést./Antic.</th>
                @if ($showUnmappedOther)
                    <th>Otras Ded.</th>
                @endif
                <th>Total Ded.</th>
            </tr>
        </thead>
        <tbody>
            @foreach ($summary['rows'] as $row)
                @php
                    $vacAndComm = (float) $row['vacation_amount'] + (float) $row['commissions_amount'];
                    $loansAndLate = (float) $row['loan_advance_deduction'] + (float) $row['late_deduction'];
                    $presetMap = $row['preset_deductions'] ?? [];
                @endphp
                <tr>
                    <td class="center">{{ $row['row_number'] }}</td>
                    <td>{{ $row['name'] }}</td>
                    <td class="num">{{ $row['biweekly_salary'] > 0 ? number_format($row['biweekly_salary'], 2) : '' }}</td>
                    <td class="num">{{ $row['overtime_amount'] > 0 ? number_format($row['overtime_amount'], 2) : '' }}</td>
                    <td class="num">{{ $vacAndComm > 0 ? number_format($vacAndComm, 2) : '' }}</td>
                    <td class="num">{{ number_format($row['subtotal'], 2) }}</td>
                    @if ($hasPresets)
                        @foreach ($deductionColumns as $col)
                            @php $presetVal = (float) ($presetMap[$col['id']] ?? 0); @endphp
                            <td class="num">{{ $presetVal > 0 ? number_format($presetVal, 2) : '' }}</td>
                        @endforeach
                    @else
                        <td class="num">{{ $row['ihss_deduction'] > 0 ? number_format($row['ihss_deduction'], 2) : '' }}</td>
                        <td class="num">{{ $row['isr_deduction'] > 0 ? number_format($row['isr_deduction'], 2) : '' }}</td>
                        <td class="num">{{ $row['rap_deduction'] > 0 ? number_format($row['rap_deduction'], 2) : '' }}</td>
                    @endif
                    <td class="num">{{ $loansAndLate > 0 ? number_format($loansAndLate, 2) : '' }}</td>
                    @if ($showUnmappedOther)
                        @php $otherVal = (float) ($hasPresets ? ($row['unmapped_other_deductions'] ?? 0) : ($row['other_deductions'] ?? 0)); @endphp
                        <td class="num">{{ $otherVal > 0 ? number_format($otherVal, 2) : '' }}</td>
                    @endif
                    <td class="num">{{ $row['total_deductions'] > 0 ? number_format($row['total_deductions'], 2) : '' }}</td>
                    <td class="num bold">{{ number_format($row['net_pay'], 2) }}</td>
                    <td class="center">{{ $row['bank_account_number'] ?? '—' }}</td>
                    <td class="signature-col signature-cell"><div class="signature-line"></div></td>
                </tr>
            @endforeach
            @php $presetTotals = $t['preset_deductions'] ?? []; @endphp
            <tr class="totals-row">
                <td></td>
                <td>TOTALES</td>
                <td class="num">{{ number_format($t['biweekly_salary'], 2) }}</td>
                <td class="num">{{ number_format($t['overtime_amount'], 2) }}</td>
                <td class="num">{{ number_format($t['vacation_amount'] + $t['commissions_amount'], 2) }}</td>
                <td class="num">{{ number_format($t['subtotal'], 2) }}</td>
                @if ($hasPresets)
                    @foreach ($deductionColumns as $col)
                        <td class="num">{{ number_format((float) ($presetTotals[$col['id']] ?? 0), 2) }}</td>
                    @endforeach
                @else
                    <td class="num">{{ number_format($t['ihss_deduction'], 2) }}</td>
                    <td class="num">{{ number_format($t['isr_deduction'], 2) }}</td>
                    <td class="num">{{ number_format($t['rap_deduction'], 2) }}</td>
                @endif
                <td class="num">{{ number_format($t['loan_advance_deduction'] + $t['late_deduction'], 2) }}</td>
                @if ($showUnmappedOther)
                    <td class="num">{{ number_format((float) ($hasPresets ? ($t['unmapped_other_deductions'] ?? 0) : ($t['other_deductions'] ?? 0)), 2) }}</td>
                @endif
                <td class="num">{{ number_format($t['total_deductions'], 2) }}</td>
                <td class="num">{{ number_format($t['net_pay'], 2) }}</td>
                <td></td>
                <td></td>
            </tr>
        </tbody>
    </table>

    @php $f = $summary['footnotes']; @endphp
    <div class="footnotes">
        <p>* Lps. {{ number_format($f['overtime_total'], 2) }} Pago de Trabajo Extra del período</p>
        @if ($hasPresets)
            @foreach ($deductionColumns as $col)
                @php $presetAmt = (float) ($presetTotals[$col['id']] ?? 0); @endphp
                @if ($presetAmt > 0 || in_array($col['type'], ['ihss', 'isr', 'rap'], true))
                    <p>* Lps. {{ number_format($presetAmt, 2) }} Deducción Planilla — {{ $col['name'] }}</p>
                @endif
            @endforeach
        @else
            <p>* Lps. {{ number_format($f['ihss_total'], 2) }} Deducción Planilla del IHSS a Empleados</p>
            <p>* Lps. {{ number_format($f['rap_total'], 2) }} Deducción Planilla del RAP a Empleados</p>
            <p>* Lps. {{ number_format($f['isr_total'], 2) }} Deducción Retención en la Fuente (I.S.R.) Empleados</p>
        @endif
        @foreach ($f['deduction_items'] as $item)
            <p>* Lps. {{ number_format($item['amount'], 2) }} Deducción a {{ $item['user_name'] }} por {{ $item['label'] }} @if($item['date_formatted']) el día {{ $item['date_formatted'] }} @endif</p>
        @endforeach
    </div>
</body>
</html>
