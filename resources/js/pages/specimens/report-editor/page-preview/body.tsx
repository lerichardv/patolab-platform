import React from 'react';

import { cn } from '@/lib/utils';
import { BlockDebugWrapper } from './debug/block-debug-wrapper';
import type { MeasuredBlock, PreviewSpecimen, PreviewUser } from './types';

export function PatientMetadataCard({
    specimen,
    sampleCollectionDate,
    reportDate,
    englishHeaderFooter = false,
}: {
    specimen: PreviewSpecimen;
    sampleCollectionDate?: string;
    reportDate?: string;
    englishHeaderFooter?: boolean;
}) {
    const naLabel = englishHeaderFooter ? 'N/A' : 'N/C';
    const dateLocale = englishHeaderFooter ? 'en-US' : 'es-HN';

    return (
        <table
            style={{
                width: '100%',
                border: '0.26mm solid #bfdbfe',
                borderRadius: '1.59mm',
                backgroundColor: '#eff6ff',
                marginBottom: '2.97mm',
                padding: '2.65mm 3.70mm',
                borderCollapse: 'collapse',
            }}
            className="shrink-0"
        >
            <tbody>
                <tr>
                    <td
                        style={{
                            width: '50%',
                            padding: '1.32mm 2.12mm',
                            verticalAlign: 'top',
                            fontSize: '3.44mm',
                            lineHeight: '4.80mm',
                            border: 'none',
                        }}
                    >
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter ? 'Name:' : 'Nombre:'}
                        </strong>{' '}
                        {specimen.customer_relation.name}
                        <br />
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter ? 'Age:' : 'Edad:'}
                        </strong>{' '}
                        {specimen.customer_relation.age ?? naLabel}{' '}
                        {specimen.customer_relation.age &&
                        specimen.customer_relation.age > 0
                            ? specimen.customer_relation.age_unit === 'days'
                                ? Number(specimen.customer_relation.age) === 1
                                    ? englishHeaderFooter
                                        ? 'day'
                                        : 'día'
                                    : englishHeaderFooter
                                      ? 'days'
                                      : 'días'
                                : specimen.customer_relation.age_unit ===
                                    'months'
                                  ? Number(specimen.customer_relation.age) === 1
                                      ? englishHeaderFooter
                                          ? 'month'
                                          : 'mes'
                                      : englishHeaderFooter
                                        ? 'months'
                                        : 'meses'
                                  : Number(specimen.customer_relation.age) === 1
                                    ? englishHeaderFooter
                                        ? 'year'
                                        : 'año'
                                    : englishHeaderFooter
                                      ? 'years'
                                      : 'años'
                            : ''}
                        &nbsp;&nbsp;&nbsp;{' '}
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter ? 'Sex:' : 'Sexo:'}
                        </strong>{' '}
                        {['m', 'masculino', 'hombre'].includes(
                            (
                                specimen.customer_relation.gender || ''
                            ).toLowerCase(),
                        )
                            ? 'M'
                            : ['f', 'femenino', 'mujer'].includes(
                                    (
                                        specimen.customer_relation.gender || ''
                                    ).toLowerCase(),
                                )
                              ? 'F'
                              : ['o', 'otro'].includes(
                                      (
                                          specimen.customer_relation.gender ||
                                          ''
                                      ).toLowerCase(),
                                  )
                                ? 'O'
                                : naLabel}
                        <br />
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter
                                ? 'Referring Physician:'
                                : 'Remitente:'}
                        </strong>{' '}
                        {specimen.referrer_relation.name}
                        <br />
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter
                                ? 'Hospital/Clinic:'
                                : 'Hospital/Clínica:'}
                        </strong>{' '}
                        {specimen.referrer_relation.notes}
                    </td>
                    <td
                        style={{
                            width: '50%',
                            padding: '1.32mm 2.12mm 1.32mm 3.18mm',
                            verticalAlign: 'top',
                            fontSize: '3.44mm',
                            lineHeight: '4.80mm',
                            border: 'none',
                        }}
                    >
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter
                                ? 'Diagnosis:'
                                : 'Diagnóstico:'}
                        </strong>{' '}
                        {specimen.diagnosis || ''}
                        <br />
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter
                                ? 'Anatomic Site:'
                                : 'Sitio Anatómico:'}
                        </strong>{' '}
                        {specimen.anatomic_site || 'N/A'}
                        <br />
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter
                                ? 'Collection Date:'
                                : 'Fecha de la toma:'}
                        </strong>{' '}
                        {specimen.sample_collection_date_na
                            ? naLabel
                            : sampleCollectionDate
                              ? new Date(
                                    sampleCollectionDate + 'T00:00:00',
                                ).toLocaleDateString(dateLocale)
                              : naLabel}
                        <br />
                        <strong style={{ color: '#1e3a8a', fontWeight: 600 }}>
                            {englishHeaderFooter
                                ? 'Reception Date:'
                                : 'Fecha de Recepción:'}
                        </strong>{' '}
                        {reportDate
                            ? new Date(
                                  reportDate + 'T00:00:00',
                              ).toLocaleDateString(dateLocale)
                            : naLabel}
                    </td>
                </tr>
            </tbody>
        </table>
    );
}

