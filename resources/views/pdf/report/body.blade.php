<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Reporte de Espécimen {{ $specimen->sequence_code }}</title>
    <style>
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        html, body, div, p, span, h1, h2, h3, h4, h5, h6, ul, ol, li, table, tr, th, td, blockquote, img {
            margin: 0;
            padding: 0;
            border: 0;
        }

        .section-content > *:first-child {
            margin-top: 0 !important;
        }

        a, a:visited, a:hover, a:active {
            color: inherit !important;
            text-decoration: none !important;
            pointer-events: none !important;
            cursor: text !important;
        }

 
        @page {
            size: 215.9mm 279.4mm;
            margin: 0;
        }

        body {
            font-family: Arial, Helvetica, sans-serif;
            font-size: 2.78mm;
            color: #1f2937;
            line-height: 3.97mm;
            background-color: #ffffff;
            margin: 0mm;
            padding: 0mm;
            -webkit-print-color-adjust: exact;
        }

        /* Explicit Page Container for high-fidelity paginated reports */
        .report-page {
            width: 215.9mm;
            height: 279.4mm;
            padding: 12mm 15mm 12mm 15mm;
            position: relative;
            box-sizing: border-box;
            page-break-after: always;
            overflow: hidden;
            background-color: #ffffff;
        }

        .report-page:last-child {
            page-break-after: avoid;
        }

        /* Content height budget (adjusted to 208.90mm) */
        .page-content {
            width: 100%;
            height: 208.90mm;
            display: flex;
            flex-direction: column;
            justify-content: flex-start;
        }

        /* Header styling (normal flow inside page) */
        header.report-header {
            width: 100%;
            height: 27.0mm;
            margin-bottom: 2.5mm;
        }

        .header-table {
            width: 100%;
            display: flex;
            justify-content: center;
            align-items: flex-start;
            margin-bottom: 0.53mm;
            position: relative;
            margin-top: -4mm;
        }

        .header-logo-cell {
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
        }

        .header-logo-img {
            height: 16mm;
            width: auto;
            margin-left: auto;
            margin-right: auto;
			margin-top: -4mm;
			margin-bottom: 2mm;
        }
		.report-pre-title {
			font-size: 2.5mm;
			line-height: 5mm;
			text-align: center;
			font-style: italic;
		}

        .header-qr-cell {
            position: absolute;
            left: 0;
            top: 0;
            width: 20mm;
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            overflow: visible;
        }

        .qr-instruction-text {
            font-size: 1.75mm;
            line-height: 2.2mm;
            color: #6b7280;
            text-align: center;
            margin-bottom: 0.8mm;
            font-weight: 500;
        }

        .header-qr-img {
            width: 20mm;
            height: 20mm;
            object-fit: contain;
            border: none;
			overflow: visible;
        }

        .header-qr-placeholder {
            width: 20mm;
            height: 20mm;
            border: 0.4mm dashed #9ca3af;
            border-radius: 1mm;
            background-color: #f9fafb;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 2.2mm;
            color: #9ca3af;
            font-weight: 600;
            line-height: 20mm;
            text-align: center;
        }

        .header-code-cell {
            position: absolute;
            right: 0;
            top: 0;
        }

        .specimen-badge {
            background-color: #f3f4f6;
            border: 0.26mm solid #d1d5db;
            color: #374151;
            font-family: monospace;
            font-weight: 800;
            font-size: 2.91mm;
            padding: 1.06mm 2.12mm;
            border-radius: 1.06mm;
            display: inline-block;
        }

        .report-title {
            text-align: center;
            font-size: 4.23mm;
            font-weight: 700;
            color: #000000;
            margin-top: 0.53mm;
            margin-bottom: 0.79mm;
            letter-spacing: 0.13mm;
            padding-bottom: 3.18mm;
        }

        .header-divider {
            width: 100%;
            height: 0.53mm;
            background-color: #000000;
            margin-top: 0.53mm;
        }

        /* Footer styling (absolute at the bottom of page box) */
        footer.report-footer {
            position: absolute;
            bottom: 5mm;
            left: 15mm;
            right: 15mm;
            height: 24mm;
        }

        .footer-divider {
            width: 100%;
            height: 0.53mm;
            background-color: #000000;
            margin-bottom: 0.79mm;
        }

        .confidentiality-notice {
            text-align: center;
            font-size: 3.18mm;
            font-weight: 600;
            color: #374151;
            margin-bottom: 1.59mm;
        }

        .footer-contact-table {
            width: 100%;
            border-collapse: collapse;
        }

        .contact-col {
            width: 25%;
            vertical-align: middle;
            font-size: 3.18mm;
            color: #4b5563;
        }

        .contact-icon {
            font-size: 3.70mm;
            margin-right: 0.79mm;
            color: #1e3a8a;
        }

        .page-number-box {
            position: absolute;
            bottom: 4mm;
            left: 0mm;
            font-size: 3.18mm;
            font-weight: 600;
            color: #4b5563;
        }

        /* Patient Metadata Card */
        .patient-card {
            width: 100%;
            border: 0.26mm solid #bfdbfe;
            border-radius: 1.59mm;
            background-color: #eff6ff;
            margin-bottom: 2.97mm;
            padding: 2.65mm 3.70mm;
            border-collapse: collapse;
        }

        .patient-card td {
            padding: 1.32mm 2.12mm;
            vertical-align: top;
            font-size: 3.44mm;
            line-height: 4.80mm;
        }

        .patient-card strong {
            color: #1e3a8a;
            font-weight: 600;
        }

        /* Section titles */
        .section-header-title {
            font-size: 2.91mm;
            font-weight: 700;
            color: #000000;
            margin-top: 2.65mm;
            margin-bottom: 1.32mm;
            text-transform: uppercase;
            line-height: 3.97mm;
            height: 3.97mm;
        }

        /* Content Styling */
        .section-content {
            font-size: 2.82mm;
            color: #1f2937;
            text-align: justify;
            margin-bottom: 0mm;
            line-height: 3.53mm;
        }

        .section-content p, .section-content h1, .section-content h2, .section-content h3, .section-content h4, .section-content h5, .section-content h6, .section-content ul, .section-content ol, .section-content li, .section-content table, .section-content tr, .section-content th, .section-content td {
            margin: 0;
            padding: 0;
        }

        .section-content p {
            margin-bottom: 1.98mm;
            text-align: justify;
            line-height: 3.53mm;
            font-size: 2.82mm;
            min-height: 3.53mm;
        }

        .section-content ul {
            list-style-type: disc;
            padding-left: 6.35mm;
            margin-bottom: 1.98mm;
        }

        .section-content ul[data-list-style-type="disc"] {
            list-style-type: disc;
        }

        .section-content ul[data-list-style-type="circle"] {
            list-style-type: circle;
        }

        .section-content ul[data-list-style-type="square"] {
            list-style-type: square;
        }

        .section-content ul[data-list-style-type="dash"],
        .section-content ul[data-list-style-type="checkmark"],
        .section-content ul[data-list-style-type="arrow"] {
            list-style-type: none !important;
        }

        .section-content ul[data-list-style-type="dash"] > li,
        .section-content ul[data-list-style-type="checkmark"] > li,
        .section-content ul[data-list-style-type="arrow"] > li {
            position: relative;
        }

        .section-content ul[data-list-style-type="dash"] > li::before {
            content: "–";
            position: absolute;
            left: -4.2mm;
        }

        .section-content ul[data-list-style-type="checkmark"] > li::before {
            content: "✓";
            position: absolute;
            left: -4.2mm;
            color: #10b981;
        }

        .section-content ul[data-list-style-type="arrow"] > li::before {
            content: "➢";
            position: absolute;
            left: -4.2mm;
        }

        .section-content ul[data-list-style-type="none"] {
            list-style-type: none;
        }

        .section-content ol {
            list-style-type: decimal;
            padding-left: 6.35mm;
            margin-bottom: 1.98mm;
        }

        .section-content,
        .section-content ul,
        .section-content ol,
        .section-content li {
            font-size: 2.82mm; /* 8pt */
        }

        .section-content li {
            margin-bottom: 0.80mm;
            line-height: 3.53mm;
        }

        .section-content li:last-child {
            margin-bottom: 0mm;
        }

        .section-content li p,
        .section-content ul p,
        .section-content ol p {
            margin: 0 !important;
            margin-bottom: 0 !important;
            line-height: inherit !important;
            font-size: 2.82mm !important;
            min-height: 0 !important;
        }

        .section-content h1 {
            font-size: 4.23mm;
            font-weight: 700;
            margin-top: 3.97mm;
            margin-bottom: 2.65mm;
            color: #111827;
            line-height: 5.29mm;
        }

        .section-content h2 {
            font-size: 3.70mm;
            font-weight: 600;
            margin-top: 1.59mm;
            margin-bottom: 1.59mm;
            color: #1f2937;
            line-height: 4.76mm;
        }

        .section-content h3 {
            font-size: 3.18mm;
            font-weight: 600;
            margin-top: 1.98mm;
            margin-bottom: 1.98mm;
            color: #374151;
            line-height: 3.97mm;
        }

        .section-content h4 {
            font-size: 2.91mm;
            font-weight: 600;
            margin-top: 1.32mm;
            margin-bottom: 1.32mm;
            color: #4b5563;
            line-height: 3.97mm;
        }

        .section-content u {
            text-decoration: underline;
        }

        .section-content s, .section-content del {
            text-decoration: line-through;
        }

        .section-content mark {
            background-color: #fef08a;
            color: inherit;
            border-radius: 0.53mm;
            padding: 0mm 0.53mm;
        }

        .section-content blockquote {
            border-left: 0.79mm solid #d1d5db;
            padding-left: 4.23mm;
            color: #6b7280;
            font-style: italic;
            margin: 1.32mm 0mm;
        }

        .section-content code {
            background: #f3f4f6;
            border-radius: 0.79mm;
            padding: 0.1em 0.3em;
            font-size: 0.85em;
            font-family: monospace;
        }

        .section-content .align-left {
            text-align: left;
        }

        .section-content .align-center {
            text-align: center;
        }

        .section-content .align-right {
            text-align: right;
        }

        .section-content .align-justify {
            text-align: justify;
        }

        .section-content table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 1.32mm;
            margin-bottom: 2.65mm;
        }

        .section-content table th, .section-content table td {
            border: 0.26mm solid #d1d5db;
            padding: 1.06mm 1.59mm;
            font-size: 2.51mm;
            text-align: left;
            line-height: 3.97mm;
        }

        .section-content table th p,
        .section-content table td p,
        .section-content table p {
            margin: 0 !important;
            line-height: inherit !important;
            font-size: inherit !important;
        }

        .section-content table th {
            background-color: #f3f4f6;
            font-weight: 600;
        }

        .section-content img {
            max-width: 100%;
            height: auto;
            border-radius: 1.06mm;
            margin-top: 0.50mm;
            margin-bottom: 0.50mm;
            display: block;
        }

        /* ── Image Alignment ── */
        .section-content img[style*="text-align: center"],
        .section-content img.align-center {
            margin-left: auto;
            margin-right: auto;
            display: block;
        }

        .section-content img[style*="text-align: right"],
        .section-content img.align-right {
            margin-left: auto;
            margin-right: 0;
            display: block;
        }

        .section-content img[style*="text-align: left"],
        .section-content img.align-left {
            margin-left: 0;
            margin-right: auto;
            display: block;
        }

        .image-wrapper {
            display: block;
            width: fit-content;
            max-width: 100%;
        }

        .image-wrapper.align-center {
            margin-left: auto !important;
            margin-right: auto !important;
        }

        .image-wrapper.align-left {
            margin-left: 0 !important;
            margin-right: auto !important;
        }

        .image-wrapper.align-right {
            margin-left: auto !important;
            margin-right: 0 !important;
        }

        .section-content div[data-type="image-grid"] {
            display: flex;
            flex-wrap: nowrap;
            gap: 1.50mm;
            margin-top: 1.00mm;
            margin-bottom: 1.00mm;
            width: 100%;
            border: 0.26mm solid #e2e8f0;
            border-radius: 2.12mm;
            padding: 1.00mm;
            background-color: rgba(248, 250, 252, 0.1);
        }

        .section-content div[data-type="image-grid"].align-center {
            margin-left: auto !important;
            margin-right: auto !important;
        }

        .section-content div[data-type="image-grid"].align-left {
            margin-left: 0 !important;
            margin-right: auto !important;
        }

        .section-content div[data-type="image-grid"].align-right {
            margin-left: auto !important;
            margin-right: 0 !important;
        }

        .section-content div[data-type="image-grid"] img {
            object-fit: cover;
            border-radius: 1.06mm;
            margin: 0 auto;
            display: block;
        }

        .section-content .image-caption,
        .section-content .gallery-image-caption,
        .section-content figcaption {
            font-size: 8.5pt;
            color: #64748b;
            text-align: center;
            margin-top: 1.00mm;
            font-style: italic;
            line-height: 1.2;
        }

        /* Pathologist Signature Block */
        .signature-block-container {
            margin-top: 3.97mm;
            text-align: center;
            line-height: 3.97mm;
        }

        .signature-line {
            width: 58.21mm;
            border-top: 0.40mm solid #4b5563;
            margin: 0 auto 1.32mm auto;
        }

        .pathologist-name {
            font-size: 2.65mm;
            font-weight: 700;
            color: #1f2937;
            text-transform: uppercase;
        }

        .pathologist-title {
            font-size: 2.25mm;
            color: #4b5563;
            font-weight: 500;
            text-transform: uppercase;
        }

        .date-signature {
            font-size: 2.38mm;
            font-weight: 600;
            color: #374151;
            margin-top: 1.32mm;
        }
    </style>
