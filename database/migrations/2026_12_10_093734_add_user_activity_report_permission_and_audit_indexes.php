<?php

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $permission = Permission::updateOrCreate(
            ['slug' => 'reports.user_activity.view'],
            ['name' => 'Ver Reporte de Actividad por Usuario']
        );

        $admin = Role::where('slug', 'admin')->first();
        if ($admin) {
            $admin->permissions()->syncWithoutDetaching([$permission->id]);
        }

        if (Schema::hasTable('audit_log')) {
            Schema::table('audit_log', function (Blueprint $table) {
                $table->index(['user', 'created_at'], 'audit_log_user_created_at_idx');
                $table->index(['created_at'], 'audit_log_created_at_idx');
            });
        }
    }

    public function down(): void
    {
        Permission::where('slug', 'reports.user_activity.view')->delete();

        if (Schema::hasTable('audit_log')) {
            Schema::table('audit_log', function (Blueprint $table) {
                $table->dropIndex('audit_log_user_created_at_idx');
                $table->dropIndex('audit_log_created_at_idx');
            });
        }
    }
};
