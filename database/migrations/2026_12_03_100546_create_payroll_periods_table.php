<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payroll_periods', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->date('start_date');
            $table->date('end_date');
            $table->string('status', 20)->default('draft'); // draft, approved, paid
            $table->decimal('total_base_salary', 14, 2)->default(0);
            $table->decimal('total_overtime', 14, 2)->default(0);
            $table->decimal('total_vacation', 14, 2)->default(0);
            $table->decimal('total_commissions', 14, 2)->default(0);
            $table->decimal('total_subtotal', 14, 2)->default(0);
            $table->decimal('total_ihss', 14, 2)->default(0);
            $table->decimal('total_isr', 14, 2)->default(0);
            $table->decimal('total_rap', 14, 2)->default(0);
            $table->decimal('total_loans_advances', 14, 2)->default(0);
            $table->decimal('total_late_deductions', 14, 2)->default(0);
            $table->decimal('total_deductions', 14, 2)->default(0);
            $table->decimal('total_net', 14, 2)->default(0);
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('approved_at')->nullable();
            $table->foreignId('paid_by')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('paid_at')->nullable();
            $table->timestamps();

            $table->index(['start_date', 'end_date']);
            $table->index('status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payroll_periods');
    }
};
