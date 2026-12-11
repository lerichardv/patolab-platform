<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payroll_holidays', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->date('date');
            $table->boolean('is_recurring')->default(false);
            $table->decimal('multiplier', 5, 2)->default(2.00);
            $table->boolean('active')->default(true);
            $table->timestamps();

            $table->index(['date', 'active']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payroll_holidays');
    }
};
