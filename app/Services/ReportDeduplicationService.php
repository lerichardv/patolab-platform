<?php

namespace App\Services;

use App\Models\SpecimenReport;
use Illuminate\Support\Facades\DB;

class ReportDeduplicationService
{
    /**
     * Map of HTML columns to their corresponding Yjs state columns.
     *
     * @var array<string, string>
     */
    public const RICH_TEXT_COLUMNS = [
        'macroscopy_html' => 'yjs_macroscopy_state',
        'microscopy_html' => 'yjs_microscopy_state',
        'diagnosis_html' => 'yjs_diagnosis_state',
        'clinical_details_html' => 'yjs_clinical_details_state',
        'comments_notes_html' => 'yjs_comments_notes_state',
        'protocols_html' => 'yjs_protocols_state',
        'legend_html' => 'yjs_legend_state',
        'open_text_html' => 'yjs_open_text_state',
        'addendum_html' => 'yjs_addendum_state',
    ];

    /**
     * Detect and deduplicate repeated content inside an HTML string.
     */
    public function deduplicateHtml(string $html): string
    {
        $trimmed = trim($html);
        if ($trimmed === '' || $trimmed === '<p></p>') {
            return $html;
        }

        // 1. Check for exact full-string duplication (A + A or A + A + A)
        $clean = preg_replace('/(?:<p><\/p>)+$/i', '', $trimmed);
        $clean = is_string($clean) ? trim($clean) : $trimmed;

        $length = strlen($clean);
        if ($length >= 20) {
            // Check for 2x, 3x, or 4x exact repeats
            for ($repeats = 4; $repeats >= 2; $repeats--) {
                if ($length % $repeats === 0) {
                    $chunkLen = (int) ($length / $repeats);
                    $firstChunk = substr($clean, 0, $chunkLen);
                    $repeated = str_repeat($firstChunk, $repeats);

                    if ($clean === $repeated) {
                        return $firstChunk;
                    }
                }
            }
        }

        // 2. Check for top-level block sequence duplication (CRDT interleaved or sequential block insertion)
        $blocks = $this->extractTopLevelBlocks($clean);
        $blockCount = count($blocks);

        if ($blockCount >= 2) {
            // Check if blocks can be split into N identical halves or thirds
            for ($divisor = 4; $divisor >= 2; $divisor--) {
                if ($blockCount % $divisor === 0) {
                    $sliceSize = (int) ($blockCount / $divisor);
                    $firstSlice = array_slice($blocks, 0, $sliceSize);
                    $isRepeating = true;

                    for ($i = 1; $i < $divisor; $i++) {
                        $currentSlice = array_slice($blocks, $i * $sliceSize, $sliceSize);
                        if ($this->normalizeBlocks($firstSlice) !== $this->normalizeBlocks($currentSlice)) {
                            $isRepeating = false;
                            break;
                        }
                    }

                    if ($isRepeating) {
                        return implode('', $firstSlice);
                    }
                }
            }

            // 3. Check for consecutive identical image grids or paragraphs
            $dedupedBlocks = [];
            $prevNormalized = null;

            foreach ($blocks as $block) {
                $norm = $this->normalizeBlock($block);
                // Only collapse consecutive duplicates if it's an image grid or substantial block
                $isImageGrid = str_contains($block, 'image-grid') || str_contains($block, '<img');
                $isSubstantialText = strlen(strip_tags($block)) > 15;

                if (($isImageGrid || $isSubstantialText) && $prevNormalized !== null && $norm === $prevNormalized) {
                    // Skip consecutive duplicate block
                    continue;
                }

                $dedupedBlocks[] = $block;
                $prevNormalized = $norm;
            }

            if (count($dedupedBlocks) < $blockCount) {
                return implode('', $dedupedBlocks);
            }
        }

        return $html;
    }

    /**
     * Inspect and deduplicate an entire SpecimenReport.
     *
     * @return array{report_id: int, changed: bool, fields: array<string, array{before_len: int, after_len: int}>}
     */
    public function deduplicateReport(SpecimenReport $report, bool $dryRun = true): array
    {
        $changes = [];
        $updateData = [];

        foreach (self::RICH_TEXT_COLUMNS as $htmlCol => $stateCol) {
            $originalHtml = $report->$htmlCol ?? '';
            if (empty($originalHtml)) {
                continue;
            }

            $deduped = $this->deduplicateHtml($originalHtml);
            if ($deduped !== $originalHtml) {
                $changes[$htmlCol] = [
                    'before_len' => strlen($originalHtml),
                    'after_len' => strlen($deduped),
                ];

                $updateData[$htmlCol] = $deduped;
                // Reset Yjs binary state column to null so the server re-seeds cleanly
                $updateData[$stateCol] = null;
            }
        }

        if (! empty($updateData) && ! $dryRun) {
            $updateData['updated_at'] = now();
            DB::table('specimen_reports')
                ->where('id', $report->id)
                ->update($updateData);

            $report->refresh();
        }

        return [
            'report_id' => $report->id,
            'changed' => ! empty($changes),
            'fields' => $changes,
        ];
    }

    /**
     * Extract top-level HTML tags / blocks from an HTML fragment.
     *
     * @return array<int, string>
     */
    private function extractTopLevelBlocks(string $html): array
    {
        $blocks = [];
        // Matches top-level tags like <p>...</p>, <div...>...</div>, <table>...</table>, etc.
        $pattern = '/(<(p|div|table|h[1-6]|ul|ol|blockquote)\b[^>]*>.*?<\/\2>)/si';

        if (preg_match_all($pattern, $html, $matches)) {
            return $matches[0];
        }

        return [$html];
    }

    /**
     * Normalize an array of block strings for comparison.
     *
     * @param  array<int, string>  $blocks
     */
    private function normalizeBlocks(array $blocks): string
    {
        return implode('|||', array_map([$this, 'normalizeBlock'], $blocks));
    }

    /**
     * Normalize a single block string for comparison, ignoring trivial whitespace.
     */
    private function normalizeBlock(string $block): string
    {
        $cleaned = preg_replace('/\s+/', ' ', trim($block));

        return is_string($cleaned) ? $cleaned : trim($block);
    }
}
