<?php

namespace App\Console\Commands;

use App\Models\SpecimenReport;
use App\Services\ReportDeduplicationService;
use Illuminate\Console\Command;

class DeduplicateReportContent extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'editor:deduplicate-reports
                            {--report= : Deduplicate only the given specimen report ID}
                            {--all     : Scan all reports in the database}
                            {--fix     : Apply the deduplication changes to the database (defaults to dry-run)}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Scan and deduplicate repeated HTML blocks and images in specimen reports, clearing stale Yjs binary states.';

    public function __construct(
        private readonly ReportDeduplicationService $deduplicationService
    ) {
        parent::__construct();
    }

    /**
     * Execute the console command.
     */
    public function handle(): int
    {
        $reportId = $this->option('report');
        $all = $this->option('all');
        $fix = (bool) $this->option('fix');
        $isDryRun = ! $fix;

        if (! $reportId && ! $all) {
            $this->error('Please specify a report with --report={id} or pass --all to scan all reports.');

            return self::FAILURE;
        }

        $query = SpecimenReport::query();
        if ($reportId) {
            $query->where('id', $reportId);
        }

        $totalReports = $query->count();
        if ($totalReports === 0) {
            $this->warn('No reports found matching criteria.');

            return self::SUCCESS;
        }

        $modeLabel = $isDryRun ? '<comment>[DRY RUN - No changes will be saved]</comment>' : '<info>[LIVE MODE - Changes will be written to database]</info>';
        $this->line("Scanning {$totalReports} report(s)... {$modeLabel}");

        $affectedCount = 0;

        $query->chunk(100, function ($reports) use (&$affectedCount, $isDryRun) {
            foreach ($reports as $report) {
                $result = $this->deduplicationService->deduplicateReport($report, $isDryRun);

                if ($result['changed']) {
                    $affectedCount++;
                    $this->warn("Report ID {$report->id} has duplicated content:");

                    foreach ($result['fields'] as $field => $lens) {
                        $diff = $lens['before_len'] - $lens['after_len'];
                        $this->line("  - {$field}: {$lens['before_len']} bytes -> {$lens['after_len']} bytes (-{$diff} bytes)");
                    }
                }
            }
        });

        $this->newLine();
        if ($affectedCount > 0) {
            if ($isDryRun) {
                $this->warn("Found {$affectedCount} report(s) with duplicated content. Run with --fix to apply the cleanup.");
            } else {
                $this->info("Successfully deduplicated {$affectedCount} report(s) and cleared their Yjs binary states for clean re-seeding.");
            }
        } else {
            $this->info('No duplicated content detected in any scanned reports.');
        }

        return self::SUCCESS;
    }
}
