<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('employee_code', 32)->nullable()->unique()->after('email');
            $table->boolean('receives_payroll')->default(false)->after('active');
            $table->decimal('monthly_salary', 12, 2)->nullable()->after('receives_payroll');
            $table->decimal('hourly_rate', 10, 4)->nullable()->after('monthly_salary');
            $table->foreignId('bank_id')->nullable()->after('hourly_rate')->constrained('banks')->nullOnDelete();
            $table->string('bank_account_number', 64)->nullable()->after('bank_id');
            $table->string('bank_account_type', 32)->nullable()->after('bank_account_number');
            $table->decimal('ihss_amount', 10, 2)->default(0)->after('bank_account_type');
            $table->decimal('isr_amount', 10, 2)->default(0)->after('ihss_amount');
            $table->decimal('rap_amount', 10, 2)->default(0)->after('isr_amount');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropForeign(['bank_id']);
            $table->dropUnique(['employee_code']);
            $table->dropColumn([
                'employee_code',
                'receives_payroll',
                'monthly_salary',
                'hourly_rate',
                'bank_id',
                'bank_account_number',
                'bank_account_type',
                'ihss_amount',
                'isr_amount',
                'rap_amount',
            ]);
        });
    }
};
