<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_records', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('work_date');
            $table->string('entry_type', 20)->default('work'); // work, vacation
            $table->dateTime('clock_in_at')->nullable();
            $table->dateTime('clock_out_at')->nullable();
            $table->string('clock_in_method', 32)->default('self_topbar'); // self_topbar, employee_code, admin_manual, bulk_vacation
            $table->decimal('regular_hours', 6, 2)->default(0);
            $table->decimal('overtime_25_hours', 6, 2)->default(0);
            $table->decimal('overtime_50_hours', 6, 2)->default(0);
            $table->decimal('overtime_75_hours', 6, 2)->default(0);
            $table->decimal('overtime_100_hours', 6, 2)->default(0);
            $table->decimal('vacation_hours', 6, 2)->default(0);
            $table->boolean('is_holiday')->default(false);
            $table->boolean('is_sunday')->default(false);
            $table->boolean('is_late')->default(false);
            $table->unsignedInteger('late_minutes')->default(0);
            $table->string('late_status', 20)->nullable(); // pending, excused, penalized
            $table->text('late_reason')->nullable();
            $table->foreignId('late_reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('late_reviewed_at')->nullable();
            $table->boolean('vacation_approved')->default(false);
            $table->foreignId('vacation_approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['user_id', 'work_date']);
            $table->index('entry_type');
            $table->index(['is_late', 'late_status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_records');
    }
};
