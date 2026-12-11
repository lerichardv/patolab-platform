<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Convertir status de ENUM('pending','paid','cancelled') a VARCHAR(30) para soportar el estado unificado
        Schema::table('user_commissions', function (Blueprint $table) {
            $table->string('status', 30)->default('pending_approval')->change();
        });

        // Unificar estados existentes: cancelled se conserva; approved/paid pasan a approved; resto a pending_approval
        if (Schema::hasColumn('user_commissions', 'approval_status')) {
            DB::table('user_commissions')
                ->where('status', '!=', 'cancelled')
                ->where(function ($query) {
                    $query->where('approval_status', 'approved')
                        ->orWhere('status', 'paid')
                        ->orWhereNotNull('approved_at');
                })
                ->update(['status' => 'approved']);

            DB::table('user_commissions')
                ->whereNotIn('status', ['approved', 'cancelled'])
                ->update(['status' => 'pending_approval']);

            Schema::table('user_commissions', function (Blueprint $table) {
                $table->dropColumn('approval_status');
            });
        } else {
            DB::table('user_commissions')
                ->where('status', 'paid')
                ->update(['status' => 'approved']);

            DB::table('user_commissions')
                ->whereNotIn('status', ['approved', 'cancelled'])
                ->update(['status' => 'pending_approval']);
        }
    }

    public function down(): void
    {
        if (! Schema::hasColumn('user_commissions', 'approval_status')) {
            Schema::table('user_commissions', function (Blueprint $table) {
                $table->string('approval_status', 20)->default('pending_approval')->after('status');
            });
        }

        DB::table('user_commissions')
            ->where('status', 'approved')
            ->update([
                'approval_status' => 'approved',
                'status' => 'pending',
            ]);

        DB::table('user_commissions')
            ->where('status', 'pending_approval')
            ->update([
                'approval_status' => 'pending_approval',
                'status' => 'pending',
            ]);
    }
};
