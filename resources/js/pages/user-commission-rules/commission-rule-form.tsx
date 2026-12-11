import { useForm } from '@inertiajs/react';
import { Check, ChevronsUpDown, Info, Layers, X } from 'lucide-react';
import type { FormEventHandler } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
    bulkUpdate as bulkUpdateRules,
    store as storeRule,
    update as updateRule,
} from '@/actions/App/Http/Controllers/UserCommissionRuleController';
import InputError from '@/components/input-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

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

interface Rule {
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

interface CommissionRuleFormProps {
    rule?: Rule | null;
    bulkRules?: Rule[] | null;
    users: User[];
    specimenTypes: SpecimenType[];
    examinations: SpecimenTypeExamination[];
    isDuplicate?: boolean;
    onCancel?: () => void;
    onSuccess: () => void;
}

const PARTICIPANT_ROLE_LABELS: Record<string, string> = {
    pathologist: 'Patólogo',
    collaborator: 'Colaborador / Citotecnólogo',
    both: 'Ambos (Patólogo y Colaborador)',
};

function formatCommissionSummary(
    enabled: boolean,
    type: string | null | undefined,
    fixedValue: string | number | undefined,
    pctValue: string | number | undefined,
    split?: boolean,
): string {
    if (!enabled || type === 'none') {
        return 'Deshabilitado';
    }

    const fixedNum = parseFloat(String(fixedValue ?? '0')) || 0;
    const pctNum = parseFloat(String(pctValue ?? '0')) || 0;
    const fixedStr = fixedNum.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    const pctStr = pctNum.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

    if (type === 'percentage') {
        return `${pctStr}%${split ? ' (÷ Patólogos)' : ''}`;
    }

    if (type === 'mixed') {
        return `Mixto: L. ${fixedStr} + ${pctStr}%${split ? ' (÷)' : ''}`;
    }

    return `Fijo: L. ${fixedStr}`;
}

function getSharedBulkDefaults(bulkRules: Rule[]) {
    const first = bulkRules[0];

    const firstRole = first.participant_role || 'pathologist';
    const sameRole = bulkRules.every(
        (r) => (r.participant_role || 'pathologist') === firstRole,
    );

    const sameMacro = bulkRules.every(
        (r) =>
            Boolean(r.macroscopy_commission_enabled) ===
                Boolean(first.macroscopy_commission_enabled) &&
            (r.macroscopy_calculation_type || 'fixed') ===
                (first.macroscopy_calculation_type || 'fixed') &&
            Number(r.macroscopy_commission_value ?? 0) ===
                Number(first.macroscopy_commission_value ?? 0) &&
            Number(r.macroscopy_percentage ?? 0) ===
                Number(first.macroscopy_percentage ?? 0) &&
            Boolean(r.macroscopy_split_among_pathologists) ===
                Boolean(first.macroscopy_split_among_pathologists),
    );

    const sameMicro = bulkRules.every(
        (r) =>
            Boolean(r.microscopy_commission_enabled) ===
                Boolean(first.microscopy_commission_enabled) &&
            (r.microscopy_calculation_type || 'fixed') ===
                (first.microscopy_calculation_type || 'fixed') &&
            Number(r.microscopy_commission_value ?? 0) ===
                Number(first.microscopy_commission_value ?? 0) &&
            Number(r.microscopy_percentage ?? 0) ===
                Number(first.microscopy_percentage ?? 0) &&
            Boolean(r.microscopy_split_among_pathologists ?? true) ===
                Boolean(first.microscopy_split_among_pathologists ?? true),
    );

    const sameCollab = bulkRules.every(
        (r) =>
            Boolean(r.collaborator_commission_enabled) ===
                Boolean(first.collaborator_commission_enabled) &&
            (r.collaborator_calculation_type || 'fixed') ===
                (first.collaborator_calculation_type || 'fixed') &&
            Number(r.collaborator_fixed_amount ?? 0) ===
                Number(first.collaborator_fixed_amount ?? 0) &&
            Number(r.collaborator_percentage ?? 0) ===
                Number(first.collaborator_percentage ?? 0),
    );

    const firstPosPath =
        first.positive_cytology_pathologist_pct !== null &&
        first.positive_cytology_pathologist_pct !== undefined
            ? String(first.positive_cytology_pathologist_pct)
            : '';
    const firstPosCollab =
        first.positive_cytology_collaborator_pct !== null &&
        first.positive_cytology_collaborator_pct !== undefined
            ? String(first.positive_cytology_collaborator_pct)
            : '';

    const samePosCyt = bulkRules.every((r) => {
        const posPath =
            r.positive_cytology_pathologist_pct !== null &&
            r.positive_cytology_pathologist_pct !== undefined
                ? String(r.positive_cytology_pathologist_pct)
                : '';
        const posCollab =
            r.positive_cytology_collaborator_pct !== null &&
            r.positive_cytology_collaborator_pct !== undefined
                ? String(r.positive_cytology_collaborator_pct)
                : '';

        return (
            Boolean(r.applies_on_positive_cytology_only) ===
                Boolean(first.applies_on_positive_cytology_only) &&
            posPath === firstPosPath &&
            posCollab === firstPosCollab &&
            Boolean(r.positive_cytology_split ?? true) ===
                Boolean(first.positive_cytology_split ?? true)
        );
    });

    return {
        sameRole,
        roleSummary: sameRole
            ? `Actual en todas: ${PARTICIPANT_ROLE_LABELS[firstRole] || firstRole}`
            : 'Valores mixtos entre las reglas seleccionadas',
        participant_role: (sameRole ? firstRole : 'pathologist') as
            | 'pathologist'
            | 'collaborator'
            | 'both',

        sameMacro,
        macroSummary: sameMacro
            ? `Actual en todas: ${formatCommissionSummary(
                  Boolean(first.macroscopy_commission_enabled),
                  first.macroscopy_calculation_type,
                  first.macroscopy_commission_value,
                  first.macroscopy_percentage,
                  Boolean(first.macroscopy_split_among_pathologists),
              )}`
            : 'Valores mixtos entre las reglas seleccionadas',
        macroscopy_commission_enabled: sameMacro
            ? Boolean(first.macroscopy_commission_enabled)
            : false,
        macroscopy_calculation_type: sameMacro
            ? first.macroscopy_calculation_type || 'fixed'
            : 'fixed',
        macroscopy_commission_value: sameMacro
            ? String(first.macroscopy_commission_value ?? '0.00')
            : '0.00',
        macroscopy_percentage: sameMacro
            ? String(first.macroscopy_percentage ?? '0.00')
            : '0.00',
        macroscopy_split_among_pathologists: sameMacro
            ? Boolean(first.macroscopy_split_among_pathologists)
            : false,

        sameMicro,
        microSummary: sameMicro
            ? `Actual en todas: ${formatCommissionSummary(
                  Boolean(first.microscopy_commission_enabled),
                  first.microscopy_calculation_type,
                  first.microscopy_commission_value,
                  first.microscopy_percentage,
                  Boolean(first.microscopy_split_among_pathologists ?? true),
              )}`
            : 'Valores mixtos entre las reglas seleccionadas',
        microscopy_commission_enabled: sameMicro
            ? Boolean(first.microscopy_commission_enabled)
            : false,
        microscopy_calculation_type: sameMicro
            ? first.microscopy_calculation_type || 'fixed'
            : 'fixed',
        microscopy_commission_value: sameMicro
            ? String(first.microscopy_commission_value ?? '0.00')
            : '0.00',
        microscopy_percentage: sameMicro
            ? String(first.microscopy_percentage ?? '0.00')
            : '0.00',
        microscopy_split_among_pathologists: sameMicro
            ? Boolean(first.microscopy_split_among_pathologists ?? true)
            : true,

        sameCollab,
        collabSummary: sameCollab
            ? `Actual en todas: ${formatCommissionSummary(
                  Boolean(first.collaborator_commission_enabled),
                  first.collaborator_calculation_type,
                  first.collaborator_fixed_amount,
                  first.collaborator_percentage,
                  false,
              )}`
            : 'Valores mixtos entre las reglas seleccionadas',
        collaborator_commission_enabled: sameCollab
            ? Boolean(first.collaborator_commission_enabled)
            : false,
        collaborator_calculation_type: sameCollab
            ? first.collaborator_calculation_type || 'fixed'
            : 'fixed',
        collaborator_fixed_amount: sameCollab
            ? String(first.collaborator_fixed_amount ?? '0.00')
            : '0.00',
        collaborator_percentage: sameCollab
            ? String(first.collaborator_percentage ?? '0.00')
            : '0.00',

        samePosCyt,
        posCytSummary: samePosCyt
            ? firstPosPath || firstPosCollab
                ? `Actual en todas: ${firstPosPath ? `Pat ${firstPosPath}%` : ''}${firstPosPath && firstPosCollab ? ' / ' : ''}${firstPosCollab ? `Col ${firstPosCollab}%` : ''}`
                : 'Actual en todas: Sin porcentajes especiales'
            : 'Valores mixtos entre las reglas seleccionadas',
        applies_on_positive_cytology_only: samePosCyt
            ? Boolean(first.applies_on_positive_cytology_only)
            : false,
        positive_cytology_pathologist_pct: samePosCyt ? firstPosPath : '',
        positive_cytology_collaborator_pct: samePosCyt ? firstPosCollab : '',
        positive_cytology_split: samePosCyt
            ? Boolean(first.positive_cytology_split ?? true)
            : true,
    };
}

function BulkSectionToggle({
    id,
    checked,
    onCheckedChange,
    summary,
}: {
    id: string;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    summary: string;
}) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
            <div className="flex items-center gap-2.5">
                <Checkbox
                    id={id}
                    checked={checked}
                    onCheckedChange={(val) => onCheckedChange(Boolean(val))}
                />
                <Label
                    htmlFor={id}
                    className="cursor-pointer text-xs font-semibold text-foreground"
                >
                    Actualizar esta sección
                </Label>
            </div>
            <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">
                    {summary}
                </span>
                <Badge
                    variant={checked ? 'default' : 'secondary'}
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                >
                    {checked ? 'Se aplicará' : 'Sin cambios'}
                </Badge>
            </div>
        </div>
    );
}

