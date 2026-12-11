import { Head, router, usePage } from '@inertiajs/react';
import debounce from 'lodash/debounce';
import { Edit2, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
    destroy as destroyUser,
    index as usersIndex,
} from '@/actions/App/Http/Controllers/UserController';
import { Pagination } from '@/components/pagination';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import type {
    BankOption,
    DeductionPresetOption,
    PayrollUser,
} from './user-form';
import UserSheet from './user-sheet';

interface UserRow extends PayrollUser {
    id: number;
    active: boolean;
    role?: {
        id: number;
        name: string;
        slug: string;
    };
}

interface Props {
    users: {
        data: UserRow[];
        links: any[];
        current_page: number;
        last_page: number;
        total: number;
        from: number;
        to: number;
    };
    roles: Array<{ id: number; name: string; slug: string }>;
    banks: BankOption[];
    deductionPresets: DeductionPresetOption[];
    recommendedEmployeeCode?: string;
    monthlyHoursDivisor: number;
    canViewSalaries?: boolean;
    filters: {
        search?: string;
    };
}

export default function UsersIndex({
    users,
    roles,
    banks,
    deductionPresets,
    recommendedEmployeeCode,
    monthlyHoursDivisor,
    canViewSalaries: canViewSalariesProp,
    filters,
}: Props) {
    const { auth } = usePage<any>().props;
    const canViewSalaries =
        canViewSalariesProp ??
        Boolean(auth.permissions?.includes('users.view_salaries'));
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
    const [userToDelete, setUserToDelete] = useState<UserRow | null>(null);
    const [search, setSearch] = useState(filters.search || '');

    const handleFilterChange = useCallback(
        (key: string, value: string) => {
            router.get(
                usersIndex().url,
                { ...filters, [key]: value, page: 1 },
                { preserveState: true, replace: true },
            );
        },
        [filters],
    );

    const debouncedSearch = useMemo(
        () =>
            debounce((value: string) => {
                handleFilterChange('search', value);
            }, 300),
        [handleFilterChange],
    );

    useEffect(() => {
        if (search !== (filters.search || '')) {
            debouncedSearch(search);
        }

        return () => debouncedSearch.cancel();
    }, [search, debouncedSearch, filters.search]);

    const handleCreate = () => {
        setSelectedUser(null);
        setIsSheetOpen(true);
    };

    const handleEdit = (user: UserRow) => {
        setSelectedUser(user);
        setIsSheetOpen(true);
    };

    const handleDeleteClick = (user: UserRow) => {
        setUserToDelete(user);
        setIsDeleteDialogOpen(true);
    };

    const confirmDelete = () => {
        if (userToDelete) {
            router.delete(destroyUser(userToDelete.id).url, {
                onSuccess: () => {
                    toast.success('Usuario desactivado correctamente');
                    setIsDeleteDialogOpen(false);
                },
                onError: (errors: any) => {
                    if (errors.error) {
                        toast.error(errors.error);
                    }

                    setIsDeleteDialogOpen(false);
                },
            });
        }
    };

    return (
        <>
            <Head title="Gestión de Usuarios" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <Users className="h-6 w-6 text-primary" />
                            <h1 className="text-2xl font-bold tracking-tight">
                                Usuarios
                            </h1>
                        </div>
                        <p className="text-muted-foreground">
                            {canViewSalaries
                                ? 'Administre colaboradores, códigos de empleado, salarios y cuentas bancarias.'
                                : 'Administre colaboradores, códigos de empleado y cuentas bancarias.'}
                        </p>
                    </div>
                    {auth.permissions?.includes('users.create') && (
                        <Button
                            onClick={handleCreate}
                            className="h-10 w-full px-5 text-sm md:w-auto"
                        >
                            <Plus className="mr-2 h-4 w-4" /> Nuevo Usuario
                        </Button>
                    )}
                </div>

                <div className="flex items-center gap-4">
                    <div className="relative w-full max-w-sm">
                        <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Buscar por nombre, correo o código..."
                            className="w-full pr-8 pl-8"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    debouncedSearch.flush();
                                }
                            }}
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearch('');
                                    debouncedSearch.cancel();
                                    handleFilterChange('search', '');
                                }}
                                className="absolute top-2.5 right-2.5 text-muted-foreground transition-colors hover:text-foreground"
                                title="Limpiar búsqueda"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                </div>

                <div className="rounded-md border bg-card">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Código</TableHead>
                                <TableHead>Nombre</TableHead>
                                <TableHead>Correo</TableHead>
                                <TableHead>Rol</TableHead>
                                <TableHead>
                                    {canViewSalaries
                                        ? 'Planilla / Cuenta'
                                        : 'Cuenta Bancaria'}
                                </TableHead>
                                <TableHead>Estado</TableHead>
                                <TableHead className="text-right">
                                    Acciones
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {users.data.length === 0 ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={7}
                                        className="h-24 text-center text-muted-foreground"
                                    >
                                        No se encontraron usuarios.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                users.data.map((user) => (
                                    <TableRow key={user.id}>
                                        <TableCell>
                                            {user.employee_code ? (
                                                <span className="rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono text-xs font-bold text-primary">
                                                    {user.employee_code}
                                                </span>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">
                                                    —
                                                </span>
                                            )}
                                        </TableCell>
                                        <TableCell className="font-medium">
                                            {user.name}
                                        </TableCell>
                                        <TableCell className="text-sm text-muted-foreground">
                                            {user.email}
                                        </TableCell>
                                        <TableCell>
                                            {user.role?.name || (
                                                <span className="text-xs text-muted-foreground italic">
                                                    Sin Rol
                                                </span>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col text-xs">
                                                {canViewSalaries &&
                                                    (user.receives_payroll ? (
                                                        <span className="font-mono font-medium text-foreground">
                                                            L.{' '}
                                                            {(
                                                                parseFloat(
                                                                    String(
                                                                        user.monthly_salary ||
                                                                            0,
                                                                    ),
                                                                ) / 2
                                                            ).toLocaleString(
                                                                'es-HN',
                                                                {
                                                                    minimumFractionDigits: 2,
                                                                    maximumFractionDigits: 2,
                                                                },
                                                            )}{' '}
                                                            / quinc.
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted-foreground">
                                                            Sin planilla fija
                                                        </span>
                                                    ))}
                                                {user.bank_account_number ? (
                                                    <span className="font-mono text-[11px] text-muted-foreground">
                                                        {user.bank?.name
                                                            ? `${user.bank.name} · `
                                                            : ''}
                                                        {
                                                            user.bank_account_number
                                                        }
                                                    </span>
                                                ) : (
                                                    !canViewSalaries && (
                                                        <span className="text-muted-foreground">
                                                            —
                                                        </span>
                                                    )
                                                )}
                                                {canViewSalaries &&
                                                    user.profile_deductions &&
                                                    user.profile_deductions.filter(
                                                        (d) =>
                                                            d.status ===
                                                            'active',
                                                    ).length > 0 && (
                                                        <span className="text-[11px] text-muted-foreground">
                                                            {
                                                                user.profile_deductions.filter(
                                                                    (d) =>
                                                                        d.status ===
                                                                        'active',
                                                                ).length
                                                            }{' '}
                                                            deducción(es)
                                                            activa(s)
                                                        </span>
                                                    )}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <Badge
                                                variant="secondary"
                                                className="rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                            >
                                                Activo
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                {user.id === auth.user.id && (
                                                    <span className="text-xs text-muted-foreground italic">
                                                        Tú
                                                    </span>
                                                )}
                                                {auth.permissions?.includes(
                                                    'users.edit',
                                                ) && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        title="Editar usuario"
                                                        onClick={() =>
                                                            handleEdit(user)
                                                        }
                                                    >
                                                        <Edit2 className="h-4 w-4" />
                                                    </Button>
                                                )}
                                                {user.id !== auth.user.id &&
                                                    auth.permissions?.includes(
                                                        'users.delete',
                                                    ) && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            title="Desactivar usuario"
                                                            className="text-destructive"
                                                            onClick={() =>
                                                                handleDeleteClick(
                                                                    user,
                                                                )
                                                            }
                                                        >
                                                            <Trash2 className="h-4 w-4" />
                                                        </Button>
                                                    )}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>

                <Pagination
                    links={users.links}
                    meta={{
                        from: users.from,
                        to: users.to,
                        total: users.total,
                    }}
                />
            </div>

            <UserSheet
                user={selectedUser}
                roles={roles}
                banks={banks}
                deductionPresets={deductionPresets}
                recommendedEmployeeCode={recommendedEmployeeCode}
                monthlyHoursDivisor={monthlyHoursDivisor}
                canViewSalaries={canViewSalaries}
                open={isSheetOpen}
                onOpenChange={setIsSheetOpen}
            />

            <AlertDialog
                open={isDeleteDialogOpen}
                onOpenChange={setIsDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Desactivar usuario?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Esta acción desactivará al usuario{' '}
                            <strong>{userToDelete?.name}</strong>. Ya no podrá
                            iniciar sesión en la plataforma.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmDelete}
                            className="bg-destructive text-white hover:bg-destructive/90"
                        >
                            Desactivar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
