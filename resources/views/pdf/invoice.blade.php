<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Factura {{ $invoice->full_invoice_number }}</title>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap');
        
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            font-family: 'Outfit', sans-serif;
            font-size: 11px;
            color: #333333;
            line-height: 1.3;
            padding: 10px;
            background-color: #ffffff;
        }

        .header-container {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 12px;
        }

        .logo-section {
            width: 68%;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
        }

        .logo-img {
            max-width: 280px;
            height: auto;
			margin-bottom: 10px;
        }

        .info-section {
            width: 100%;
            text-align: left;
            padding: 0;
            margin-top: 4px;
        }

        .company-name {
            font-size: 11px;
            font-weight: 700;
            color: #1e3a8a;
            margin-bottom: 2px;
        }

        .company-details {
            font-size: 9px;
            color: #4b5563;
        }

        .factura-box {
            width: 28%;
            border: 1px solid #3b82f6;
            border-radius: 8px;
            overflow: hidden;
        }

        .factura-box-header {
            background-color: #3b82f6;
            color: #ffffff;
            font-size: 13px;
            font-weight: 700;
            text-align: center;
            padding: 6px;
        }

        .factura-box-body {
            padding: 8px;
            font-size: 9px;
        }

        .factura-row {
            display: flex;
            justify-content: space-between;
            margin-bottom: 3px;
        }

        .factura-row span:first-child {
            font-weight: 600;
        }

        .cliente-section {
            margin-bottom: 12px;
        }

        .section-header {
            background-color: #3b82f6;
            color: #ffffff;
            font-size: 12px;
            font-weight: 700;
            text-align: center;
            padding: 3px;
            border-radius: 4px;
            margin-bottom: 4px;
        }

        .cliente-grid {
            display: grid;
            grid-template-columns: 1fr 1fr 1fr;
            gap: 6px;
            padding: 5px 10px;
            border: 1px solid #e5e7eb;
            border-radius: 6px;
            background-color: #f9fafb;
        }

        .cliente-grid.has-specimen {
            border-color: #bfdbfe;
            background-color: #eff6ff;
        }

        .cliente-item {
            font-size: 10px;
        }

        .cliente-item strong {
            font-weight: 600;
            color: #374151;
        }

        .table-section {
            margin-bottom: 12px;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            font-size: 10px;
        }

        th {
            background-color: #f59e0b;
            color: #ffffff;
            font-weight: 600;
            text-align: left;
            padding: 5px;
            font-size: 10px;
        }

        td {
            padding: 5px;
            border-bottom: 1px solid #e5e7eb;
        }

        .text-right {
            text-align: right;
        }

        .totals-section {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-top: 8px;
        }

        .totals-left {
            width: 55%;
            font-size: 10px;
            font-weight: 600;
            color: #1f2937;
            padding-top: 5px;
        }

        .totals-right {
            width: 40%;
        }

        .total-row {
            display: flex;
            justify-content: space-between;
            font-size: 9.5px;
            margin-bottom: 2px;
            color: #4b5563;
        }

        .total-row.final-total {
            font-size: 13px;
            font-weight: 700;
            color: #000000;
            border-top: 1px solid #374151;
            padding-top: 4px;
            margin-top: 4px;
        }

        .footer-section {
            margin-top: 15px;
            font-size: 9px;
            color: #6b7280;
            position: relative;
        }

        .exigela-text {
            font-weight: 600;
            margin-bottom: 4px;
        }

        .correlatives {
            margin-bottom: 8px;
        }

        .correlative-item {
            margin-bottom: 2px;
        }

        .stamp-container {
            display: flex;
            justify-content: center;
            gap: 15px;
            margin-top: 15px;
            align-items: center;
        }

        .pagado-stamp {
            border: 3px double #10b981;
            color: #10b981;
            font-size: 24px;
            font-weight: 800;
            padding: 4px 15px;
            border-radius: 4px;
            transform: rotate(-5deg);
            letter-spacing: 2px;
            opacity: 0.85;
        }

        .original-copia {
            text-align: center;
            font-size: 9px;
            font-weight: 600;
            margin-top: 20px;
            color: #374151;
        }

        .tagline {
            text-align: center;
            font-style: italic;
            font-size: 11px;
            font-weight: 600;
            color: #1e3a8a;
            margin-top: 15px;
        }

        .round-seal {
            width: 110px;
            height: auto;
            opacity: 0.8;
        }

        .specimen-section {
            margin-bottom: 12px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 6px 12px;
            border: 1px solid #bfdbfe;
            border-radius: 8px;
            background-color: #eff6ff;
        }

        .specimen-info {
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            text-align: right;
        }

        .specimen-title {
            font-size: 9px;
            text-transform: uppercase;
            font-weight: 700;
            color: #3b82f6;
            margin-bottom: 2px;
            letter-spacing: 0.5px;
        }

        .specimen-value {
            font-size: 12px;
            font-weight: 600;
            color: #1e3a8a;
        }

        .specimen-code-container {
            text-align: left;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
        }

        .specimen-code-badge {
            font-family: monospace;
            font-size: 13px;
            font-weight: 800;
            color: #1e3a8a;
            display: inline-block;
        }


    </style>