function FormCombobox({
    options,
    value,
    onChange,
    placeholder,
    emptyMessage = 'No se encontraron resultados.',
    disabled = false,
    multiple = false,
}: {
    options: { label: string; value: string }[];
    value: string | string[];
    onChange: (value: any) => void;
    placeholder: string;
    emptyMessage?: string;
    disabled?: boolean;
    multiple?: boolean;
}) {
    const [open, setOpen] = useState(false);

    const selectedValues = Array.isArray(value) ? value : value ? [value] : [];
    const selectedOptions = options.filter((opt) =>
        selectedValues.includes(opt.value),
    );

    return (
        <Popover open={open} onOpenChange={setOpen} modal={true}>
            <PopoverTrigger asChild className="w-full">
                <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="h-auto min-h-10 w-full justify-between px-3 py-1.5 text-left font-normal"
                    disabled={disabled}
                >
                    <div className="flex max-h-24 max-w-[90%] flex-wrap items-center gap-1 overflow-y-auto pr-1">
                        {selectedOptions.length > 0 ? (
                            selectedOptions.map((opt) => (
                                <span
                                    key={opt.value}
                                    className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground"
                                >
                                    {opt.label}
                                    {multiple && (
                                        <span
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                const newValue =
                                                    selectedValues.filter(
                                                        (v) => v !== opt.value,
                                                    );
                                                onChange(newValue);
                                            }}
                                            className="ml-1 cursor-pointer rounded-full p-0.5 hover:bg-muted-foreground/20"
                                        >
                                            <X className="h-3 w-3" />
                                        </span>
                                    )}
                                </span>
                            ))
                        ) : (
                            <span className="text-muted-foreground">
                                {placeholder}
                            </span>
                        )}
                    </div>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                className="z-[120] w-[var(--radix-popover-trigger-width)] p-0"
                align="start"
            >
                <Command>
                    <CommandInput placeholder={`Buscar...`} />
                    <CommandList>
                        {multiple && options.length > 0 && (
                            <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3 py-2 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        onChange(options.map((o) => o.value));
                                    }}
                                    className="cursor-pointer font-medium text-primary transition-all hover:underline"
                                >
                                    Seleccionar todos
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        onChange([]);
                                    }}
                                    className="cursor-pointer font-medium text-muted-foreground transition-all hover:text-destructive hover:underline"
                                >
                                    Deseleccionar todos
                                </button>
                            </div>
                        )}
                        <CommandEmpty>{emptyMessage}</CommandEmpty>
                        <CommandGroup>
                            {options.map((option) => {
                                const isSelected = selectedValues.includes(
                                    option.value,
                                );

                                return (
                                    <CommandItem
                                        key={option.value}
                                        value={option.label}
                                        onSelect={() => {
                                            if (multiple) {
                                                const newValue = isSelected
                                                    ? selectedValues.filter(
                                                          (v) =>
                                                              v !==
                                                              option.value,
                                                      )
                                                    : [
                                                          ...selectedValues,
                                                          option.value,
                                                      ];
                                                onChange(newValue);
                                            } else {
                                                onChange(option.value);
                                                setOpen(false);
                                            }
                                        }}
                                    >
                                        {multiple ? (
                                            <div
                                                className={cn(
                                                    'mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary transition-all',
                                                    isSelected
                                                        ? 'bg-primary text-primary-foreground'
                                                        : 'opacity-50',
                                                )}
                                            >
                                                <Check className="h-3 w-3 stroke-[3]" />
                                            </div>
                                        ) : (
                                            <Check
                                                className={cn(
                                                    'mr-2 h-4 w-4 shrink-0',
                                                    isSelected
                                                        ? 'opacity-100'
                                                        : 'opacity-0',
                                                )}
                                            />
                                        )}
                                        <span className="truncate">
                                            {option.label}
                                        </span>
                                    </CommandItem>
                                );
                            })}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}

