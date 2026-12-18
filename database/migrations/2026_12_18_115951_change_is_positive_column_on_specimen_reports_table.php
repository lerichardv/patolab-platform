<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('specimen_reports', function (Blueprint $table) {
            $table->string('is_positive', 20)->nullable()->change();
        });

        DB::table('specimen_reports')
            ->where('is_positive', '1')
            ->update(['is_positive' => 'positive']);

        DB::table('specimen_reports')
            ->where('is_positive', '0')
            ->update(['is_positive' => 'negative']);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::table('specimen_reports')
            ->where('is_positive', 'positive')
            ->update(['is_positive' => '1']);

        DB::table('specimen_reports')
            ->where('is_positive', 'negative')
            ->update(['is_positive' => '0']);

        DB::table('specimen_reports')
            ->where('is_positive', 'non_diagnostic')
            ->update(['is_positive' => null]);

        Schema::table('specimen_reports', function (Blueprint $table) {
            $table->boolean('is_positive')->nullable()->change();
        });
    }
};
