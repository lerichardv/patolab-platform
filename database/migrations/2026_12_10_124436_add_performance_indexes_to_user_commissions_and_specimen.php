<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_commissions', function (Blueprint $table) {
            $table->index(['created_at', 'status'], 'uc_created_status_idx');
            $table->index(['user_id', 'created_at', 'status'], 'uc_user_created_status_idx');
            $table->index(['status'], 'uc_status_idx');
            $table->index(['specimen_id', 'status'], 'uc_specimen_status_idx');
        });

        Schema::table('specimen', function (Blueprint $table) {
            $table->index(['commissions_configured_at', 'status', 'finalized_at'], 'spec_comm_conf_status_fin_idx');
            $table->index(['finalized_at'], 'spec_finalized_at_idx');
        });
    }

    public function down(): void
    {
        Schema::table('user_commissions', function (Blueprint $table) {
            $table->dropIndex('uc_created_status_idx');
            $table->dropIndex('uc_user_created_status_idx');
            $table->dropIndex('uc_status_idx');
            $table->dropIndex('uc_specimen_status_idx');
        });

        Schema::table('specimen', function (Blueprint $table) {
            $table->dropIndex('spec_comm_conf_status_fin_idx');
            $table->dropIndex('spec_finalized_at_idx');
        });
    }
};
