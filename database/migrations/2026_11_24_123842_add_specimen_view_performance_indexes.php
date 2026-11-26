<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        $this->recreateIndex('cuttings', 'specimen_id', 'cuttings_specimen_id_index');
        $this->recreateIndex('cuttings', 'code_id', 'cuttings_code_id_index');

        $this->recreateIndex('work_orders', 'specimen_id', 'work_orders_specimen_id_index');

        $this->recreateIndex('invoices', 'specimen_id', 'invoices_specimen_id_index');

        $this->recreateIndex('invoice_specimens', 'specimen_id', 'invoice_specimens_specimen_id_index');

        $this->recreateIndex('specimen_collaborators', 'specimen_id', 'specimen_collaborators_specimen_id_index');
        $this->recreateIndex('specimen_collaborators', 'user_id', 'specimen_collaborators_user_id_index');

        $this->recreateIndex('specimen_user', 'specimen_id', 'specimen_user_specimen_id_index');

        $this->recreateIndex('specimen', 'customer', 'specimen_customer_index');
        $this->recreateIndex('specimen', 'referrer', 'specimen_referrer_index');
        $this->recreateIndex('specimen', 'report_id', 'specimen_report_id_index');
        $this->recreateIndex('specimen', 'specimen_type', 'specimen_specimen_type_index');
        $this->recreateIndex('specimen', 'specimen_type_examination', 'specimen_specimen_type_examination_index');
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        $this->dropIndexIfExists('cuttings', 'cuttings_specimen_id_index');
        $this->dropIndexIfExists('cuttings', 'cuttings_code_id_index');

        $this->dropIndexIfExists('work_orders', 'work_orders_specimen_id_index');

        $this->dropIndexIfExists('invoices', 'invoices_specimen_id_index');

        $this->dropIndexIfExists('invoice_specimens', 'invoice_specimens_specimen_id_index');

        $this->dropIndexIfExists('specimen_collaborators', 'specimen_collaborators_specimen_id_index');
        $this->dropIndexIfExists('specimen_collaborators', 'specimen_collaborators_user_id_index');

        $this->dropIndexIfExists('specimen_user', 'specimen_user_specimen_id_index');

        $this->dropIndexIfExists('specimen', 'specimen_customer_index');
        $this->dropIndexIfExists('specimen', 'specimen_referrer_index');
        $this->dropIndexIfExists('specimen', 'specimen_report_id_index');
        $this->dropIndexIfExists('specimen', 'specimen_specimen_type_index');
        $this->dropIndexIfExists('specimen', 'specimen_specimen_type_examination_index');
    }

    /**
     * Safely add an index, dropping it first if it already exists.
     */
    protected function recreateIndex(string $tableName, string|array $columns, string $indexName): void
    {
        if (! Schema::hasTable($tableName)) {
            return;
        }

        $cols = (array) $columns;
        foreach ($cols as $col) {
            if (! Schema::hasColumn($tableName, $col)) {
                return;
            }
        }

        $existing = collect(Schema::getIndexes($tableName))
            ->map(fn ($idx) => $idx['name'] ?? null)
            ->filter()
            ->all();

        if (in_array($indexName, $existing, true)) {
            Schema::table($tableName, function (Blueprint $table) use ($indexName) {
                $table->dropIndex($indexName);
            });
        }

        Schema::table($tableName, function (Blueprint $table) use ($columns, $indexName) {
            $table->index($columns, $indexName);
        });
    }

    /**
     * Safely drop an index if it exists.
     */
    protected function dropIndexIfExists(string $tableName, string $indexName): void
    {
        if (! Schema::hasTable($tableName)) {
            return;
        }

        $existing = collect(Schema::getIndexes($tableName))
            ->map(fn ($idx) => $idx['name'] ?? null)
            ->filter()
            ->all();

        if (in_array($indexName, $existing, true)) {
            Schema::table($tableName, function (Blueprint $table) use ($indexName) {
                $table->dropIndex($indexName);
            });
        }
    }
};
