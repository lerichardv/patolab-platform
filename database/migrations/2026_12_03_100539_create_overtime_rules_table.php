<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('overtime_rules', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('day_type', 20); // weekday, saturday, sunday, holiday
            $table->time('start_time');
            $table->time('end_time'); // 23:59:59 or 24:00:00 treated as end of day
            $table->decimal('surcharge_percentage', 5, 2); // 25.00, 50.00, 75.00, 100.00
            $table->decimal('multiplier', 5, 2); // 1.25, 1.50, 1.75, 2.00
            $table->unsignedSmallInteger('priority')->default(1);
            $table->boolean('active')->default(true);
            $table->timestamps();

            $table->index(['day_type', 'active']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('overtime_rules');
    }
};
