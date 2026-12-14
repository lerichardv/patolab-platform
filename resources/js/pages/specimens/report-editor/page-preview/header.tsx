import React from 'react';

export interface HeaderProps {
    specimen: {
        sequence_code: string;
        report?: {
            report_validation_qr_code?: string | null;
        } | null;
        report_validation_qr_code?: string | null;
    };
    pageNum?: number;
    englishHeaderFooter?: boolean;
}

export default function Header({
    specimen,
    pageNum,
    englishHeaderFooter = false,
}: HeaderProps) {
    const qrCodePath =
        specimen.report?.report_validation_qr_code ??
        specimen.report_validation_qr_code;
    const qrCodeUrl = qrCodePath
        ? qrCodePath.startsWith('http') || qrCodePath.startsWith('/')
            ? qrCodePath
            : `/storage/${qrCodePath}`
        : null;

    return (
        <div
            style={{
                width: '100%',
                height: '27.0mm',
                marginBottom: '2.5mm',
            }}
        >
            <div
                style={{
                    width: '100%',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'flex-start',
                    marginBottom: '0.53mm',
                    position: 'relative',
                    marginTop: '-4mm',
                }}
            >
                {/* Left Side: Authenticity QR Code / Dashed Square Placeholder */}
                <div
                    style={{
                        position: 'absolute',
                        left: '0mm',
                        top: '0mm',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        width: '20mm',
                        overflow: 'visible',
                    }}
                >
                    <span
                        style={{
                            fontSize: '1.75mm',
                            lineHeight: '2.2mm',
                            color: '#6b7280',
                            textAlign: 'center',
                            marginBottom: '0.8mm',
                            fontWeight: 500,
                        }}
                    >
                        {englishHeaderFooter
                            ? 'Scan to validate report authenticity'
                            : 'Escanee para validar la autenticidad del informe'}
                    </span>
                    {qrCodeUrl ? (
                        <img
                            src={qrCodeUrl}
                            alt={
                                englishHeaderFooter
                                    ? 'Validation QR'
                                    : 'QR de Validación'
                            }
                            style={{
                                width: '20mm',
                                height: '20mm',
                                objectFit: 'contain',
                                border: 'none',
                                overflow: 'visible',
                            }}
                        />
                    ) : (
                        <div
                            style={{
                                width: '20mm',
                                height: '20mm',
                                border: '0.4mm dashed #9ca3af',
                                borderRadius: '1mm',
                                backgroundColor: '#f9fafb',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <span
                                style={{
                                    fontSize: '2.2mm',
                                    color: '#9ca3af',
                                    fontWeight: 600,
                                }}
                            >
                                QR
                            </span>
                        </div>
                    )}
                </div>

                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                    }}
                >
                    <img
                        style={{
                            maxHeight: '16mm',
                            width: 'auto',
                            marginBottom: '1.06mm',
                            marginLeft: 'auto',
                            marginRight: 'auto',
                        }}
                        src="/images/patolab-logo-horizontal-full.png"
                        alt="Logo PatoLab"
                        onError={(e) => {
                            e.currentTarget.style.display = 'none';
                            const fallback = document.getElementById(
                                `preview-logo-text-fallback-${pageNum ?? 1}`,
                            );

                            if (fallback) {
                                fallback.style.display = 'block';
                            }
                        }}
                    />
                </div>
                <div
                    style={{
                        position: 'absolute',
                        right: '0mm',
                        top: '0mm',
                    }}
                >
                    <div
                        style={{
                            backgroundColor: '#f3f4f6',
                            border: '0.26mm solid #d1d5db',
                            color: '#374151',
                            fontFamily: 'monospace',
                            fontWeight: 800,
                            fontSize: '2.91mm',
                            padding: '1.06mm 2.12mm',
                            borderRadius: '1.06mm',
                            display: 'inline-block',
                        }}
                    >
                        {englishHeaderFooter ? 'No.' : 'N°'}{' '}
                        {specimen.sequence_code}
                    </div>
                </div>
            </div>

            <div
                style={{
                    textAlign: 'center',
                    fontSize: '2.5mm',
                    fontStyle: 'italic',
                }}
            >
                {englishHeaderFooter
                    ? 'Diagnostic quality at your service'
                    : 'Calidad diagnóstica a su servicio'}
            </div>

            <div
                style={{
                    textAlign: 'center',
                    fontSize: '4.23mm',
                    fontWeight: 700,
                    color: '#000000',
                    marginTop: '0.63mm',
                    marginBottom: '0.69mm',
                    letterSpacing: '0.13mm',
                    paddingBottom: '3.18mm',
                    textTransform: 'uppercase',
                }}
            >
                {englishHeaderFooter
                    ? 'ANATOMIC PATHOLOGY REPORT'
                    : 'INFORME DE ANATOMÍA PATOLÓGICA'}
            </div>
            <div
                style={{
                    width: '100%',
                    height: '0.53mm',
                    backgroundColor: '#000000',
                    marginTop: '0.53mm',
                }}
            />
        </div>
    );
}