export function SectionHeader({ title }: { title: string }) {
    return (
        <div
            style={{
                fontSize: '2.91mm',
                fontWeight: 700,
                color: '#000000',
                marginTop: '2.65mm',
                marginBottom: '1.32mm',
                textTransform: 'uppercase',
                lineHeight: '3.97mm',
                height: '3.97mm',
            }}
            className="shrink-0"
        >
            {title}
        </div>
    );
}

export function SignatureBlock({
    users,
    finalizationDate,
    englishHeaderFooter = false,
}: {
    users?: PreviewUser[];
    reportDate?: string;
    finalizationDate?: string;
    englishHeaderFooter?: boolean;
}) {
    if (!users || users.length === 0) {
        return null;
    }

    const assignedUsers = users;

    // Chunk assignedUsers into rows of 2
    const chunks: (typeof assignedUsers)[] = [];

    for (let i = 0; i < assignedUsers.length; i += 2) {
        chunks.push(assignedUsers.slice(i, i + 2));
    }

    return (
        <div
            style={{
                marginTop: '3.97mm',
                display: 'flex',
                flexDirection: 'column',
                gap: '4mm',
                alignItems: 'center',
                width: '100%',
            }}
            className="shrink-0"
        >
            {chunks.map((row, rowIndex) => (
                <div
                    key={rowIndex}
                    style={{
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'flex-end',
                        gap: '15mm',
                        width: '100%',
                    }}
                >
                    {row.map((pathologist) => (
                        <div
                            key={pathologist.id}
                            style={{
                                width: '58.21mm',
                                textAlign: 'center',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                            }}
                        >
                            {pathologist.signature_url ? (
                                <img
                                    src={pathologist.signature_url}
                                    alt={`Firma de ${pathologist.name}`}
                                    style={{
                                        maxHeight: '16mm',
                                        maxWidth: '100%',
                                        width: 'auto',
                                        marginBottom: '2mm',
                                        display: 'block',
                                    }}
                                />
                            ) : (
                                <div style={{ height: '18mm' }} />
                            )}
                            <div
                                style={{
                                    width: '100%',
                                    borderTop: '0.40mm solid #4b5563',
                                    marginBottom: '1.32mm',
                                }}
                            />
                            <div
                                style={{
                                    fontSize: '2.65mm',
                                    fontWeight: 700,
                                    color: '#1f2937',
                                    textTransform: 'uppercase',
                                }}
                            >
                                {pathologist.name}
                            </div>
                            {pathologist.signature_subtext ? (
                                pathologist.signature_subtext
                                    .split('\n')
                                    .map((l: string) => l.trim())
                                    .filter(Boolean)
                                    .map((line: string, lineIdx: number) => (
                                        <div
                                            key={lineIdx}
                                            style={{
                                                fontSize: '2.25mm',
                                                color: '#4b5563',
                                                fontWeight: 500,
                                                textTransform: 'uppercase',
                                                lineHeight: '3.0mm',
                                            }}
                                        >
                                            {line}
                                        </div>
                                    ))
                            ) : (
                                <div
                                    style={{
                                        fontSize: '2.25mm',
                                        color: '#4b5563',
                                        fontWeight: 500,
                                        textTransform: 'uppercase',
                                    }}
                                >
                                    {pathologist.role?.name ||
                                        'PATOLOGÍA ONCOLÓGICA'}
                                </div>
                            )}
                            <div
                                style={{
                                    fontSize: '2.38mm',
                                    fontWeight: 600,
                                    color: '#374151',
                                    marginTop: '1.32mm',
                                }}
                            >
                                {englishHeaderFooter ? 'DATE:' : 'FECHA:'}{' '}
                                {finalizationDate
                                    ? new Date(
                                          finalizationDate + 'T00:00:00',
                                      ).toLocaleDateString(
                                          englishHeaderFooter
                                              ? 'en-US'
                                              : 'es-HN',
                                          {
                                              day: '2-digit',
                                              month: '2-digit',
                                              year: '2-digit',
                                          },
                                      )
                                    : new Date().toLocaleDateString(
                                          englishHeaderFooter
                                              ? 'en-US'
                                              : 'es-HN',
                                          {
                                              day: '2-digit',
                                              month: '2-digit',
                                              year: '2-digit',
                                          },
                                      )}
                            </div>
                        </div>
                    ))}
                </div>
            ))}
        </div>
    );
}