export default function CommissionRuleForm({
    rule,
    bulkRules = null,
    users,
    specimenTypes,
    examinations,
    isDuplicate = false,
    onCancel,
    onSuccess,
}: CommissionRuleFormProps) {
    const isBulkMode = Boolean(bulkRules && bulkRules.length > 0);
    const isEditMode = !isBulkMode && !!rule?.id && !isDuplicate;
    const [showAllSelectedRules, setShowAllSelectedRules] = useState(false);

    const bulkDefaults = useMemo(() => {
        if (!bulkRules || bulkRules.length === 0) {
            return null;
        }

        return getSharedBulkDefaults(bulkRules);
    }, [bulkRules]);

    const bulkRuleIdsKey = useMemo(() => {
        if (!bulkRules || bulkRules.length === 0) {
            return '';
        }

        return bulkRules
            .map((r) => r.id)
            .filter((id): id is number => id !== undefined)
            .sort((a, b) => a - b)
            .join(',');
    }, [bulkRules]);

    const { data, setData, post, put, processing, errors, reset, clearErrors } =
        useForm({
            ids: (bulkRules ?? [])
                .map((r) => r.id)
                .filter((id): id is number => id !== undefined),
            update_participant_role: false,
            update_macroscopy: false,
            update_microscopy: false,
            update_collaborator: false,
            update_positive_cytology: false,
            user_id: rule?.user_id?.toString() || '',
            participant_role: (bulkDefaults?.participant_role ||
                rule?.participant_role ||
                'pathologist') as 'pathologist' | 'collaborator' | 'both',
            specimen_type_id: isEditMode
                ? rule?.specimen_type_id?.toString() || ''
                : '',
            specimen_type_examination_id: isEditMode
                ? rule?.specimen_type_examination_id?.toString() || ''
                : '',
            specimen_type_ids:
                isEditMode || isBulkMode || isDuplicate
                    ? []
                    : rule?.specimen_type_id
                      ? [rule.specimen_type_id.toString()]
                      : [],
            specimen_type_examination_ids:
                isEditMode || isBulkMode || isDuplicate
                    ? []
                    : rule?.specimen_type_examination_id
                      ? [rule.specimen_type_examination_id.toString()]
                      : [],
            macroscopy_commission_enabled:
                bulkDefaults?.macroscopy_commission_enabled ??
                rule?.macroscopy_commission_enabled ??
                false,
            macroscopy_calculation_type:
                bulkDefaults?.macroscopy_calculation_type ||
                rule?.macroscopy_calculation_type ||
                'fixed',
            macroscopy_commission_value:
                bulkDefaults?.macroscopy_commission_value ??
                rule?.macroscopy_commission_value?.toString() ??
                '0.00',
            macroscopy_percentage:
                bulkDefaults?.macroscopy_percentage ??
                rule?.macroscopy_percentage?.toString() ??
                '0.00',
            macroscopy_split_among_pathologists:
                bulkDefaults?.macroscopy_split_among_pathologists ??
                rule?.macroscopy_split_among_pathologists ??
                false,
            microscopy_commission_enabled:
                bulkDefaults?.microscopy_commission_enabled ??
                rule?.microscopy_commission_enabled ??
                false,
            microscopy_calculation_type:
                bulkDefaults?.microscopy_calculation_type ||
                rule?.microscopy_calculation_type ||
                'fixed',
            microscopy_commission_value:
                bulkDefaults?.microscopy_commission_value ??
                rule?.microscopy_commission_value?.toString() ??
                '0.00',
            microscopy_percentage:
                bulkDefaults?.microscopy_percentage ??
                rule?.microscopy_percentage?.toString() ??
                '0.00',
            microscopy_split_among_pathologists:
                bulkDefaults?.microscopy_split_among_pathologists ??
                rule?.microscopy_split_among_pathologists ??
                true,
            collaborator_commission_enabled:
                bulkDefaults?.collaborator_commission_enabled ??
                rule?.collaborator_commission_enabled ??
                false,
            collaborator_calculation_type:
                bulkDefaults?.collaborator_calculation_type ||
                rule?.collaborator_calculation_type ||
                'fixed',
            collaborator_fixed_amount:
                bulkDefaults?.collaborator_fixed_amount ??
                rule?.collaborator_fixed_amount?.toString() ??
                '0.00',
            collaborator_percentage:
                bulkDefaults?.collaborator_percentage ??
                rule?.collaborator_percentage?.toString() ??
                '0.00',
            applies_on_positive_cytology_only:
                bulkDefaults?.applies_on_positive_cytology_only ??
                rule?.applies_on_positive_cytology_only ??
                false,
            positive_cytology_pathologist_pct:
                bulkDefaults?.positive_cytology_pathologist_pct ??
                (rule?.positive_cytology_pathologist_pct !== null &&
                rule?.positive_cytology_pathologist_pct !== undefined
                    ? String(rule.positive_cytology_pathologist_pct)
                    : ''),
            positive_cytology_collaborator_pct:
                bulkDefaults?.positive_cytology_collaborator_pct ??
                (rule?.positive_cytology_collaborator_pct !== null &&
                rule?.positive_cytology_collaborator_pct !== undefined
                    ? String(rule.positive_cytology_collaborator_pct)
                    : ''),
            positive_cytology_split:
                bulkDefaults?.positive_cytology_split ??
                rule?.positive_cytology_split ??
                true,
        });

    useEffect(() => {
        clearErrors();

        if (isBulkMode && bulkRules && bulkDefaults) {
            setData({
                ids: bulkRules
                    .map((r) => r.id)
                    .filter((id): id is number => id !== undefined),
                update_participant_role: false,
                update_macroscopy: false,
                update_microscopy: false,
                update_collaborator: false,
                update_positive_cytology: false,
                user_id: '',
                participant_role: bulkDefaults.participant_role,
                specimen_type_id: '',
                specimen_type_examination_id: '',
                specimen_type_ids: [],
                specimen_type_examination_ids: [],
                macroscopy_commission_enabled:
                    bulkDefaults.macroscopy_commission_enabled,
                macroscopy_calculation_type:
                    bulkDefaults.macroscopy_calculation_type,
                macroscopy_commission_value:
                    bulkDefaults.macroscopy_commission_value,
                macroscopy_percentage: bulkDefaults.macroscopy_percentage,
                macroscopy_split_among_pathologists:
                    bulkDefaults.macroscopy_split_among_pathologists,
                microscopy_commission_enabled:
                    bulkDefaults.microscopy_commission_enabled,
                microscopy_calculation_type:
                    bulkDefaults.microscopy_calculation_type,
                microscopy_commission_value:
                    bulkDefaults.microscopy_commission_value,
                microscopy_percentage: bulkDefaults.microscopy_percentage,
                microscopy_split_among_pathologists:
                    bulkDefaults.microscopy_split_among_pathologists,
                collaborator_commission_enabled:
                    bulkDefaults.collaborator_commission_enabled,
                collaborator_calculation_type:
                    bulkDefaults.collaborator_calculation_type,
                collaborator_fixed_amount:
                    bulkDefaults.collaborator_fixed_amount,
                collaborator_percentage: bulkDefaults.collaborator_percentage,
                applies_on_positive_cytology_only:
                    bulkDefaults.applies_on_positive_cytology_only,
                positive_cytology_pathologist_pct:
                    bulkDefaults.positive_cytology_pathologist_pct,
                positive_cytology_collaborator_pct:
                    bulkDefaults.positive_cytology_collaborator_pct,
                positive_cytology_split: bulkDefaults.positive_cytology_split,
            });
        } else if (rule) {
            setData({
                ids: [],
                update_participant_role: false,
                update_macroscopy: false,
                update_microscopy: false,
                update_collaborator: false,
                update_positive_cytology: false,
                user_id: rule.user_id.toString(),
                participant_role: rule.participant_role || 'pathologist',
                specimen_type_id: isEditMode
                    ? rule.specimen_type_id.toString()
                    : '',
                specimen_type_examination_id: isEditMode
                    ? rule.specimen_type_examination_id.toString()
                    : '',
                specimen_type_ids: isEditMode
                    ? []
                    : isDuplicate
                      ? []
                      : [rule.specimen_type_id.toString()],
                specimen_type_examination_ids: isEditMode
                    ? []
                    : isDuplicate
                      ? []
                      : [rule.specimen_type_examination_id.toString()],
                macroscopy_commission_enabled:
                    rule.macroscopy_commission_enabled,
                macroscopy_calculation_type:
                    rule.macroscopy_calculation_type || 'fixed',
                macroscopy_commission_value:
                    rule.macroscopy_commission_value.toString(),
                macroscopy_percentage: (
                    rule.macroscopy_percentage ?? '0.00'
                ).toString(),
                macroscopy_split_among_pathologists: Boolean(
                    rule.macroscopy_split_among_pathologists,
                ),
                microscopy_commission_enabled:
                    rule.microscopy_commission_enabled,
                microscopy_calculation_type:
                    rule.microscopy_calculation_type || 'fixed',
                microscopy_commission_value:
                    rule.microscopy_commission_value.toString(),
                microscopy_percentage: (
                    rule.microscopy_percentage ?? '0.00'
                ).toString(),
                microscopy_split_among_pathologists:
                    rule.microscopy_split_among_pathologists ?? true,
                collaborator_commission_enabled: Boolean(
                    rule.collaborator_commission_enabled,
                ),
                collaborator_calculation_type:
                    rule.collaborator_calculation_type || 'fixed',
                collaborator_fixed_amount: (
                    rule.collaborator_fixed_amount ?? '0.00'
                ).toString(),
                collaborator_percentage: (
                    rule.collaborator_percentage ?? '0.00'
                ).toString(),
                applies_on_positive_cytology_only: Boolean(
                    rule.applies_on_positive_cytology_only,
                ),
                positive_cytology_pathologist_pct:
                    rule.positive_cytology_pathologist_pct !== null &&
                    rule.positive_cytology_pathologist_pct !== undefined
                        ? String(rule.positive_cytology_pathologist_pct)
                        : '',
                positive_cytology_collaborator_pct:
                    rule.positive_cytology_collaborator_pct !== null &&
                    rule.positive_cytology_collaborator_pct !== undefined
                        ? String(rule.positive_cytology_collaborator_pct)
                        : '',
                positive_cytology_split: rule.positive_cytology_split ?? true,
            });
        } else {
            reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rule, isDuplicate, isEditMode, isBulkMode, bulkRuleIdsKey]);

    const selectedUserObj = users.find((u) => String(u.id) === data.user_id);

    const selectedBulkSectionsCount = useMemo(() => {
        return [
            data.update_participant_role,
            data.update_macroscopy,
            data.update_microscopy,
            data.update_collaborator,
            data.update_positive_cytology,
        ].filter(Boolean).length;
    }, [
        data.update_participant_role,
        data.update_macroscopy,
        data.update_microscopy,
        data.update_collaborator,
        data.update_positive_cytology,
    ]);

    const hasAnyBulkSectionSelected = selectedBulkSectionsCount > 0;

    const exemptSelectedCount = useMemo(() => {
        if (!bulkRules || bulkRules.length === 0) {
            return 0;
        }

        return bulkRules.filter((item) => {
            if (item.user?.commission_exempt) {
                return true;
            }

            return Boolean(
                users.find((u) => u.id === item.user_id)?.commission_exempt,
            );
        }).length;
    }, [bulkRules, users]);

    const displayedBulkRules = useMemo(() => {
        if (!bulkRules) {
            return [];
        }

        if (showAllSelectedRules || bulkRules.length <= 6) {
            return bulkRules;
        }

        return bulkRules.slice(0, 6);
    }, [bulkRules, showAllSelectedRules]);

    const toggleAllBulkSections = (checked: boolean) => {
        setData((prev) => ({
            ...prev,
            update_participant_role: checked,
            update_macroscopy: checked,
            update_microscopy: checked,
            update_collaborator: checked,
            update_positive_cytology: checked,
        }));
    };

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        if (isBulkMode && bulkRules) {
            put(bulkUpdateRules().url, {
                onSuccess: () => {
                    toast.success(
                        bulkRules.length === 1
                            ? 'Regla de comisión actualizada correctamente'
                            : `${bulkRules.length} reglas de comisión actualizadas correctamente`,
                    );
                    onSuccess();
                },
            });

            return;
        }

        if (isEditMode && rule?.id) {
            put(updateRule(rule.id).url, {
                onSuccess: () => {
                    toast.success(
                        'Regla de comisión actualizada correctamente',
                    );
                    onSuccess();
                },
            });
        } else {
            post(storeRule().url, {
                onSuccess: () => {
                    toast.success(
                        isDuplicate
                            ? 'Regla de comisión duplicada correctamente'
                            : 'Regla de comisión creada correctamente',
                    );
                    onSuccess();
                },
            });
        }
    };

    // Prepare dropdown options
    const userOptions = users.map((u) => ({
        label: u.commission_exempt
            ? `${u.name} (${u.email}) · Exento`
            : u.role?.name
              ? `${u.name} · ${u.role.name}`
              : `${u.name} (${u.email})`,
        value: u.id.toString(),
    }));

    const specimenTypeOptions = specimenTypes.map((st) => ({
        label: `[${st.id}] ${st.name}`,
        value: st.id.toString(),
    }));

    // Filter examinations based on selected specimen type(s)
    const filteredExaminations = isEditMode
        ? examinations.filter(
              (e) => e.specimen_type.toString() === data.specimen_type_id,
          )
        : examinations.filter((e) =>
              data.specimen_type_ids.includes(e.specimen_type.toString()),
          );

    const examinationOptions = filteredExaminations.map((e) => ({
        label: `[${e.id}] ${e.name}`,
        value: e.id.toString(),
    }));

    const formErrors = errors as Record<string, string | undefined>;

    return (
        <form onSubmit={submit} className="space-y-5 px-5 py-4">
            {isBulkMode && bulkRules && bulkDefaults && (
                <>
                    <div className="space-y-2.5 rounded-lg border border-primary/25 bg-primary/5 p-3.5 text-xs">
                        <div className="flex items-start gap-2.5">
                            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <div className="space-y-1">
                                <p className="font-semibold text-foreground">
                                    Modo Edición en Lote ({bulkRules.length}{' '}
                                    {bulkRules.length === 1
                                        ? 'regla'
                                        : 'reglas'}
                                    )
                                </p>
                                <p className="text-muted-foreground">
                                    El usuario, tipo de muestra y examen de cada
                                    regla se mantendrán intactos. Active
                                    únicamente las secciones que desea
                                    sobrescribir en las reglas seleccionadas.
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                            {displayedBulkRules.map((item) => (
                                <span
                                    key={item.id}
                                    className="inline-flex max-w-full items-center gap-1 rounded-sm border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground"
                                >
                                    <span className="truncate font-semibold">
                                        {item.user?.name ||
                                            `Usuario #${item.user_id}`}
                                    </span>
                                    <span className="text-muted-foreground">
                                        ·
                                    </span>
                                    <span className="truncate text-muted-foreground">
                                        {item.specimen_type?.name ||
                                            `#${item.specimen_type_id}`}
                                        {' / '}
                                        {item.specimen_type_examination?.name ||
                                            `#${item.specimen_type_examination_id}`}
                                    </span>
                                </span>
                            ))}
                            {bulkRules.length > 6 && (
                                <button
                                    type="button"
                                    onClick={() =>
                                        setShowAllSelectedRules((prev) => !prev)
                                    }
                                    className="inline-flex cursor-pointer items-center rounded-sm px-2 py-0.5 text-[11px] font-semibold text-primary hover:underline"
                                >
                                    {showAllSelectedRules
                                        ? 'Mostrar menos'
                                        : `+${bulkRules.length - 6} más`}
                                </button>
                            )}
                        </div>
                    </div>

                    {exemptSelectedCount > 0 && (
                        <div className="flex gap-2 rounded-lg border border-amber-300/60 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-300">
                            <Info className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>
                                {exemptSelectedCount === 1
                                    ? '1 regla seleccionada pertenece a un usuario marcado como '
                                    : `${exemptSelectedCount} reglas seleccionadas pertenecen a usuarios marcados como `}
                                <strong>Exento de Comisiones</strong> en su
                                perfil. Al aprobar una muestra aparecerán con
                                monto <strong>L. 0.00</strong> salvo ajuste
                                manual.
                            </span>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-xs">
                        <span className="text-muted-foreground">
                            <strong className="text-foreground">
                                {selectedBulkSectionsCount}
                            </strong>{' '}
                            de 5 secciones seleccionadas para actualizar
                        </span>
                        <div className="flex items-center gap-3">
                            <button
                                type="button"
                                onClick={() => toggleAllBulkSections(true)}
                                className="cursor-pointer font-medium text-primary hover:underline"
                            >
                                Seleccionar todas
                            </button>
                            <button
                                type="button"
                                onClick={() => toggleAllBulkSections(false)}
                                className="cursor-pointer font-medium text-muted-foreground hover:text-foreground hover:underline"
                            >
                                Limpiar
                            </button>
                        </div>
                    </div>

                    <InputError
                        message={formErrors.sections || formErrors.ids}
                    />
                </>
            )}

            {!isBulkMode && isDuplicate && (
                <div className="flex gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 text-xs text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/20 dark:text-blue-300">
                    <Info className="mt-0.5 h-4.5 w-4.5 shrink-0 text-blue-600 dark:text-blue-400" />
                    <div>
                        <span className="font-semibold">Modo Duplicación:</span>{' '}
                        Se han copiado las configuraciones de comisión
                        (macroscopía/microscopía). Seleccione el nuevo usuario,
                        tipo de muestra y examen de destino para crear la nueva
                        regla.
                    </div>
                </div>
            )}

            {/* User & Role Scope */}
            {!isBulkMode ? (
                <>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="min-w-0 space-y-2">
                            <Label htmlFor="user_id">Usuario *</Label>
                            <FormCombobox
                                options={userOptions}
                                value={data.user_id}
                                onChange={(val) => setData('user_id', val)}
                                placeholder="Seleccione un usuario"
                                emptyMessage="No se encontraron usuarios."
                            />
                            <InputError message={errors.user_id} />
                        </div>

                        <div className="min-w-0 space-y-2">
                            <Label htmlFor="participant_role">
                                Rol en la Muestra
                            </Label>
                            <Select
                                value={data.participant_role}
                                onValueChange={(val) =>
                                    setData(
                                        'participant_role',
                                        val as
                                            | 'pathologist'
                                            | 'collaborator'
                                            | 'both',
                                    )
                                }
                            >
                                <SelectTrigger
                                    id="participant_role"
                                    className="w-full min-w-0"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="pathologist">
                                        Patólogo
                                    </SelectItem>
                                    <SelectItem value="collaborator">
                                        Colaborador / Citotecnólogo
                                    </SelectItem>
                                    <SelectItem value="both">
                                        Ambos (Patólogo y Colaborador)
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                            <InputError message={errors.participant_role} />
                        </div>
                    </div>

                    {selectedUserObj?.commission_exempt && (
                        <div className="flex gap-2 rounded-lg border border-amber-300/60 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-300">
                            <Info className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>
                                Este usuario está marcado como{' '}
                                <strong>Exento de Comisiones</strong> en su
                                perfil. Al aprobar una muestra aparecerá con
                                monto <strong>L. 0.00</strong> salvo ajuste
                                manual.
                            </span>
                        </div>
                    )}

                    {/* Specimen Type Dropdown */}
                    <div className="space-y-2">
                        <Label htmlFor="specimen_type_id">
                            Tipo de Muestra *
                        </Label>
                        {isEditMode ? (
                            <FormCombobox
                                options={specimenTypeOptions}
                                value={data.specimen_type_id}
                                onChange={(val) => {
                                    setData((prev) => ({
                                        ...prev,
                                        specimen_type_id: val,
                                        specimen_type_examination_id: '', // Reset examination on type change
                                    }));
                                }}
                                placeholder="Seleccione un tipo de muestra"
                                emptyMessage="No se encontraron tipos de muestra."
                            />
                        ) : (
                            <FormCombobox
                                options={specimenTypeOptions}
                                value={data.specimen_type_ids}
                                multiple={true}
                                onChange={(val) => {
                                    setData((prev) => {
                                        const newSpecimenTypeIds =
                                            val as string[];
                                        const validExaminations =
                                            examinations.filter((e) =>
                                                newSpecimenTypeIds.includes(
                                                    e.specimen_type.toString(),
                                                ),
                                            );
                                        const newExamIds =
                                            prev.specimen_type_examination_ids.filter(
                                                (id) =>
                                                    validExaminations.some(
                                                        (e) =>
                                                            e.id.toString() ===
                                                            id,
                                                    ),
                                            );

                                        return {
                                            ...prev,
                                            specimen_type_ids:
                                                newSpecimenTypeIds,
                                            specimen_type_examination_ids:
                                                newExamIds,
                                        };
                                    });
                                }}
                                placeholder="Seleccione tipos de muestra"
                                emptyMessage="No se encontraron tipos de muestra."
                            />
                        )}
                        <InputError
                            message={
                                errors.specimen_type_id ||
                                errors.specimen_type_ids
                            }
                        />
                    </div>

                    {/* Specimen Type Examination Dropdown */}
                    <div className="space-y-2">
                        <Label htmlFor="specimen_type_examination_id">
                            Examen *
                        </Label>
                        {isEditMode ? (
                            <FormCombobox
                                options={examinationOptions}
                                value={data.specimen_type_examination_id}
                                onChange={(val) =>
                                    setData('specimen_type_examination_id', val)
                                }
                                placeholder={
                                    data.specimen_type_id
                                        ? 'Seleccione un examen'
                                        : 'Seleccione primero un tipo de muestra'
                                }
                                disabled={!data.specimen_type_id}
                                emptyMessage="No se encontraron exámenes."
                            />
                        ) : (
                            <FormCombobox
                                options={examinationOptions}
                                value={data.specimen_type_examination_ids}
                                multiple={true}
                                onChange={(val) =>
                                    setData(
                                        'specimen_type_examination_ids',
                                        val,
                                    )
                                }
                                placeholder={
                                    data.specimen_type_ids.length > 0
                                        ? 'Seleccione exámenes'
                                        : 'Seleccione primero tipos de muestra'
                                }
                                disabled={data.specimen_type_ids.length === 0}
                                emptyMessage="No se encontraron exámenes."
                            />
                        )}
                        <InputError
                            message={
                                errors.specimen_type_examination_id ||
                                errors.specimen_type_examination_ids
                            }
                        />
                    </div>

                    <hr className="my-2 border-border/50" />
                </>
            ) : (
                /* Bulk Mode: Participant Role Section Card */
                <div
                    className={cn(
                        'space-y-3 rounded-lg border p-4 transition-colors',
                        data.update_participant_role
                            ? 'border-primary/40 bg-primary/[0.02]'
                            : 'border-border/60 bg-muted/20',
                    )}
                >
                    <BulkSectionToggle
                        id="bulk_update_participant_role"
                        checked={data.update_participant_role}
                        onCheckedChange={(checked) =>
                            setData('update_participant_role', checked)
                        }
                        summary={bulkDefaults?.roleSummary || ''}
                    />
                    <div className="space-y-0.5">
                        <Label className="text-sm font-semibold">
                            Rol en la Muestra
                        </Label>
                        <p className="text-xs text-muted-foreground">
                            Define si la regla aplica como patólogo, colaborador
                            o ambos roles.
                        </p>
                    </div>
                    {data.update_participant_role && (
                        <div className="min-w-0 space-y-1.5 pt-1">
                            <Select
                                value={data.participant_role}
                                onValueChange={(val) =>
                                    setData(
                                        'participant_role',
                                        val as
                                            | 'pathologist'
                                            | 'collaborator'
                                            | 'both',
                                    )
                                }
                            >
                                <SelectTrigger
                                    id="participant_role"
                                    className="w-full min-w-0"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="pathologist">
                                        Patólogo
                                    </SelectItem>
                                    <SelectItem value="collaborator">
                                        Colaborador / Citotecnólogo
                                    </SelectItem>
                                    <SelectItem value="both">
                                        Ambos (Patólogo y Colaborador)
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                            <InputError message={errors.participant_role} />
                        </div>
                    )}
                </div>
            )}

            {/* Macroscopy Switch & Sub-form */}
            <div
                className={cn(
                    'space-y-3 rounded-lg border p-4 transition-colors',
                    isBulkMode && data.update_macroscopy
                        ? 'border-primary/40 bg-primary/[0.02]'
                        : 'border-border/60 bg-muted/20',
                )}
            >
                {isBulkMode && bulkDefaults && (
                    <BulkSectionToggle
                        id="bulk_update_macroscopy"
                        checked={data.update_macroscopy}
                        onCheckedChange={(checked) =>
                            setData('update_macroscopy', checked)
                        }
                        summary={bulkDefaults.macroSummary}
                    />
                )}
                <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                        <Label className="text-sm font-semibold">
                            Comisión de Macroscopía (Patólogo)
                        </Label>
                        <p className="text-xs text-muted-foreground">
                            Fija, porcentaje (%) de lo pagado o mixta.
                        </p>
                    </div>
                    {(!isBulkMode || data.update_macroscopy) && (
                        <Switch
                            checked={data.macroscopy_commission_enabled}
                            onCheckedChange={(checked) =>
                                setData(
                                    'macroscopy_commission_enabled',
                                    checked,
                                )
                            }
                        />
                    )}
                </div>

                {(!isBulkMode || data.update_macroscopy) &&
                    data.macroscopy_commission_enabled && (
                        <div className="space-y-3 pt-2">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div className="min-w-0 space-y-1.5">
                                    <Label htmlFor="macroscopy_calculation_type">
                                        Tipo de Cálculo
                                    </Label>
                                    <Select
                                        value={data.macroscopy_calculation_type}
                                        onValueChange={(val) =>
                                            setData(
                                                'macroscopy_calculation_type',
                                                val,
                                            )
                                        }
                                    >
                                        <SelectTrigger
                                            id="macroscopy_calculation_type"
                                            className="w-full min-w-0"
                                        >
                                            <SelectValue placeholder="Seleccione un tipo" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="fixed">
                                                Fijo (L.)
                                            </SelectItem>
                                            <SelectItem value="percentage">
                                                Porcentaje (%)
                                            </SelectItem>
                                            <SelectItem value="mixed">
                                                Mixto (Fijo + %)
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <InputError
                                        message={
                                            errors.macroscopy_calculation_type
                                        }
                                    />
                                </div>

                                {['fixed', 'mixed'].includes(
                                    data.macroscopy_calculation_type,
                                ) && (
                                    <div className="min-w-0 space-y-1.5">
                                        <Label htmlFor="macroscopy_commission_value">
                                            Monto Fijo (L.)
                                        </Label>
                                        <Input
                                            id="macroscopy_commission_value"
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={
                                                data.macroscopy_commission_value
                                            }
                                            onChange={(e) =>
                                                setData(
                                                    'macroscopy_commission_value',
                                                    e.target.value,
                                                )
                                            }
                                            placeholder="0.00"
                                            className="w-full min-w-0 font-mono"
                                        />
                                        <InputError
                                            message={
                                                errors.macroscopy_commission_value
                                            }
                                        />
                                    </div>
                                )}

                                {['percentage', 'mixed'].includes(
                                    data.macroscopy_calculation_type,
                                ) && (
                                    <div className="min-w-0 space-y-1.5">
                                        <Label htmlFor="macroscopy_percentage">
                                            Porcentaje (%)
                                        </Label>
                                        <Input
                                            id="macroscopy_percentage"
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            max="100"
                                            value={data.macroscopy_percentage}
                                            onChange={(e) =>
                                                setData(
                                                    'macroscopy_percentage',
                                                    e.target.value,
                                                )
                                            }
                                            placeholder="0.00"
                                            className="w-full min-w-0 font-mono"
                                        />
                                        <InputError
                                            message={
                                                errors.macroscopy_percentage
                                            }
                                        />
                                    </div>
                                )}
                            </div>

                            {['percentage', 'mixed'].includes(
                                data.macroscopy_calculation_type,
                            ) && (
                                <div className="flex items-center justify-between rounded-md bg-background/70 px-3 py-2">
                                    <Label
                                        htmlFor="macro_split"
                                        className="cursor-pointer text-xs"
                                    >
                                        Dividir % entre patólogos asignados
                                    </Label>
                                    <Switch
                                        id="macro_split"
                                        checked={
                                            data.macroscopy_split_among_pathologists
                                        }
                                        onCheckedChange={(v) =>
                                            setData(
                                                'macroscopy_split_among_pathologists',
                                                v,
                                            )
                                        }
                                    />
                                </div>
                            )}
                        </div>
                    )}
            </div>

            {/* Microscopy Switch & Sub-form */}
            <div
                className={cn(
                    'space-y-3 rounded-lg border p-4 transition-colors',
                    isBulkMode && data.update_microscopy
                        ? 'border-primary/40 bg-primary/[0.02]'
                        : 'border-border/60 bg-muted/20',
                )}
            >
                {isBulkMode && bulkDefaults && (
                    <BulkSectionToggle
                        id="bulk_update_microscopy"
                        checked={data.update_microscopy}
                        onCheckedChange={(checked) =>
                            setData('update_microscopy', checked)
                        }
                        summary={bulkDefaults.microSummary}
                    />
                )}
                <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                        <Label className="text-sm font-semibold">
                            Comisión de Microscopía (Patólogo)
                        </Label>
                        <p className="text-xs text-muted-foreground">
                            Fija, porcentaje (%) de lo pagado o mixta.
                        </p>
                    </div>
                    {(!isBulkMode || data.update_microscopy) && (
                        <Switch
                            checked={data.microscopy_commission_enabled}
                            onCheckedChange={(checked) =>
                                setData(
                                    'microscopy_commission_enabled',
                                    checked,
                                )
                            }
                        />
                    )}
                </div>

                {(!isBulkMode || data.update_microscopy) &&
                    data.microscopy_commission_enabled && (
                        <div className="space-y-3 pt-2">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div className="min-w-0 space-y-1.5">
                                    <Label htmlFor="microscopy_calculation_type">
                                        Tipo de Cálculo
                                    </Label>
                                    <Select
                                        value={data.microscopy_calculation_type}
                                        onValueChange={(val) =>
                                            setData(
                                                'microscopy_calculation_type',
                                                val,
                                            )
                                        }
                                    >
                                        <SelectTrigger
                                            id="microscopy_calculation_type"
                                            className="w-full min-w-0"
                                        >
                                            <SelectValue placeholder="Seleccione un tipo" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="fixed">
                                                Fijo (L.)
                                            </SelectItem>
                                            <SelectItem value="percentage">
                                                Porcentaje (%)
                                            </SelectItem>
                                            <SelectItem value="mixed">
                                                Mixto (Fijo + %)
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <InputError
                                        message={
                                            errors.microscopy_calculation_type
                                        }
                                    />
                                </div>

                                {['fixed', 'mixed'].includes(
                                    data.microscopy_calculation_type,
                                ) && (
                                    <div className="min-w-0 space-y-1.5">
                                        <Label htmlFor="microscopy_commission_value">
                                            Monto Fijo (L.)
                                        </Label>
                                        <Input
                                            id="microscopy_commission_value"
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={
                                                data.microscopy_commission_value
                                            }
                                            onChange={(e) =>
                                                setData(
                                                    'microscopy_commission_value',
                                                    e.target.value,
                                                )
                                            }
                                            placeholder="0.00"
                                            className="w-full min-w-0 font-mono"
                                        />
                                        <InputError
                                            message={
                                                errors.microscopy_commission_value
                                            }
                                        />
                                    </div>
                                )}

                                {['percentage', 'mixed'].includes(
                                    data.microscopy_calculation_type,
                                ) && (
                                    <div className="min-w-0 space-y-1.5">
                                        <Label htmlFor="microscopy_percentage">
                                            Porcentaje (%)
                                        </Label>
                                        <Input
                                            id="microscopy_percentage"
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            max="100"
                                            value={data.microscopy_percentage}
                                            onChange={(e) =>
                                                setData(
                                                    'microscopy_percentage',
                                                    e.target.value,
                                                )
                                            }
                                            placeholder="0.00"
                                            className="w-full min-w-0 font-mono"
                                        />
                                        <InputError
                                            message={
                                                errors.microscopy_percentage
                                            }
                                        />
                                    </div>
                                )}
                            </div>

                            {['percentage', 'mixed'].includes(
                                data.microscopy_calculation_type,
                            ) && (
                                <div className="flex items-center justify-between rounded-md bg-background/70 px-3 py-2">
                                    <Label
                                        htmlFor="micro_split"
                                        className="cursor-pointer text-xs"
                                    >
                                        Dividir % entre patólogos asignados
                                    </Label>
                                    <Switch
                                        id="micro_split"
                                        checked={
                                            data.microscopy_split_among_pathologists
                                        }
                                        onCheckedChange={(v) =>
                                            setData(
                                                'microscopy_split_among_pathologists',
                                                v,
                                            )
                                        }
                                    />
                                </div>
                            )}
                        </div>
                    )}
            </div>

            {/* Collaborator / Cytotechnologist Commission */}
            <div
                className={cn(
                    'space-y-3 rounded-lg border p-4 transition-colors',
                    isBulkMode && data.update_collaborator
                        ? 'border-primary/40 bg-primary/[0.02]'
                        : 'border-border/60 bg-muted/20',
                )}
            >
                {isBulkMode && bulkDefaults && (
                    <BulkSectionToggle
                        id="bulk_update_collaborator"
                        checked={data.update_collaborator}
                        onCheckedChange={(checked) =>
                            setData('update_collaborator', checked)
                        }
                        summary={bulkDefaults.collabSummary}
                    />
                )}
                <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                        <Label className="text-sm font-semibold">
                            Comisión de Colaborador / Citotecnólogo
                        </Label>
                        <p className="text-xs text-muted-foreground">
                            Para colaboradores que no son patólogos (fijo, % o
                            mixto).
                        </p>
                    </div>
                    {(!isBulkMode || data.update_collaborator) && (
                        <Switch
                            checked={data.collaborator_commission_enabled}
                            onCheckedChange={(checked) =>
                                setData(
                                    'collaborator_commission_enabled',
                                    checked,
                                )
                            }
                        />
                    )}
                </div>

                {(!isBulkMode || data.update_collaborator) &&
                    data.collaborator_commission_enabled && (
                        <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
                            <div className="min-w-0 space-y-1.5">
                                <Label htmlFor="collaborator_calculation_type">
                                    Tipo de Cálculo
                                </Label>
                                <Select
                                    value={data.collaborator_calculation_type}
                                    onValueChange={(val) =>
                                        setData(
                                            'collaborator_calculation_type',
                                            val,
                                        )
                                    }
                                >
                                    <SelectTrigger
                                        id="collaborator_calculation_type"
                                        className="w-full min-w-0"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="fixed">
                                            Fijo (L.)
                                        </SelectItem>
                                        <SelectItem value="percentage">
                                            Porcentaje (%)
                                        </SelectItem>
                                        <SelectItem value="mixed">
                                            Mixto (Fijo + %)
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>

                            {['fixed', 'mixed'].includes(
                                data.collaborator_calculation_type,
                            ) && (
                                <div className="min-w-0 space-y-1.5">
                                    <Label htmlFor="collaborator_fixed_amount">
                                        Monto Fijo (L.)
                                    </Label>
                                    <Input
                                        id="collaborator_fixed_amount"
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={data.collaborator_fixed_amount}
                                        onChange={(e) =>
                                            setData(
                                                'collaborator_fixed_amount',
                                                e.target.value,
                                            )
                                        }
                                        className="w-full min-w-0 font-mono"
                                    />
                                    <InputError
                                        message={
                                            errors.collaborator_fixed_amount
                                        }
                                    />
                                </div>
                            )}

                            {['percentage', 'mixed'].includes(
                                data.collaborator_calculation_type,
                            ) && (
                                <div className="min-w-0 space-y-1.5">
                                    <Label htmlFor="collaborator_percentage">
                                        Porcentaje (%)
                                    </Label>
                                    <Input
                                        id="collaborator_percentage"
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="100"
                                        value={data.collaborator_percentage}
                                        onChange={(e) =>
                                            setData(
                                                'collaborator_percentage',
                                                e.target.value,
                                            )
                                        }
                                        className="w-full min-w-0 font-mono"
                                    />
                                    <InputError
                                        message={errors.collaborator_percentage}
                                    />
                                </div>
                            )}
                        </div>
                    )}
            </div>

            {/* Positive Cytology Section */}
            <div
                className={cn(
                    'space-y-3 rounded-lg border p-4 transition-colors',
                    isBulkMode && data.update_positive_cytology
                        ? 'border-primary/40 bg-primary/[0.02]'
                        : 'border-border/60 bg-muted/20',
                )}
            >
                {isBulkMode && bulkDefaults && (
                    <BulkSectionToggle
                        id="bulk_update_positive_cytology"
                        checked={data.update_positive_cytology}
                        onCheckedChange={(checked) =>
                            setData('update_positive_cytology', checked)
                        }
                        summary={bulkDefaults.posCytSummary}
                    />
                )}
                <div>
                    <Label className="text-sm font-semibold">
                        Reglas para Citología Positiva
                    </Label>
                    <p className="text-xs text-muted-foreground">
                        Porcentajes aplicados automáticamente cuando la muestra
                        se marca como Citología Positiva al finalizar.
                    </p>
                </div>

                {(!isBulkMode || data.update_positive_cytology) && (
                    <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="min-w-0 space-y-1.5">
                                <Label htmlFor="pos_pathologist_pct">
                                    % Patólogo (Citología Positiva)
                                </Label>
                                <Input
                                    id="pos_pathologist_pct"
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={
                                        data.positive_cytology_pathologist_pct
                                    }
                                    onChange={(e) =>
                                        setData(
                                            'positive_cytology_pathologist_pct',
                                            e.target.value,
                                        )
                                    }
                                    placeholder="Opcional (ej. 10.00)"
                                    className="w-full min-w-0 font-mono"
                                />
                                <InputError
                                    message={
                                        errors.positive_cytology_pathologist_pct
                                    }
                                />
                            </div>

                            <div className="min-w-0 space-y-1.5">
                                <Label htmlFor="pos_collaborator_pct">
                                    % Colaborador / Citotecnólogo (Positiva)
                                </Label>
                                <Input
                                    id="pos_collaborator_pct"
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={
                                        data.positive_cytology_collaborator_pct
                                    }
                                    onChange={(e) =>
                                        setData(
                                            'positive_cytology_collaborator_pct',
                                            e.target.value,
                                        )
                                    }
                                    placeholder="Opcional (ej. 5.00)"
                                    className="w-full min-w-0 font-mono"
                                />
                                <InputError
                                    message={
                                        errors.positive_cytology_collaborator_pct
                                    }
                                />
                            </div>
                        </div>

                        <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-center gap-2">
                                <Switch
                                    id="pos_cyt_only"
                                    checked={
                                        data.applies_on_positive_cytology_only
                                    }
                                    onCheckedChange={(v) =>
                                        setData(
                                            'applies_on_positive_cytology_only',
                                            v,
                                        )
                                    }
                                />
                                <Label
                                    htmlFor="pos_cyt_only"
                                    className="cursor-pointer text-xs"
                                >
                                    Esta regla aplica solo si la citología es
                                    positiva
                                </Label>
                            </div>
                            <div className="flex items-center gap-2">
                                <Switch
                                    id="pos_cyt_split"
                                    checked={data.positive_cytology_split}
                                    onCheckedChange={(v) =>
                                        setData('positive_cytology_split', v)
                                    }
                                />
                                <Label
                                    htmlFor="pos_cyt_split"
                                    className="cursor-pointer text-xs"
                                >
                                    Dividir % entre patólogos
                                </Label>
                            </div>
                        </div>
                    </>
                )}
            </div>

            <div className="flex flex-col-reverse gap-3 pt-4 sm:flex-row sm:items-center sm:justify-end">
                {isBulkMode && !hasAnyBulkSectionSelected && (
                    <span className="text-xs text-muted-foreground sm:mr-auto">
                        Seleccione al menos una sección para aplicar cambios.
                    </span>
                )}
                {onCancel && (
                    <Button
                        type="button"
                        variant="outline"
                        onClick={onCancel}
                        disabled={processing}
                    >
                        Cancelar
                    </Button>
                )}
                <Button
                    type="submit"
                    disabled={
                        processing || (isBulkMode && !hasAnyBulkSectionSelected)
                    }
                    className="w-full sm:w-auto"
                >
                    {processing && <Spinner className="mr-2" />}
                    {isBulkMode && bulkRules
                        ? `Actualizar ${bulkRules.length} ${bulkRules.length === 1 ? 'Regla' : 'Reglas'}`
                        : rule?.id && !isDuplicate
                          ? 'Guardar Cambios'
                          : 'Crear Regla'}
                </Button>
            </div>
        </form>
    );
}
