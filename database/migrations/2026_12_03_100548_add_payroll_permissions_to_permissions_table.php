<?php

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    public function up(): void
    {
        $permissions = [
            ['name' => 'Marcar Entrada y Salida', 'slug' => 'attendance.clock'],
            ['name' => 'Ver Entradas y Salidas', 'slug' => 'attendance.view'],
            ['name' => 'Gestionar Entradas, Salidas y Vacaciones', 'slug' => 'attendance.manage'],
            ['name' => 'Ver Planilla y Honorarios', 'slug' => 'payroll.view'],
            ['name' => 'Gestionar Planilla, Préstamos y Pagos', 'slug' => 'payroll.manage'],
            ['name' => 'Configurar Horarios y Reglas de Planilla', 'slug' => 'payroll.settings'],
            ['name' => 'Exportar Planilla', 'slug' => 'payroll.export'],
        ];

        $createdPermissions = [];
        foreach ($permissions as $perm) {
            $createdPermissions[$perm['slug']] = Permission::updateOrCreate(
                ['slug' => $perm['slug']],
                ['name' => $perm['name']]
            );
        }

        $allIds = collect($createdPermissions)->pluck('id')->toArray();

        $admin = Role::where('slug', 'admin')->first();
        if ($admin) {
            $admin->permissions()->syncWithoutDetaching($allIds);
        }

        $clockPermissionId = [$createdPermissions['attendance.clock']->id];
        Role::whereIn('slug', [
            'pathologist',
            'technician_pathologist',
            'assistant_pathologist',
            'histotechnologist',
        ])->get()->each(function (Role $role) use ($clockPermissionId) {
            $role->permissions()->syncWithoutDetaching($clockPermissionId);
        });
    }

    public function down(): void
    {
        Permission::whereIn('slug', [
            'attendance.clock',
            'attendance.view',
            'attendance.manage',
            'payroll.view',
            'payroll.manage',
            'payroll.settings',
            'payroll.export',
        ])->delete();
    }
};