export interface BodyProps {
    pageBlocks: MeasuredBlock[];
    specimen: PreviewSpecimen;
    sampleCollectionDate?: string;
    reportDate?: string;
    finalizationDate?: string;
    englishHeaderFooter?: boolean;
}

export default function Body({
    pageBlocks,
    specimen,
    sampleCollectionDate = '',
    reportDate = '',
    finalizationDate = '',
    englishHeaderFooter = false,
}: BodyProps) {
    return (
        <div
            style={{
                width: '100%',
                height: '208.90mm',
                maxHeight: '208.90mm',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-start',
            }}
        >
            {pageBlocks.map((block, index) => {
                let content: React.ReactNode = null;

                if (block.type === 'patient-card') {
                    content = (
                        <PatientMetadataCard
                            specimen={specimen}
                            sampleCollectionDate={sampleCollectionDate}
                            reportDate={reportDate}
                            englishHeaderFooter={englishHeaderFooter}
                        />
                    );
                } else if (block.type === 'section-header') {
                    content = <SectionHeader title={block.title || ''} />;
                } else if (block.type === 'signature') {
                    content = (
                        <SignatureBlock
                            users={specimen.users}
                            reportDate={reportDate}
                            finalizationDate={finalizationDate}
                            englishHeaderFooter={englishHeaderFooter}
                        />
                    );
                } else if (block.type === 'cuttings-summary') {
                    content = (
                        <div
                            className="preview-content shrink-0 select-none"
                            style={{
                                fontSize: '2.51mm',
                                lineHeight: '3.97mm',
                                textAlign: 'justify',
                                marginTop: '2.0mm',
                                marginBottom: '2.0mm',
                                fontFamily: 'inherit',
                                fontWeight: 'normal',
                            }}
                        >
                            <u>Cortes</u>: {block.text?.replace('Cortes: ', '')}
                        </div>
                    );
                } else if (block.type === 'new-cuttings-summary') {
                    content = (
                        <div
                            className="preview-content shrink-0 select-none"
                            style={{
                                fontSize: '2.51mm',
                                lineHeight: '3.97mm',
                                textAlign: 'justify',
                                marginTop: '2.0mm',
                                marginBottom: '2.0mm',
                                fontFamily: 'inherit',
                                fontWeight: 'normal',
                            }}
                        >
                            <u>Nuevos Cortes</u>:{' '}
                            {block.text?.replace('Nuevos Cortes: ', '')}
                        </div>
                    );
                } else if (
                    block.type === 'html' ||
                    block.type === 'heading' ||
                    block.type === 'image'
                ) {
                    content = (
                        <div
                            className={cn(
                                block.className || 'section-content',
                                'preview-content shrink-0',
                            )}
                            dangerouslySetInnerHTML={{
                                __html: block.html || '',
                            }}
                        />
                    );
                }

                if (!content) {
                    return null;
                }

                return (
                    <BlockDebugWrapper
                        key={block.id}
                        block={block}
                        index={index}
                    >
                        {content}
                    </BlockDebugWrapper>
                );
            })}
        </div>
    );
}
