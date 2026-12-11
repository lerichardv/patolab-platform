<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('payroll_deduction_presets', function (Blueprint $table) {
            $table->string('calculation_type', 20)->default('fixed')->after('name');
        });

        Schema::table('user_deductions', function (Blueprint $table) {
            $table->string('calculation_type', 20)->default('fixed')->after('name');
            $table->decimal('percentage', 6, 4)->nullable()->after('calculation_type');
        });

        // Asegura que toda deducción fija de perfil existente tenga un tipo de deducción (preset_id) vinculado
        $orphans = DB::table('user_deductions')
            ->where('is_profile_deduction', true)
            ->whereNull('preset_id')
            ->get(['id', 'type', 'name']);

        foreach ($orphans as $orphan) {
            $presetId = DB::table('payroll_deduction_presets')
                ->where('type', $orphan->type)
                ->orderByDesc('active')
                ->orderBy('id')
                ->value('id');

            if (! $presetId) {
                $now = now();
                $defaultName = match ($orphan->type) {
                    'ihss' => 'IHSS',
                    'isr' => 'I.S.R. (SAR)',
                    'rap' => 'RAP',
                    default => $orphan->name ?: 'Deducción Personalizada',
                };

                $presetId = DB::table('payroll_deduction_presets')->insertGetId([
                    'type' => in_array($orphan->type, ['ihss', 'isr', 'rap', 'other'], true) ? $orphan->type : 'other',
                    'name' => $defaultName,
                    'calculation_type' => 'fixed',
                    'min_salary' => 0,
                    'max_salary' => null,
                    'default_amount' => 0,
                    'percentage' => null,
                    'notes' => 'Creado automáticamente al vincular deducciones de usuario existentes.',
                    'active' => true,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            DB::table('user_deductions')
                ->where('id', $orphan->id)
                ->update(['preset_id' => $presetId]);
        }
    }

    public function down(): void
    {
        Schema::table('user_deductions', function (Blueprint $table) {
            $table->dropColumn(['calculation_type', 'percentage']);
        });

        Schema::table('payroll_deduction_presets', function (Blueprint $table) {
            $table->dropColumn('calculation_type');
        });
    }
};
