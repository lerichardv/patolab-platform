<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('users', 'employee_code')) {
            return;
        }

        $userIds = DB::table('users')
            ->orderBy('created_at', 'asc')
            ->orderBy('id', 'asc')
            ->pluck('id');

        if ($userIds->isEmpty()) {
            return;
        }

        DB::table('users')->update(['employee_code' => null]);

        foreach ($userIds as $index => $userId) {
            DB::table('users')
                ->where('id', $userId)
                ->update([
                    'employee_code' => str_pad((string) ($index + 1), 4, '0', STR_PAD_LEFT),
                ]);
        }
    }

    public function down(): void
    {
        // Preserva códigos existentes si se revierte de forma individual.
    }
};