</head>
<body>

    @php
        $isEnglishHeaderFooter = (bool) ($report->english_header_footer ?? false);
    @endphp
    @foreach($pages as $index => $pageBlocks)
        <div class="report-page">
            
            @include('pdf.report.header')

            <div class="page-content">
                @foreach($pageBlocks as $block)
                    @if($block['type'] === 'patient-card')
                        <table class="patient-card">
                            <tr>
                                <td style="width: 50%;">
                                    <strong>{{ $isEnglishHeaderFooter ? 'Name:' : 'Nombre:' }}</strong> {{ $customer->name ?? ($isEnglishHeaderFooter ? 'N/A' : 'N/C') }}<br>
                                    @php
                                        $custAge = $customer->age ?? null;
                                        $custAgeUnit = $customer->age_unit ?? 'years';
                                        $ageUnitLabel = $isEnglishHeaderFooter
                                            ? match($custAgeUnit) {
                                                'days' => ((int)$custAge === 1 ? 'day' : 'days'),
                                                'months' => ((int)$custAge === 1 ? 'month' : 'months'),
                                                default => ((int)$custAge === 1 ? 'year' : 'years'),
                                            }
                                            : match($custAgeUnit) {
                                                'days' => ((int)$custAge === 1 ? 'día' : 'días'),
                                                'months' => ((int)$custAge === 1 ? 'mes' : 'meses'),
                                                default => ((int)$custAge === 1 ? 'año' : 'años'),
                                            };
                                        $naLabel = $isEnglishHeaderFooter ? 'N/A' : 'N/C';
                                    @endphp
                                    <strong>{{ $isEnglishHeaderFooter ? 'Age:' : 'Edad:' }}</strong> {{ $custAge ?? $naLabel }} {{ $custAge && $custAge > 0 ? $ageUnitLabel : '' }} &nbsp;&nbsp;&nbsp; <strong>{{ $isEnglishHeaderFooter ? 'Sex:' : 'Sexo:' }}</strong> {{ in_array(strtolower($customer->gender ?? ''), ['m', 'masculino', 'hombre']) ? 'M' : (in_array(strtolower($customer->gender ?? ''), ['f', 'femenino', 'mujer']) ? 'F' : (in_array(strtolower($customer->gender ?? ''), ['o', 'otro']) ? 'O' : $naLabel)) }}<br>
                                    <strong>{{ $isEnglishHeaderFooter ? 'Referring Physician:' : 'Remitente:' }}</strong> {{ $referrer->name ?? $naLabel }}<br>
                                    <strong>{{ $isEnglishHeaderFooter ? 'Hospital/Clinic:' : 'Hospital/Clínica:' }}</strong> {{ $referrer->notes ?? '' }}
                                </td>
                                <td style="width: 50%; padding-left: 12px;">
                                    <strong>{{ $isEnglishHeaderFooter ? 'Diagnosis:' : 'Diagnóstico:' }}</strong> {{ $specimen->diagnosis ?? '' }}<br>
                                    <strong>{{ $isEnglishHeaderFooter ? 'Anatomic Site:' : 'Sitio Anatómico:' }}</strong> {{ $specimen->anatomic_site ?? 'N/A' }}<br>
									<strong>{{ $isEnglishHeaderFooter ? 'Collection Date:' : 'Fecha de la toma:' }}</strong> {{ $specimen->sample_collection_date_na ? $naLabel : ($specimen->sample_collection_date ? \Carbon\Carbon::parse($specimen->sample_collection_date)->format($isEnglishHeaderFooter ? 'm/d/Y' : 'd/m/Y') : $naLabel) }}<br>
									<strong>{{ $isEnglishHeaderFooter ? 'Reception Date:' : 'Fecha de Recepción:' }}</strong> {{ $report->report_date ? \Carbon\Carbon::parse($report->report_date)->format($isEnglishHeaderFooter ? 'm/d/Y' : 'd/m/Y') : $naLabel }}
                                </td>
                            </tr>
                        </table>
                    @elseif($block['type'] === 'section-header')
                        <div class="section-header-title">{{ $block['title'] }}</div>
                    @elseif($block['type'] === 'html' || $block['type'] === 'paragraph' || $block['type'] === 'list' || $block['type'] === 'table' || $block['type'] === 'image' || $block['type'] === 'heading')
                        <div class="{!! $block['class'] ?? 'section-content' !!}">
                            {!! $block['html'] !!}
                        </div>
                    {{--
                    @elseif($block['type'] === 'cuttings-summary')
                        <div class="cuttings-summary" style="margin-top: 2.0mm; margin-bottom: 2.0mm; font-size: 2.51mm; line-height: 3.97mm; text-align: justify; font-family: inherit; font-weight: normal;">
                            <u>Cortes</u>: {{ str_replace('Cortes: ', '', $block['text']) }}
                        </div>
                    @elseif($block['type'] === 'new-cuttings-summary')
                        <div class="cuttings-summary" style="margin-top: 2.0mm; margin-bottom: 2.0mm; font-size: 2.51mm; line-height: 3.97mm; text-align: justify; font-family: inherit; font-weight: normal;">
                            <u>Nuevos Cortes</u>: {{ str_replace('Nuevos Cortes: ', '', $block['text']) }}
                        </div>
                    --}}
                    @elseif($block['type'] === 'signature')
                        @if($specimen->users->isNotEmpty())
                            <div class="signatures-container" style="display: flex; flex-direction: column; gap: 4mm; margin-top: 4mm; align-items: center; width: 100%;">
                                @php
                                    $chunks = $specimen->users->chunk(2);
                                @endphp

                                @foreach($chunks as $row)
                                    <div class="signature-row" style="display: flex; justify-content: center; align-items: flex-end; gap: 15mm; width: 100%;">
                                        @foreach($row as $pathologist)
                                            <div class="signature-item" style="width: 58.21mm; text-align: center; display: flex; flex-direction: column; align-items: center;">
                                                @if(!empty($pathologist->signature_base64))
                                                    <img src="{{ $pathologist->signature_base64 }}" style="max-height: 16mm; max-width: 100%; width: auto; margin-bottom: 2mm; display: block;" />
                                                @else
                                                    <div style="height: 18mm;"></div>
                                                @endif
                                                <div class="signature-line" style="width: 100%; border-top: 0.40mm solid #4b5563; margin-bottom: 1.32mm;"></div>
                                                <div class="pathologist-name" style="font-size: 2.65mm; font-weight: 700; color: #1f2937; text-transform: uppercase;">{{ $pathologist->name }}</div>
                                                @if(!empty($pathologist->signature_subtext))
                                                    @foreach(array_filter(array_map('trim', explode("\n", $pathologist->signature_subtext))) as $subtextLine)
                                                        <div class="pathologist-title" style="font-size: 2.25mm; color: #4b5563; font-weight: 500; text-transform: uppercase; line-height: 3.0mm;">{{ $subtextLine }}</div>
                                                    @endforeach
                                                @else
                                                    <div class="pathologist-title" style="font-size: 2.25mm; color: #4b5563; font-weight: 500; text-transform: uppercase;">{{ $pathologist->role ? $pathologist->role->name : 'PATOLOGÍA ONCOLÓGICA' }}</div>
                                                @endif
                                                <div class="date-signature" style="font-size: 2.38mm; font-weight: 600; color: #374151; margin-top: 1.32mm;">{{ $isEnglishHeaderFooter ? 'DATE:' : 'FECHA:' }} {{ $report->finalization_date ? \Carbon\Carbon::parse($report->finalization_date)->format($isEnglishHeaderFooter ? 'm/d/y' : 'd/m/y') : 'N/A' }}</div>
                                            </div>
                                        @endforeach
                                    </div>
                                @endforeach
                            </div>
                        @endif
                    @endif
                @endforeach
            </div>

            @include('pdf.report.footer', ['pageNum' => $index + 1, 'totalPages' => count($pages)])

        </div>
    @endforeach

</body>
</html>