</head>
<body>

    <div class="header-container">
        <div class="logo-section">
            @if(file_exists(public_path('images/patolab-logo-horizontal-full.png')))
                <img class="logo-img" src="{{ public_path('images/patolab-logo-horizontal-full.png') }}" alt="Logo PatoLab">
            @else
                <div style="font-size: 20px; font-weight: 800; color: #1e3a8a;">PatoLab</div>
            @endif
            <div class="info-section">
                <div class="company-name">Castro Urbina Y Asociados S. De R.L.</div>
                <div class="company-details">
                    Barrio los Andes: 7, 12-13 Calle Avenida, Sector N.O., Casa NO.: 105, Departamento: Cortes, Municipio: San Pedro Sula<br>
                    Teléfono: 25106502 | Celular: 94428529<br>
                    Correo: info@patolab.org
                </div>
            </div>
        </div>
        <div class="factura-box">
            <div class="factura-box-header">Factura</div>
            <div class="factura-box-body">
                @if($invoice->full_invoice_number)
                <div class="factura-row">
                    <span>Nº Factura:</span>
                    <span>{{ $invoice->full_invoice_number }}</span>
                </div>
                <div class="factura-row">
                    <span>Fecha:</span>
                    <span>{{ ($invoice->invoice_date ?? $invoice->created_at)->format('d/m/Y h:i a') }}</span>
                </div>
                @if($caiRange)
                <div class="factura-row" style="flex-direction: column;">
                    <span style="margin-bottom: 1px;">CAI:</span>
                    <span style="font-size: 7.5px; word-break: break-all; color: #4b5563;">{{ $caiRange->cai }}</span>
                </div>
                @endif
                <div class="factura-row">
                    <span>RTN:</span>
                    <span>{{ $location->rtn ?? '' }}</span>
                </div>
                @if($caiRange)
                <div class="factura-row" style="flex-direction: column;">
                    <span>Rango Autorizado:</span>
                    <span style="color: #4b5563;">
                        Desde: {{ $caiRange->full_prefix . str_pad($caiRange->start_number, 8, '0', STR_PAD_LEFT) }}<br>
                        Hasta: {{ $caiRange->full_prefix . str_pad($caiRange->end_number, 8, '0', STR_PAD_LEFT) }}
                    </span>
                </div>
                <div class="factura-row">
                    <span>Fecha Activación:</span>
                    <span>{{ \Carbon\Carbon::parse($caiRange->created_at)->format('Y-m-d') }}</span>
                </div>
                <div class="factura-row">
                    <span>Fecha Límite:</span>
                    <span>{{ \Carbon\Carbon::parse($caiRange->deadline)->format('Y-m-d') }}</span>
                </div>
                @endif
                <div class="factura-row">
                    <span>Factura:</span>
                    <span style="text-transform: capitalize;">{{ ($invoice->invoice_type === 'social security' || $invoice->payment_type !== 'credit' || (float) $invoice->total_paid >= (float) $invoice->total || ($invoice->creditRelation && (float) $invoice->creditRelation->amount_remaining <= 0)) ? ($invoice->payment_type === 'check' ? 'Cheque' : ($invoice->payment_type === 'mixed' ? 'Contado (Mixto)' : 'Contado')) : 'Crédito' }}</span>
                </div>
                @else
                <div class="factura-row">
                    <span>Crédito ID:</span>
                    <span>#{{ $invoice->credit_payment_id ?? ($invoice->creditRelation ? $invoice->creditRelation->id : '') }}</span>
                </div>
                <div class="factura-row">
                    <span>Fecha:</span>
                    <span>{{ ($invoice->invoice_date ?? $invoice->created_at)->format('d/m/Y h:i a') }}</span>
                </div>
                <div class="factura-row">
                    <span>RTN:</span>
                    <span>{{ $location->rtn ?? '' }}</span>
                </div>
                <div class="factura-row">
                    <span>Factura:</span>
                    <span style="text-transform: capitalize;">Crédito</span>
                </div>
                @endif
            </div>
        </div>
    </div>

    <div class="cliente-section">
        <div class="section-header">
            @if($invoice->is_group)
                Cliente Facturación (Grupo)
            @elseif($invoice->specimen && $invoice->specimen->sequence_code)
                Cliente y Muestra
            @else
                Cliente
            @endif
        </div>
        <div class="cliente-grid {{ !$invoice->is_group && $invoice->specimen && $invoice->specimen->sequence_code ? 'has-specimen' : '' }}">
            @if(!$invoice->is_group && $invoice->specimen && $invoice->specimen->sequence_code)
                <div style="grid-column: span 2; display: flex; flex-direction: column; align-items: flex-start;">
                    <span class="specimen-title">Código de Muestra</span>
                    <span class="specimen-code-badge">{{ $invoice->specimen->sequence_code }}</span>
                    <span style="font-size: 10px; color: #4b5563; margin-top: 2px;">{{ $invoice->specimen->type->name }}</span>
                </div>
                <div style="text-align: right; align-self: center; display: flex; flex-direction: column; align-items: flex-end;">
                    <span class="specimen-title">Fecha estimada del resultado</span>
                    <span class="specimen-value" style="font-size: 13px; font-weight: 800; color: #1e3a8a; background-color: #fff5a8ff; padding: 1px 4px; border-radius: 4px; display: inline-block; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
                        {{ $invoice->specimen->expected_finalization_date ? $invoice->specimen->expected_finalization_date->format('d/m/Y') : 'N/A' }}
                    </span>
                    <span style="font-size: 9.5px; font-weight: 800; color: #1e3a8a; background-color: #fff5a8ff; padding: 1px 4px; border-radius: 4px; display: inline-block; -webkit-print-color-adjust: exact; print-color-adjust: exact; margin-top: 2px;">A partir de las 4:00 pm</span>
                </div>
                <div style="grid-column: span 3; border-top: 1px solid #bfdbfe; margin: 4px 0;"></div>
            @endif

            <div class="cliente-item" style="grid-column: span 3; margin-top: 2px;">
                <strong>Nombre:</strong> {{ $customer->name }}
            </div>
            <div class="cliente-item">
                <strong>ID/RTN:</strong> {{ $customer->id_number }}
            </div>
            <div class="cliente-item">
                <strong>Teléfono:</strong> {{ $customer->phone ?? '0' }}
            </div>
            <div class="cliente-item">
                @if(!empty($customer->email))
                    <strong>Correo:</strong> {{ $customer->email }}
                @endif
            </div>
        </div>
    </div>

    <div class="table-section">
        <table>
            <thead>
                <tr>
                    <th style="width: 8%">Nº</th>
                    <th style="width: 50%">Nombre Producto / Servicio</th>
                    <th style="width: 10%">Cantidad</th>
                    <th style="width: 10%" class="text-right">Precio</th>
                    <th style="width: 10%" class="text-right">Descuento</th>
                    <th style="width: 12%" class="text-right">Importe</th>
                </tr>
            </thead>
            <tbody>
                @php
                    $itemsList = [];
                    $rawItems = collect();

                    if ($invoice->invoiceSpecimens && $invoice->invoiceSpecimens->isNotEmpty()) {
                        $rawItems = $invoice->invoiceSpecimens;
                    } elseif ($invoice->groupSpecimens && $invoice->groupSpecimens->isNotEmpty()) {
                        $rawItems = $invoice->groupSpecimens;
                    }

                    if ($rawItems->isNotEmpty()) {
                        foreach ($rawItems as $item) {
                            $specimen = $item->specimen;
                            $qty = max(1, (int) ($item->quantity ?? 1));
                            $examName = $item->examination->name ?? ($specimen?->examination?->name ?? 'Examen');
                            $typeName = $specimen?->type?->name ?? '';
                            $sequenceCode = $specimen?->sequence_code ?? '';
                            $patientName = $specimen?->customerRelation?->name ?? ($customer->name ?? 'Paciente');
                            $itemPrice = (float) $item->amount;
                            $itemDiscount = (float) $item->discount;
                            $itemSubtotal = (float) $item->subtotal;

                            $itemsList[] = [
                                'type_name' => $typeName,
                                'sequence_code' => $sequenceCode,
                                'patient_name' => $patientName,
                                'name' => $examName,
                                'quantity' => $qty,
                                'price' => $itemPrice,
                                'discount' => $itemDiscount,
                                'total' => $itemSubtotal,
                                'age_discount_type' => $item->age_discount_type,
                                'age_discount_amount' => (float) ($item->age_discount_amount ?? 0),
                                'additional_discount_enabled' => (bool) $item->additional_discount_enabled,
                                'additional_discount' => (float) ($item->additional_discount ?? 0),
                            ];
                        }
                    } elseif (isset($groupSpecimens) && count($groupSpecimens) > 0) {
                        foreach ($groupSpecimens as $gSpec) {
                            $parts = explode(' - ', $gSpec['exam_name'] ?? '');
                            $examPart = count($parts) > 1 ? $parts[1] : ($gSpec['exam_name'] ?? 'Análisis');
                            $typeName = count($parts) > 1 ? $parts[0] : '';
                            $qty = max(1, (int) ($gSpec['quantity'] ?? 1));
                            $price = (float) ($gSpec['price'] ?? 0);
                            $disc = (float) ($gSpec['discount'] ?? 0);
                            $sub = max(0.0, ($price * $qty) - $disc);

                            $itemsList[] = [
                                'type_name' => $typeName,
                                'sequence_code' => $gSpec['sequence_code'] ?? '',
                                'patient_name' => $gSpec['patient_name'] ?? ($customer->name ?? 'Paciente'),
                                'name' => $examPart,
                                'quantity' => $qty,
                                'price' => $price,
                                'discount' => $disc,
                                'total' => $sub,
                                'age_discount_type' => $gSpec['age_discount_type'] ?? null,
                                'age_discount_amount' => (float) ($gSpec['age_discount_amount'] ?? 0),
                                'additional_discount_enabled' => ! empty($gSpec['additional_discount_enabled']),
                                'additional_discount' => (float) ($gSpec['additional_discount'] ?? 0),
                            ];
                        }
                    } else {
                        // Single specimen fallback without invoice_specimens pivot rows
                        $specimen = $invoice->specimen;
                        if ($specimen) {
                            $typeName = $specimen->type->name ?? '';
                            $patientName = $customer->name ?? 'Paciente';
                            $sequenceCode = $specimen->sequence_code ?? '';

                            $exams = $specimen->examinations && $specimen->examinations->isNotEmpty()
                                ? $specimen->examinations
                                : collect([$examination ?? $specimen->examination]);

                            $qty = (int) ($invoice->quantity ?? 1);
                            $examsCount = max(1, $exams->count());

                            foreach ($exams as $ex) {
                                if ($ex) {
                                    $itemsList[] = [
                                        'type_name' => $typeName,
                                        'sequence_code' => $sequenceCode,
                                        'patient_name' => $patientName,
                                        'name' => $ex->name ?? 'Análisis',
                                        'quantity' => $qty,
                                        'price' => (float) $invoice->amount / $examsCount,
                                        'discount' => (float) $invoice->discount / $examsCount,
                                        'total' => (float) $invoice->total / $examsCount,
                                        'age_discount_type' => $invoice->age_discount_type,
                                        'age_discount_amount' => (float) $invoice->age_discount_amount / $examsCount,
                                        'additional_discount_enabled' => false,
                                        'additional_discount' => 0.00,
                                    ];
                                }
                            }
                        }
                    }
                    $rowNum = 1;
                @endphp

                @foreach($itemsList as $item)
                    @php
                        $qty = (int) ($item['quantity'] ?? 1);
                        if ($qty <= 0) {
                            $qty = 1;
                        }
                        $rowPrice = (float) $item['price'];
                        $rowDiscount = (float) $item['discount'];
                        $rowTotal = (float) $item['total'];
                    @endphp
                    <tr>
                        <td style="vertical-align: middle; padding: 6px 4px;">{{ $rowNum++ }}</td>
                        <td style="vertical-align: middle; padding: 6px 4px;">
                            @if(!empty($item['type_name']))
                                <div style="font-size: 7.5px; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.3px; line-height: 1; margin-bottom: 2px;">
                                    {{ $item['type_name'] }}
                                </div>
                            @endif

                            <div style="font-weight: 500; font-size: 10px; color: #1f2937; line-height: 1.2;">
                                {{ $item['name'] }}
                            </div>

                            @if(!empty($item['age_discount_type']) && (float)($item['age_discount_amount'] ?? 0) > 0)
                                <div style="font-size: 7.5px; color: #059669; margin-top: 1px; font-weight: 500;">
                                    * Descuento {{ $item['age_discount_type'] === 'third' ? 'Tercera Edad' : 'Cuarta Edad' }}: - L. {{ number_format($item['age_discount_amount'], 2) }}
                                </div>
                            @endif
                            @if(!empty($item['additional_discount_enabled']) && (float)($item['additional_discount'] ?? 0) > 0)
                                <div style="font-size: 7.5px; color: #059669; margin-top: 1px; font-weight: 500;">
                                    * Descuento Adicional: - L. {{ number_format($item['additional_discount'] * ($qty > 1 ? $qty : 1), 2) }}
                                    @if($qty > 1)
                                        (L. {{ number_format($item['additional_discount'], 2) }} c/u)
                                    @endif
                                </div>
                            @endif

                            @if($invoice->is_group || (isset($isGroup) && $isGroup))
                                <div style="font-size: 8px; color: #4b5563; margin-top: 3px;">
                                    Paciente: {{ $item['patient_name'] }}
                                    @if(!empty($item['sequence_code']))
                                        &nbsp;|&nbsp; Muestra: <span style="font-family: monospace; font-weight: bold; color: #1e3a8a; background-color: #eff6ff; border: 1px solid #bfdbfe; padding: 0px 3px; border-radius: 2px;">{{ $item['sequence_code'] }}</span>
                                    @endif
                                </div>
                            @endif
                        </td>
                        <td style="vertical-align: middle; padding: 6px 4px;">{{ $qty }}</td>
                        <td class="text-right" style="vertical-align: middle; padding: 6px 4px;">L. {{ number_format($rowPrice, 2) }}</td>
                        <td class="text-right" style="vertical-align: middle; padding: 6px 4px;">L. {{ number_format($rowDiscount, 2) }}</td>
                        <td class="text-right" style="vertical-align: middle; padding: 6px 4px;">L. {{ number_format($rowTotal, 2) }}</td>
                    </tr>
                @endforeach

                @if($invoice->specimen && $invoice->specimen->products && $invoice->specimen->products->isNotEmpty())
                    @foreach($invoice->specimen->products as $product)
                        @php
                            $prodQty = max(1, (int) ($product->pivot->quantity ?? 1));
                            $prodPrice = (float) ($product->pivot->price ?? 0);
                            $prodTotal = $prodQty * $prodPrice;
                        @endphp
                        <tr>
                            <td style="vertical-align: middle; padding: 6px 4px;">{{ $rowNum++ }}</td>
                            <td style="vertical-align: middle; padding: 6px 4px;">
                                <div style="font-size: 7.5px; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.3px; line-height: 1; margin-bottom: 2px;">
                                    Insumo / Material Médico
                                </div>
                                <div style="font-weight: 500; font-size: 10px; color: #1f2937; line-height: 1.2;">
                                    {{ $product->name }}
                                </div>
                            </td>
                            <td style="vertical-align: middle; padding: 6px 4px;">{{ $prodQty }}</td>
                            <td class="text-right" style="vertical-align: middle; padding: 6px 4px;">L. {{ number_format($prodPrice, 2) }}</td>
                            <td class="text-right" style="vertical-align: middle; padding: 6px 4px;">L. 0.00</td>
                            <td class="text-right" style="vertical-align: middle; padding: 6px 4px;">L. {{ number_format($prodTotal, 2) }}</td>
                        </tr>
                    @endforeach
                @endif

                @if((float)($invoice->custom_amount ?? 0) > 0)
                    <tr>
                        <td>{{ $rowNum++ }}</td>
                        <td>
                            <div style="font-weight: bold; font-size: 10px; color: #1f2937;">{{ $invoice->custom_amount_reason ?? 'Cargo Adicional Personalizado' }}</div>
                            <div style="font-size: 8px; color: #4b5563; margin-top: 2px;">
                                Servicios
                            </div>
                        </td>
                        <td>1</td>
                        <td class="text-right">L. {{ number_format($invoice->custom_amount, 2) }}</td>
                        <td class="text-right">L. 0.00</td>
                        <td class="text-right">L. {{ number_format($invoice->custom_amount, 2) }}</td>
                    </tr>
                @endif
            </tbody>
        </table>
    </div>

    <div class="totals-section">
        <div class="totals-left">
            <div style="margin-bottom: 12px;">{{ $totalWords }}</div>

            <div style="font-size: 8px; font-weight: normal; color: #374151; line-height: 1.3; text-align: left; margin-bottom: 16px;">
                <div style="font-weight: 700; color: #1f2937; margin-bottom: 2px;">
                    Autorización para el tratamiento y divulgación de información médica
                </div>
                <div style="margin-bottom: 5px;">
                    El paciente o su representante autoriza a PatoLab a utilizar sus datos para fines diagnósticos y administrativos y a entregar informes y material solo a personas o instituciones autorizadas y registradas al ingreso de la muestra, conforme a las normas de confidencialidad y protección de datos.
                </div>
                <div style="font-weight: 700; color: #1f2937; margin-bottom: 2px;">
                    Tiempos estimados de entrega de material solicitado (en caso de ser requerido):
                </div>
                <div style="margin-bottom: 2px;">
                    Bloques de parafina: <span style="font-weight: 700; color: #1f2937; background-color: #fef08a; padding: 0px 3px; border-radius: 2px; -webkit-print-color-adjust: exact; print-color-adjust: exact;">4 días hábiles</span>
                </div>
                <div style="margin-bottom: 2px;">
                    Láminas de biopsias pequeñas: <span style="font-weight: 700; color: #1f2937; background-color: #fef08a; padding: 0px 3px; border-radius: 2px; -webkit-print-color-adjust: exact; print-color-adjust: exact;">5 días hábiles</span>
                    <div>(por requerir escaneo previo del material para documentación interna).</div>
                </div>
                <div style="margin-top: 3px;">
                    Resecciones, biopsias radicales y piezas grandes: <span style="font-weight: 700; color: #1f2937; background-color: #fef08a; padding: 0px 3px; border-radius: 2px; -webkit-print-color-adjust: exact; print-color-adjust: exact;">solo se entregan bloques.</span>
                </div>
            </div>

            <div style="margin-top: 20px; text-align: left;">
                <div style="border-top: 1px solid #9ca3af; width: 220px; display: inline-block; margin-bottom: 3px;"></div>
                <div style="font-size: 8.5px; font-weight: 600; color: #374151;">
                    Firma Paciente/Representante: {{ $customer->name }}
                </div>
            </div>
        </div>
        <div class="totals-right">
            <div class="total-row">
                <span>Importe:</span>
                <span>L. {{ number_format($invoice->amount, 2) }}</span>
            </div>
            <div class="total-row">
                <span>Descuentos y Rebajas Otorgados:</span>
                <span>L. {{ number_format($invoice->discount, 2) }}</span>
            </div>
            <div class="total-row">
                <span>Sub-Total:</span>
                <span>L. {{ number_format($invoice->subtotal, 2) }}</span>
            </div>
            <div class="total-row">
                <span>Importe Exonerado:</span>
                <span>L. {{ number_format($invoice->tax_exempt_amount, 2) }}</span>
            </div>
            <div class="total-row">
                <span>Importe Exento:</span>
                <span>L. {{ number_format($invoice->exempt_amount, 2) }}</span>
            </div>
            <div class="total-row">
                <span>Importe Gravado 15%:</span>
                <span>L. 0.00</span>
            </div>
            <div class="total-row">
                <span>Importe Gravado 18%:</span>
                <span>L. 0.00</span>
            </div>
            <div class="total-row">
                <span>ISV 15%:</span>
                <span>L. 0.00</span>
            </div>
            <div class="total-row">
                <span>ISV 18%:</span>
                <span>L. 0.00</span>
            </div>
            <div class="total-row final-total">
                <span>Total:</span>
                <span>L. {{ number_format($invoice->total, 2) }}</span>
            </div>
            @if($invoice->payment_type === 'mixed' && $invoice->payments && $invoice->payments->isNotEmpty())
            <div style="margin-top: 6px; padding-top: 4px; border-top: 1px dashed #cbd5e1; font-size: 8px; color: #334155; text-align: left;">
                <div style="font-weight: bold; margin-bottom: 2px;">Detalle de Pagos:</div>
                @foreach($invoice->payments as $p)
                <div style="display: flex; justify-content: space-between; margin-bottom: 1px;">
                    <span>
                        • {{ ucfirst($p->payment_method) }}
                        @if($p->transferBank) ({{ $p->transferBank->name }}) @endif
                        @if($p->transfer_authorization_code) [Ref: {{ $p->transfer_authorization_code }}] @endif
                        @if($p->card_last_4) [**** {{ $p->card_last_4 }}] @endif
                        @if($p->check_number) [Cheque #: {{ $p->check_number }}] @endif
                    </span>
                    <span style="font-family: monospace; font-weight: bold;">L. {{ number_format($p->amount, 2) }}</span>
                </div>
                @endforeach
            </div>
            @endif
        </div>
    </div>

    <div class="footer-section">
        <div class="exigela-text">La factura es beneficio de todos "Exíjala"</div>
        <div class="correlatives">
            <div class="correlative-item">Nº correlativo de orden de compra exenta _________________________</div>
            <div class="correlative-item">Nº correlativo constancia de registro Exonerado ___________________</div>
            <div class="correlative-item">Nº identificativo del registro de la SAG ________________________</div>
        </div>

        <div class="stamp-container">
            @if(file_exists(public_path('images/sello.png')))
                <img class="round-seal" src="{{ public_path('images/sello.png') }}" alt="Sello PatoLab">
            @endif

            @if($invoice->invoice_type === 'cancelled')
                <div class="pagado-stamp" style="border-color: #ef4444; color: #ef4444;">CANCELADO</div>
            @elseif($invoice->payment_type !== 'credit' || $invoice->invoice_type === 'social security' || (float) $invoice->total_paid >= (float) $invoice->total || ($invoice->creditRelation && (float) $invoice->creditRelation->amount_remaining <= 0))
                <div class="pagado-stamp">PAGADO</div>
            @else
                <div class="pagado-stamp" style="border-color: #ef4444; color: #ef4444;">AL CRÉDITO</div>
            @endif
        </div>

        <div class="original-copia">
            Original: Cliente &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Copia: Emisor
        </div>
        <div class="tagline">Calidad Diagnóstica A Su Servicio</div>
    </div>

</body>
</html>
