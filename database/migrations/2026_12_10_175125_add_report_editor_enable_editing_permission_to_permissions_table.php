<?php

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        $permission = Permission::updateOrCreate(
            ['slug' => 'report_editor.enable_editing'],
            ['name' => 'Activar Edición en Reportes Finalizados']
        );

        $roles = Role::whereIn('slug', ['admin', 'pathologist'])->get();

        foreach ($roles as $role) {
            $role->permissions()->syncWithoutDetaching([$permission->id]);
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        $permission = Permission::where('slug', 'report_editor.enable_editing')->first();

        if ($permission) {
            $permission->roles()->detach();
            $permission->delete();
        }
    }
};
