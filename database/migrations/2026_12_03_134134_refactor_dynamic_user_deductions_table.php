<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_deductions', function (Blueprint $table) {
            $table->foreignId('preset_id')->nullable()->after('user_id')->constrained('payroll_deduction_presets')->nullOnDelete();
            $table->date('deduction_date')->nullable()->change();
            $table->date('start_date')->nullable()->change();
            $table->boolean('is_profile_deduction')->default(false)->after('is_recurring');
        });

        // Migrate any existing static user deductions into dynamic user_deductions rows
        if (Schema::hasColumns('users', ['ihss_amount', 'isr_amount', 'rap_amount'])) {
            $users = DB::table('users')
                ->select('id', 'ihss_amount', 'isr_amount', 'rap_amount')
                ->where(function ($q) {
                    $q->where('ihss_amount', '>', 0)
                        ->orWhere('isr_amount', '>', 0)
                        ->orWhere('rap_amount', '>', 0);
                })
                ->get();

            $now = now();
            foreach ($users as $user) {
                $map = [
                    'ihss' => ['name' => 'IHSS', 'amount' => (float) $user->ihss_amount],
                    'isr' => ['name' => 'I.S.R. (SAR)', 'amount' => (float) $user->isr_amount],
                    'rap' => ['name' => 'RAP', 'amount' => (float) $user->rap_amount],
                ];

                foreach ($map as $type => $item) {
                    if ($item['amount'] > 0) {
                        DB::table('user_deductions')->insert([
                            'user_id' => $user->id,
                            'type' => $type,
                            'name' => $item['name'],
                            'description' => $item['name'],
                            'deduction_date' => null,
                            'total_amount' => $item['amount'],
                            'remaining_amount' => $item['amount'],
                            'installment_amount' => $item['amount'],
                            'is_recurring' => true,
                            'is_profile_deduction' => true,
                            'start_date' => null,
                            'end_date' => null,
                            'status' => 'active',
                            'created_at' => $now,
                            'updated_at' => $now,
                        ]);
                    }
                }
            }

            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn(['ihss_amount', 'isr_amount', 'rap_amount']);
            });
        }

        Schema::table('payroll_entries', function (Blueprint $table) {
            $table->decimal('other_deductions', 12, 2)->default(0)->after('loan_advance_deduction');
        });

        Schema::table('payroll_periods', function (Blueprint $table) {
            $table->decimal('total_other_deductions', 14, 2)->default(0)->after('total_loans_advances');
        });
    }

    public function down(): void
    {
        Schema::table('payroll_periods', function (Blueprint $table) {
            $table->dropColumn('total_other_deductions');
        });

        Schema::table('payroll_entries', function (Blueprint $table) {
            $table->dropColumn('other_deductions');
        });

        Schema::table('users', function (Blueprint $table) {
            $table->decimal('ihss_amount', 10, 2)->default(0)->after('bank_account_type');
            $table->decimal('isr_amount', 10, 2)->default(0)->after('ihss_amount');
            $table->decimal('rap_amount', 10, 2)->default(0)->after('isr_amount');
        });

        Schema::table('user_deductions', function (Blueprint $table) {
            $table->dropForeign(['preset_id']);
            $table->dropColumn(['preset_id', 'is_profile_deduction']);
            $table->date('deduction_date')->nullable(false)->change();
            $table->date('start_date')->nullable(false)->change();
        });
    }
};
