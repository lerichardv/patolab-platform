<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Stickers de Muestra - Patolab</title>
    <style>
        @if (!empty($arialNarrowBase64))
        @font-face {
            font-family: 'Arial Narrow';
            src: url('data:font/truetype;charset=utf-8;base64,{{ $arialNarrowBase64 }}') format('truetype');
            font-weight: normal;
            font-style: normal;
        }
        @font-face {
            font-family: 'Arial Narrow';
            src: url('data:font/truetype;charset=utf-8;base64,{{ $arialNarrowBase64 }}') format('truetype');
            font-weight: bold;
            font-style: normal;
        }
        @endif

        @page {
            size: 0.9375in 0.9375in landscape;
            margin: 0;
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            font-family: 'Arial Narrow', 'Nimbus Sans L', Arial, sans-serif;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        html, body {
            margin: 0;
            padding: 0;
            background: #ffffff;
            color: #000000;
            width: 0.9375in;
            height: 0.9375in;
        }

        .sticker-page {
            width: 0.9375in;
            height: 0.9375in;
            position: relative;
            overflow: hidden;
            page-break-after: always;
            break-after: page;
            padding: 0.03in 0.015in 0.015in 0.015in;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            justify-content: center;
        }

        .sticker-page:last-child {
            page-break-after: avoid;
            break-after: avoid;
        }

        /* Top Right Cutting Badge */
        .cutting-badge {
            position: absolute;
            top: 0.025in;
            right: 0.015in;
            font-size: 11.5pt;
            font-weight: bold;
            line-height: 0.82;
            color: #000000;
            text-align: right;
            text-transform: uppercase;
            z-index: 10;
            white-space: nowrap;
        }

        .cutting-badge.len-1 {
            font-size: 11.5pt;
            letter-spacing: 0;
        }

        .cutting-badge.len-2 {
            font-size: 9pt;
            letter-spacing: -0.2px;
        }

        .cutting-badge.len-3 {
            font-size: 7.5pt;
            letter-spacing: -0.3px;
        }

        .cutting-badge.len-4 {
            font-size: 6.5pt;
            letter-spacing: -0.35px;
        }

        /* Top Block: Auto-sized 2 to 4 compact lines */
        .top-block {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            justify-content: flex-start;
            gap: 0.01in;
            text-align: left;
            overflow: hidden;
            flex-shrink: 0;
        }

        .line-lab {
            font-size: 5.7pt;
            font-weight: bold;
            line-height: 0.95;
            letter-spacing: -0.2px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            width: 100%;
            text-align: left;
            text-transform: uppercase;
        }

        .has-cutting .line-lab,
        .has-cutting-1 .line-lab {
            max-width: 0.77in;
        }

        .has-cutting-2 .line-lab {
            max-width: 0.73in;
        }

        .has-cutting-3 .line-lab {
            max-width: 0.69in;
        }

        .has-cutting-4 .line-lab {
            max-width: 0.65in;
        }

        .line-biopsy {
            font-size: 7.2pt;
            font-weight: bold;
            line-height: 0.95;
            letter-spacing: -0.15px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            width: 100%;
            text-align: left;
        }

        .line-sequence {
            font-size: 8.5pt;
            font-weight: bold;
            line-height: 0.95;
            letter-spacing: -0.25px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            width: 100%;
            text-align: left;
            text-transform: uppercase;
        }

        .line-marker {
            font-size: 7.0pt;
            font-weight: bold;
            line-height: 0.95;
            letter-spacing: -0.1px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            width: 100%;
            text-align: left;
            text-transform: uppercase;
        }

        /* Bottom Block: QR on left + Patient Name on right */
        .bottom-block {
            width: 100%;
            margin-top: 0.025in;
            display: flex;
            flex-direction: row;
            align-items: center;
            justify-content: flex-start;
            overflow: hidden;
            flex-shrink: 0;
        }

        .qr-wrapper {
            width: 0.42in;
            height: 0.42in;
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0;
            padding: 0;
        }

        .qr-wrapper img {
            width: 100%;
            height: 100%;
            display: block;
            image-rendering: pixelated;
        }

        .lines-4 .qr-wrapper {
            width: 0.42in;
            height: 0.42in;
        }

        .lines-3 .qr-wrapper {
            width: 0.45in;
            height: 0.45in;
        }

        .lines-2 .qr-wrapper {
            width: 0.48in;
            height: 0.48in;
        }

        .patient-wrapper {
            flex: 1;
            min-width: 0;
            margin-left: 0.025in;
            height: 100%;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            justify-content: center;
            overflow: hidden;
            text-align: left;
        }

        .patient-line {
            width: 100%;
            font-size: 6.2pt;
            font-weight: bold;
            line-height: 1.08;
            letter-spacing: -0.25px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            text-align: left;
            color: #000000;
        }

        .lines-3 .patient-line {
            font-size: 6.0pt;
        }

        .lines-2 .patient-line {
            font-size: 5.8pt;
        }
    </style>
</head>
<body>
    @foreach ($labels as $label)
        @php
            $rawCutting = trim((string) ($label['cutting_code'] ?? ''));
            $cLen = !empty($rawCutting) ? min(max(mb_strlen($rawCutting), 1), 4) : 0;
            $hasBiopsy = !empty(trim((string) ($label['biopsy_number'] ?? '')));
            $hasMarker = !empty(trim((string) ($label['marker_name'] ?? '')));
            $lineCount = 2 + ($hasBiopsy ? 1 : 0) + ($hasMarker ? 1 : 0);
        @endphp
        <div class="sticker-page lines-{{ $lineCount }}">
            @if (!empty($rawCutting))
                <div class="cutting-badge len-{{ $cLen }}">{{ strtoupper($rawCutting) }}</div>
            @endif

            <div class="top-block {{ $cLen > 0 ? 'has-cutting has-cutting-' . $cLen : '' }}">
                <div class="line-lab">{{ $label['laboratory_name'] ?? 'Laboratorio Patolab' }}</div>
                @if ($hasBiopsy)
                    <div class="line-biopsy">{{ trim((string) $label['biopsy_number']) }}</div>
                @endif
                <div class="line-sequence">{{ strtoupper($label['code']) }}</div>
                @if ($hasMarker)
                    <div class="line-marker">{{ trim((string) $label['marker_name']) }}</div>
                @endif
            </div>

            <div class="bottom-block">
                <div class="qr-wrapper">
                    <img src="{{ $label['qr_data_uri'] }}" alt="QR" />
                </div>
                <div class="patient-wrapper">
                    <div class="patient-line">{{ $label['name_line_1'] }}</div>
                    <div class="patient-line">{{ $label['name_line_2'] }}</div>
                </div>
            </div>
        </div>
    @endforeach
</body>
</html>
