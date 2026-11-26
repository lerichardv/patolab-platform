<?php

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;

uses(RefreshDatabase::class);

test('database has all proposed performance indexes', function () {
    $expectedIndexes = [
        'specimen' => [
            'specimen_priority_id_index',
            'specimen_group_id_index',
            'specimen_status_index',
            'specimen_customer_index',
            'specimen_referrer_index',
            'specimen_report_id_index',
            'specimen_specimen_type_index',
            'specimen_specimen_type_examination_index',
        ],
        'cuttings' => [
            'cuttings_specimen_id_index',
            'cuttings_code_id_index',
        ],
        'work_orders' => [
            'work_orders_specimen_id_index',
        ],
        'invoices' => [
            'invoices_group_id_index',
            'invoices_transfer_bank_id_index',
            'invoices_specimen_id_index',
        ],
        'invoice_specimens' => [
            'invoice_specimens_specimen_id_index',
        ],
        'specimen_collaborators' => [
            'specimen_collaborators_specimen_id_index',
            'specimen_collaborators_user_id_index',
        ],
        'specimen_user' => [
            'specimen_user_specimen_id_index',
        ],
        'credits' => [
            'credits_specimen_id_index',
            'credits_group_id_index',
        ],
        'specimen_groups' => [
            'specimen_groups_invoice_id_index',
            'specimen_groups_customer_id_index',
        ],
        'specimen_type_examination' => [
            'specimen_type_examination_specimen_type_index',
        ],
        'priorities_specimens_order' => [
            'priorities_specimens_order_priority_id_index',
            'priorities_specimens_order_specimen_id_index',
        ],
        'audit_log' => [
            'audit_log_table_row_id_index',
        ],
    ];

    foreach ($expectedIndexes as $table => $indexes) {
        $actualIndexes = Schema::getIndexes($table);
        $actualIndexNames = collect($actualIndexes)
            ->map(fn ($idx) => $idx['name'] ?? null)
            ->filter()
            ->toArray();

        foreach ($indexes as $index) {
            expect($actualIndexNames)->toContain($index);
        }
    }
});

test('specimen view performance indexes migration is idempotent and can be safely re-run', function () {
    $migration = require database_path('migrations/2026_11_24_123842_add_specimen_view_performance_indexes.php');

    // Running up() a second time when indexes already exist should drop and recreate cleanly
    $migration->up();

    $cuttingsIndexes = collect(Schema::getIndexes('cuttings'))
        ->map(fn ($idx) => $idx['name'] ?? null)
        ->filter()
        ->all();

    expect($cuttingsIndexes)->toContain('cuttings_specimen_id_index');

    // Running down() and up() should also work cleanly
    $migration->down();

    $cuttingsIndexesAfterDown = collect(Schema::getIndexes('cuttings'))
        ->map(fn ($idx) => $idx['name'] ?? null)
        ->filter()
        ->all();

    expect($cuttingsIndexesAfterDown)->not->toContain('cuttings_specimen_id_index');

    $migration->up();
});
