import HeadingSheet from '@/components/heading-sheet';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import CommissionRuleForm from './commission-rule-form';

interface User {
    id: number;
    name: string;
    email: string;
    commission_exempt?: boolean;
    role?: { id: number; name: string; slug: string } | null;
}

interface SpecimenType {
    id: number;
    name: string;
}

interface SpecimenTypeExamination {
    id: number;
    specimen_type: number;
    name: string;
}

export interface CommissionRuleFormItem {
    id?: number;
    user_id: number;
    participant_role?: 'pathologist' | 'collaborator' | 'both';
    specimen_type_id: number;
    specimen_type_examination_id: number;
    macroscopy_commission_enabled: boolean;
    macroscopy_calculation_type?: string | null;
    macroscopy_commission_value: string | number;
    macroscopy_percentage?: string | number;
    macroscopy_split_among_pathologists?: boolean;
    microscopy_commission_enabled: boolean;
    microscopy_calculation_type?: string | null;
    microscopy_commission_value: string | number;
    microscopy_percentage?: string | number;
    microscopy_split_among_pathologists?: boolean;
    collaborator_commission_enabled?: boolean;
    collaborator_calculation_type?: string | null;
    collaborator_fixed_amount?: string | number;
    collaborator_percentage?: string | number;
    applies_on_positive_cytology_only?: boolean;
    positive_cytology_pathologist_pct?: string | number | null;
    positive_cytology_collaborator_pct?: string | number | null;
    positive_cytology_split?: boolean;
    user?: User;
    specimen_type?: SpecimenType;
    specimen_type_examination?: SpecimenTypeExamination;
}

interface CommissionRuleSheetProps {
    rule?: CommissionRuleFormItem | null;
    bulkRules?: CommissionRuleFormItem[] | null;
    users: User[];
    specimenTypes: SpecimenType[];
    examinations: SpecimenTypeExamination[];
    isDuplicate?: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSuccess?: () => void;
}

export default function CommissionRuleSheet({
    rule,
    bulkRules = null,
    users,
    specimenTypes,
    examinations,
    isDuplicate = false,
    open,
    onOpenChange,
    onSuccess,
}: CommissionRuleSheetProps) {
    const isBulkMode = Boolean(bulkRules && bulkRules.length > 0);
    const bulkCount = bulkRules?.length ?? 0;

    let title = 'Nueva Regla de Comisión';
    let description =
        'Complete los campos para registrar una nueva regla de comisión.';

    if (isBulkMode) {
        title = `Editar Reglas en Lote (${bulkCount})`;
        description = `Seleccione las secciones que desea actualizar para ${
            bulkCount === 1
                ? 'la regla seleccionada'
                : `las ${bulkCount} reglas seleccionadas`
        }. Las secciones sin marcar mantendrán su configuración actual.`;
    } else if (rule) {
        if (isDuplicate) {
            title = 'Duplicar Regla de Comisión';
            description =
                'Configure los nuevos campos de destino para la regla copiada.';
        } else {
            title = 'Editar Regla de Comisión';
            description =
                'Actualice los valores o estados de la regla de comisión seleccionada.';
        }
    }

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="h-full w-full overflow-y-auto p-0 sm:max-w-[95vw] md:max-w-[780px]">
                <HeadingSheet title={title} description={description} />
                <CommissionRuleForm
                    rule={isBulkMode ? null : rule}
                    bulkRules={isBulkMode ? bulkRules : null}
                    users={users}
                    specimenTypes={specimenTypes}
                    examinations={examinations}
                    isDuplicate={isBulkMode ? false : isDuplicate}
                    onCancel={() => onOpenChange(false)}
                    onSuccess={() => {
                        onOpenChange(false);
                        onSuccess?.();
                    }}
                />
            </SheetContent>
        </Sheet>
    );
}
