import HeadingSheet from '@/components/heading-sheet';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import UserForm from './user-form';
import type {
    BankOption,
    DeductionPresetOption,
    PayrollUser,
} from './user-form';

interface UserSheetProps {
    user?: PayrollUser | null;
    roles: Array<{ id: number; name: string; slug: string }>;
    banks: BankOption[];
    deductionPresets?: DeductionPresetOption[];
    recommendedEmployeeCode?: string;
    monthlyHoursDivisor?: number;
    canViewSalaries?: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export default function UserSheet({
    user,
    roles,
    banks,
    deductionPresets = [],
    recommendedEmployeeCode,
    monthlyHoursDivisor = 240,
    canViewSalaries = false,
    open,
    onOpenChange,
}: UserSheetProps) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-[95vw] md:max-w-[920px] lg:max-w-[1060px]">
                <HeadingSheet
                    title={user ? 'Editar Usuario' : 'Nuevo Usuario'}
                    description={
                        user
                            ? canViewSalaries
                                ? 'Actualice la información del usuario, datos salariales, deducciones y cuenta bancaria.'
                                : 'Actualice la información del usuario y su cuenta bancaria.'
                            : 'Complete los campos para registrar un nuevo colaborador.'
                    }
                />
                <UserForm
                    user={user || undefined}
                    roles={roles}
                    banks={banks}
                    deductionPresets={deductionPresets}
                    recommendedEmployeeCode={recommendedEmployeeCode}
                    monthlyHoursDivisor={monthlyHoursDivisor}
                    canViewSalaries={canViewSalaries}
                    onSuccess={() => onOpenChange(false)}
                />
            </SheetContent>
        </Sheet>
    );
}
