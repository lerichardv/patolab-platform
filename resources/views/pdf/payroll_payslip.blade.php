<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <style>
        body { font-family: Arial, sans-serif; font-size: 12px; color: #111827; padding: 20px; }
        .header { display: flex; justify-content: space-between; border-bottom: 2px solid #1A3A8A; padding-bottom: 10px; margin-bottom: 16px; }
        .brand { font-size: 22px; font-weight: 800; color: #1A3A8A; }
        .meta { font-size: 11px; color: #4B5563; }
        .box { border: 1px solid #D1D5DB; border-radius: 6px; padding: 12px; margin-bottom: 14px; }
        .grid { display: flex; justify-content: space-between; gap: 16px; }
        .col { flex: 1; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; }
        th, td { border: 1px solid #D1D5DB; padding: 6px 8px; }
        th { background-color: #F3F4F6; text-align: left; font-size: 11px; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
        .net { font-size: 16px; font-weight: 800; color: #1A3A8A; }
    </style>
</head>
<body>
    <div class="header">
        <div>
            <div class="brand">PatoLab</div>
            <div class="meta">{{ $location?->name ?? 'Laboratorio de Patología & Citología' }}</div>
        </div>
        <div style="text-align: right;">
            <strong>Boleta de Pago</strong><br>
            <span class="meta">Período: {{ \Carbon\Carbon::parse($dateFrom)->format('d/m/Y') }} - {{ \Carbon\Carbon::parse($dateTo)->format('d/m/Y') }}</span>
        </div>
    </div>

    <div class="box">
        <strong>Colaborador:</strong> {{ $row['name'] }}
        @if($row['employee_code']) ({{ $row['employee_code'] }}) @endif <br>
        <strong>Banco / Cuenta:</strong> {{ $row['bank_name'] ?? 'N/A' }} · {{ $row['bank_account_type'] ?? 'N/A' }} · {{ $row['bank_account_number'] ?? 'N/A' }}
    </div>

    <div class="grid">
        <div class="col">
            <table>
                <thead>
                    <tr><th colspan="2">Ingresos</th></tr>
                </thead>
                <tbody>
                    <tr><td>Sueldo Quincenal</td><td class="num">L. {{ number_format($row['biweekly_salary'], 2) }}</td></tr>
                    <tr><td>Horas Extras ({{ number_format($row['total_overtime_hours'], 2) }} h)</td><td class="num">L. {{ number_format($row['overtime_amount'], 2) }}</td></tr>
                    <tr><td>Vacaciones ({{ number_format($row['vacation_hours'], 2) }} h)</td><td class="num">L. {{ number_format($row['vacation_amount'], 2) }}</td></tr>
                    <tr><td>Honorarios / Comisiones ({{ $row['commissions_count'] }})</td><td class="num">L. {{ number_format($row['commissions_amount'], 2) }}</td></tr>
                    <tr><th>Subtotal Devengado</th><th class="num">L. {{ number_format($row['subtotal'], 2) }}</th></tr>
                </tbody>
            </table>
        </div>
        <div class="col">
            <table>
                <thead>
                    <tr><th colspan="2">Deducciones</th></tr>
                </thead>
                <tbody>
                    @php
                        $cols = $deductionColumns ?? [];
                        $hasPresetCols = count($cols) > 0;
                        $presetMap = $row['preset_deductions'] ?? [];
                    @endphp
                    @if ($hasPresetCols)
                        @foreach ($cols as $col)
                            @php $presetVal = (float) ($presetMap[$col['id']] ?? 0); @endphp
                            @if ($presetVal > 0 || in_array($col['type'], ['ihss', 'isr', 'rap'], true))
                                <tr><td>{{ $col['name'] }}</td><td class="num">L. {{ number_format($presetVal, 2) }}</td></tr>
                            @endif
                        @endforeach
                        @if (($row['unmapped_other_deductions'] ?? 0) > 0)
                            <tr><td>Otras Deducciones</td><td class="num">L. {{ number_format($row['unmapped_other_deductions'], 2) }}</td></tr>
                        @endif
                    @else
                        <tr><td>IHSS</td><td class="num">L. {{ number_format($row['ihss_deduction'], 2) }}</td></tr>
                        <tr><td>I.S.R. (SAR)</td><td class="num">L. {{ number_format($row['isr_deduction'], 2) }}</td></tr>
                        <tr><td>RAP</td><td class="num">L. {{ number_format($row['rap_deduction'], 2) }}</td></tr>
                        <tr><td>Otras Deducciones</td><td class="num">L. {{ number_format($row['other_deductions'] ?? 0, 2) }}</td></tr>
                    @endif
                    <tr><td>Préstamos / Anticipos</td><td class="num">L. {{ number_format($row['loan_advance_deduction'], 2) }}</td></tr>
                    <tr><td>Llegadas Tarde Penalizadas</td><td class="num">L. {{ number_format($row['late_deduction'], 2) }}</td></tr>
                    <tr><th>Total Deducciones</th><th class="num">L. {{ number_format($row['total_deductions'], 2) }}</th></tr>
                </tbody>
            </table>
        </div>
    </div>

    <div class="box" style="margin-top: 14px; display: flex; justify-content: space-between; align-items: center;">
        <span><strong>Total Neto a Depositar:</strong></span>
        <span class="net">L. {{ number_format($row['net_pay'], 2) }}</span>
    </div>
</body>
</html>
