<?php

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_commissions', function (Blueprint $table) {
            $table->string('approval_status', 20)->default('pending_approval')->after('status');
        });

        DB::table('user_commissions')
            ->whereNotNull('approved_at')
            ->orWhere('status', 'paid')
            ->update([
                'approval_status' => 'approved',
            ]);

        Schema::table('specimen', function (Blueprint $table) {
            $table->timestamp('commissions_approved_at')->nullable()->after('commissions_configured_by');
            $table->foreignId('commissions_approved_by')->nullable()->after('commissions_approved_at')->constrained('users')->nullOnDelete();
        });

        DB::table('specimen')
            ->whereNotNull('commissions_configured_at')
            ->whereNotExists(function ($query) {
                $query->select(DB::raw(1))
                    ->from('user_commissions')
                    ->whereColumn('user_commissions.specimen_id', 'specimen.id')
                    ->where('user_commissions.status', '!=', 'cancelled')
                    ->where('user_commissions.approval_status', '!=', 'approved');
            })
            ->update([
                'commissions_approved_at' => DB::raw('commissions_configured_at'),
                'commissions_approved_by' => DB::raw('commissions_configured_by'),
            ]);

        $newPermissions = [
            ['name' => 'Aprobar Comisiones Otorgadas', 'slug' => 'user_commissions.approve'],
            ['name' => 'Ver Comisiones de Todos los Usuarios', 'slug' => 'user_commissions.view_all'],
            ['name' => 'Ver Salarios de Usuarios', 'slug' => 'users.view_salaries'],
        ];

        $createdIds = [];
        foreach ($newPermissions as $perm) {
            $record = Permission::updateOrCreate(
                ['slug' => $perm['slug']],
                ['name' => $perm['name']]
            );
            $createdIds[] = $record->id;
        }

        $admin = Role::where('slug', 'admin')->first();
        if ($admin) {
            $admin->permissions()->syncWithoutDetaching($createdIds);
        }
    }

    public function down(): void
    {
        Permission::whereIn('slug', [
            'user_commissions.approve',
            'user_commissions.view_all',
            'users.view_salaries',
        ])->delete();

        Schema::table('specimen', function (Blueprint $table) {
            $table->dropForeign(['commissions_approved_by']);
            $table->dropColumn([
                'commissions_approved_at',
                'commissions_approved_by',
            ]);
        });

        Schema::table('user_commissions', function (Blueprint $table) {
            $table->dropColumn('approval_status');
        });
    }
};
