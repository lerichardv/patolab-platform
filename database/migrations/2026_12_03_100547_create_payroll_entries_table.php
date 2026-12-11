<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payroll_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('payroll_period_id')->constrained('payroll_periods')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('sort_order')->default(0);
            $table->decimal('biweekly_salary', 12, 2)->default(0);
            $table->decimal('hourly_rate', 10, 4)->default(0);
            $table->decimal('regular_hours', 8, 2)->default(0);
            $table->decimal('overtime_25_hours', 8, 2)->default(0);
            $table->decimal('overtime_50_hours', 8, 2)->default(0);
            $table->decimal('overtime_75_hours', 8, 2)->default(0);
            $table->decimal('overtime_100_hours', 8, 2)->default(0);
            $table->decimal('overtime_amount', 12, 2)->default(0);
            $table->decimal('vacation_hours', 8, 2)->default(0);
            $table->decimal('vacation_amount', 12, 2)->default(0);
            $table->decimal('commissions_amount', 12, 2)->default(0);
            $table->decimal('subtotal', 12, 2)->default(0);
            $table->decimal('ihss_deduction', 12, 2)->default(0);
            $table->decimal('isr_deduction', 12, 2)->default(0);
            $table->decimal('rap_deduction', 12, 2)->default(0);
            $table->decimal('loan_advance_deduction', 12, 2)->default(0);
            $table->decimal('late_deduction', 12, 2)->default(0);
            $table->decimal('total_deductions', 12, 2)->default(0);
            $table->decimal('net_pay', 12, 2)->default(0);
            $table->json('bank_snapshot')->nullable();
            $table->json('calculation_breakdown')->nullable();
            $table->timestamps();

            $table->unique(['payroll_period_id', 'user_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payroll_entries');
    }
};
