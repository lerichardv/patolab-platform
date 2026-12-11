<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('commission_exempt')->default(false)->after('receives_payroll');
        });

        Schema::table('specimen', function (Blueprint $table) {
            $table->timestamp('commissions_configured_at')->nullable()->after('finalized_at');
            $table->foreignId('commissions_configured_by')->nullable()->after('commissions_configured_at')->constrained('users')->nullOnDelete();
            $table->boolean('is_positive_cytology')->default(false)->after('commissions_configured_by');
        });

        // Preservar muestras ya finalizadas/entregadas históricamente sin bloquearlas
        DB::table('specimen')
            ->whereIn('status', ['finalized', 'delivered'])
            ->whereNull('commissions_configured_at')
            ->update([
                'commissions_configured_at' => DB::raw('COALESCE(finalized_at, updated_at, created_at)'),
            ]);

        Schema::table('user_commission_rules', function (Blueprint $table) {
            $table->string('participant_role', 20)->default('pathologist')->after('user_id');

            $table->string('macroscopy_calculation_type', 20)->nullable()->change();
            $table->decimal('macroscopy_percentage', 6, 2)->default(0.00)->after('macroscopy_commission_value');
            $table->boolean('macroscopy_split_among_pathologists')->default(false)->after('macroscopy_percentage');

            $table->string('microscopy_calculation_type', 20)->nullable()->change();
            $table->decimal('microscopy_percentage', 6, 2)->default(0.00)->after('microscopy_commission_value');
            $table->boolean('microscopy_split_among_pathologists')->default(true)->after('microscopy_percentage');

            $table->boolean('collaborator_commission_enabled')->default(false)->after('microscopy_split_among_pathologists');
            $table->string('collaborator_calculation_type', 20)->nullable()->after('collaborator_commission_enabled');
            $table->decimal('collaborator_fixed_amount', 10, 2)->default(0.00)->after('collaborator_calculation_type');
            $table->decimal('collaborator_percentage', 6, 2)->default(0.00)->after('collaborator_fixed_amount');

            $table->boolean('applies_on_positive_cytology_only')->default(false)->after('collaborator_percentage');
            $table->decimal('positive_cytology_pathologist_pct', 6, 2)->nullable()->after('applies_on_positive_cytology_only');
            $table->decimal('positive_cytology_collaborator_pct', 6, 2)->nullable()->after('positive_cytology_pathologist_pct');
            $table->boolean('positive_cytology_split')->default(true)->after('positive_cytology_collaborator_pct');
        });

        // Migrar reglas porcentuales existentes al campo macroscopy_percentage / microscopy_percentage
        DB::table('user_commission_rules')
            ->where('macroscopy_calculation_type', 'percentage')
            ->update([
                'macroscopy_percentage' => DB::raw('macroscopy_commission_value'),
                'macroscopy_commission_value' => 0.00,
            ]);

        DB::table('user_commission_rules')
            ->where('microscopy_calculation_type', 'percentage')
            ->update([
                'microscopy_percentage' => DB::raw('microscopy_commission_value'),
                'microscopy_commission_value' => 0.00,
            ]);

        Schema::table('user_commissions', function (Blueprint $table) {
            $table->dropForeign(['user_commission_rule_id']);
        });

        Schema::table('user_commissions', function (Blueprint $table) {
            $table->foreignId('user_commission_rule_id')->nullable()->change();
            $table->string('phase', 32)->change();
            $table->json('user_commission_rule_applied')->nullable()->change();

            $table->string('participant_role', 20)->default('pathologist')->after('phase');
            $table->string('calculation_type', 20)->default('fixed')->after('participant_role');
            $table->decimal('fixed_amount', 10, 2)->default(0.00)->after('calculation_type');
            $table->decimal('percentage_value', 6, 2)->default(0.00)->after('fixed_amount');
            $table->unsignedSmallInteger('split_divisor')->default(1)->after('percentage_value');
            $table->boolean('is_positive_cytology')->default(false)->after('split_divisor');
            $table->decimal('paid_base_amount', 10, 2)->default(0.00)->after('specimen_base_amount');

            $table->foreignId('approved_by')->nullable()->after('paid_by')->constrained('users')->nullOnDelete();
            $table->timestamp('approved_at')->nullable()->after('approved_by');
            $table->text('notes')->nullable()->after('approved_at');

            $table->foreign('user_commission_rule_id')->references('id')->on('user_commission_rules')->nullOnDelete();
        });

        DB::table('user_commissions')->update([
            'paid_base_amount' => DB::raw('specimen_base_amount'),
            'approved_at' => DB::raw('created_at'),
            'approved_by' => DB::raw('created_by'),
        ]);
    }

    public function down(): void
    {
        Schema::table('user_commissions', function (Blueprint $table) {
            $table->dropForeign(['approved_by']);
            $table->dropColumn([
                'participant_role',
                'calculation_type',
                'fixed_amount',
                'percentage_value',
                'split_divisor',
                'is_positive_cytology',
                'paid_base_amount',
                'approved_by',
                'approved_at',
                'notes',
            ]);
        });

        Schema::table('user_commission_rules', function (Blueprint $table) {
            $table->dropColumn([
                'participant_role',
                'macroscopy_percentage',
                'macroscopy_split_among_pathologists',
                'microscopy_percentage',
                'microscopy_split_among_pathologists',
                'collaborator_commission_enabled',
                'collaborator_calculation_type',
                'collaborator_fixed_amount',
                'collaborator_percentage',
                'applies_on_positive_cytology_only',
                'positive_cytology_pathologist_pct',
                'positive_cytology_collaborator_pct',
                'positive_cytology_split',
            ]);
        });

        Schema::table('specimen', function (Blueprint $table) {
            $table->dropForeign(['commissions_configured_by']);
            $table->dropColumn([
                'commissions_configured_at',
                'commissions_configured_by',
                'is_positive_cytology',
            ]);
        });

        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('commission_exempt');
        });
    }
};
