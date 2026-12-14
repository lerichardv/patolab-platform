<?php

namespace App\Services;

use App\Models\Specimen;
use Illuminate\Support\Str;

class KeywordSearchService
{
    /**
     * Parse raw search query into individual search tokens or quoted phrases.
     *
     * @return string[]
     */
    public static function parseSearchTerms(string $search): array
    {
        $search = trim($search);
        if ($search === '') {
            return [];
        }

        $terms = [];
        if (preg_match_all('/"([^"]+)"|(\S+)/u', $search, $matches)) {
            foreach ($matches[0] as $index => $match) {
                $term = ! empty($matches[1][$index]) ? $matches[1][$index] : $matches[2][$index];
                $term = trim($term, " \t\n\r\0\x0B,;");
                if ($term !== '') {
                    $terms[] = $term;
                }
            }
        }

        return array_values(array_unique($terms));
    }

    /**
     * Extract a context snippet and matched field label for a specimen given a search string.
     *
     * @return array{0: string, 1: string, 2: string}
     */
    public static function extractContextSnippet(Specimen $specimen, string $search, bool $includeReportFields = true): array
    {
        $terms = self::parseSearchTerms($search);
        $report = $specimen->report;

        if (empty($terms)) {
            $diagnosis = ($includeReportFields ? $report?->diagnosis_html : null)
                ?: ($specimen->diagnosis ?: $specimen->clinical_notes);
            $clean = trim(preg_replace('/\s+/', ' ', strip_tags(html_entity_decode((string) $diagnosis, ENT_QUOTES | ENT_HTML5, 'UTF-8'))));
            $short = mb_substr($clean, 0, 100, 'UTF-8').(mb_strlen($clean) > 100 ? '...' : '');

            return [$short ?: 'Sin observaciones registradas', $short ?: 'Sin observaciones registradas', 'General'];
        }

        $fieldsToCheck = [];

        if ($includeReportFields && $report) {
            $fieldsToCheck = [
                ['content' => $report->microscopy_html, 'field' => 'Microscopía'],
                ['content' => $report->macroscopy_html, 'field' => 'Macroscopía'],
                ['content' => $report->diagnosis_html, 'field' => 'Diagnóstico'],
                ['content' => $report->comments_notes_html, 'field' => 'Comentarios'],
                ['content' => $report->clinical_details_html, 'field' => 'Datos Clínicos'],
                ['content' => $report->addendum_html, 'field' => 'Adenda'],
                ['content' => $report->protocols_html, 'field' => 'Protocolos'],
                ['content' => $report->legend_html, 'field' => 'Leyenda'],
                ['content' => $report->open_text_html, 'field' => 'Texto Libre'],
            ];
        }

        $fieldsToCheck = array_merge($fieldsToCheck, [
            ['content' => $specimen->diagnosis, 'field' => 'Diagnóstico Muestra'],
            ['content' => $specimen->clinical_notes, 'field' => 'Notas Clínicas'],
            ['content' => $specimen->anatomic_site, 'field' => 'Sitio Anatómico'],
            ['content' => $specimen->customerRelation?->name, 'field' => 'Paciente'],
            ['content' => $specimen->customerRelation?->id_number, 'field' => 'ID / RTN'],
            ['content' => $specimen->sequence_code, 'field' => 'Código'],
        ]);

        $bestField = null;
        $maxMatches = 0;
        $bestMatches = [];
        $bestText = '';

        foreach ($fieldsToCheck as $check) {
            $raw = (string) $check['content'];
            if (empty($raw)) {
                continue;
            }

            $cleanText = html_entity_decode(strip_tags($raw), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            $cleanText = trim(preg_replace('/\s+/', ' ', $cleanText));
            if ($cleanText === '') {
                continue;
            }

            $asciiCleanText = Str::ascii($cleanText);
            $fieldMatches = [];

            foreach ($terms as $t) {
                $pos = mb_stripos($cleanText, $t, 0, 'UTF-8');
                if ($pos === false) {
                    $pos = mb_stripos($asciiCleanText, Str::ascii($t), 0, 'UTF-8');
                }

                if ($pos !== false) {
                    $fieldMatches[] = [
                        'pos' => $pos,
                        'len' => mb_strlen($t, 'UTF-8'),
                        'term' => $t,
                    ];
                }
            }

            $uniqueMatched = count(array_unique(array_column($fieldMatches, 'term')));

            if ($uniqueMatched > $maxMatches) {
                $maxMatches = $uniqueMatched;
                $bestField = $check['field'];
                $bestMatches = $fieldMatches;
                $bestText = $cleanText;

                if ($uniqueMatched === count($terms)) {
                    break;
                }
            }
        }

        if ($bestField !== null && $maxMatches > 0) {
            usort($bestMatches, fn ($a, $b) => $a['pos'] <=> $b['pos']);

            $firstPos = $bestMatches[0]['pos'];
            $lastMatch = end($bestMatches);
            $lastPos = $lastMatch['pos'] + $lastMatch['len'];
            $span = $lastPos - $firstPos;

            if ($span <= 200) {
                $radius = 50;
                $start = max(0, $firstPos - $radius);
                $end = min(mb_strlen($bestText, 'UTF-8'), $lastPos + $radius);
                $snippet = mb_substr($bestText, $start, $end - $start, 'UTF-8');

                $prefix = $start > 0 ? '... ' : '';
                $suffix = $end < mb_strlen($bestText, 'UTF-8') ? ' ...' : '';

                $cleanSnippet = $prefix.trim($snippet).$suffix;

                return [
                    $cleanSnippet,
                    $cleanSnippet,
                    $bestField,
                ];
            }

            $radius = 60;
            $start = max(0, $firstPos - $radius);
            $length = $bestMatches[0]['len'] + ($radius * 2);
            $snippet = mb_substr($bestText, $start, $length, 'UTF-8');

            $prefix = $start > 0 ? '... ' : '';
            $suffix = ($start + $length) < mb_strlen($bestText, 'UTF-8') ? ' ...' : '';

            $cleanSnippet = $prefix.trim($snippet).$suffix;

            return [
                $cleanSnippet,
                $cleanSnippet,
                $bestField,
            ];
        }

        $fallbackExcerpt = ($includeReportFields ? $report?->diagnosis_html : null)
            ?: ($specimen->diagnosis ?: $specimen->clinical_notes);
        if (! empty($fallbackExcerpt)) {
            $clean = trim(preg_replace('/\s+/', ' ', strip_tags(html_entity_decode((string) $fallbackExcerpt, ENT_QUOTES | ENT_HTML5, 'UTF-8'))));
            $short = mb_substr($clean, 0, 100, 'UTF-8').(mb_strlen($clean) > 100 ? '...' : '');

            return [$short ?: 'Sin observaciones registradas', $short ?: 'Sin observaciones registradas', 'General'];
        }

        return ['Sin observaciones registradas', 'Sin observaciones registradas', 'General'];
    }
}
