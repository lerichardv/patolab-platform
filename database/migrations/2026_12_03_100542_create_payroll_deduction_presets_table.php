<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payroll_deduction_presets', function (Blueprint $table) {
            $table->id();
            $table->string('type', 20); // ihss, isr, rap, other
            $table->string('name');
            $table->decimal('min_salary', 12, 2)->default(0);
            $table->decimal('max_salary', 12, 2)->nullable();
            $table->decimal('default_amount', 10, 2)->default(0);
            $table->decimal('percentage', 6, 4)->nullable();
            $table->text('notes')->nullable();
            $table->boolean('active')->default(true);
            $table->timestamps();

            $table->index(['type', 'active']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payroll_deduction_presets');
    }
};
