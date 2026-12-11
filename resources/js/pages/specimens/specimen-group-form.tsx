import { router, usePage } from '@inertiajs/react';
import axios from 'axios';
import {
    Check,
    ChevronsUpDown,
    Plus,
    Upload,
    FileText,
    X,
    ExternalLink,
    AlertCircle,
    Tag,
    Microscope,
    Wallet,
    CreditCard,
    Landmark,
    Receipt,
    Trash2,
    Edit2,
    Loader2,
    Info,
    ChevronDown,
    ChevronUp,
    Layers,
    Search,
    Calendar,
} from 'lucide-react';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
    regenerate as regenerateSequenceCode,
    reserve as reserveSequenceCode,
} from '@/actions/App/Http/Controllers/SpecimenSequenceController';
import AsyncCustomerCombobox from '@/components/async-customer-combobox';
import type { CustomerOption } from '@/components/async-customer-combobox';
import { DeliveryDatePreview } from '@/components/delivery-date-preview';
import FormCombobox from '@/components/form-combobox';
import HeadingSheet from '@/components/heading-sheet';
import SpecimenGroupInvoiceSummaryAlertDialog from '@/components/specimen-group-invoice-summary-alert-dialog';
import {
    RegenerateSequenceCodeButton,
    RegenerateSequenceCodeDialog,
} from '@/components/specimens/regenerate-sequence-code-dialog';
import { QuickStickerButton } from '@/components/stickers';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberPicker } from '@/components/ui/number-picker';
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
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { invalidateSpecimenCatalogsCache } from '@/hooks/use-specimen-form-data';
import { findInaccessibleFile } from '@/lib/file-utils';
import { cn } from '@/lib/utils';
import { calculateInvoiceItem } from '@/services/invoice-calculation';

// Reuse on-the-fly creators
import { UNIT_LABELS } from '@/services/specimen-delivery-date';
import CustomerSheet from '../customers/customer-sheet';
import type { PaymentData } from '../invoices/payment-method-sheet';
import {
    PaymentMethodSheet,
    getPaymentTypeLabel,
} from '../invoices/payment-method-sheet';
import ReferrerForm from '../referrers/referrer-form';
import SequenceForm from '../sequences/sequence-form';
import CategorySheet from '../specimen-categories/category-sheet';
import ExaminationPricesForm from '../specimen-type-examinations/examination-prices-form';
import SpecimenTypeExaminationSheet from '../specimen-type-examinations/specimen-type-examination-sheet';
import SpecimenTypeForm from '../specimen-types/specimen-type-form';
interface Props {
    group?: any;
    open?: boolean;
    onSuccess?: () => void;
    onOpenChange?: (open: boolean) => void;
    setIsDirty?: (dirty: boolean) => void;
    specimenTypes: any[];
    examinations: any[];
    categories: any[];
    referrers: any[];
    referrerTypes?: any[];
    priorities: any[];
    locations?: any[];
    sequences?: any[];
    activeLocationId?: number | null;
    products?: any[];
    banks?: any[];
}

export default function SpecimenGroupForm({
    group = null,
    open = true,
    onSuccess,
    onOpenChange,
    setIsDirty,
    specimenTypes,
    examinations,
    categories,
    referrers,
    referrerTypes = [],
    priorities,
    locations = [],
    sequences = [],
    activeLocationId = null,
    products = [],
    banks = [],
}: Props) {
    const { props: pageProps } = usePage<any>();
    const isAdmin = pageProps.auth?.user?.role?.slug === 'admin';
    const canManageStatus = Boolean(
        isAdmin ||
        pageProps.auth?.permissions?.includes('specimens.manage_status') ||
        pageProps.auth?.permissions?.includes(
            'specimens.manage_finalized_status',
        ),
    );
    const canManageFinalizedStatus = Boolean(
        isAdmin ||
        pageProps.auth?.permissions?.includes(
            'specimens.manage_finalized_status',
        ),
    );
    const { settings } = pageProps;
    const flash = pageProps.flash as Record<string, any> | undefined;
    const thirdAgePercent = parseFloat(settings?.third_age_discount || '30');
    const fourthAgePercent = parseFloat(settings?.fourth_age_discount || '40');

    const isGroupLocked = Boolean(
        group &&
        (group.can_add_specimens === false ||
            Boolean(group.has_invoice_number) ||
            group.credit?.status === 'invoice generated' ||
            (group.invoice &&
                (Boolean(group.invoice.invoice_number) ||
                    (Boolean(group.invoice.full_invoice_number) &&
                        group.invoice.full_invoice_number !== 'Sin factura')))),
    );

    // Page close/refresh prevention states
    const [isFormDirty, setIsFormDirty] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    useEffect(() => {
        setIsDirty?.(isFormDirty);
    }, [isFormDirty, setIsDirty]);

    // Wizard wizard states
    const [currentStep, setCurrentStep] = useState(1);
    const [globalCustomerId, setGlobalCustomerId] = useState('');
    const [specimens, setSpecimens] = useState<any[]>([]);

    // Nested specimen form states
    const [isNestedFormOpen, setIsNestedFormOpen] = useState(false);
    const [nestedSpecimenToEditId, setNestedSpecimenToEditId] = useState<
        string | null
    >(null);
    const [nestedErrors, setNestedErrors] = useState<Record<string, string>>(
        {},
    );
    const [nestedReservedCode, setNestedReservedCode] = useState('');

    // Nested form inputs
    const [nestedCustomer, setNestedCustomer] = useState('');
    const [nestedSampleCollectionDate, setNestedSampleCollectionDate] =
        useState(new Date().toISOString().split('T')[0]);
    const [nestedAutoReceivedAt, setNestedAutoReceivedAt] =
        useState<boolean>(true);
    const [nestedReceivedAt, setNestedReceivedAt] = useState<string>(
        new Date().toISOString().split('T')[0],
    );
    const [nestedSpecimenType, setNestedSpecimenType] = useState('');
    const [nestedExamination, setNestedExamination] = useState('');
    const [nestedCategory, setNestedCategory] = useState('');
    const [nestedReferrer, setNestedReferrer] = useState('');
    const [nestedAnatomicSite, setNestedAnatomicSite] = useState('');
    const [nestedDiagnosis, setNestedDiagnosis] = useState('');
    const [nestedClinicalNotes, setNestedClinicalNotes] = useState('');
    const [nestedStatus, setNestedStatus] = useState('received');
    const [nestedPriority, setNestedPriority] = useState('');
    const [nestedMedicalOrderFile, setNestedMedicalOrderFile] =
        useState<File | null>(null);

    // Manual delivery date overrides for nested specimen
    const [
        nestedIsManualDeliveryDateEnabled,
        setNestedIsManualDeliveryDateEnabled,
    ] = useState(false);
    const [nestedDeliveryDateUnit, setNestedDeliveryDateUnit] = useState<
        'minutes' | 'hours' | 'days' | 'weeks'
    >('days');
    const [nestedDeliveryDateQuantity, setNestedDeliveryDateQuantity] =
        useState<number | string>('');
    const [
        nestedIsManualDeliveryDateInternEnabled,
        setNestedIsManualDeliveryDateInternEnabled,
    ] = useState(false);
    const [nestedDeliveryDateInternUnit, setNestedDeliveryDateInternUnit] =
        useState<'minutes' | 'hours' | 'days' | 'weeks'>('days');
    const [
        nestedDeliveryDateInternQuantity,
        setNestedDeliveryDateInternQuantity,
    ] = useState<number | string>('');

    // Insumos/Reactivos inside Step 1 nested form
    const [nestedAgregarInsumos, setNestedAgregarInsumos] = useState(false);
    const [nestedInsumos, setNestedInsumos] = useState<any[]>([]);
    const [supplySearchQuery, setSupplySearchQuery] = useState('');
    const [nestedExaminationSearchQuery, setNestedExaminationSearchQuery] =
        useState('');

    const [isCustomerSheetOpen, setIsCustomerSheetOpen] = useState(false);
    const [customerSheetSource, setCustomerSheetSource] = useState<
        'global' | 'nested' | 'table_row'
    >('global');
    const [customerToEdit, setCustomerToEdit] = useState<CustomerOption | null>(
        null,
    );
    const [editingCustomerRowClientId, setEditingCustomerRowClientId] =
        useState<string | null>(null);
    // Track selected customer data for display (async combobox)
    const [selectedGlobalCustomerData, setSelectedGlobalCustomerData] =
        useState<CustomerOption | null>(null);
    const [selectedNestedCustomerData, setSelectedNestedCustomerData] =
        useState<CustomerOption | null>(null);
    const [localReferrers, setLocalReferrers] = useState<any[]>(
        referrers || [],
    );
    const prevReferrersRef = useRef<any[]>(referrers || []);
    const [isReferrerSheetOpen, setIsReferrerSheetOpen] = useState(false);
    const [editingReferrer, setEditingReferrer] = useState<any | null>(null);
    const [referrerInitialData, setReferrerInitialData] = useState<any | null>(
        null,
    );

    useEffect(() => {
        if (referrers && referrers.length > 0) {
            setLocalReferrers(referrers);
        }
    }, [referrers]);

    const reloadReferrers = useCallback(
        async (selectReferrerId?: string | number) => {
            try {
                const response = await axios.get('/referrers', {
                    headers: { Accept: 'application/json' },
                });

                if (Array.isArray(response.data)) {
                    setLocalReferrers(response.data);

                    if (selectReferrerId) {
                        setNestedReferrer(selectReferrerId.toString());
                        setNestedErrors((prev) => ({
                            ...prev,
                            referrer: '',
                        }));
                    }
                }
            } catch {
                // Silently fallback if endpoint fails
            }
        },
        [],
    );
    const [isSequenceSheetOpen, setIsSequenceSheetOpen] = useState(false);
    const [isSpecimenTypeSheetOpen, setIsSpecimenTypeSheetOpen] =
        useState(false);
    const [isExaminationSheetOpen, setIsExaminationSheetOpen] = useState(false);
    const [isCategorySheetOpen, setIsCategorySheetOpen] = useState(false);
    const [isEditPricesSheetOpen, setIsEditPricesSheetOpen] = useState(false);
    const [selectedExaminationForPrices, setSelectedExaminationForPrices] =
        useState<any | null>(null);

    const [localSequences, setLocalSequences] = useState<any[]>(sequences);

    useEffect(() => {
        setLocalSequences(sequences);
    }, [sequences]);

    const matchingSequence = useMemo(() => {
        if (!nestedSpecimenType) {
            return null;
        }

        if (!activeLocationId) {
            return null;
        }

        return localSequences.find(
            (s) =>
                s.specimen_type.toString() === nestedSpecimenType.toString() &&
                s.location_id.toString() === activeLocationId.toString() &&
                s.active,
        );
    }, [nestedSpecimenType, localSequences, activeLocationId]);

    const nextSequencePreview = useMemo(() => {
        if (!matchingSequence) {
            return '';
        }

        const fillWidth = matchingSequence.fill ?? 4;
        const paddedSeq = String(matchingSequence.current_sequence).padStart(
            fillWidth,
            '0',
        );
        const paddedMonth = String(matchingSequence.month).padStart(2, '0');

        return `${matchingSequence.prefix}${matchingSequence.separator}${paddedSeq}${matchingSequence.separator}${paddedMonth}${matchingSequence.separator}${matchingSequence.year}`;
    }, [matchingSequence]);

    // Global billing fields (Step 2)
    const [paymentType, setPaymentType] = useState('');
    const [isReservingCode, setIsReservingCode] = useState(false);
    const isReservingCodeRef = useRef(false);
    const [regenerateTarget, setRegenerateTarget] = useState<{
        clientId: string;
        specimenTypeId: number;
        currentCode: string;
        source: 'list' | 'nested';
    } | null>(null);
    const [isRegeneratingCode, setIsRegeneratingCode] = useState(false);
    const [conflictedCodesByClientId, setConflictedCodesByClientId] = useState<
        Record<string, string>
    >({});
    const [paymentMethodDate, setPaymentMethodDate] = useState(
        new Date().toISOString().split('T')[0],
    );
    const [proofOfPayment, setProofOfPayment] = useState<File | null>(null);
    const [customAmountEnabled, setCustomAmountEnabled] = useState(false);
    const [customAmount, setCustomAmount] = useState('0');
    const [customAmountReason, setCustomAmountReason] = useState('');

    // Credit initial payment details
    const [hasInitialPayment, setHasInitialPayment] = useState(false);
    const [initialPaymentAmount, setInitialPaymentAmount] = useState('');
    const [initialPaymentType, setInitialPaymentType] = useState('cash');

    // Detailed payment method fields
    const [cashValue, setCashValue] = useState('');
    const [checkNumber, setCheckNumber] = useState('');
    const [checkValue, setCheckValue] = useState('');
    const [cardLast4, setCardLast4] = useState('');
    const [cardValueCharged, setCardValueCharged] = useState('');
    const [cardExpiration, setCardExpiration] = useState('');
    const [cardAuthorizationCode, setCardAuthorizationCode] = useState('');
    const [transferBankId, setTransferBankId] = useState('');
    const [transferValue, setTransferValue] = useState('');
    const [transferAuthorizationCode, setTransferAuthorizationCode] =
        useState('');
    const [payments, setPayments] = useState<any[]>([]);

    const [isPaymentSheetOpen, setIsPaymentSheetOpen] = useState(false);
    const [processing, setProcessing] = useState(false);

    const [showInvoiceModal, setShowInvoiceModal] = useState(false);
    const [invoiceUrl, setInvoiceUrl] = useState<string | null>(null);

    const resetDetailedPayments = () => {
        setCashValue('');
        setCheckNumber('');
        setCheckValue('');
        setCardLast4('');
        setCardValueCharged('');
        setCardExpiration('');
        setCardAuthorizationCode('');
        setTransferBankId('');
        setTransferValue('');
        setTransferAuthorizationCode('');
        setPayments([]);
    };

    // Reset whole form when opened
    useEffect(() => {
        if (open) {
            if (group) {
                setCurrentStep(1);
                setGlobalCustomerId(group.customer_id?.toString() || '');

                if (group.customer) {
                    setSelectedGlobalCustomerData({
                        id: group.customer.id,
                        name: group.customer.name,
                        id_number: group.customer.id_number || null,
                        phone: group.customer.phone || null,
                        email: group.customer.email || null,
                        gender: group.customer.gender || null,
                        type: group.customer.type || null,
                        age: group.customer.age || null,
                        age_unit: group.customer.age_unit || 'years',
                    });
                } else {
                    setSelectedGlobalCustomerData(null);
                }

                // Map specimens
                const existingSpecimens = (group.specimens || []).map(
                    (s: any) => {
                        const breakdown = s.invoice_group_specimen || {};
                        const invoiceSpecimens = s.invoice_specimens || [];

                        let examIdsStr = '';
                        let examNamesStr = '';
                        let itemizedExams: any[] = [];

                        const resolveItemPricing = (
                            examId: number,
                            rawItemPrice?: any,
                        ) => {
                            const invSpec =
                                invoiceSpecimens.find(
                                    (is: any) => is.examination_id === examId,
                                ) ||
                                breakdown ||
                                {};

                            let chosenPrice =
                                invSpec.selected_price &&
                                invSpec.selected_price !== '0'
                                    ? invSpec.selected_price.toString()
                                    : parseFloat(invSpec.amount) > 0
                                      ? invSpec.amount.toString()
                                      : rawItemPrice?.toString() || '0';

                            let customPrice =
                                invSpec.custom_specimen_price?.toString() ||
                                '0';

                            // Check if chosenPrice matches one of the exam's preset prices
                            const examObj = examinations.find(
                                (e) => e.id === examId,
                            );
                            const presetPrices = examObj?.prices || [];
                            const matchesPreset = presetPrices.some(
                                (p: any) =>
                                    parseFloat(p.amount) ===
                                    parseFloat(chosenPrice),
                            );

                            if (
                                !matchesPreset &&
                                parseFloat(chosenPrice) > 0 &&
                                chosenPrice !== 'custom'
                            ) {
                                customPrice = chosenPrice;
                                chosenPrice = 'custom';
                            } else if (
                                chosenPrice === '0' &&
                                presetPrices.length > 0
                            ) {
                                chosenPrice = presetPrices[0].amount.toString();
                            }

                            return {
                                selected_price: chosenPrice,
                                custom_specimen_price: customPrice,
                                quantity: invSpec.quantity ?? 1,
                                additional_discount_enabled:
                                    !!invSpec.additional_discount_enabled,
                                additional_discount:
                                    invSpec.additional_discount?.toString() ||
                                    '0',
                                age_discount_type:
                                    invSpec.age_discount_type || null,
                                age_discount_amount:
                                    invSpec.age_discount_amount?.toString() ||
                                    '0',
                            };
                        };

                        if (
                            s.specimen_examinations &&
                            s.specimen_examinations.length > 0
                        ) {
                            examIdsStr = s.specimen_examinations
                                .map((x: any) => x.examination_id)
                                .join(',');
                            examNamesStr = s.specimen_examinations
                                .map((x: any) => x.examination?.name || '')
                                .filter(Boolean)
                                .join(', ');
                            itemizedExams = s.specimen_examinations.map(
                                (x: any) => ({
                                    examination_id: x.examination_id,
                                    ...resolveItemPricing(
                                        x.examination_id,
                                        x.selected_price,
                                    ),
                                }),
                            );
                        } else if (
                            s.examinations &&
                            s.examinations.length > 0
                        ) {
                            examIdsStr = s.examinations
                                .map((x: any) =>
                                    (x.id || x.examination_id).toString(),
                                )
                                .join(',');
                            examNamesStr = s.examinations
                                .map(
                                    (x: any) =>
                                        x.name || x.examination?.name || '',
                                )
                                .filter(Boolean)
                                .join(', ');
                            itemizedExams = s.examinations.map((x: any) => {
                                const examId = x.id || x.examination_id;

                                return {
                                    examination_id: examId,
                                    ...resolveItemPricing(
                                        examId,
                                        x.selected_price,
                                    ),
                                };
                            });
                        } else {
                            examIdsStr =
                                s.specimen_type_examination?.toString() || '';
                            examNamesStr = s.examination?.name || '';
                        }

                        const primaryExamPricing =
                            itemizedExams.length > 0
                                ? itemizedExams[0]
                                : resolveItemPricing(
                                      parseInt(examIdsStr) || 0,
                                      breakdown.selected_price,
                                  );

                        return {
                            id: s.id,
                            client_id: s.id.toString(),
                            customer: s.customer,
                            customer_name:
                                s.customer_relation?.name || 'Desconocido',
                            customer_data: s.customer_relation
                                ? {
                                      id: s.customer_relation.id,
                                      name: s.customer_relation.name,
                                      id_number:
                                          s.customer_relation.id_number || '',
                                      phone: s.customer_relation.phone || '',
                                      secondary_phone:
                                          s.customer_relation.secondary_phone ||
                                          '',
                                      email: s.customer_relation.email || '',
                                      gender: s.customer_relation.gender || '',
                                      type:
                                          s.customer_relation.type || 'cliente',
                                      age: s.customer_relation.age || '',
                                      age_unit:
                                          s.customer_relation.age_unit ||
                                          'years',
                                      state: s.customer_relation.state || '',
                                      city: s.customer_relation.city || '',
                                      address:
                                          s.customer_relation.address || '',
                                  }
                                : null,
                            specimen_type: s.specimen_type,
                            specimen_type_name: s.type?.name || '',
                            specimen_type_examination: examIdsStr,
                            specimen_type_examination_name: examNamesStr,
                            examinations: itemizedExams,
                            specimen_category: s.specimen_category,
                            referrer: s.referrer,
                            anatomic_site: s.anatomic_site || '',
                            diagnosis: s.diagnosis || '',
                            clinical_notes: s.clinical_notes || '',
                            status: s.status,
                            priority_id: s.priority_id,
                            sample_collection_date: s.sample_collection_date
                                ? s.sample_collection_date.split('T')[0]
                                : null,
                            auto_received_at: s.auto_received_at ?? true,
                            received_at: s.received_at
                                ? s.received_at.split('T')[0]
                                : new Date().toISOString().split('T')[0],
                            medical_order_file: s.medical_order_file,
                            is_manual_delivery_date_enabled: Boolean(
                                s.is_manual_delivery_date_enabled,
                            ),
                            delivery_date_unit:
                                s.is_manual_delivery_date_enabled &&
                                s.delivery_date_unit
                                    ? s.delivery_date_unit
                                    : 'days',
                            delivery_date_quantity:
                                s.delivery_date_quantity != null
                                    ? s.delivery_date_quantity
                                    : 0,
                            is_manual_delivery_date_intern_enabled: Boolean(
                                s.is_manual_delivery_date_intern_enabled,
                            ),
                            delivery_date_intern_unit:
                                s.is_manual_delivery_date_intern_enabled &&
                                s.delivery_date_intern_unit
                                    ? s.delivery_date_intern_unit
                                    : 'days',
                            delivery_date_intern_quantity:
                                s.delivery_date_intern_quantity != null
                                    ? s.delivery_date_intern_quantity
                                    : 0,
                            agregar_insumos: (s.products || []).length > 0,
                            insumos: (s.products || []).map((p: any) => ({
                                id: p.id,
                                quantity: p.pivot?.quantity || 1,
                                price: p.pivot?.price || p.price || 0,
                                name: p.name,
                            })),
                            isExisting: true,
                            sequence_code: s.sequence_code,

                            selected_price: primaryExamPricing.selected_price,
                            custom_specimen_price:
                                primaryExamPricing.custom_specimen_price,
                            quantity: primaryExamPricing.quantity,
                            age_discount_type:
                                primaryExamPricing.age_discount_type,
                            age_discount_amount:
                                primaryExamPricing.age_discount_amount,
                            additional_discount_enabled:
                                primaryExamPricing.additional_discount_enabled,
                            additional_discount:
                                primaryExamPricing.additional_discount,
                        };
                    },
                );
                setSpecimens(existingSpecimens);

                const invoice =
                    group.invoice ||
                    group.invoiceRelation ||
                    group.invoice_relation ||
                    group.invoice_data ||
                    (group.full_invoice_number ? group : {});
                setPaymentType(invoice.payment_type || 'cash');
                setPaymentMethodDate(
                    invoice.payment_method_date
                        ? invoice.payment_method_date.split('T')[0]
                        : new Date().toISOString().split('T')[0],
                );
                setCustomAmountEnabled(
                    !!invoice.custom_amount &&
                        parseFloat(invoice.custom_amount) > 0,
                );
                setCustomAmount(invoice.custom_amount?.toString() || '0');
                setCustomAmountReason(invoice.custom_amount_reason || '');

                const initialPaid = parseFloat(invoice.total_paid) || 0;
                setHasInitialPayment(
                    invoice.payment_type === 'credit' && initialPaid > 0,
                );
                setInitialPaymentAmount(
                    invoice.payment_type === 'credit' && initialPaid > 0
                        ? initialPaid.toString()
                        : '',
                );
                setInitialPaymentType(
                    invoice.proof_of_payment &&
                        invoice.proof_of_payment !== 'Efectivo'
                        ? 'credit card'
                        : 'cash',
                );

                setCashValue(invoice.cash_value?.toString() || '');
                setCheckNumber(invoice.check_number || '');
                setCheckValue(invoice.check_value?.toString() || '');
                setCardLast4(invoice.card_last_4 || '');
                setCardValueCharged(
                    invoice.card_value_charged?.toString() || '',
                );
                setCardExpiration(invoice.card_expiration || '');
                setCardAuthorizationCode(invoice.card_authorization_code || '');
                setTransferBankId(invoice.transfer_bank_id?.toString() || '');
                setTransferValue(invoice.transfer_value?.toString() || '');
                setTransferAuthorizationCode(
                    invoice.transfer_authorization_code || '',
                );
                setPayments(
                    (invoice.payments || []).map((p: any) => ({
                        id: p.id,
                        payment_method: p.payment_method,
                        amount: p.amount ? p.amount.toString() : '',
                        payment_date: p.payment_date || '',
                        check_number: p.check_number || '',
                        card_last_4: p.card_last_4 || '',
                        card_expiration: p.card_expiration || '',
                        card_authorization_code:
                            p.card_authorization_code || '',
                        transfer_bank_id: p.transfer_bank_id
                            ? p.transfer_bank_id.toString()
                            : '',
                        transfer_authorization_code:
                            p.transfer_authorization_code || '',
                    })),
                );

                setIsFormDirty(false);
                setShowInvoiceModal(false);
                setInvoiceUrl(null);
            } else {
                setCurrentStep(1);
                setGlobalCustomerId('');
                setSelectedGlobalCustomerData(null);
                setSpecimens([]);
                setIsFormDirty(false);
                setPaymentType('');
                setProofOfPayment(null);
                setCustomAmountEnabled(false);
                setCustomAmount('0');
                setCustomAmountReason('');
                setHasInitialPayment(false);
                setInitialPaymentAmount('');
                setInitialPaymentType('cash');
                resetDetailedPayments();
                setShowInvoiceModal(false);
                setInvoiceUrl(null);
            }
        }
    }, [open, group]);

    // Auto-select first priority when priorities load
    useEffect(() => {
        if (priorities && priorities.length > 0 && !nestedPriority) {
            setNestedPriority(priorities[0].id.toString());
        }
    }, [priorities]);

    // Auto-select a newly created customer via flash data from the server
    const createdCustomerId = flash?.created_customer?.id as number | undefined;
    useEffect(() => {
        if (!flash?.created_customer) {
            return;
        }

        const createdCustomer = flash.created_customer as any;

        if (!createdCustomer.id) {
            return;
        }

        const newId = createdCustomer.id.toString();

        if (customerSheetSource === 'global') {
            setGlobalCustomerId(newId);
            setSelectedGlobalCustomerData(createdCustomer);
        } else {
            setNestedCustomer(newId);
            setSelectedNestedCustomerData(createdCustomer);
        }

        toast.success(
            `Paciente "${createdCustomer.name}" seleccionado automáticamente`,
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [createdCustomerId]);

    // Auto-select a newly created referrer via flash data from the server
    const createdReferrerId = flash?.created_referrer?.id as number | undefined;

    useEffect(() => {
        if (!flash?.created_referrer) {
            return;
        }

        const createdReferrer = flash.created_referrer as any;

        if (!createdReferrer.id) {
            return;
        }

        setLocalReferrers((prev) => {
            const exists = prev.some((r) => r.id === createdReferrer.id);

            if (exists) {
                return prev.map((r) =>
                    r.id === createdReferrer.id ? createdReferrer : r,
                );
            }

            return [...prev, createdReferrer].sort((a, b) =>
                (a.name || '').localeCompare(b.name || ''),
            );
        });

        setNestedReferrer(createdReferrer.id.toString());
        setNestedErrors((prev) => ({
            ...prev,
            referrer: '',
        }));
        toast.success(
            `Médico "${createdReferrer.name}" seleccionado automáticamente`,
        );
        invalidateSpecimenCatalogsCache();
        reloadReferrers(createdReferrer.id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [createdReferrerId]);

    useEffect(() => {
        if (localReferrers.length > prevReferrersRef.current.length) {
            const newReferrers = localReferrers.filter(
                (r) =>
                    !prevReferrersRef.current.some((prev) => prev.id === r.id),
            );

            if (newReferrers.length > 0) {
                setNestedReferrer(newReferrers[0].id.toString());
                setNestedErrors((prev) => ({
                    ...prev,
                    referrer: '',
                }));
                toast.success(
                    `Médico "${newReferrers[0].name}" seleccionado automáticamente`,
                );
            }
        }

        prevReferrersRef.current = localReferrers;
    }, [localReferrers]);

    // Active customer details
    const selectedGlobalCustomer = selectedGlobalCustomerData;

    // Pre-select global customer when opening nested form to create a specimen
    const handleOpenNestedForm = () => {
        setNestedSpecimenToEditId(null);
        setNestedCustomer(globalCustomerId); // Default to global customer!
        setNestedSpecimenType('');
        setNestedExamination('');
        setNestedCategory('');
        setNestedReferrer('');
        setNestedAnatomicSite('');
        setNestedDiagnosis('');
        setNestedClinicalNotes('');
        setNestedStatus('received');
        setNestedSampleCollectionDate(new Date().toISOString().split('T')[0]);
        setNestedAutoReceivedAt(true);
        setNestedReceivedAt(new Date().toISOString().split('T')[0]);
        setNestedPriority(
            priorities && priorities.length > 0
                ? priorities[0].id.toString()
                : '',
        );
        setNestedReservedCode('');
        setNestedMedicalOrderFile(null);
        setNestedIsManualDeliveryDateEnabled(false);
        setNestedDeliveryDateUnit('days');
        setNestedDeliveryDateQuantity('');
        setNestedIsManualDeliveryDateInternEnabled(false);
        setNestedDeliveryDateInternUnit('days');
        setNestedDeliveryDateInternQuantity('');
        setNestedAgregarInsumos(false);
        setNestedInsumos([]);
        setNestedErrors({});
        setSupplySearchQuery('');
        setIsNestedFormOpen(true);
    };

    const handleEditNestedSpecimen = (spec: any) => {
        setNestedSpecimenToEditId(spec.client_id);
        setNestedCustomer(spec.customer ? spec.customer.toString() : '');
        setNestedSpecimenType(
            spec.specimen_type ? spec.specimen_type.toString() : '',
        );

        let examIdsStr = '';

        if (
            spec.specimen_examinations &&
            spec.specimen_examinations.length > 0
        ) {
            examIdsStr = spec.specimen_examinations
                .map((x: any) => (x.examination_id || x.id).toString())
                .join(',');
        } else if (spec.examinations && spec.examinations.length > 0) {
            examIdsStr = spec.examinations
                .map((x: any) => (x.examination_id || x.id).toString())
                .join(',');
        } else if (spec.specimen_type_examination) {
            examIdsStr = spec.specimen_type_examination.toString();
        }

        setNestedExamination(examIdsStr);
        setNestedCategory(
            spec.specimen_category ? spec.specimen_category.toString() : '',
        );
        setNestedReferrer(spec.referrer ? spec.referrer.toString() : '');
        setNestedAnatomicSite(spec.anatomic_site || '');
        setNestedDiagnosis(spec.diagnosis || '');
        setNestedClinicalNotes(spec.clinical_notes || '');
        setNestedStatus(spec.status || 'received');
        setNestedSampleCollectionDate(
            spec.sample_collection_date
                ? spec.sample_collection_date.split('T')[0]
                : new Date().toISOString().split('T')[0],
        );
        setNestedAutoReceivedAt(spec.auto_received_at ?? true);
        setNestedReceivedAt(
            spec.received_at
                ? spec.received_at.split('T')[0]
                : new Date().toISOString().split('T')[0],
        );
        setNestedPriority(spec.priority_id ? spec.priority_id.toString() : '');
        setNestedReservedCode(spec.sequence_code || '');
        setNestedMedicalOrderFile(spec.medical_order_file || null);
        setNestedIsManualDeliveryDateEnabled(
            Boolean(spec.is_manual_delivery_date_enabled),
        );
        setNestedDeliveryDateUnit(
            spec.is_manual_delivery_date_enabled && spec.delivery_date_unit
                ? spec.delivery_date_unit
                : 'days',
        );
        setNestedDeliveryDateQuantity(
            spec.delivery_date_quantity != null
                ? spec.delivery_date_quantity
                : '',
        );
        setNestedIsManualDeliveryDateInternEnabled(
            Boolean(spec.is_manual_delivery_date_intern_enabled),
        );
        setNestedDeliveryDateInternUnit(
            spec.is_manual_delivery_date_intern_enabled &&
                spec.delivery_date_intern_unit
                ? spec.delivery_date_intern_unit
                : 'days',
        );
        setNestedDeliveryDateInternQuantity(
            spec.delivery_date_intern_quantity != null
                ? spec.delivery_date_intern_quantity
                : '',
        );
        setNestedAgregarInsumos(spec.agregar_insumos || false);
        setNestedInsumos(spec.insumos || []);
        setNestedErrors({});
        setSupplySearchQuery('');
        setIsNestedFormOpen(true);
    };

    const handleDeleteNestedSpecimen = (clientId: string) => {
        setSpecimens((prev) => prev.filter((s) => s.client_id !== clientId));
        setIsFormDirty(true);
    };

    const nestedSelectedSpecimenType = useMemo(() => {
        if (!nestedSpecimenType) {
            return null;
        }

        return specimenTypes.find(
            (t) => t.id.toString() === nestedSpecimenType.toString(),
        );
    }, [specimenTypes, nestedSpecimenType]);

    const nestedAvailableStatuses = useMemo(() => {
        const defaultAll = [
            {
                label: 'Recibida',
                value: 'received',
                color: '#3b82f6',
                step_order: 1,
            },
            {
                label: 'Revisión Macroscópica',
                value: 'macroscopic_review',
                color: '#8b5cf6',
                step_order: 2,
            },
            {
                label: 'En Proceso',
                value: 'processing',
                color: '#f59e0b',
                step_order: 3,
            },
            {
                label: 'Revisión Microscópica',
                value: 'microscopic_review',
                color: '#d946ef',
                step_order: 4,
            },
            {
                label: 'Finalizada',
                value: 'finalized',
                color: '#10b981',
                step_order: 5,
            },
            {
                label: 'Entregada',
                value: 'delivered',
                color: '#64748b',
                step_order: 6,
            },
            {
                label: 'Cancelada',
                value: 'cancelled',
                color: '#ef4444',
                step_order: 7,
            },
        ];

        const activeStates =
            nestedSelectedSpecimenType?.active_states ||
            nestedSelectedSpecimenType?.activeStates;

        if (
            !activeStates ||
            !Array.isArray(activeStates) ||
            activeStates.length === 0
        ) {
            return defaultAll;
        }

        const activeStatusMap = new Map<string, number>();
        activeStates.forEach((st: any) => {
            activeStatusMap.set(st.status, st.step_order);
        });

        return defaultAll
            .filter((s) => activeStatusMap.has(s.value))
            .map((s) => ({
                ...s,
                step_order: activeStatusMap.get(s.value) ?? s.step_order,
            }))
            .sort((a, b) => a.step_order - b.step_order);
    }, [nestedSelectedSpecimenType]);

    // Filter products for nested search
    const filteredProducts = useMemo(() => {
        return products.filter(
            (product) =>
                product.name
                    .toLowerCase()
                    .includes(supplySearchQuery.toLowerCase()) ||
                product.code
                    .toLowerCase()
                    .includes(supplySearchQuery.toLowerCase()),
        );
    }, [products, supplySearchQuery]);

    // Nested form handlers
    const handleAddNestedInsumo = (product: any) => {
        if (nestedInsumos.some((i) => i.id === product.id)) {
            toast.info(`El producto "${product.name}" ya ha sido agregado.`);

            return;
        }

        const sortedPrices = [...(product.prices || [])].sort(
            (a, b) => parseFloat(b.amount) - parseFloat(a.amount),
        );
        const defaultPrice =
            sortedPrices.length > 0
                ? parseFloat(sortedPrices[0].amount)
                : parseFloat(product.sale_price) || 0;

        setNestedInsumos((prev) => [
            ...prev,
            {
                id: product.id,
                name: product.name,
                code: product.code,
                quantity: 1,
                total_stock: parseInt(product.total_stock) || 0,
                price: defaultPrice,
                prices: sortedPrices,
                sale_price: parseFloat(product.sale_price) || 0,
            },
        ]);
    };

    const handleRemoveNestedInsumo = (id: number) => {
        setNestedInsumos((prev) => prev.filter((i) => i.id !== id));
    };

    const handleUpdateNestedQty = (id: number, qty: number) => {
        setNestedInsumos((prev) =>
            prev.map((i) => {
                if (i.id === id) {
                    const capped = Math.max(1, Math.min(i.total_stock, qty));

                    return { ...i, quantity: capped };
                }

                return i;
            }),
        );
    };

    const handleUpdateNestedPrice = (id: number, price: number) => {
        setNestedInsumos((prev) =>
            prev.map((i) => {
                if (i.id === id) {
                    return { ...i, price };
                }

                return i;
            }),
        );
    };

    // Validate nested specimen Step 1 fields
    const validateNestedSpecimen = () => {
        const errors: Record<string, string> = {};

        if (!nestedCustomer) {
            errors.customer = 'El paciente es requerido.';
        }

        if (!nestedReferrer) {
            errors.referrer = 'El médico remitente es requerido.';
        }

        if (!nestedSpecimenType) {
            errors.specimen_type = 'El tipo de muestra es requerido.';
        }

        if (!nestedExamination) {
            errors.specimen_type_examination = 'El examen es requerido.';
        }

        if (!nestedCategory) {
            errors.specimen_category = 'La categoría de tiempo es requerida.';
        }

        if (!nestedPriority) {
            errors.priority_id = 'La prioridad es requerida.';
        }

        if (!nestedStatus) {
            errors.status = 'El estado es requerido.';
        }

        // Verify CAI sequences
        if (nestedSpecimenType && !matchingSequence) {
            errors.specimen_type =
                'No existe una secuencia de numeración activa configurada en esta sucursal para este tipo de muestra.';
        }

        setNestedErrors(errors);

        return Object.keys(errors).length === 0;
    };

    const handleSaveNestedSpecimen = async () => {
        if (!validateNestedSpecimen()) {
            toast.error(
                'Complete todos los campos obligatorios del espécimen.',
            );

            return;
        }

        // Get prices list from chosen examination to populate default pricing structure in Step 2
        const selectedExam = examinations.find(
            (e) => e.id.toString() === nestedExamination,
        );
        const prices = selectedExam?.prices || [];
        const sortedPrices = [...prices].sort(
            (a, b) => parseFloat(b.amount) - parseFloat(a.amount),
        );
        const defaultPrice =
            sortedPrices.length > 0 ? sortedPrices[0].amount.toString() : '0';

        const existingSpec = nestedSpecimenToEditId
            ? specimens.find((s) => s.client_id === nestedSpecimenToEditId)
            : null;

        let reservedCode = nestedReservedCode;

        if (!reservedCode) {
            if (isReservingCodeRef.current) {
                return;
            }

            isReservingCodeRef.current = true;
            setIsReservingCode(true);

            try {
                const excludeCodes = specimens
                    .filter(
                        (s) =>
                            s.client_id !== nestedSpecimenToEditId &&
                            Boolean(s.sequence_code),
                    )
                    .map((s) => String(s.sequence_code));

                const response = await axios.post(reserveSequenceCode().url, {
                    specimen_type_id: parseInt(nestedSpecimenType, 10),
                    location_id: activeLocationId
                        ? parseInt(activeLocationId.toString(), 10)
                        : null,
                    exclude_codes: excludeCodes,
                });
                reservedCode = response.data.code;
                setNestedReservedCode(reservedCode);
            } catch (error: any) {
                console.error(
                    'Error reserving code for group specimen:',
                    error,
                );
                const errMsg =
                    error.response?.data?.message ||
                    'Error al reservar el código de secuencia.';
                toast.error(errMsg);

                return;
            } finally {
                isReservingCodeRef.current = false;
                setIsReservingCode(false);
            }
        }

        const selectedExamIds = nestedExamination
            ? nestedExamination.split(',').filter(Boolean)
            : [];
        const examConfigs = selectedExamIds.map((idStr) => {
            const examId = parseInt(idStr, 10);
            const existingConfig = (existingSpec?.examinations || []).find(
                (x: any) => (x.examination_id || x.id) === examId,
            );

            if (existingConfig) {
                return existingConfig;
            }

            const examObj = examinations.find((e) => e.id === examId);
            const prices = examObj?.prices || [];
            const sortedPrices = [...prices].sort(
                (a, b) => parseFloat(b.amount) - parseFloat(a.amount),
            );
            const defaultPrice =
                sortedPrices.length > 0
                    ? sortedPrices[0].amount.toString()
                    : '0';

            return {
                examination_id: examId,
                selected_price: defaultPrice,
                custom_specimen_price: '0',
                quantity: 1,
                additional_discount_enabled: false,
                additional_discount: '0',
                age_discount_type: null,
                age_discount_amount: '0',
            };
        });

        const specObject = {
            id: existingSpec ? existingSpec.id : undefined,
            isExisting: existingSpec ? existingSpec.isExisting : undefined,
            sequence_code: reservedCode || undefined,
            client_id:
                nestedSpecimenToEditId ||
                Math.random().toString(36).substring(2, 9),
            customer: parseInt(nestedCustomer),
            customer_name: selectedNestedCustomerData?.name || 'Desconocido',
            customer_data: selectedNestedCustomerData,
            specimen_type: parseInt(nestedSpecimenType),
            specimen_type_name:
                specimenTypes.find(
                    (t) => t.id.toString() === nestedSpecimenType,
                )?.name || '',
            specimen_type_examination: nestedExamination,
            specimen_type_examination_name: selectedExamIds
                .map(
                    (id) =>
                        examinations.find((e) => e.id.toString() === id)?.name,
                )
                .filter(Boolean)
                .join(', '),
            specimen_category: parseInt(nestedCategory),
            referrer: parseInt(nestedReferrer),
            anatomic_site: nestedAnatomicSite,
            diagnosis: nestedDiagnosis,
            clinical_notes: nestedClinicalNotes,
            status: nestedStatus,
            priority_id: parseInt(nestedPriority),
            sample_collection_date: nestedSampleCollectionDate,
            auto_received_at: nestedAutoReceivedAt,
            received_at: nestedReceivedAt,
            medical_order_file: nestedMedicalOrderFile,
            is_manual_delivery_date_enabled: nestedIsManualDeliveryDateEnabled,
            delivery_date_unit: nestedDeliveryDateUnit || 'days',
            delivery_date_quantity: nestedIsManualDeliveryDateEnabled
                ? parseInt(String(nestedDeliveryDateQuantity || '0'), 10) || 0
                : 0,
            is_manual_delivery_date_intern_enabled:
                nestedIsManualDeliveryDateInternEnabled,
            delivery_date_intern_unit: nestedDeliveryDateInternUnit || 'days',
            delivery_date_intern_quantity:
                nestedIsManualDeliveryDateInternEnabled
                    ? parseInt(
                          String(nestedDeliveryDateInternQuantity || '0'),
                          10,
                      )
                    : 0,
            agregar_insumos: nestedAgregarInsumos,
            insumos: nestedInsumos,
            examinations: examConfigs,

            // Step 2 pricing details (set defaults here)
            selected_price: existingSpec
                ? existingSpec.selected_price
                : defaultPrice,
            custom_specimen_price: existingSpec
                ? existingSpec.custom_specimen_price
                : '0',
            quantity: existingSpec ? existingSpec.quantity : 1,
            age_discount_type: existingSpec
                ? existingSpec.age_discount_type
                : null,
            age_discount_amount: existingSpec
                ? existingSpec.age_discount_amount
                : '0',
            additional_discount_enabled: existingSpec
                ? existingSpec.additional_discount_enabled
                : false,
            additional_discount: existingSpec
                ? existingSpec.additional_discount
                : '0',
        };

        if (nestedSpecimenToEditId) {
            setSpecimens((prev) =>
                prev.map((s) =>
                    s.client_id === nestedSpecimenToEditId ? specObject : s,
                ),
            );
            toast.success('Muestra editada en la lista temporal');
        } else {
            setSpecimens((prev) => [...prev, specObject]);
            toast.success('Muestra agregada a la lista temporal');
        }

        setIsNestedFormOpen(false);
        setIsFormDirty(true);
    };

    const handleConfirmRegenerateCode = async () => {
        if (!regenerateTarget || isRegeneratingCode) {
            return;
        }

        setIsRegeneratingCode(true);

        try {
            const excludeCodes = specimens
                .filter((s) => Boolean(s.sequence_code))
                .map((s) => String(s.sequence_code));

            const response = await axios.post(regenerateSequenceCode().url, {
                specimen_type_id: regenerateTarget.specimenTypeId,
                location_id: activeLocationId
                    ? parseInt(activeLocationId.toString(), 10)
                    : null,
                previous_code: regenerateTarget.currentCode,
                exclude_codes: excludeCodes,
            });

            const nextCode: string = response.data.code;

            setSpecimens((prev) =>
                prev.map((s) =>
                    s.client_id === regenerateTarget.clientId
                        ? { ...s, sequence_code: nextCode }
                        : s,
                ),
            );

            if (nestedSpecimenToEditId === regenerateTarget.clientId) {
                setNestedReservedCode(nextCode);
            }

            setConflictedCodesByClientId((prev) => {
                if (!prev[regenerateTarget.clientId]) {
                    return prev;
                }

                const next = { ...prev };
                delete next[regenerateTarget.clientId];

                return next;
            });

            setRegenerateTarget(null);
            setIsFormDirty(true);
            toast.success(`Nuevo código de muestra asignado: ${nextCode}`);
        } catch (error: any) {
            console.error('Error regenerating group specimen code:', error);
            const errMsg =
                error.response?.data?.message ||
                'Error al regenerar el código de secuencia.';
            toast.error(errMsg);
        } finally {
            setIsRegeneratingCode(false);
        }
    };

    const handleSpecimenPriceChange = (clientId: string, price: string) => {
        setSpecimens((prev) =>
            prev.map((s) => {
                if (s.client_id === clientId) {
                    let ageAmt = 0;
                    const chosenPrice =
                        price === 'custom'
                            ? parseFloat(s.custom_specimen_price) || 0
                            : parseFloat(price) || 0;

                    if (s.age_discount_type === 'third') {
                        ageAmt = (chosenPrice * thirdAgePercent) / 100;
                    } else if (s.age_discount_type === 'fourth') {
                        ageAmt = (chosenPrice * fourthAgePercent) / 100;
                    }

                    return {
                        ...s,
                        selected_price: price,
                        age_discount_amount: ageAmt.toString(),
                    };
                }

                return s;
            }),
        );
    };

    const handleSpecimenCustomPriceChange = (
        clientId: string,
        customPrice: string,
    ) => {
        setSpecimens((prev) =>
            prev.map((s) => {
                if (s.client_id === clientId) {
                    let ageAmt = 0;
                    const chosenPrice = parseFloat(customPrice) || 0;

                    if (s.age_discount_type === 'third') {
                        ageAmt = (chosenPrice * thirdAgePercent) / 100;
                    } else if (s.age_discount_type === 'fourth') {
                        ageAmt = (chosenPrice * fourthAgePercent) / 100;
                    }

                    return {
                        ...s,
                        custom_specimen_price: customPrice,
                        age_discount_amount: ageAmt.toString(),
                    };
                }

                return s;
            }),
        );
    };

    const handleSpecimenQuantityChange = (clientId: string, qty: number) => {
        setSpecimens((prev) =>
            prev.map((s) => {
                if (s.client_id === clientId) {
                    return { ...s, quantity: qty };
                }

                return s;
            }),
        );
    };

    const handleSpecimenAgeDiscountToggle = (
        clientId: string,
        type: 'third' | 'fourth' | null,
    ) => {
        setSpecimens((prev) =>
            prev.map((s) => {
                if (s.client_id === clientId) {
                    const updatedType =
                        s.age_discount_type === type ? null : type;
                    let amt = 0;
                    const basePrice = parseFloat(s.selected_price) || 0;

                    if (updatedType === 'third') {
                        amt = (basePrice * thirdAgePercent) / 100;
                    } else if (updatedType === 'fourth') {
                        amt = (basePrice * fourthAgePercent) / 100;
                    }

                    return {
                        ...s,
                        age_discount_type: updatedType,
                        age_discount_amount: amt.toString(),
                    };
                }

                return s;
            }),
        );
    };

    const handleSpecimenAdditionalDiscountToggle = (
        clientId: string,
        checked: boolean,
    ) => {
        setSpecimens((prev) =>
            prev.map((s) => {
                if (s.client_id === clientId) {
                    return {
                        ...s,
                        additional_discount_enabled: checked,
                        additional_discount: checked
                            ? s.additional_discount || '0'
                            : '0',
                    };
                }

                return s;
            }),
        );
    };

    const handleSpecimenAdditionalDiscountChange = (
        clientId: string,
        amount: string,
    ) => {
        setSpecimens((prev) =>
            prev.map((s) => {
                if (s.client_id === clientId) {
                    return { ...s, additional_discount: amount };
                }

                return s;
            }),
        );
    };
    const handleSpecimenExamConfigChange = (
        clientId: string,
        examId: number,
        field: string,
        value: any,
    ) => {
        setSpecimens((prev) =>
            prev.map((s) => {
                if (s.client_id === clientId) {
                    const currentExams = [...(s.examinations || [])];
                    const idx = currentExams.findIndex(
                        (x: any) => x.examination_id === examId,
                    );
                    const updated =
                        idx >= 0
                            ? { ...currentExams[idx] }
                            : { examination_id: examId };

                    updated[field] = value;

                    if (field === 'selected_price' && value !== 'custom') {
                        updated.custom_specimen_price = '0';
                    }

                    if (idx >= 0) {
                        currentExams[idx] = updated;
                    } else {
                        currentExams.push(updated);
                    }

                    return {
                        ...s,
                        examinations: currentExams,
                    };
                }

                return s;
            }),
        );
        setIsFormDirty(true);
    };

    const specimensCalculated = useMemo(() => {
        return specimens.map((spec) => {
            let rawExamIds: string[] = [];

            if (spec.specimen_type_examination) {
                rawExamIds = spec.specimen_type_examination
                    .toString()
                    .split(',')
                    .filter(Boolean);
            } else if (spec.examinations && spec.examinations.length > 0) {
                rawExamIds = spec.examinations.map((x: any) =>
                    (x.examination_id || x.id).toString(),
                );
            }

            const calculatedExams = rawExamIds.map((idStr: string) => {
                const examId = parseInt(idStr, 10);
                const examObj = examinations.find((e) => e.id === examId);
                const config =
                    (spec.examinations || []).find(
                        (x: any) => x.examination_id === examId,
                    ) || {};
                const prices = examObj?.prices || [];

                const itemCalc = calculateInvoiceItem(
                    {
                        examination_id: examId,
                        selected_price: config.selected_price,
                        custom_specimen_price: config.custom_specimen_price,
                        quantity: config.quantity,
                        age_discount_type: config.age_discount_type,
                        additional_discount_enabled:
                            config.additional_discount_enabled,
                        additional_discount: config.additional_discount,
                        available_prices: prices,
                    },
                    examObj,
                    {
                        third_age_discount: thirdAgePercent,
                        fourth_age_discount: fourthAgePercent,
                    },
                );

                return {
                    ...itemCalc,
                    examObj,
                    prices,
                    totalDiscount: itemCalc.totalLineDiscount,
                    subtotal: itemCalc.lineSubtotal,
                    priceDiscount: itemCalc.priceDiscount,
                    ageDiscount: itemCalc.ageDiscountAmount,
                    additionalDiscount: itemCalc.addDiscountAmount,
                };
            });

            const specimenSubtotal = calculatedExams.reduce(
                (sum: number, item: any) => sum + item.subtotal,
                0,
            );
            const specimenDiscount = calculatedExams.reduce(
                (sum: number, item: any) => sum + item.totalDiscount,
                0,
            );
            const specimenBaseTotal = calculatedExams.reduce(
                (sum: number, item: any) => sum + item.maxPrice * item.quantity,
                0,
            );

            return {
                ...spec,
                calculatedExams,
                specimenSubtotal,
                specimenDiscount,
                specimenBaseTotal,
            };
        });
    }, [specimens, examinations, thirdAgePercent, fourthAgePercent]);

    // Global Totals calculations
    const specimensBaseTotal = useMemo(() => {
        return specimensCalculated.reduce(
            (sum, s) => sum + s.specimenBaseTotal,
            0,
        );
    }, [specimensCalculated]);

    const specimensAutoDiscount = useMemo(() => {
        return specimensCalculated.reduce((sum, s) => {
            return (
                sum +
                s.calculatedExams.reduce(
                    (eSum: number, e: any) =>
                        eSum + (e.priceDiscount + e.ageDiscount),
                    0,
                )
            );
        }, 0);
    }, [specimensCalculated]);

    const specimensAdditionalDiscount = useMemo(() => {
        return specimensCalculated.reduce((sum, s) => {
            return (
                sum +
                s.calculatedExams.reduce(
                    (eSum: number, e: any) => eSum + e.additionalDiscount,
                    0,
                )
            );
        }, 0);
    }, [specimensCalculated]);

    const customAmountVal = useMemo(() => {
        return customAmountEnabled ? parseFloat(customAmount) || 0 : 0;
    }, [customAmountEnabled, customAmount]);

    const globalDiscountTotal = useMemo(() => {
        return specimensAutoDiscount + specimensAdditionalDiscount;
    }, [specimensAutoDiscount, specimensAdditionalDiscount]);

    const finalSubtotalVal = useMemo(() => {
        return Math.max(
            0,
            specimensCalculated.reduce(
                (sum, s) => sum + s.specimenSubtotal,
                0,
            ) + customAmountVal,
        );
    }, [specimensCalculated, customAmountVal]);

    const estimatedCodes = useMemo(() => {
        const typeOffsets: Record<number, number> = {};
        const map: Record<string, string> = {};

        specimens.forEach((spec) => {
            if (spec.sequence_code) {
                map[spec.client_id] = spec.sequence_code;

                return;
            }

            const typeId = parseInt(spec.specimen_type);

            if (isNaN(typeId)) {
                map[spec.client_id] = '';

                return;
            }

            const seq = localSequences.find(
                (s) =>
                    s.specimen_type.toString() === typeId.toString() &&
                    s.location_id === activeLocationId,
            );

            if (!seq) {
                map[spec.client_id] = '';

                return;
            }

            if (typeOffsets[typeId] === undefined) {
                typeOffsets[typeId] = 0;
            } else {
                typeOffsets[typeId]++;
            }

            const currentSeqNum = seq.current_sequence + typeOffsets[typeId];
            const fillWidth = seq.fill ?? 4;
            const paddedSeq = String(currentSeqNum).padStart(fillWidth, '0');
            const now = new Date();
            const paddedMonth = String(now.getMonth() + 1).padStart(2, '0');
            const separator = seq.separator ?? '-';
            const year = now.getFullYear();

            map[spec.client_id] =
                `${seq.prefix}${separator}${paddedSeq}${separator}${paddedMonth}${separator}${year}`;
        });

        return map;
    }, [specimens, localSequences, activeLocationId]);

    // Validation for step 1 wizard
    const validateStep1 = () => {
        if (!globalCustomerId) {
            toast.error('Seleccione el cliente de facturación del grupo.');

            return false;
        }

        if (specimens.length === 0) {
            toast.error('Agregue al menos una muestra al grupo.');

            return false;
        }

        return true;
    };

    const handleNextStep = () => {
        if (validateStep1()) {
            setCurrentStep(2);
        }
    };

    // Auto-fill detailed payment fields based on finalSubtotalVal and selections
    useEffect(() => {
        if (!isPaymentSheetOpen) {
            return;
        }

        const type = paymentType;

        if (type === 'cash') {
            setCashValue(finalSubtotalVal.toString());
            setCheckValue('');
            setCheckNumber('');
            setCardValueCharged('');
            setCardLast4('');
            setCardExpiration('');
            setCardAuthorizationCode('');
            setTransferValue('');
            setTransferBankId('');
            setTransferAuthorizationCode('');
        } else if (type === 'check') {
            setCheckValue(finalSubtotalVal.toString());
            setCashValue('');
            setCardValueCharged('');
            setCardLast4('');
            setCardExpiration('');
            setCardAuthorizationCode('');
            setTransferValue('');
            setTransferBankId('');
            setTransferAuthorizationCode('');
        } else if (type === 'credit card') {
            setCardValueCharged(finalSubtotalVal.toString());
            setCashValue('');
            setCheckValue('');
            setCheckNumber('');
            setTransferValue('');
            setTransferBankId('');
            setTransferAuthorizationCode('');
        } else if (type === 'bank transfer') {
            setTransferValue(finalSubtotalVal.toString());
            setCashValue('');
            setCheckValue('');
            setCheckNumber('');
            setCardValueCharged('');
            setCardLast4('');
            setCardExpiration('');
            setCardAuthorizationCode('');
        } else if (type === 'credit') {
            if (hasInitialPayment) {
                const initialAmt = initialPaymentAmount || '0';

                if (initialPaymentType === 'cash') {
                    setCashValue(initialAmt);
                    setCheckValue('');
                    setCheckNumber('');
                    setCardValueCharged('');
                    setCardLast4('');
                    setCardExpiration('');
                    setCardAuthorizationCode('');
                    setTransferValue('');
                    setTransferBankId('');
                    setTransferAuthorizationCode('');
                } else if (initialPaymentType === 'check') {
                    setCheckValue(initialAmt);
                    setCashValue('');
                    setCardValueCharged('');
                    setCardLast4('');
                    setCardExpiration('');
                    setCardAuthorizationCode('');
                    setTransferValue('');
                    setTransferBankId('');
                    setTransferAuthorizationCode('');
                } else if (initialPaymentType === 'credit card') {
                    setCardValueCharged(initialAmt);
                    setCashValue('');
                    setCheckValue('');
                    setCheckNumber('');
                    setTransferValue('');
                    setTransferBankId('');
                    setTransferAuthorizationCode('');
                } else if (initialPaymentType === 'bank transfer') {
                    setTransferValue(initialAmt);
                    setCashValue('');
                    setCheckValue('');
                    setCheckNumber('');
                    setCardValueCharged('');
                    setCardLast4('');
                    setCardExpiration('');
                    setCardAuthorizationCode('');
                }
            } else {
                setCashValue('');
                setCheckValue('');
                setCheckNumber('');
                setCardValueCharged('');
                setCardLast4('');
                setCardExpiration('');
                setCardAuthorizationCode('');
                setTransferValue('');
                setTransferBankId('');
                setTransferAuthorizationCode('');
            }
        }
    }, [
        finalSubtotalVal,
        paymentType,
        hasInitialPayment,
        initialPaymentAmount,
        initialPaymentType,
        isPaymentSheetOpen,
    ]);

    // Form submit handler
    const handleSubmitGroup = (e: React.FormEvent) => {
        e.preventDefault();

        if (isGroupLocked) {
            toast.error(
                'No se pueden agregar más muestras a este grupo: el crédito ya cuenta con un número de factura asignado (#factura).',
            );

            return;
        }

        // Step 2 validations
        if (!paymentType) {
            toast.error('Configure el método de pago.');

            return;
        }

        const isProofRequired =
            (paymentType !== 'credit' &&
                paymentType !== 'cash' &&
                paymentType !== 'mixed') ||
            (paymentType === 'credit' &&
                hasInitialPayment &&
                initialPaymentType !== 'cash');

        const hasExistingProof =
            group &&
            group.invoice?.proof_of_payment &&
            group.invoice?.payment_type === paymentType;

        if (isProofRequired && !proofOfPayment && !hasExistingProof) {
            toast.error('El comprobante de pago es obligatorio.');

            return;
        }

        // Validate custom amount
        if (customAmountEnabled) {
            if (!customAmount || parseFloat(customAmount) < 0) {
                toast.error(
                    'El importe personalizado debe ser mayor o igual a 0.',
                );

                return;
            }

            if (!customAmountReason.trim()) {
                toast.error('Ingrese la razón del cargo adicional.');

                return;
            }
        }

        // Check if browser reportValidity passes
        const formEl = e.currentTarget as HTMLFormElement;

        if (!formEl.reportValidity()) {
            return;
        }

        setShowConfirm(true);
    };

    const submitGroupForm = async () => {
        // Collect files to check accessibility before sending
        const filesToCheck: (File | null | undefined)[] = [proofOfPayment];
        specimens.forEach((s) => {
            if (s.medical_order_file instanceof File) {
                filesToCheck.push(s.medical_order_file);
            }
        });

        const inaccessibleFileName = await findInaccessibleFile(filesToCheck);

        if (inaccessibleFileName) {
            toast.error(
                `El archivo "${inaccessibleFileName}" ya no se encuentra accesible en su equipo (pudo haber sido movido o eliminado). Por favor selecciónelo nuevamente.`,
            );

            return;
        }

        setProcessing(true);

        const specimensData = specimens.map((s) => ({
            id: s.id,
            customer: s.customer,
            specimen_type: s.specimen_type,
            reserved_code: s.id ? null : s.sequence_code || null,
            specimen_type_examination: s.specimen_type_examination,
            specimen_category: s.specimen_category,
            referrer: s.referrer,
            anatomic_site: s.anatomic_site,
            diagnosis: s.diagnosis,
            clinical_notes: s.clinical_notes,
            status: s.status,
            priority_id: s.priority_id,
            sample_collection_date: s.sample_collection_date,
            auto_received_at: s.auto_received_at ?? true,
            received_at: s.received_at,
            is_manual_delivery_date_enabled: Boolean(
                s.is_manual_delivery_date_enabled,
            ),
            delivery_date_unit: s.delivery_date_unit || 'days',
            delivery_date_quantity:
                parseInt(String(s.delivery_date_quantity || '0'), 10) || 0,
            is_manual_delivery_date_intern_enabled: Boolean(
                s.is_manual_delivery_date_intern_enabled,
            ),
            delivery_date_intern_unit: s.delivery_date_intern_unit || 'days',
            delivery_date_intern_quantity:
                parseInt(String(s.delivery_date_intern_quantity || '0'), 10) ||
                0,
            selected_price: s.selected_price,
            custom_specimen_price: s.custom_specimen_price || '0',
            quantity: s.quantity ?? 1,
            age_discount_type: s.age_discount_type,
            age_discount_amount: s.age_discount_amount,
            additional_discount_enabled: s.additional_discount_enabled,
            additional_discount: s.additional_discount,
            examinations: s.examinations || [],

            // Nest supplies
            insumos: s.insumos.map((i: any) => ({
                id: i.id,
                quantity: i.quantity,
                price: i.price,
            })),
        }));

        // Build request payload using Inertia router POST
        const payload: Record<string, any> = {
            global_customer_id: globalCustomerId,
            payment_type: paymentType,
            has_initial_payment: hasInitialPayment,
            initial_payment_amount: hasInitialPayment
                ? initialPaymentAmount
                : null,
            initial_payment_type: hasInitialPayment ? initialPaymentType : null,
            custom_amount_enabled: customAmountEnabled,
            custom_amount: customAmountEnabled ? customAmount : '0',
            custom_amount_reason: customAmountEnabled ? customAmountReason : '',
            payment_method_date: paymentMethodDate,
            proof_of_payment: proofOfPayment,

            // Detailed payment fields
            cash_value: cashValue,
            check_number: checkNumber,
            check_value: checkValue,
            card_last_4: cardLast4,
            card_value_charged: cardValueCharged,
            card_expiration: cardExpiration,
            card_authorization_code: cardAuthorizationCode,
            transfer_bank_id: transferBankId,
            transfer_value: transferValue,
            transfer_authorization_code: transferAuthorizationCode,
            payments: paymentType === 'mixed' ? payments : undefined,

            // Specimens list
            specimens: specimensData,
        };

        // Attach medical order files dynamically
        specimens.forEach((s, idx) => {
            if (s.medical_order_file instanceof File) {
                payload[`specimens.${idx}.medical_order_file`] =
                    s.medical_order_file;
            }
        });

        const postUrl = group
            ? `/specimen-groups/${group.id}/add-specimens`
            : '/specimen-groups';
        router.post(postUrl, payload, {
            onSuccess: () => {
                setProcessing(false);
                setIsFormDirty(false);
                onSuccess?.();
                onOpenChange?.(false);

                toast.success(
                    group
                        ? 'Muestras agregadas al grupo y factura actualizada con éxito'
                        : 'Muestras agrupadas creadas y facturadas con éxito',
                );
            },
            onError: (err) => {
                setProcessing(false);
                console.error(err);

                const newConflicts: Record<string, string> = {};
                let firstCodeConflictMsg: string | null = null;

                Object.entries(err || {}).forEach(([key, val]) => {
                    const msg = typeof val === 'string' ? val : '';
                    const idxMatch = key.match(
                        /^specimens\.(\d+)\.reserved_code$/,
                    );

                    if (idxMatch) {
                        const idx = parseInt(idxMatch[1], 10);
                        const targetSpec = specimens[idx];

                        if (targetSpec?.client_id) {
                            newConflicts[targetSpec.client_id] = msg;
                        }

                        if (!firstCodeConflictMsg && msg) {
                            firstCodeConflictMsg = msg;
                        }
                    } else if (key === 'reserved_code' && msg) {
                        if (!firstCodeConflictMsg) {
                            firstCodeConflictMsg = msg;
                        }

                        specimens.forEach((s) => {
                            if (
                                !s.id &&
                                s.sequence_code &&
                                msg.includes(s.sequence_code)
                            ) {
                                newConflicts[s.client_id] = msg;
                            }
                        });
                    }
                });

                if (Object.keys(newConflicts).length > 0) {
                    setConflictedCodesByClientId(newConflicts);
                }

                if (firstCodeConflictMsg) {
                    toast.error(firstCodeConflictMsg, { duration: 8000 });

                    return;
                }

                const firstErr = Object.values(err)[0];
                toast.error(
                    typeof firstErr === 'string'
                        ? firstErr
                        : group
                          ? 'Error al actualizar el grupo de muestras'
                          : 'Error al registrar el grupo de muestras',
                );
            },
            onNetworkError: (err) => {
                setProcessing(false);
                console.error('Error de red al registrar grupo:', err);
                toast.error(
                    'Error de conexión de red o internet. Por favor verifique su conexión e intente de nuevo más tarde.',
                );

                return false;
            },
            onFinish: () => {
                setProcessing(false);
            },
        });
    };

    const isProofRequired =
        (paymentType !== 'credit' &&
            paymentType !== 'cash' &&
            paymentType !== 'mixed') ||
        (paymentType === 'credit' &&
            hasInitialPayment &&
            initialPaymentType !== 'cash');

    return (
        <>
            {processing &&
                typeof window !== 'undefined' &&
                createPortal(
                    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-4 bg-background/80 backdrop-blur-sm">
                        <Spinner className="h-12 w-12 text-primary" />
                        <div className="flex flex-col items-center text-center">
                            <h3 className="text-lg font-bold text-foreground">
                                Procesando Grupo de Facturación
                            </h3>
                            <p className="mt-1 max-w-xs text-sm text-muted-foreground">
                                Estamos creando las muestras y compilando la
                                factura grupal en PDF. Espere.
                            </p>
                        </div>
                    </div>,
                    document.body,
                )}

            {/* Wizard Steps indicator */}
            {isGroupLocked && (
                <div className="mx-5 mb-4">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>Crédito Facturado / Bloqueado</AlertTitle>
                        <AlertDescription>
                            Este crédito ya cuenta con un número de factura
                            fiscal emitido (#factura). Conforme a la normativa
                            de facturación, no es posible ingresar más muestras
                            a este grupo.
                        </AlertDescription>
                    </Alert>
                </div>
            )}
            <div className="mx-5 mb-6 flex flex-col gap-4 rounded-lg border border-border/60 bg-muted/40 p-4">
                <div className="mx-auto flex w-full max-w-lg flex-nowrap items-center justify-center gap-2 border-b border-border/40 pb-4 sm:gap-4">
                    {/* Step 1 */}
                    <button
                        type="button"
                        onClick={() => {
                            if (currentStep > 1) {
                                setCurrentStep(1);
                            }
                        }}
                        className={cn(
                            'group flex cursor-pointer items-center gap-2 text-left focus:outline-none sm:gap-3',
                            currentStep > 1 && 'hover:opacity-80',
                        )}
                    >
                        <div
                            className={cn(
                                'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-all duration-200',
                                currentStep === 1
                                    ? 'bg-primary text-primary-foreground ring-4 ring-primary/10'
                                    : 'bg-emerald-500 text-white',
                            )}
                        >
                            {currentStep > 1 ? (
                                <Check className="h-4.5 w-4.5 stroke-[3]" />
                            ) : (
                                '1'
                            )}
                        </div>
                        <div className="flex flex-col">
                            <span className="text-xs leading-none font-bold text-foreground">
                                Paso 1
                            </span>
                            <span className="mt-1 hidden text-[11px] leading-none font-semibold text-primary sm:block">
                                Muestras a Registrar
                            </span>
                        </div>
                    </button>

                    <div className="h-[2px] w-8 shrink-0 overflow-hidden rounded-full bg-muted-foreground/20 sm:w-12">
                        <div
                            className={cn(
                                'h-full bg-primary transition-all duration-300 ease-out',
                                currentStep > 1 ? 'w-full' : 'w-0',
                            )}
                        />
                    </div>

                    {/* Step 2 */}
                    <button
                        type="button"
                        onClick={handleNextStep}
                        className={cn(
                            'group flex cursor-pointer items-center gap-2 text-left focus:outline-none sm:gap-3',
                            currentStep !== 2 && 'hover:opacity-80',
                        )}
                    >
                        <div
                            className={cn(
                                'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-all duration-200',
                                currentStep === 2
                                    ? 'bg-primary text-primary-foreground ring-4 ring-primary/10'
                                    : 'border border-border bg-muted text-muted-foreground',
                            )}
                        >
                            2
                        </div>
                        <div className="flex flex-col">
                            <span className="text-xs leading-none font-bold text-muted-foreground group-hover:text-foreground">
                                Paso 2
                            </span>
                            <span className="mt-1 hidden text-[11px] leading-none font-medium text-muted-foreground group-hover:text-foreground sm:block">
                                Facturación Grupal
                            </span>
                        </div>
                    </button>
                </div>

                {/* Customer Global Selector */}
                <div className="space-y-4">
                    <div className="flex items-center gap-2">
                        <span className="shrink-0 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                            Cliente
                        </span>
                        <div className="min-w-0 flex-1">
                            <AsyncCustomerCombobox
                                placeholder="Seleccionar cliente"
                                value={globalCustomerId}
                                disabled={!!group}
                                initialCustomer={selectedGlobalCustomerData}
                                onChange={(v, customer) => {
                                    setGlobalCustomerId(v);
                                    setSelectedGlobalCustomerData(
                                        customer ?? null,
                                    );
                                    setIsFormDirty(true);
                                }}
                            />
                        </div>
                        {!group && (
                            <button
                                type="button"
                                onClick={() => {
                                    setCustomerToEdit(null);
                                    setCustomerSheetSource('global');
                                    setIsCustomerSheetOpen(true);
                                }}
                                className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                            >
                                <Plus className="h-3 w-3" /> Nuevo
                            </button>
                        )}
                    </div>

                    {selectedGlobalCustomer && (
                        <div className="relative border-t border-border/50 pt-3 text-xs">
                            {pageProps.auth?.permissions?.includes(
                                'patients.edit',
                            ) && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCustomerToEdit(
                                            selectedGlobalCustomerData,
                                        );
                                        setCustomerSheetSource('global');
                                        setIsCustomerSheetOpen(true);
                                    }}
                                    className="absolute top-3 right-0 flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                                >
                                    <Edit2 className="h-3 w-3" /> Editar cliente
                                </button>
                            )}
                            <div className="grid grid-cols-1 gap-4 pr-28 sm:grid-cols-3">
                                <div className="flex flex-col gap-1">
                                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                        RTN / Identidad
                                    </span>
                                    <span className="font-mono font-medium text-foreground">
                                        {selectedGlobalCustomer.id_number ||
                                            'N/A'}
                                    </span>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                        Correo Electrónico
                                    </span>
                                    <span className="font-medium break-all text-foreground">
                                        {selectedGlobalCustomer.email ||
                                            'Sin correo'}
                                    </span>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                        Teléfono
                                    </span>
                                    <span className="font-medium text-foreground">
                                        {selectedGlobalCustomer.phone || 'N/A'}
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Step 1 Content */}
            {currentStep === 1 && (
                <div className="space-y-6 px-5">
                    <div className="flex items-center justify-between border-b pb-4">
                        <div className="space-y-0.5">
                            <h3 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">
                                Muestras en este Grupo
                            </h3>
                            <p className="text-xs text-muted-foreground">
                                Cree y configure la lista de muestras para
                                facturar juntas.
                            </p>
                        </div>
                        <Button
                            onClick={handleOpenNestedForm}
                            disabled={!globalCustomerId || isGroupLocked}
                            className="text-xs font-semibold"
                            size="sm"
                        >
                            <Plus className="mr-1.5 h-4 w-4" /> Agregar Muestra
                        </Button>
                    </div>

                    {specimens.length === 0 ? (
                        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-muted/50 p-16 text-center">
                            <Microscope className="mb-4 h-12 w-12 text-muted-foreground/30" />
                            <h3 className="mb-1 text-sm font-bold text-foreground">
                                Sin Muestras
                            </h3>
                            <p className="mb-4 max-w-sm text-xs text-muted-foreground">
                                {!globalCustomerId
                                    ? 'Seleccione un cliente de facturación en la barra superior antes de comenzar.'
                                    : 'Presione "Agregar Muestra" para registrar el primer espécimen en esta factura grupal.'}
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="overflow-hidden rounded-xl border bg-card">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="bg-muted/40">
                                            <TableHead className="w-12">
                                                Nº
                                            </TableHead>
                                            <TableHead>Paciente</TableHead>
                                            <TableHead>Examen</TableHead>
                                            <TableHead>Recepción</TableHead>
                                            <TableHead>Remitente</TableHead>
                                            <TableHead>Insumos</TableHead>
                                            <TableHead className="w-24 text-right">
                                                Acciones
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {specimens.map((spec, idx) => (
                                            <TableRow
                                                key={spec.client_id}
                                                className="hover:bg-accent/5"
                                            >
                                                <TableCell className="font-semibold">
                                                    {idx + 1}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex flex-col gap-0.5">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <span className="text-sm font-semibold">
                                                                {
                                                                    spec.customer_name
                                                                }
                                                            </span>
                                                            {estimatedCodes[
                                                                spec.client_id
                                                            ] && (
                                                                <div className="inline-flex items-center gap-1">
                                                                    <span
                                                                        className={cn(
                                                                            'inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold',
                                                                            conflictedCodesByClientId[
                                                                                spec
                                                                                    .client_id
                                                                            ]
                                                                                ? 'border-destructive/50 bg-destructive/10 text-destructive'
                                                                                : 'border-sky-100 bg-sky-50 text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-sky-400',
                                                                        )}
                                                                    >
                                                                        {!spec.isExisting &&
                                                                            !spec.sequence_code &&
                                                                            '*'}
                                                                        {
                                                                            estimatedCodes[
                                                                                spec
                                                                                    .client_id
                                                                            ]
                                                                        }
                                                                    </span>
                                                                    {!spec.id &&
                                                                        spec.sequence_code && (
                                                                            <RegenerateSequenceCodeButton
                                                                                size="icon"
                                                                                hasConflict={Boolean(
                                                                                    conflictedCodesByClientId[
                                                                                        spec
                                                                                            .client_id
                                                                                    ],
                                                                                )}
                                                                                disabled={
                                                                                    isRegeneratingCode ||
                                                                                    processing
                                                                                }
                                                                                onClick={() =>
                                                                                    setRegenerateTarget(
                                                                                        {
                                                                                            clientId:
                                                                                                spec.client_id,
                                                                                            specimenTypeId:
                                                                                                Number(
                                                                                                    spec.specimen_type,
                                                                                                ),
                                                                                            currentCode:
                                                                                                String(
                                                                                                    spec.sequence_code,
                                                                                                ),
                                                                                            source: 'list',
                                                                                        },
                                                                                    )
                                                                                }
                                                                            />
                                                                        )}
                                                                    <QuickStickerButton
                                                                        type="frasco"
                                                                        specimenId={
                                                                            spec.id
                                                                        }
                                                                        previewSpecimens={
                                                                            !spec.id
                                                                                ? [
                                                                                      {
                                                                                          sequence_code:
                                                                                              estimatedCodes[
                                                                                                  spec
                                                                                                      .client_id
                                                                                              ],
                                                                                          customer_name:
                                                                                              spec.customer_name,
                                                                                      },
                                                                                  ]
                                                                                : undefined
                                                                        }
                                                                        title="Imprimir Sticker para Frasco (Zebra ZD620)"
                                                                        size="icon"
                                                                        variant="ghost"
                                                                        className="h-5 w-5 text-sky-700 hover:bg-sky-100 hover:text-sky-900 dark:text-sky-400 dark:hover:bg-sky-900/30"
                                                                    />
                                                                </div>
                                                            )}
                                                        </div>
                                                        {pageProps.auth?.permissions?.includes(
                                                            'patients.edit',
                                                        ) &&
                                                            spec.customer_data && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setCustomerToEdit(
                                                                            spec.customer_data,
                                                                        );
                                                                        setCustomerSheetSource(
                                                                            'table_row',
                                                                        );
                                                                        setEditingCustomerRowClientId(
                                                                            spec.client_id,
                                                                        );
                                                                        setIsCustomerSheetOpen(
                                                                            true,
                                                                        );
                                                                    }}
                                                                    className="flex items-center gap-1 self-start text-[10px] font-medium text-primary hover:underline"
                                                                >
                                                                    <Edit2 className="h-3 w-3" />{' '}
                                                                    Editar
                                                                    paciente
                                                                </button>
                                                            )}
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <div className="text-xs font-medium text-primary">
                                                        {
                                                            spec.specimen_type_examination_name
                                                        }
                                                    </div>
                                                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                                                        {
                                                            spec.specimen_type_name
                                                        }
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex items-center gap-1.5 text-xs">
                                                        <span className="font-mono text-muted-foreground">
                                                            {spec.received_at
                                                                ? spec.received_at.split(
                                                                      'T',
                                                                  )[0]
                                                                : new Date()
                                                                      .toISOString()
                                                                      .split(
                                                                          'T',
                                                                      )[0]}
                                                        </span>
                                                        {spec.auto_received_at !==
                                                            false && (
                                                            <Badge
                                                                variant="outline"
                                                                className="px-1 py-0 text-[9px] font-semibold text-muted-foreground uppercase"
                                                            >
                                                                Auto
                                                            </Badge>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <span className="text-xs text-muted-foreground">
                                                        {localReferrers.find(
                                                            (r) =>
                                                                r.id ===
                                                                spec.referrer,
                                                        )?.name || 'N/A'}
                                                    </span>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge
                                                        variant={
                                                            spec.insumos
                                                                .length > 0
                                                                ? 'secondary'
                                                                : 'outline'
                                                        }
                                                        className="text-[10px]"
                                                    >
                                                        {spec.insumos.length}{' '}
                                                        reactivos
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <div className="flex justify-end gap-1.5">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            disabled={
                                                                !!spec.isExisting
                                                            }
                                                            onClick={() =>
                                                                handleEditNestedSpecimen(
                                                                    spec,
                                                                )
                                                            }
                                                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                                        >
                                                            <Edit2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            disabled={
                                                                !!spec.isExisting
                                                            }
                                                            onClick={() =>
                                                                handleDeleteNestedSpecimen(
                                                                    spec.client_id,
                                                                )
                                                            }
                                                            className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>

                            <div className="text-sky-850 flex items-start gap-2.5 rounded-lg border border-sky-100 bg-sky-50/50 px-3 py-2 text-xs dark:border-sky-950/40 dark:bg-sky-950/15 dark:text-sky-300">
                                <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                                <span>
                                    <strong>
                                        Códigos de muestra reservados:
                                    </strong>{' '}
                                    Los códigos de secuencia para cada muestra
                                    agregada han sido reservados y se asignarán
                                    definitivamente al crear el grupo.
                                </span>
                            </div>
                        </div>
                    )}

                    <div className="mt-6 flex justify-end border-t pt-4">
                        <Button
                            onClick={handleNextStep}
                            disabled={specimens.length === 0 || isGroupLocked}
                            className="font-semibold"
                        >
                            Siguiente Paso
                        </Button>
                    </div>
                </div>
            )}

            {/* Step 2 Content */}
            {currentStep === 2 && (
                <form
                    onSubmit={handleSubmitGroup}
                    className="space-y-6 px-5 pb-6"
                >
                    <div className="space-y-0.5 border-b pb-4">
                        <h3 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">
                            Detalles de Facturación y Metodología
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            Configure el método de pago, cargue comprobantes y
                            revise los insumos/precios de cada muestra.
                        </p>
                    </div>

                    {Object.keys(conflictedCodesByClientId).length > 0 && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertTitle>
                                Conflicto en código de muestra reservado
                            </AlertTitle>
                            <AlertDescription className="text-xs">
                                Uno o más códigos reservados ya fueron asignados
                                a otra muestra. Presione el botón{' '}
                                <strong>Regenerar</strong> junto al código
                                resaltado en rojo abajo (o en el Paso 1) para
                                solicitar un código nuevo desde la base de datos
                                e intente guardar nuevamente.
                            </AlertDescription>
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
                        {/* Left column: List of specimens collapse and Payment config */}
                        <div className="space-y-6 lg:col-span-8">
                            {/* Specimens configuration cards */}
                            <div className="space-y-4">
                                {/* <h4 className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
											Configuración de Precios e Insumos
											por Muestra
										</h4> */}
                                {specimensCalculated.map(
                                    (specCalc: any, specIdx: number) => {
                                        return (
                                            <div
                                                key={specCalc.client_id}
                                                className="space-y-3 rounded-xl border bg-muted/20 p-4"
                                            >
                                                <div
                                                    className={cn(
                                                        'flex flex-wrap items-center justify-between gap-2 border-b pb-2',
                                                        conflictedCodesByClientId[
                                                            specCalc.client_id
                                                        ] &&
                                                            'border-destructive/40',
                                                    )}
                                                >
                                                    <div>
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <h5 className="text-sm font-bold text-foreground">
                                                                Muestra #
                                                                {specIdx + 1} -{' '}
                                                                {
                                                                    specCalc.specimen_type_name
                                                                }
                                                            </h5>
                                                            {estimatedCodes[
                                                                specCalc
                                                                    .client_id
                                                            ] && (
                                                                <span
                                                                    className={cn(
                                                                        'inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-bold',
                                                                        conflictedCodesByClientId[
                                                                            specCalc
                                                                                .client_id
                                                                        ]
                                                                            ? 'border-destructive/50 bg-destructive/10 text-destructive'
                                                                            : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
                                                                    )}
                                                                >
                                                                    {
                                                                        estimatedCodes[
                                                                            specCalc
                                                                                .client_id
                                                                        ]
                                                                    }
                                                                </span>
                                                            )}
                                                            {!specCalc.id &&
                                                                specCalc.sequence_code && (
                                                                    <RegenerateSequenceCodeButton
                                                                        size="sm"
                                                                        label="Regenerar"
                                                                        hasConflict={Boolean(
                                                                            conflictedCodesByClientId[
                                                                                specCalc
                                                                                    .client_id
                                                                            ],
                                                                        )}
                                                                        disabled={
                                                                            isRegeneratingCode ||
                                                                            processing
                                                                        }
                                                                        onClick={() =>
                                                                            setRegenerateTarget(
                                                                                {
                                                                                    clientId:
                                                                                        specCalc.client_id,
                                                                                    specimenTypeId:
                                                                                        Number(
                                                                                            specCalc.specimen_type,
                                                                                        ),
                                                                                    currentCode:
                                                                                        String(
                                                                                            specCalc.sequence_code,
                                                                                        ),
                                                                                    source: 'list',
                                                                                },
                                                                            )
                                                                        }
                                                                    />
                                                                )}
                                                        </div>
                                                        <span className="text-xs text-muted-foreground">
                                                            Paciente:{' '}
                                                            <strong className="text-foreground">
                                                                {
                                                                    specCalc.customer_name
                                                                }
                                                            </strong>
                                                        </span>
                                                    </div>
                                                    <Badge
                                                        variant="outline"
                                                        className="font-mono text-xs font-semibold text-primary"
                                                    >
                                                        Subtotal Muestra: L.{' '}
                                                        {specCalc.specimenSubtotal.toFixed(
                                                            2,
                                                        )}
                                                    </Badge>
                                                </div>

                                                <div className="flex flex-col gap-3">
                                                    {specCalc.calculatedExams.map(
                                                        (
                                                            examCalc: any,
                                                            examIdx: number,
                                                        ) => {
                                                            const examObj =
                                                                examCalc.examObj;
                                                            const examName =
                                                                examObj
                                                                    ? examObj.name
                                                                    : `Análisis #${examIdx + 1}`;
                                                            const examPrices =
                                                                examCalc.prices ||
                                                                [];

                                                            return (
                                                                <Card
                                                                    key={
                                                                        examCalc.examination_id
                                                                    }
                                                                    className="overflow-hidden border border-border/80 pt-6 pb-2 shadow-sm"
                                                                >
                                                                    <CardHeader className="flex flex-row items-center justify-between px-4 py-3">
                                                                        <div className="flex flex-col gap-0.5">
                                                                            <div className="text-xs text-muted-foreground">
                                                                                Tipo
                                                                                de
                                                                                muestra:{' '}
                                                                                <strong className="text-foreground">
                                                                                    {
                                                                                        specCalc.specimen_type_name
                                                                                    }
                                                                                </strong>
                                                                            </div>
                                                                            <div className="text-sm font-bold text-foreground">
                                                                                {
                                                                                    examName
                                                                                }
                                                                            </div>
                                                                        </div>
                                                                        <div className="flex items-center gap-2">
                                                                            <Badge
                                                                                variant="outline"
                                                                                className="border-emerald-500/30 bg-emerald-500/10 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                                                                            >
                                                                                Descuento:
                                                                                L.{' '}
                                                                                {examCalc.totalDiscount.toFixed(
                                                                                    2,
                                                                                )}
                                                                            </Badge>
                                                                            <Badge
                                                                                variant="outline"
                                                                                className="font-mono text-xs font-semibold text-primary"
                                                                            >
                                                                                Subtotal:
                                                                                L.{' '}
                                                                                {examCalc.subtotal.toFixed(
                                                                                    2,
                                                                                )}
                                                                            </Badge>
                                                                        </div>
                                                                    </CardHeader>
                                                                    <CardContent className="space-y-4 p-4">
                                                                        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
                                                                            {/* Price selector */}
                                                                            <div className="grid gap-2">
                                                                                <div className="flex items-center justify-between">
                                                                                    <Label className="text-xs font-semibold">
                                                                                        Importe
                                                                                        /
                                                                                        Precio
                                                                                        Base
                                                                                        (L.)
                                                                                        *
                                                                                    </Label>
                                                                                    {examObj && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => {
                                                                                                setSelectedExaminationForPrices(
                                                                                                    examObj,
                                                                                                );
                                                                                                setIsEditPricesSheetOpen(
                                                                                                    true,
                                                                                                );
                                                                                            }}
                                                                                            className="flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                                                                                        >
                                                                                            <Edit2 className="h-3 w-3" />{' '}
                                                                                            Precios
                                                                                        </button>
                                                                                    )}
                                                                                </div>
                                                                                <Select
                                                                                    value={
                                                                                        examCalc.selected_price
                                                                                    }
                                                                                    onValueChange={(
                                                                                        val,
                                                                                    ) =>
                                                                                        handleSpecimenExamConfigChange(
                                                                                            specCalc.client_id,
                                                                                            examCalc.examination_id,
                                                                                            'selected_price',
                                                                                            val,
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    <SelectTrigger className="h-9 w-full">
                                                                                        <SelectValue placeholder="Seleccione un precio" />
                                                                                    </SelectTrigger>
                                                                                    <SelectContent className="z-[110]">
                                                                                        {examPrices.length >
                                                                                        0 ? (
                                                                                            <>
                                                                                                {examPrices.map(
                                                                                                    (
                                                                                                        p: any,
                                                                                                    ) => (
                                                                                                        <SelectItem
                                                                                                            key={
                                                                                                                p.id
                                                                                                            }
                                                                                                            value={p.amount.toString()}
                                                                                                        >
                                                                                                            L.{' '}
                                                                                                            {parseFloat(
                                                                                                                p.amount,
                                                                                                            ).toFixed(
                                                                                                                2,
                                                                                                            )}
                                                                                                        </SelectItem>
                                                                                                    ),
                                                                                                )}
                                                                                                <SelectItem value="custom">
                                                                                                    Precio
                                                                                                    Personalizado
                                                                                                </SelectItem>
                                                                                            </>
                                                                                        ) : (
                                                                                            <>
                                                                                                <SelectItem
                                                                                                    value="0"
                                                                                                    disabled
                                                                                                >
                                                                                                    No
                                                                                                    hay
                                                                                                    precios
                                                                                                    configurados
                                                                                                </SelectItem>
                                                                                                <SelectItem value="custom">
                                                                                                    Precio
                                                                                                    Personalizado
                                                                                                </SelectItem>
                                                                                            </>
                                                                                        )}
                                                                                    </SelectContent>
                                                                                </Select>

                                                                                {examCalc.selected_price ===
                                                                                    'custom' && (
                                                                                    <div className="relative mt-1">
                                                                                        <span className="absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs text-muted-foreground select-none">
                                                                                            L.
                                                                                        </span>
                                                                                        <Input
                                                                                            type="number"
                                                                                            step="0.01"
                                                                                            min="0"
                                                                                            value={
                                                                                                examCalc.custom_specimen_price
                                                                                            }
                                                                                            onChange={(
                                                                                                e,
                                                                                            ) =>
                                                                                                handleSpecimenExamConfigChange(
                                                                                                    specCalc.client_id,
                                                                                                    examCalc.examination_id,
                                                                                                    'custom_specimen_price',
                                                                                                    e
                                                                                                        .target
                                                                                                        .value,
                                                                                                )
                                                                                            }
                                                                                            placeholder="0.00"
                                                                                            className="h-8 pl-7 font-mono text-xs"
                                                                                            required
                                                                                        />
                                                                                    </div>
                                                                                )}
                                                                            </div>

                                                                            {/* Quantity */}
                                                                            <div className="flex flex-col items-start gap-2">
                                                                                <Label className="text-xs font-semibold">
                                                                                    Cantidad
                                                                                    *
                                                                                </Label>
                                                                                <NumberPicker
                                                                                    value={
                                                                                        examCalc.quantity
                                                                                    }
                                                                                    onChange={(
                                                                                        val,
                                                                                    ) =>
                                                                                        handleSpecimenExamConfigChange(
                                                                                            specCalc.client_id,
                                                                                            examCalc.examination_id,
                                                                                            'quantity',
                                                                                            val,
                                                                                        )
                                                                                    }
                                                                                    min={
                                                                                        1
                                                                                    }
                                                                                />
                                                                            </div>
                                                                        </div>

                                                                        {/* Collapsible Discounts Section */}
                                                                        <Collapsible
                                                                            defaultOpen={
                                                                                examCalc.totalDiscount >
                                                                                    0 ||
                                                                                examCalc.additional_discount_enabled ||
                                                                                !!examCalc.age_discount_type
                                                                            }
                                                                            className="rounded-lg border bg-muted/20 p-3"
                                                                        >
                                                                            <CollapsibleTrigger
                                                                                asChild
                                                                            >
                                                                                <button
                                                                                    type="button"
                                                                                    className="group flex w-full cursor-pointer items-center justify-between text-xs font-semibold text-foreground transition-colors hover:text-primary"
                                                                                >
                                                                                    <div className="flex items-center gap-2">
                                                                                        <Tag className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-primary" />
                                                                                        <span>
                                                                                            Opciones
                                                                                            de
                                                                                            Descuento
                                                                                        </span>
                                                                                        {examCalc.totalDiscount >
                                                                                            0 && (
                                                                                            <Badge
                                                                                                variant="secondary"
                                                                                                className="h-5 px-1.5 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
                                                                                            >
                                                                                                -L.{' '}
                                                                                                {examCalc.totalDiscount.toFixed(
                                                                                                    2,
                                                                                                )}
                                                                                            </Badge>
                                                                                        )}
                                                                                    </div>
                                                                                    <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                                                                                </button>
                                                                            </CollapsibleTrigger>

                                                                            <CollapsibleContent className="space-y-3 pt-3">
                                                                                {/* Additional Discount Switch */}
                                                                                <div className="flex flex-col gap-3 rounded-lg border bg-card p-3">
                                                                                    <div className="flex items-center justify-between">
                                                                                        <div className="flex flex-col gap-0.5">
                                                                                            <Label className="cursor-pointer text-xs font-semibold">
                                                                                                Descuento
                                                                                                Adicional
                                                                                            </Label>
                                                                                            <span className="text-[10px] text-muted-foreground">
                                                                                                Permite
                                                                                                aplicar
                                                                                                un
                                                                                                descuento
                                                                                                adicional
                                                                                                personalizado
                                                                                                a
                                                                                                este
                                                                                                análisis.
                                                                                            </span>
                                                                                        </div>
                                                                                        <Switch
                                                                                            checked={
                                                                                                examCalc.additional_discount_enabled
                                                                                            }
                                                                                            onCheckedChange={(
                                                                                                checked,
                                                                                            ) =>
                                                                                                handleSpecimenExamConfigChange(
                                                                                                    specCalc.client_id,
                                                                                                    examCalc.examination_id,
                                                                                                    'additional_discount_enabled',
                                                                                                    checked,
                                                                                                )
                                                                                            }
                                                                                        />
                                                                                    </div>
                                                                                    {examCalc.additional_discount_enabled && (
                                                                                        <div className="border-t border-border/50 pt-2">
                                                                                            <Input
                                                                                                type="number"
                                                                                                step="0.01"
                                                                                                min="0"
                                                                                                placeholder="0.00"
                                                                                                value={
                                                                                                    examCalc.additional_discount
                                                                                                }
                                                                                                onChange={(
                                                                                                    e,
                                                                                                ) =>
                                                                                                    handleSpecimenExamConfigChange(
                                                                                                        specCalc.client_id,
                                                                                                        examCalc.examination_id,
                                                                                                        'additional_discount',
                                                                                                        e
                                                                                                            .target
                                                                                                            .value,
                                                                                                    )
                                                                                                }
                                                                                                className="h-8 font-mono text-xs"
                                                                                            />
                                                                                        </div>
                                                                                    )}
                                                                                </div>

                                                                                {/* Age Discounts Switches */}
                                                                                <div className="grid grid-cols-1 gap-3 border-t pt-3 md:grid-cols-2">
                                                                                    <div className="flex items-center justify-between rounded-lg border bg-card p-2.5">
                                                                                        <div className="flex flex-col gap-0.5">
                                                                                            <Label className="text-xs font-semibold">
                                                                                                Tercera
                                                                                                Edad
                                                                                                (
                                                                                                {
                                                                                                    thirdAgePercent
                                                                                                }
                                                                                                %)
                                                                                            </Label>
                                                                                            <span className="text-[10px] text-muted-foreground">
                                                                                                Aplica{' '}
                                                                                                {
                                                                                                    thirdAgePercent
                                                                                                }

                                                                                                %
                                                                                                sobre
                                                                                                el
                                                                                                precio
                                                                                                base.
                                                                                            </span>
                                                                                        </div>
                                                                                        <Switch
                                                                                            checked={
                                                                                                examCalc.age_discount_type ===
                                                                                                'third'
                                                                                            }
                                                                                            onCheckedChange={(
                                                                                                checked,
                                                                                            ) =>
                                                                                                handleSpecimenExamConfigChange(
                                                                                                    specCalc.client_id,
                                                                                                    examCalc.examination_id,
                                                                                                    'age_discount_type',
                                                                                                    checked
                                                                                                        ? 'third'
                                                                                                        : null,
                                                                                                )
                                                                                            }
                                                                                        />
                                                                                    </div>

                                                                                    <div className="flex items-center justify-between rounded-lg border bg-card p-2.5">
                                                                                        <div className="flex flex-col gap-0.5">
                                                                                            <Label className="text-xs font-semibold">
                                                                                                Cuarta
                                                                                                Edad
                                                                                                (
                                                                                                {
                                                                                                    fourthAgePercent
                                                                                                }
                                                                                                %)
                                                                                            </Label>
                                                                                            <span className="text-[10px] text-muted-foreground">
                                                                                                Aplica{' '}
                                                                                                {
                                                                                                    fourthAgePercent
                                                                                                }

                                                                                                %
                                                                                                sobre
                                                                                                el
                                                                                                precio
                                                                                                base.
                                                                                            </span>
                                                                                        </div>
                                                                                        <Switch
                                                                                            checked={
                                                                                                examCalc.age_discount_type ===
                                                                                                'fourth'
                                                                                            }
                                                                                            onCheckedChange={(
                                                                                                checked,
                                                                                            ) =>
                                                                                                handleSpecimenExamConfigChange(
                                                                                                    specCalc.client_id,
                                                                                                    examCalc.examination_id,
                                                                                                    'age_discount_type',
                                                                                                    checked
                                                                                                        ? 'fourth'
                                                                                                        : null,
                                                                                                )
                                                                                            }
                                                                                        />
                                                                                    </div>
                                                                                </div>
                                                                            </CollapsibleContent>
                                                                        </Collapsible>
                                                                    </CardContent>
                                                                </Card>
                                                            );
                                                        },
                                                    )}
                                                </div>

                                                {/* Supply summary for specimen */}
                                                {specCalc.insumos &&
                                                    specCalc.insumos.length >
                                                        0 && (
                                                        <div className="space-y-2 border-t pt-3">
                                                            <Label className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
                                                                Insumos /
                                                                Reactivos
                                                            </Label>
                                                            <div className="divide-y divide-border/60 overflow-hidden rounded-lg border bg-card/50">
                                                                {specCalc.insumos.map(
                                                                    (
                                                                        ins: any,
                                                                    ) => (
                                                                        <div
                                                                            key={
                                                                                ins.id
                                                                            }
                                                                            className="flex items-center justify-between p-2.5 text-xs transition-colors hover:bg-muted/10"
                                                                        >
                                                                            <div className="flex max-w-[70%] flex-col gap-0.5">
                                                                                <span className="truncate font-medium text-foreground">
                                                                                    {
                                                                                        ins.name
                                                                                    }
                                                                                </span>
                                                                                <span className="font-mono text-[10px] text-muted-foreground">
                                                                                    {
                                                                                        ins.code
                                                                                    }
                                                                                </span>
                                                                            </div>
                                                                            <div className="flex shrink-0 flex-col gap-0.5 text-right">
                                                                                <span className="font-semibold text-foreground">
                                                                                    {
                                                                                        ins.quantity
                                                                                    }{' '}
                                                                                    x
                                                                                    L.{' '}
                                                                                    {parseFloat(
                                                                                        ins.price,
                                                                                    ).toFixed(
                                                                                        2,
                                                                                    )}
                                                                                </span>
                                                                                <span className="font-mono text-[10px] text-muted-foreground">
                                                                                    Total:
                                                                                    L.{' '}
                                                                                    {(
                                                                                        ins.quantity *
                                                                                        parseFloat(
                                                                                            ins.price,
                                                                                        )
                                                                                    ).toFixed(
                                                                                        2,
                                                                                    )}
                                                                                </span>
                                                                            </div>
                                                                        </div>
                                                                    ),
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                            </div>
                                        );
                                    },
                                )}
                            </div>

                            {/* Cobrar otro importe personalizado */}
                            <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-4">
                                <div className="flex items-center justify-between">
                                    <div className="flex flex-col gap-0.5">
                                        <Label
                                            htmlFor="custom-amount-toggle"
                                            className="cursor-pointer text-xs font-semibold"
                                        >
                                            Cobrar otro importe personalizado
                                            (Grupo)
                                        </Label>
                                        <span className="text-[10px] text-muted-foreground">
                                            Permite agregar un importe manual
                                            para servicios adicionales del
                                            grupo.
                                        </span>
                                    </div>
                                    <Switch
                                        id="custom-amount-toggle"
                                        checked={customAmountEnabled}
                                        onCheckedChange={(checked) => {
                                            setCustomAmountEnabled(checked);
                                            setCustomAmount(
                                                checked ? '0' : '0',
                                            );
                                            setCustomAmountReason('');
                                        }}
                                    />
                                </div>

                                {customAmountEnabled && (
                                    <div className="flex flex-col gap-3 border-t border-border/50 pt-2 transition-all duration-300">
                                        <div className="grid gap-1.5">
                                            <Label
                                                htmlFor="custom_amount"
                                                className="text-xs"
                                            >
                                                Importe Adicional Personalizado
                                                (L.){' '}
                                                <span className="text-destructive">
                                                    *
                                                </span>
                                            </Label>
                                            <Input
                                                id="custom_amount"
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={customAmount}
                                                onChange={(e) =>
                                                    setCustomAmount(
                                                        e.target.value,
                                                    )
                                                }
                                                placeholder="0.00"
                                                required
                                            />
                                        </div>
                                        <div className="grid gap-1.5">
                                            <Label
                                                htmlFor="custom_amount_reason"
                                                className="text-xs"
                                            >
                                                Concepto / Razón del Importe
                                                Adicional{' '}
                                                <span className="text-destructive">
                                                    *
                                                </span>
                                            </Label>
                                            <Input
                                                id="custom_amount_reason"
                                                type="text"
                                                value={customAmountReason}
                                                onChange={(e) =>
                                                    setCustomAmountReason(
                                                        e.target.value,
                                                    )
                                                }
                                                placeholder="Ej. Materiales especiales, urgencia, etc."
                                                required
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Detailed payment configuration */}
                            <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-4">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <span className="text-xs font-semibold">
                                            Método de pago:
                                        </span>
                                        <span className="ml-2 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary capitalize">
                                            {getPaymentTypeLabel(paymentType)}
                                        </span>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() =>
                                            setIsPaymentSheetOpen(true)
                                        }
                                        className="h-8 font-semibold"
                                    >
                                        {paymentType
                                            ? 'Cambiar método de Pago'
                                            : 'Seleccionar método de pago'}
                                    </Button>
                                </div>

                                {paymentType ? (
                                    <div className="mt-2 flex flex-col gap-1.5 border-t pt-3 text-xs text-muted-foreground">
                                        <div className="flex items-center justify-between">
                                            <span>Método de Pago:</span>
                                            <span className="flex items-center gap-1 font-bold text-foreground capitalize">
                                                {paymentType === 'cash' && (
                                                    <Wallet className="h-3.5 w-3.5 text-primary" />
                                                )}
                                                {paymentType ===
                                                    'credit card' && (
                                                    <CreditCard className="h-3.5 w-3.5 text-primary" />
                                                )}
                                                {paymentType ===
                                                    'bank transfer' && (
                                                    <Landmark className="h-3.5 w-3.5 text-primary" />
                                                )}
                                                {paymentType === 'check' && (
                                                    <Receipt className="h-3.5 w-3.5 text-primary" />
                                                )}
                                                {getPaymentTypeLabel(
                                                    paymentType,
                                                )}
                                            </span>
                                        </div>
                                        {paymentMethodDate && (
                                            <div className="flex justify-between">
                                                <span>Fecha:</span>
                                                <span className="font-mono text-foreground">
                                                    {paymentMethodDate}
                                                </span>
                                            </div>
                                        )}
                                        {paymentType === 'cash' &&
                                            cashValue && (
                                                <div className="flex justify-between">
                                                    <span>Monto Efectivo:</span>
                                                    <span className="font-mono font-semibold text-foreground">
                                                        L.{' '}
                                                        {parseFloat(
                                                            cashValue,
                                                        ).toFixed(2)}
                                                    </span>
                                                </div>
                                            )}
                                        {paymentType === 'check' && (
                                            <>
                                                {checkNumber && (
                                                    <div className="flex justify-between">
                                                        <span>
                                                            Número de Cheque:
                                                        </span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            {checkNumber}
                                                        </span>
                                                    </div>
                                                )}
                                                {checkValue && (
                                                    <div className="flex justify-between">
                                                        <span>
                                                            Monto Cheque:
                                                        </span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            L.{' '}
                                                            {parseFloat(
                                                                checkValue,
                                                            ).toFixed(2)}
                                                        </span>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                        {paymentType === 'credit card' && (
                                            <>
                                                {cardLast4 && (
                                                    <div className="flex justify-between">
                                                        <span>
                                                            Tarjeta (Últimos 4):
                                                        </span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            **** {cardLast4}
                                                        </span>
                                                    </div>
                                                )}
                                                {cardExpiration && (
                                                    <div className="flex justify-between">
                                                        <span>Expira:</span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            {cardExpiration}
                                                        </span>
                                                    </div>
                                                )}
                                                {cardAuthorizationCode && (
                                                    <div className="flex justify-between">
                                                        <span>
                                                            Código Autorización:
                                                        </span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            {
                                                                cardAuthorizationCode
                                                            }
                                                        </span>
                                                    </div>
                                                )}
                                                {cardValueCharged && (
                                                    <div className="flex justify-between">
                                                        <span>
                                                            Monto Cobrado:
                                                        </span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            L.{' '}
                                                            {parseFloat(
                                                                cardValueCharged,
                                                            ).toFixed(2)}
                                                        </span>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                        {paymentType === 'bank transfer' && (
                                            <>
                                                {transferBankId && (
                                                    <div className="flex justify-between">
                                                        <span>Banco:</span>
                                                        <span className="font-semibold text-foreground">
                                                            {banks.find(
                                                                (b) =>
                                                                    b.id.toString() ===
                                                                    transferBankId.toString(),
                                                            )?.name ||
                                                                'Banco Seleccionado'}
                                                        </span>
                                                    </div>
                                                )}
                                                {transferAuthorizationCode && (
                                                    <div className="flex justify-between">
                                                        <span>
                                                            Código
                                                            Transferencia:
                                                        </span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            {
                                                                transferAuthorizationCode
                                                            }
                                                        </span>
                                                    </div>
                                                )}
                                                {transferValue && (
                                                    <div className="flex justify-between">
                                                        <span>
                                                            Monto Transferido:
                                                        </span>
                                                        <span className="font-mono font-semibold text-foreground">
                                                            L.{' '}
                                                            {parseFloat(
                                                                transferValue,
                                                            ).toFixed(2)}
                                                        </span>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                        {paymentType === 'credit' && (
                                            <>
                                                <div className="flex justify-between">
                                                    <span>Pago Inicial:</span>
                                                    <span className="font-semibold text-foreground">
                                                        {hasInitialPayment
                                                            ? 'Sí'
                                                            : 'No'}
                                                    </span>
                                                </div>
                                                {hasInitialPayment && (
                                                    <>
                                                        <div className="flex justify-between">
                                                            <span>
                                                                Monto Inicial:
                                                            </span>
                                                            <span className="font-mono font-semibold text-foreground">
                                                                L.{' '}
                                                                {parseFloat(
                                                                    initialPaymentAmount ||
                                                                        '0',
                                                                ).toFixed(2)}
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between">
                                                            <span>
                                                                Tipo de Pago
                                                                Inicial:
                                                            </span>
                                                            <span className="font-semibold text-foreground capitalize">
                                                                {getPaymentTypeLabel(
                                                                    initialPaymentType,
                                                                )}
                                                            </span>
                                                        </div>
                                                    </>
                                                )}
                                            </>
                                        )}
                                    </div>
                                ) : (
                                    <div className="mt-2 border-t pt-2.5 text-[11px] text-muted-foreground italic">
                                        Por favor, configure los detalles del
                                        pago.
                                    </div>
                                )}
                            </div>

                            {/* Proof of Payment File Upload */}
                            {((paymentType !== 'cash' &&
                                paymentType !== 'credit' &&
                                paymentType !== '') ||
                                (paymentType === 'credit' &&
                                    hasInitialPayment &&
                                    initialPaymentType !== 'cash')) && (
                                <div className="grid gap-2">
                                    <Label htmlFor="proof_of_payment">
                                        Comprobante de Pago (PDF o Imagen){' '}
                                        {isProofRequired && (
                                            <span className="text-destructive">
                                                *
                                            </span>
                                        )}
                                    </Label>

                                    {proofOfPayment ? (
                                        <div className="flex items-center justify-between rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 dark:bg-emerald-500/10">
                                            <div className="flex items-center gap-3">
                                                <div className="rounded-md bg-emerald-500/10 p-2 text-emerald-500">
                                                    <FileText className="h-5 w-5" />
                                                </div>
                                                <div className="flex flex-col text-xs">
                                                    <span className="max-w-[150px] truncate font-semibold text-foreground sm:max-w-xs">
                                                        {proofOfPayment.name}
                                                    </span>
                                                    <span className="text-[10px] text-muted-foreground">
                                                        {(
                                                            proofOfPayment.size /
                                                            1024 /
                                                            1024
                                                        ).toFixed(2)}{' '}
                                                        MB
                                                    </span>
                                                </div>
                                            </div>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                onClick={() =>
                                                    setProofOfPayment(null)
                                                }
                                                className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                            >
                                                <X className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    ) : (
                                        <div className="group relative">
                                            <input
                                                type="file"
                                                id="proof_of_payment"
                                                className="hidden"
                                                accept=".pdf,image/*"
                                                onChange={(e) => {
                                                    const file =
                                                        e.target.files?.[0] ||
                                                        null;

                                                    if (
                                                        file &&
                                                        file.size >
                                                            50 * 1024 * 1024
                                                    ) {
                                                        toast.error(
                                                            'El archivo de Comprobante no debe exceder los 50MB.',
                                                        );
                                                        e.target.value = '';

                                                        return;
                                                    }

                                                    setProofOfPayment(file);
                                                }}
                                            />
                                            <label
                                                htmlFor="proof_of_payment"
                                                className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-muted-foreground/20 bg-card p-5 transition-all duration-200 hover:border-primary/50 hover:bg-accent/10"
                                            >
                                                <div className="mb-2 rounded-full bg-secondary p-2.5 text-secondary-foreground transition-transform duration-200 group-hover:scale-110">
                                                    <Upload className="h-4 w-4" />
                                                </div>
                                                <span className="text-xs font-semibold text-foreground">
                                                    Subir Comprobante
                                                </span>
                                                <span className="mt-1 text-[10px] text-muted-foreground">
                                                    PDF o imágenes hasta 50MB
                                                </span>
                                            </label>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Right column: Total Resume Card */}
                        <div className="space-y-4 lg:col-span-4">
                            <div className="flex flex-col gap-4 rounded-xl border bg-muted/30 p-5 shadow-sm dark:bg-muted/10">
                                <h4 className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
                                    Resumen de Totales (Grupo)
                                </h4>
                                <div className="mt-2 flex flex-col gap-3">
                                    <div className="flex justify-between text-xs">
                                        <span className="text-muted-foreground">
                                            Precio Regular Muestras:
                                        </span>
                                        <span className="font-semibold text-foreground">
                                            L. {specimensBaseTotal.toFixed(2)}
                                        </span>
                                    </div>

                                    {customAmountEnabled && (
                                        <div className="flex flex-col gap-0.5 text-xs">
                                            <div className="flex justify-between">
                                                <span className="text-muted-foreground">
                                                    Importe Personalizado:
                                                </span>
                                                <span className="font-semibold text-foreground text-primary">
                                                    L.{' '}
                                                    {customAmountVal.toFixed(2)}
                                                </span>
                                            </div>
                                            {customAmountReason && (
                                                <span className="truncate text-[10px] text-muted-foreground italic">
                                                    Razón: {customAmountReason}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {globalDiscountTotal > 0 ? (
                                        <div className="flex flex-col gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                                            <span className="text-[10px] font-bold tracking-wider text-emerald-600 uppercase dark:text-emerald-400">
                                                Descuentos Aplicados
                                            </span>
                                            {specimensAutoDiscount > 0 && (
                                                <div className="flex justify-between text-xs">
                                                    <span>
                                                        Descuentos Muestras /
                                                        Edad:
                                                    </span>
                                                    <span className="font-semibold">
                                                        - L.{' '}
                                                        {specimensAutoDiscount.toFixed(
                                                            2,
                                                        )}
                                                    </span>
                                                </div>
                                            )}
                                            {specimensAdditionalDiscount >
                                                0 && (
                                                <div className="flex justify-between text-xs">
                                                    <span>
                                                        Descuentos Adicionales:
                                                    </span>
                                                    <span className="font-semibold">
                                                        - L.{' '}
                                                        {specimensAdditionalDiscount.toFixed(
                                                            2,
                                                        )}
                                                    </span>
                                                </div>
                                            )}
                                            <Separator className="my-1 bg-emerald-500/20" />
                                            <div className="flex justify-between text-xs font-bold">
                                                <span>Descuento Total:</span>
                                                <span>
                                                    - L.{' '}
                                                    {globalDiscountTotal.toFixed(
                                                        2,
                                                    )}
                                                </span>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex justify-between text-xs">
                                            <span className="text-muted-foreground">
                                                Descuento:
                                            </span>
                                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                                - L. 0.00
                                            </span>
                                        </div>
                                    )}
                                    <Separator />
                                    <div className="flex justify-between text-xs">
                                        <span className="text-muted-foreground">
                                            Sub-Total:
                                        </span>
                                        <span className="font-semibold text-foreground">
                                            L. {finalSubtotalVal.toFixed(2)}
                                        </span>
                                    </div>
                                    <div className="flex justify-between text-xs">
                                        <span className="flex flex-col text-muted-foreground">
                                            <span>Importe Exonerado:</span>
                                            <span className="text-[10px] text-muted-foreground/80">
                                                (Servicios médicos)
                                            </span>
                                        </span>
                                        <span className="font-semibold text-foreground">
                                            L. {finalSubtotalVal.toFixed(2)}
                                        </span>
                                    </div>
                                    <div className="flex justify-between text-xs">
                                        <span className="text-muted-foreground">
                                            Importe Exento:
                                        </span>
                                        <span className="font-semibold text-foreground">
                                            L. 0.00
                                        </span>
                                    </div>
                                    <div className="flex justify-between text-xs">
                                        <span className="text-muted-foreground">
                                            ISV 15% / 18%:
                                        </span>
                                        <span className="font-semibold text-foreground">
                                            L. 0.00
                                        </span>
                                    </div>
                                    <Separator className="h-0.5" />
                                    <div className="mt-2 flex items-center justify-between">
                                        <span className="text-sm font-bold text-foreground">
                                            Total a Pagar:
                                        </span>
                                        <span className="font-mono text-lg font-extrabold text-primary">
                                            L. {finalSubtotalVal.toFixed(2)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Wizard navigation buttons */}
                    <div className="mt-4 flex items-center justify-between gap-3 border-t pt-4">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setCurrentStep(1)}
                            className="w-full sm:w-auto"
                        >
                            Atrás
                        </Button>
                        <Button
                            type="submit"
                            className="w-full sm:w-auto"
                            disabled={processing || isGroupLocked}
                        >
                            {processing && <Spinner className="mr-2" />}
                            Facturar y Crear Muestras
                        </Button>
                    </div>
                </form>
            )}

            {/* Nested Specimen Form Dialog */}
            <Sheet open={isNestedFormOpen} onOpenChange={setIsNestedFormOpen}>
                <SheetContent
                    side="right"
                    className="z-[90] w-full max-w-[550px] overflow-y-auto sm:max-w-[750px]"
                >
                    <HeadingSheet
                        title={
                            nestedSpecimenToEditId
                                ? 'Editar Muestra del Grupo'
                                : 'Agregar Muestra al Grupo'
                        }
                        description="Ingrese los datos requeridos para registrar este espécimen en el grupo."
                    />

                    <div className="space-y-5 px-5 py-4">
                        {nestedSpecimenToEditId &&
                            nestedReservedCode &&
                            !specimens.find(
                                (s) => s.client_id === nestedSpecimenToEditId,
                            )?.id && (
                                <div
                                    className={cn(
                                        'flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3',
                                        conflictedCodesByClientId[
                                            nestedSpecimenToEditId
                                        ]
                                            ? 'border-destructive/50 bg-destructive/10 text-destructive'
                                            : 'border-emerald-500/20 bg-emerald-500/5 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300',
                                    )}
                                >
                                    <span className="flex items-center gap-2 text-xs font-semibold">
                                        <Tag className="h-4 w-4 shrink-0" />
                                        Código Reservado:
                                    </span>
                                    <div className="flex items-center gap-2">
                                        <span className="rounded border border-current/20 bg-background/60 px-2 py-0.5 font-mono text-xs font-bold">
                                            {nestedReservedCode}
                                        </span>
                                        <RegenerateSequenceCodeButton
                                            size="sm"
                                            label="Regenerar"
                                            hasConflict={Boolean(
                                                conflictedCodesByClientId[
                                                    nestedSpecimenToEditId
                                                ],
                                            )}
                                            disabled={
                                                isRegeneratingCode ||
                                                !nestedSpecimenType
                                            }
                                            onClick={() =>
                                                setRegenerateTarget({
                                                    clientId:
                                                        nestedSpecimenToEditId,
                                                    specimenTypeId: parseInt(
                                                        nestedSpecimenType,
                                                        10,
                                                    ),
                                                    currentCode:
                                                        nestedReservedCode,
                                                    source: 'nested',
                                                })
                                            }
                                        />
                                    </div>
                                </div>
                            )}

                        <div className="grid gap-2">
                            <div className="flex items-center gap-2">
                                <Label
                                    htmlFor="nested_customer"
                                    className="shrink-0"
                                >
                                    Paciente / Cliente
                                </Label>
                                <div className="min-w-0 flex-1">
                                    <AsyncCustomerCombobox
                                        placeholder="Seleccionar paciente"
                                        value={nestedCustomer}
                                        initialCustomer={
                                            selectedNestedCustomerData
                                        }
                                        onChange={(v, customer) => {
                                            setNestedCustomer(v);
                                            setSelectedNestedCustomerData(
                                                customer ?? null,
                                            );
                                            setNestedErrors((prev) => ({
                                                ...prev,
                                                customer: '',
                                            }));
                                        }}
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCustomerToEdit(null);
                                        setCustomerSheetSource('nested');
                                        setIsCustomerSheetOpen(true);
                                    }}
                                    className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                                >
                                    <Plus className="h-3 w-3" /> Nuevo
                                </button>
                            </div>
                            {nestedErrors.customer && (
                                <p className="text-xs text-destructive">
                                    {nestedErrors.customer}
                                </p>
                            )}
                        </div>

                        <div className="grid gap-2">
                            <div className="flex items-center justify-between">
                                <Label htmlFor="nested_referrer">
                                    Médico Remitente
                                </Label>
                                <div className="flex items-center gap-3">
                                    {nestedReferrer && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const selected =
                                                    localReferrers.find(
                                                        (r) =>
                                                            r.id.toString() ===
                                                            nestedReferrer,
                                                    );

                                                if (selected) {
                                                    setEditingReferrer(
                                                        selected,
                                                    );
                                                    setIsReferrerSheetOpen(
                                                        true,
                                                    );
                                                }
                                            }}
                                            className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                        >
                                            <Edit2 className="h-3.5 w-3.5" />{' '}
                                            Editar
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditingReferrer(null);
                                            setIsReferrerSheetOpen(true);
                                        }}
                                        className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                    >
                                        <Plus className="h-3.5 w-3.5" /> Nuevo
                                    </button>
                                </div>
                            </div>
                            <FormCombobox
                                placeholder="Seleccionar médico"
                                value={nestedReferrer}
                                onChange={(v) => {
                                    setNestedReferrer(v);
                                    setNestedErrors((prev) => ({
                                        ...prev,
                                        referrer: '',
                                    }));
                                }}
                                options={localReferrers.map((r) => ({
                                    label:
                                        r.notes && r.notes.trim()
                                            ? `(ID: ${r.id}) ${r.name} - ${r.notes.trim()}`
                                            : `(ID: ${r.id}) ${r.name} - (Sin Notas/Hospital/Clinica)`,
                                    value: r.id.toString(),
                                }))}
                            />
                            {nestedErrors.referrer && (
                                <p className="text-xs text-destructive">
                                    {nestedErrors.referrer}
                                </p>
                            )}
                        </div>

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div className="grid gap-2">
                                <div className="flex items-center justify-between">
                                    <Label htmlFor="nested_specimen_type">
                                        Tipo de Muestra
                                    </Label>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setIsSpecimenTypeSheetOpen(true)
                                        }
                                        className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                    >
                                        <Plus className="h-3.5 w-3.5" /> Nuevo
                                    </button>
                                </div>
                                <Popover modal={true}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            role="combobox"
                                            className="h-10 w-full justify-between gap-2 border bg-card transition-colors hover:bg-accent/50"
                                        >
                                            <div className="flex items-center gap-2 truncate">
                                                <Microscope className="h-4 w-4 text-muted-foreground" />
                                                <span className="truncate">
                                                    {specimenTypes.find(
                                                        (t) =>
                                                            t.id.toString() ===
                                                            nestedSpecimenType,
                                                    )?.name ||
                                                        'Seleccionar tipo'}
                                                </span>
                                            </div>
                                            <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent
                                        className="z-[9999] w-[--radix-popover-trigger-width] p-0"
                                        align="start"
                                    >
                                        <Command>
                                            <CommandInput placeholder="Buscar tipo de muestra..." />
                                            <CommandList>
                                                <CommandEmpty>
                                                    No se encontraron
                                                    resultados.
                                                </CommandEmpty>
                                                <CommandGroup>
                                                    {specimenTypes.map((t) => (
                                                        <CommandItem
                                                            key={t.id}
                                                            value={t.name}
                                                            onSelect={() => {
                                                                setNestedSpecimenType(
                                                                    t.id.toString(),
                                                                );
                                                                const typeActiveStates =
                                                                    t.active_states ||
                                                                    t.activeStates;

                                                                if (
                                                                    typeActiveStates &&
                                                                    Array.isArray(
                                                                        typeActiveStates,
                                                                    ) &&
                                                                    typeActiveStates.length >
                                                                        0
                                                                ) {
                                                                    const sorted =
                                                                        [
                                                                            ...typeActiveStates,
                                                                        ].sort(
                                                                            (
                                                                                a: any,
                                                                                b: any,
                                                                            ) =>
                                                                                a.step_order -
                                                                                b.step_order,
                                                                        );

                                                                    if (
                                                                        !nestedSpecimenToEditId &&
                                                                        sorted.length >
                                                                            0
                                                                    ) {
                                                                        setNestedStatus(
                                                                            sorted[0]
                                                                                .status,
                                                                        );
                                                                    }
                                                                }

                                                                setNestedReservedCode(
                                                                    '',
                                                                );
                                                                setNestedExamination(
                                                                    '',
                                                                );
                                                                setNestedErrors(
                                                                    (prev) => ({
                                                                        ...prev,
                                                                        specimen_type:
                                                                            '',
                                                                    }),
                                                                );
                                                            }}
                                                        >
                                                            <Check
                                                                className={cn(
                                                                    'mr-2 h-4 w-4',
                                                                    nestedSpecimenType ===
                                                                        t.id.toString()
                                                                        ? 'opacity-100'
                                                                        : 'opacity-0',
                                                                )}
                                                            />
                                                            <span>
                                                                {t.name}
                                                            </span>
                                                        </CommandItem>
                                                    ))}
                                                </CommandGroup>
                                            </CommandList>
                                        </Command>
                                    </PopoverContent>
                                </Popover>
                                {nestedErrors.specimen_type && (
                                    <p className="text-xs text-destructive">
                                        {nestedErrors.specimen_type}
                                    </p>
                                )}
                            </div>

                            <div className="grid gap-2">
                                <div className="flex items-center justify-between">
                                    <Label htmlFor="nested_examination">
                                        Análisis / Examen(es)
                                    </Label>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setIsExaminationSheetOpen(true)
                                        }
                                        disabled={!nestedSpecimenType}
                                        className="flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        <Plus className="h-3.5 w-3.5" /> Nuevo
                                    </button>
                                </div>
                                {(() => {
                                    const filteredExams = examinations.filter(
                                        (e) =>
                                            e.specimen_type?.toString() ===
                                            nestedSpecimenType,
                                    );
                                    const searchedExams = filteredExams.filter(
                                        (exam) => {
                                            if (!nestedExaminationSearchQuery) {
                                                return true;
                                            }

                                            const query =
                                                nestedExaminationSearchQuery
                                                    .toLowerCase()
                                                    .normalize('NFD')
                                                    .replace(
                                                        /[\u0300-\u036f]/g,
                                                        '',
                                                    );
                                            const name = exam.name
                                                .toLowerCase()
                                                .normalize('NFD')
                                                .replace(
                                                    /[\u0300-\u036f]/g,
                                                    '',
                                                );

                                            return name.includes(query);
                                        },
                                    );
                                    const selectedExamIds = nestedExamination
                                        ? nestedExamination.split(',')
                                        : [];

                                    return (
                                        <Popover
                                            modal={true}
                                            onOpenChange={(open) => {
                                                if (!open) {
                                                    setNestedExaminationSearchQuery(
                                                        '',
                                                    );
                                                }
                                            }}
                                        >
                                            <PopoverTrigger asChild>
                                                <Button
                                                    variant="outline"
                                                    disabled={
                                                        !nestedSpecimenType
                                                    }
                                                    className="h-10 w-full justify-between gap-2 border bg-card transition-colors hover:bg-accent/50 disabled:opacity-50"
                                                >
                                                    <div className="flex items-center gap-2 truncate">
                                                        <FileText className="h-4 w-4 text-muted-foreground" />
                                                        <span className="truncate">
                                                            {selectedExamIds.length >
                                                            0
                                                                ? `Análisis (${selectedExamIds.length} seleccionados)`
                                                                : nestedSpecimenType
                                                                  ? 'Seleccionar examen'
                                                                  : 'Primero seleccione tipo de muestra'}
                                                        </span>
                                                    </div>
                                                    <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                                </Button>
                                            </PopoverTrigger>
                                            <PopoverContent
                                                className="z-[9999] w-[--radix-popover-trigger-width] p-2"
                                                align="start"
                                            >
                                                <div className="space-y-1.5">
                                                    <div className="relative px-1 py-1">
                                                        <Search className="absolute top-3 left-3 h-4 w-4 text-muted-foreground/70" />
                                                        <Input
                                                            placeholder="Buscar análisis..."
                                                            value={
                                                                nestedExaminationSearchQuery
                                                            }
                                                            onChange={(e) => {
                                                                setNestedExaminationSearchQuery(
                                                                    e.target
                                                                        .value,
                                                                );
                                                            }}
                                                            className="h-9 w-full pr-3 pl-9 text-sm focus-visible:ring-1"
                                                        />
                                                    </div>
                                                    <div className="flex items-center justify-between border-b px-2 py-1 pb-1.5 text-xs text-muted-foreground">
                                                        <span>
                                                            Filtrar por análisis
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const visibleIds =
                                                                    searchedExams.map(
                                                                        (e) =>
                                                                            e.id.toString(),
                                                                    );
                                                                const areAll =
                                                                    visibleIds.length >
                                                                        0 &&
                                                                    visibleIds.every(
                                                                        (id) =>
                                                                            selectedExamIds.includes(
                                                                                id,
                                                                            ),
                                                                    );
                                                                const nextVal =
                                                                    areAll
                                                                        ? selectedExamIds
                                                                              .filter(
                                                                                  (
                                                                                      id,
                                                                                  ) =>
                                                                                      !visibleIds.includes(
                                                                                          id,
                                                                                      ),
                                                                              )
                                                                              .join(
                                                                                  ',',
                                                                              )
                                                                        : [
                                                                              ...new Set(
                                                                                  [
                                                                                      ...selectedExamIds,
                                                                                      ...visibleIds,
                                                                                  ],
                                                                              ),
                                                                          ].join(
                                                                              ',',
                                                                          );
                                                                setNestedExamination(
                                                                    nextVal,
                                                                );
                                                                setNestedErrors(
                                                                    (prev) => ({
                                                                        ...prev,
                                                                        specimen_type_examination:
                                                                            '',
                                                                    }),
                                                                );
                                                            }}
                                                            className="cursor-pointer font-medium transition-colors hover:text-primary"
                                                        >
                                                            {searchedExams.length >
                                                                0 &&
                                                            searchedExams.every(
                                                                (e) =>
                                                                    selectedExamIds.includes(
                                                                        e.id.toString(),
                                                                    ),
                                                            )
                                                                ? 'Ninguno'
                                                                : 'Todos'}
                                                        </button>
                                                    </div>
                                                    <div className="max-h-60 space-y-1 overflow-y-auto pt-1">
                                                        {searchedExams.length ===
                                                        0 ? (
                                                            <div className="py-6 text-center text-xs text-muted-foreground select-none">
                                                                No se
                                                                encontraron
                                                                resultados.
                                                            </div>
                                                        ) : (
                                                            searchedExams.map(
                                                                (exam) => {
                                                                    const examIdStr =
                                                                        exam.id.toString();
                                                                    const isChecked =
                                                                        selectedExamIds.includes(
                                                                            examIdStr,
                                                                        );

                                                                    return (
                                                                        <div
                                                                            key={
                                                                                exam.id
                                                                            }
                                                                            className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none hover:bg-accent hover:text-accent-foreground"
                                                                            onClick={() => {
                                                                                const nextIds =
                                                                                    isChecked
                                                                                        ? selectedExamIds.filter(
                                                                                              (
                                                                                                  id,
                                                                                              ) =>
                                                                                                  id !==
                                                                                                  examIdStr,
                                                                                          )
                                                                                        : [
                                                                                              ...selectedExamIds,
                                                                                              examIdStr,
                                                                                          ];
                                                                                setNestedExamination(
                                                                                    nextIds.join(
                                                                                        ',',
                                                                                    ),
                                                                                );
                                                                                setNestedErrors(
                                                                                    (
                                                                                        prev,
                                                                                    ) => ({
                                                                                        ...prev,
                                                                                        specimen_type_examination:
                                                                                            '',
                                                                                    }),
                                                                                );
                                                                            }}
                                                                        >
                                                                            <Checkbox
                                                                                checked={
                                                                                    isChecked
                                                                                }
                                                                                className="pointer-events-none"
                                                                                onCheckedChange={() => {}}
                                                                            />
                                                                            <span className="truncate">
                                                                                {
                                                                                    exam.name
                                                                                }
                                                                            </span>
                                                                        </div>
                                                                    );
                                                                },
                                                            )
                                                        )}
                                                    </div>
                                                </div>
                                            </PopoverContent>
                                        </Popover>
                                    );
                                })()}
                                {nestedErrors.specimen_type_examination && (
                                    <p className="text-xs text-destructive">
                                        {nestedErrors.specimen_type_examination}
                                    </p>
                                )}
                            </div>
                        </div>

                        {nestedSpecimenType && (
                            <div className="mt-2 transition-all duration-300">
                                {matchingSequence ? (
                                    <div className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                                        <Tag className="h-4 w-4 shrink-0 text-emerald-500" />
                                        <span className="text-xs font-semibold">
                                            Secuencia de numeración activa
                                            configurada para el tipo de muestra
                                        </span>
                                    </div>
                                ) : (
                                    <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                                        <div className="flex flex-col gap-1">
                                            <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                                                ¡Falta secuencia de numeración!
                                            </span>
                                            <span className="text-[10.5px] leading-normal text-amber-600 dark:text-amber-400">
                                                No existe una secuencia activa
                                                para este tipo de muestra en la
                                                sucursal activa. Debe crear una
                                                antes de poder facturar.
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setIsSequenceSheetOpen(true)
                                                }
                                                className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 self-start rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/20 dark:bg-amber-500/20 dark:text-amber-300 dark:hover:bg-amber-500/30"
                                            >
                                                <Plus className="h-3.5 w-3.5" />
                                                Crear Secuencia Ahora
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div className="grid gap-2">
                                <div className="flex items-center justify-between">
                                    <Label htmlFor="nested_category">
                                        Categoría (Tiempo)
                                    </Label>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setIsCategorySheetOpen(true)
                                        }
                                        className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                    >
                                        <Plus className="h-3.5 w-3.5" /> Nuevo
                                    </button>
                                </div>
                                <FormCombobox
                                    placeholder="Seleccionar categoría"
                                    value={nestedCategory}
                                    onChange={(v) => {
                                        setNestedCategory(v);
                                        setNestedErrors((prev) => ({
                                            ...prev,
                                            specimen_category: '',
                                        }));
                                    }}
                                    options={categories.map((c) => ({
                                        label: c.name,
                                        value: c.id.toString(),
                                    }))}
                                />
                                {nestedErrors.specimen_category && (
                                    <p className="text-xs text-destructive">
                                        {nestedErrors.specimen_category}
                                    </p>
                                )}
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="nested_priority">
                                    Prioridad
                                </Label>
                                <FormCombobox
                                    placeholder="Seleccionar prioridad"
                                    value={nestedPriority}
                                    onChange={(v) => {
                                        setNestedPriority(v);
                                        setNestedErrors((prev) => ({
                                            ...prev,
                                            priority_id: '',
                                        }));
                                    }}
                                    options={priorities.map((p) => ({
                                        label: p.name,
                                        value: p.id.toString(),
                                        color: p.color,
                                    }))}
                                />
                                {nestedErrors.priority_id && (
                                    <p className="text-xs text-destructive">
                                        {nestedErrors.priority_id}
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* Client Delivery Time Override */}
                        <div className="space-y-3 rounded-lg border p-3">
                            <div className="flex items-center justify-between">
                                <div className="space-y-0.5">
                                    <Label
                                        htmlFor="nested-manual-delivery-client-toggle"
                                        className="cursor-pointer text-sm font-semibold"
                                    >
                                        Personalizar tiempo de entrega (Cliente)
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Anula el tiempo de entrega definido por
                                        la categoría para el cliente.
                                    </p>
                                </div>
                                <Switch
                                    id="nested-manual-delivery-client-toggle"
                                    checked={nestedIsManualDeliveryDateEnabled}
                                    onCheckedChange={(checked) => {
                                        const selectedCat = categories.find(
                                            (c) =>
                                                c.id.toString() ===
                                                nestedCategory,
                                        );
                                        setNestedIsManualDeliveryDateEnabled(
                                            checked,
                                        );

                                        if (checked) {
                                            if (
                                                !nestedDeliveryDateQuantity &&
                                                selectedCat?.quantity
                                            ) {
                                                setNestedDeliveryDateQuantity(
                                                    selectedCat.quantity,
                                                );
                                            }

                                            setNestedDeliveryDateUnit(
                                                selectedCat?.unit ||
                                                    nestedDeliveryDateUnit ||
                                                    'days',
                                            );
                                        }
                                    }}
                                />
                            </div>

                            {nestedIsManualDeliveryDateEnabled && (
                                <div className="space-y-4 border-t border-border/40 pt-2">
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                        <div className="grid gap-2">
                                            <Label htmlFor="nested_delivery_date_quantity">
                                                Cantidad
                                            </Label>
                                            <Input
                                                id="nested_delivery_date_quantity"
                                                type="number"
                                                step="1"
                                                min="0"
                                                value={
                                                    nestedDeliveryDateQuantity
                                                }
                                                onChange={(e) =>
                                                    setNestedDeliveryDateQuantity(
                                                        e.target.value,
                                                    )
                                                }
                                                placeholder="Ej. 24"
                                                className="w-full"
                                            />
                                        </div>

                                        <div className="grid gap-2">
                                            <Label htmlFor="nested_delivery_date_unit">
                                                Unidad
                                            </Label>
                                            <Select
                                                value={
                                                    nestedDeliveryDateUnit ||
                                                    'days'
                                                }
                                                onValueChange={(v: any) =>
                                                    setNestedDeliveryDateUnit(v)
                                                }
                                            >
                                                <SelectTrigger
                                                    id="nested_delivery_date_unit"
                                                    className="w-full"
                                                >
                                                    <SelectValue placeholder="Unidad" />
                                                </SelectTrigger>
                                                <SelectContent className="z-[9999]">
                                                    {Object.entries(
                                                        UNIT_LABELS,
                                                    ).map(([value, label]) => (
                                                        <SelectItem
                                                            key={value}
                                                            value={value}
                                                        >
                                                            {label}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        <DeliveryDatePreview
                                            startDate={
                                                nestedSpecimenToEditId
                                                    ? specimens.find(
                                                          (s) =>
                                                              s.client_id ===
                                                              nestedSpecimenToEditId,
                                                      )?.created_at
                                                    : undefined
                                            }
                                            quantity={
                                                nestedDeliveryDateQuantity
                                            }
                                            unit={nestedDeliveryDateUnit}
                                            variant="client"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Internal Delivery Time Override */}
                        <div className="space-y-3 rounded-lg border p-3">
                            <div className="flex items-center justify-between">
                                <div className="space-y-0.5">
                                    <Label
                                        htmlFor="nested-manual-delivery-intern-toggle"
                                        className="cursor-pointer text-sm font-semibold"
                                    >
                                        Personalizar tiempo de entrega (Interno)
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Anula el tiempo límite de procesamiento
                                        interno definido por la categoría.
                                    </p>
                                </div>
                                <Switch
                                    id="nested-manual-delivery-intern-toggle"
                                    checked={
                                        nestedIsManualDeliveryDateInternEnabled
                                    }
                                    onCheckedChange={(checked) => {
                                        const selectedCat = categories.find(
                                            (c) =>
                                                c.id.toString() ===
                                                nestedCategory,
                                        );
                                        setNestedIsManualDeliveryDateInternEnabled(
                                            checked,
                                        );

                                        if (checked) {
                                            if (
                                                !nestedDeliveryDateInternQuantity &&
                                                selectedCat?.intern_quantity
                                            ) {
                                                setNestedDeliveryDateInternQuantity(
                                                    selectedCat.intern_quantity,
                                                );
                                            }

                                            setNestedDeliveryDateInternUnit(
                                                selectedCat?.intern_unit ||
                                                    nestedDeliveryDateInternUnit ||
                                                    'days',
                                            );
                                        }
                                    }}
                                />
                            </div>

                            {nestedIsManualDeliveryDateInternEnabled && (
                                <div className="space-y-4 border-t border-border/40 pt-2">
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                        <div className="grid gap-2">
                                            <Label htmlFor="nested_delivery_date_intern_quantity">
                                                Cantidad
                                            </Label>
                                            <Input
                                                id="nested_delivery_date_intern_quantity"
                                                type="number"
                                                step="1"
                                                min="0"
                                                value={
                                                    nestedDeliveryDateInternQuantity
                                                }
                                                onChange={(e) =>
                                                    setNestedDeliveryDateInternQuantity(
                                                        e.target.value,
                                                    )
                                                }
                                                placeholder="Ej. 1"
                                                className="w-full"
                                            />
                                        </div>

                                        <div className="grid gap-2">
                                            <Label htmlFor="nested_delivery_date_intern_unit">
                                                Unidad
                                            </Label>
                                            <Select
                                                value={
                                                    nestedDeliveryDateInternUnit ||
                                                    'days'
                                                }
                                                onValueChange={(v: any) =>
                                                    setNestedDeliveryDateInternUnit(
                                                        v,
                                                    )
                                                }
                                            >
                                                <SelectTrigger
                                                    id="nested_delivery_date_intern_unit"
                                                    className="w-full"
                                                >
                                                    <SelectValue placeholder="Unidad" />
                                                </SelectTrigger>
                                                <SelectContent className="z-[9999]">
                                                    {Object.entries(
                                                        UNIT_LABELS,
                                                    ).map(([value, label]) => (
                                                        <SelectItem
                                                            key={value}
                                                            value={value}
                                                        >
                                                            {label}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        <DeliveryDatePreview
                                            startDate={
                                                nestedSpecimenToEditId
                                                    ? specimens.find(
                                                          (s) =>
                                                              s.client_id ===
                                                              nestedSpecimenToEditId,
                                                      )?.created_at
                                                    : undefined
                                            }
                                            quantity={
                                                nestedDeliveryDateInternQuantity
                                            }
                                            unit={nestedDeliveryDateInternUnit}
                                            variant="internal"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            <div className="grid gap-2">
                                <Label htmlFor="nested_sample_collection_date">
                                    Fecha de la toma
                                </Label>
                                <DatePicker
                                    value={nestedSampleCollectionDate}
                                    onChange={(v) => {
                                        setNestedSampleCollectionDate(v);
                                        setNestedErrors((prev) => ({
                                            ...prev,
                                            sample_collection_date: '',
                                        }));
                                    }}
                                />
                                {nestedErrors.sample_collection_date && (
                                    <p className="text-xs text-destructive">
                                        {nestedErrors.sample_collection_date}
                                    </p>
                                )}
                            </div>

                            <div className="grid gap-2">
                                <div className="flex items-center justify-between gap-2">
                                    <Label
                                        htmlFor="nested_received_at"
                                        className="flex items-center gap-1.5"
                                    >
                                        <Calendar className="h-3 w-3 text-muted-foreground" />{' '}
                                        Fecha de Recepción
                                    </Label>
                                    <TooltipProvider delayDuration={200}>
                                        <Tooltip>
                                            <TooltipTrigger asChild>
                                                <div className="flex items-center gap-1.5">
                                                    <Switch
                                                        id="nested_auto_received_at"
                                                        checked={
                                                            nestedAutoReceivedAt
                                                        }
                                                        onCheckedChange={(
                                                            checked,
                                                        ) => {
                                                            setNestedAutoReceivedAt(
                                                                checked,
                                                            );

                                                            if (checked) {
                                                                const existingSpec =
                                                                    nestedSpecimenToEditId
                                                                        ? specimens.find(
                                                                              (
                                                                                  s,
                                                                              ) =>
                                                                                  s.client_id ===
                                                                                  nestedSpecimenToEditId,
                                                                          )
                                                                        : null;
                                                                setNestedReceivedAt(
                                                                    existingSpec?.received_at
                                                                        ? existingSpec.received_at.split(
                                                                              'T',
                                                                          )[0]
                                                                        : new Date()
                                                                              .toISOString()
                                                                              .split(
                                                                                  'T',
                                                                              )[0],
                                                                );
                                                            }
                                                        }}
                                                    />
                                                    <Label
                                                        htmlFor="nested_auto_received_at"
                                                        className="cursor-pointer text-[10px] font-medium tracking-tighter text-muted-foreground select-none"
                                                    >
                                                        AUTO
                                                    </Label>
                                                </div>
                                            </TooltipTrigger>
                                            <TooltipContent
                                                side="top"
                                                className="max-w-xs text-xs"
                                            >
                                                <p>
                                                    {nestedAutoReceivedAt
                                                        ? 'Activo: La fecha de recepción se obtendrá automáticamente de la fecha en que se recibió la muestra.'
                                                        : 'Inactivo: Puedes seleccionar una fecha de recepción manual que permanecerá estática.'}
                                                </p>
                                            </TooltipContent>
                                        </Tooltip>
                                    </TooltipProvider>
                                </div>
                                <DatePicker
                                    value={nestedReceivedAt}
                                    disabled={nestedAutoReceivedAt}
                                    onChange={(v) => {
                                        setNestedReceivedAt(v);
                                        setNestedErrors((prev) => ({
                                            ...prev,
                                            received_at: '',
                                        }));
                                    }}
                                />
                                {nestedErrors.received_at && (
                                    <p className="text-xs text-destructive">
                                        {nestedErrors.received_at}
                                    </p>
                                )}
                            </div>

                            <div className="grid gap-2">
                                <Label htmlFor="nested_status">
                                    Estado Inicial
                                </Label>
                                {(() => {
                                    const currentNestedSpec =
                                        nestedSpecimenToEditId
                                            ? specimens.find(
                                                  (s) =>
                                                      s.client_id ===
                                                      nestedSpecimenToEditId,
                                              )
                                            : null;
                                    const isNestedTerminal = Boolean(
                                        currentNestedSpec &&
                                        [
                                            'finalized',
                                            'delivered',
                                            'cancelled',
                                        ].includes(currentNestedSpec.status),
                                    );
                                    const canEditNestedStatus = isNestedTerminal
                                        ? canManageFinalizedStatus
                                        : canManageStatus;

                                    return (
                                        <>
                                            <FormCombobox
                                                placeholder="Seleccionar estado"
                                                value={nestedStatus}
                                                onChange={(v) => {
                                                    setNestedStatus(v);
                                                    setNestedErrors((prev) => ({
                                                        ...prev,
                                                        status: '',
                                                    }));
                                                }}
                                                disabled={!canEditNestedStatus}
                                                options={nestedAvailableStatuses.map(
                                                    (s, idx) => ({
                                                        label: s.label,
                                                        value: s.value,
                                                        color: s.color,
                                                        disabled:
                                                            !nestedSpecimenToEditId
                                                                ? idx !== 0
                                                                : !canEditNestedStatus
                                                                  ? nestedStatus !==
                                                                    s.value
                                                                  : false,
                                                    }),
                                                )}
                                            />
                                            {!canEditNestedStatus && (
                                                <p className="text-xs text-muted-foreground">
                                                    {isNestedTerminal
                                                        ? 'El estado de muestras finalizadas, entregadas o canceladas solo puede ser modificado por roles autorizados.'
                                                        : 'El estado solo puede ser modificado por roles autorizados.'}
                                                </p>
                                            )}
                                        </>
                                    );
                                })()}
                                {nestedErrors.status && (
                                    <p className="text-xs text-destructive">
                                        {nestedErrors.status}
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* Medical order file upload inside nested form */}
                        <div className="grid gap-2">
                            <Label htmlFor="nested_medical_order_file">
                                Orden Médica (Archivo PDF o Imagen)
                            </Label>
                            {nestedMedicalOrderFile ? (
                                <div className="flex items-center justify-between rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
                                    <div className="flex items-center gap-2">
                                        <FileText className="h-5 w-5 text-emerald-500" />
                                        <div className="flex flex-col text-xs">
                                            <span className="max-w-[200px] truncate font-semibold text-foreground">
                                                {nestedMedicalOrderFile.name}
                                            </span>
                                            <span className="text-[10px] text-muted-foreground">
                                                {(
                                                    nestedMedicalOrderFile.size /
                                                    1024 /
                                                    1024
                                                ).toFixed(2)}{' '}
                                                MB
                                            </span>
                                        </div>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() =>
                                            setNestedMedicalOrderFile(null)
                                        }
                                        className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                </div>
                            ) : (
                                <div className="group relative">
                                    <input
                                        type="file"
                                        id="nested_medical_order_file"
                                        className="hidden"
                                        accept=".pdf,image/*"
                                        onChange={(e) => {
                                            const file =
                                                e.target.files?.[0] || null;

                                            if (
                                                file &&
                                                file.size > 50 * 1024 * 1024
                                            ) {
                                                toast.error(
                                                    'El archivo de Orden Médica no debe exceder los 50MB.',
                                                );
                                                e.target.value = '';

                                                return;
                                            }

                                            setNestedMedicalOrderFile(file);
                                        }}
                                    />
                                    <label
                                        htmlFor="nested_medical_order_file"
                                        className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-muted-foreground/20 bg-card p-5 text-center transition-all duration-200 hover:border-primary/50 hover:bg-accent/10"
                                    >
                                        <div className="mb-2 rounded-full bg-secondary p-2.5 text-secondary-foreground">
                                            <Upload className="h-4 w-4" />
                                        </div>
                                        <span className="text-xs font-semibold text-foreground">
                                            Subir Orden Médica
                                        </span>
                                        <span className="mt-1 text-[10px] text-muted-foreground">
                                            PDF o imágenes hasta 50MB
                                        </span>
                                    </label>
                                </div>
                            )}
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="nested_diagnosis">
                                Diagnóstico Clínico / Sospecha
                            </Label>
                            <Textarea
                                id="nested_diagnosis"
                                value={nestedDiagnosis}
                                onChange={(e) =>
                                    setNestedDiagnosis(e.target.value)
                                }
                                placeholder="Escriba el diagnóstico aquí..."
                                className="resize-none"
                                rows={2}
                            />
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="nested_anatomic_site">
                                Sitio Anatómico
                            </Label>
                            <Textarea
                                id="nested_anatomic_site"
                                value={nestedAnatomicSite}
                                onChange={(e) =>
                                    setNestedAnatomicSite(e.target.value)
                                }
                                placeholder="Ej. Brazo izquierdo..."
                                className="resize-none"
                                rows={2}
                            />
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="nested_clinical_notes">
                                Notas Clínicas
                            </Label>
                            <Textarea
                                id="nested_clinical_notes"
                                value={nestedClinicalNotes}
                                onChange={(e) =>
                                    setNestedClinicalNotes(e.target.value)
                                }
                                placeholder="Información adicional relevante..."
                                className="resize-none"
                                rows={2}
                            />
                        </div>

                        {/* Agregar Insumos inside Nested Form */}
                        <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-4">
                            <div className="flex flex-col gap-0.5">
                                <Label className="cursor-pointer text-xs font-semibold">
                                    Agregar insumos
                                </Label>
                                <span className="text-[10px] text-muted-foreground">
                                    Registre los insumos químicos o reactivos
                                    que se utilizarán en el análisis.
                                </span>
                            </div>
                            <Switch
                                checked={nestedAgregarInsumos}
                                onCheckedChange={(checked) => {
                                    setNestedAgregarInsumos(checked);

                                    if (!checked) {
                                        setNestedInsumos([]);
                                    }
                                }}
                            />
                        </div>

                        {nestedAgregarInsumos && (
                            <div className="space-y-4 rounded-xl border border-border/60 bg-muted/10 p-4">
                                <div className="relative">
                                    <Input
                                        type="text"
                                        placeholder="Buscar insumo por nombre o código..."
                                        value={supplySearchQuery}
                                        onChange={(e) =>
                                            setSupplySearchQuery(e.target.value)
                                        }
                                        className="h-9 w-full pr-8"
                                    />
                                    {supplySearchQuery && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSupplySearchQuery('')
                                            }
                                            className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                        >
                                            <X className="h-4 w-4" />
                                        </button>
                                    )}
                                </div>

                                <div className="overflow-hidden rounded-xl border bg-card">
                                    <div className="max-h-[220px] divide-y divide-border overflow-y-auto">
                                        {filteredProducts.length === 0 ? (
                                            <div className="flex flex-col items-center justify-center gap-1 p-6 text-center text-xs text-muted-foreground">
                                                <Microscope className="h-6 w-6 text-muted-foreground/30" />
                                                <span>
                                                    No se encontraron insumos.
                                                </span>
                                            </div>
                                        ) : (
                                            filteredProducts.map((product) => {
                                                const totalStock =
                                                    parseInt(
                                                        product.total_stock,
                                                    ) || 0;
                                                const isOutOfStock =
                                                    totalStock <= 0;
                                                const isAlreadyAdded =
                                                    nestedInsumos.some(
                                                        (i) =>
                                                            i.id === product.id,
                                                    );

                                                return (
                                                    <div
                                                        key={product.id}
                                                        className="flex items-center justify-between p-2 text-xs"
                                                    >
                                                        <div className="flex max-w-[65%] flex-col gap-0.5">
                                                            <span className="truncate font-semibold text-foreground">
                                                                {product.name}
                                                            </span>
                                                            <span className="font-mono text-[9px] text-muted-foreground">
                                                                {product.code}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] font-semibold text-emerald-600">
                                                                {totalStock} u.
                                                            </span>
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                variant={
                                                                    isAlreadyAdded
                                                                        ? 'secondary'
                                                                        : 'outline'
                                                                }
                                                                onClick={() =>
                                                                    handleAddNestedInsumo(
                                                                        product,
                                                                    )
                                                                }
                                                                disabled={
                                                                    isOutOfStock
                                                                }
                                                                className="h-7 text-[10px] font-semibold"
                                                            >
                                                                {isAlreadyAdded
                                                                    ? 'Agregado'
                                                                    : 'Agregar'}
                                                            </Button>
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>

                                {nestedInsumos.length > 0 && (
                                    <div className="space-y-2 border-t pt-3">
                                        <div className="text-[11px] font-bold text-muted-foreground uppercase">
                                            Seleccionados (
                                            {nestedInsumos.length})
                                        </div>
                                        <div className="max-h-[200px] divide-y overflow-y-auto rounded border bg-card">
                                            {nestedInsumos.map((i) => (
                                                <div
                                                    key={i.id}
                                                    className="flex flex-col gap-2 p-2 hover:bg-accent/5"
                                                >
                                                    <div className="flex items-center justify-between text-xs">
                                                        <span className="max-w-[200px] truncate font-medium">
                                                            {i.name}
                                                        </span>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() =>
                                                                handleRemoveNestedInsumo(
                                                                    i.id,
                                                                )
                                                            }
                                                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                                                        >
                                                            <X className="h-3 w-3" />
                                                        </Button>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-4">
                                                        <div className="flex h-7 items-center rounded border bg-background p-0.5">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleUpdateNestedQty(
                                                                        i.id,
                                                                        i.quantity -
                                                                            1,
                                                                    )
                                                                }
                                                                disabled={
                                                                    i.quantity <=
                                                                    1
                                                                }
                                                                className="h-5 w-5 rounded text-xs font-bold hover:bg-muted"
                                                            >
                                                                -
                                                            </button>
                                                            <span className="w-6 text-center font-mono text-xs font-bold">
                                                                {i.quantity}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleUpdateNestedQty(
                                                                        i.id,
                                                                        i.quantity +
                                                                            1,
                                                                    )
                                                                }
                                                                disabled={
                                                                    i.quantity >=
                                                                    i.total_stock
                                                                }
                                                                className="h-5 w-5 rounded text-xs font-bold hover:bg-muted"
                                                            >
                                                                +
                                                            </button>
                                                        </div>
                                                        <span className="font-mono text-[10px] text-muted-foreground">
                                                            Stock:{' '}
                                                            {i.total_stock}
                                                        </span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="flex justify-end gap-3 border-t pt-4">
                            <Button
                                variant="outline"
                                onClick={() => setIsNestedFormOpen(false)}
                                disabled={isReservingCode}
                            >
                                Cancelar
                            </Button>
                            <Button
                                onClick={handleSaveNestedSpecimen}
                                disabled={isReservingCode}
                            >
                                {isReservingCode ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Reservando Código...
                                    </>
                                ) : (
                                    'Guardar Muestra'
                                )}
                            </Button>
                        </div>
                    </div>
                </SheetContent>
            </Sheet>

            {/* Payment Details Configuration Sheet */}
            <PaymentMethodSheet
                open={isPaymentSheetOpen}
                onOpenChange={setIsPaymentSheetOpen}
                banks={banks}
                totalAmount={finalSubtotalVal}
                paymentData={{
                    payment_type: paymentType,
                    payment_method_date: paymentMethodDate,
                    cash_value: cashValue,
                    check_number: checkNumber,
                    check_value: checkValue,
                    card_last_4: cardLast4,
                    card_value_charged: cardValueCharged,
                    card_expiration: cardExpiration,
                    card_authorization_code: cardAuthorizationCode,
                    transfer_bank_id: transferBankId,
                    transfer_value: transferValue,
                    transfer_authorization_code: transferAuthorizationCode,
                    has_initial_payment: hasInitialPayment,
                    initial_payment_amount: initialPaymentAmount,
                    initial_payment_type: initialPaymentType,
                    payments: payments,
                }}
                onSave={(paymentData: PaymentData) => {
                    setPaymentType(paymentData.payment_type);
                    setPayments(paymentData.payments || []);
                    setPaymentMethodDate(paymentData.payment_method_date);
                    setCashValue(paymentData.cash_value);
                    setCheckNumber(paymentData.check_number);
                    setCheckValue(paymentData.check_value);
                    setCardLast4(paymentData.card_last_4);
                    setCardValueCharged(paymentData.card_value_charged);
                    setCardExpiration(paymentData.card_expiration);
                    setCardAuthorizationCode(
                        paymentData.card_authorization_code,
                    );
                    setTransferBankId(paymentData.transfer_bank_id);
                    setTransferValue(paymentData.transfer_value);
                    setTransferAuthorizationCode(
                        paymentData.transfer_authorization_code,
                    );
                    setHasInitialPayment(paymentData.has_initial_payment);
                    setInitialPaymentAmount(paymentData.initial_payment_amount);
                    setInitialPaymentType(paymentData.initial_payment_type);
                    setIsPaymentSheetOpen(false);
                    toast.success('Método de pago configurado.');
                }}
                className="z-[95]"
                overlayClassName="z-[95]"
            />

            {/* On-the-fly sheets for nested creation */}
            <Sheet
                open={isEditPricesSheetOpen}
                onOpenChange={setIsEditPricesSheetOpen}
            >
                <SheetContent
                    side="right"
                    className="z-[120] w-full max-w-[450px] overflow-y-auto sm:max-w-[650px]"
                    overlayClassName="z-[120]"
                >
                    <HeadingSheet
                        title="Gestionar Precios"
                        description="Modifique la lista de precios para este análisis."
                    />
                    <div className="-mx-5 mt-4 px-5">
                        {selectedExaminationForPrices && (
                            <ExaminationPricesForm
                                examination={selectedExaminationForPrices}
                                onSuccess={() =>
                                    setIsEditPricesSheetOpen(false)
                                }
                            />
                        )}
                    </div>
                </SheetContent>
            </Sheet>

            <CustomerSheet
                open={isCustomerSheetOpen}
                onOpenChange={setIsCustomerSheetOpen}
                customer={customerToEdit as any}
                className="z-[100] w-full max-w-[450px] overflow-y-auto sm:max-w-[650px]"
                overlayClassName="z-[100]"
                onSuccess={(updatedCustomer: any) => {
                    if (updatedCustomer) {
                        if (customerSheetSource === 'global') {
                            setSelectedGlobalCustomerData(updatedCustomer);
                        } else if (customerSheetSource === 'nested') {
                            setSelectedNestedCustomerData(updatedCustomer);
                        } else if (customerSheetSource === 'table_row') {
                            setSpecimens((prev) =>
                                prev.map((s) => {
                                    if (
                                        s.client_id ===
                                        editingCustomerRowClientId
                                    ) {
                                        return {
                                            ...s,
                                            customer_name: updatedCustomer.name,
                                            customer_data: updatedCustomer,
                                        };
                                    }

                                    return s;
                                }),
                            );
                            setEditingCustomerRowClientId(null);
                        }
                    }
                }}
            />

            <Sheet
                open={isReferrerSheetOpen}
                onOpenChange={setIsReferrerSheetOpen}
            >
                <SheetContent
                    side="right"
                    className="z-[100] w-full max-w-[450px] overflow-y-auto sm:max-w-[650px]"
                    overlayClassName="z-[100]"
                >
                    <HeadingSheet
                        title={
                            editingReferrer
                                ? 'Editar Médico Remitente'
                                : 'Nuevo Médico Remitente'
                        }
                        description={
                            editingReferrer
                                ? 'Modifique los datos del médico remitente.'
                                : 'Ingrese los datos del médico remitente a registrar en el sistema.'
                        }
                    />
                    <ReferrerForm
                        key={
                            editingReferrer
                                ? editingReferrer.id
                                : referrerInitialData
                                  ? 'new-data'
                                  : 'new'
                        }
                        referrer={editingReferrer}
                        referrerTypes={referrerTypes}
                        initialData={referrerInitialData}
                        onSuccess={(savedReferrer) => {
                            setIsReferrerSheetOpen(false);

                            if (savedReferrer?.id) {
                                setLocalReferrers((prev) => {
                                    const exists = prev.some(
                                        (r) => r.id === savedReferrer.id,
                                    );

                                    if (exists) {
                                        return prev.map((r) =>
                                            r.id === savedReferrer.id
                                                ? savedReferrer
                                                : r,
                                        );
                                    }

                                    return [...prev, savedReferrer].sort(
                                        (a, b) =>
                                            (a.name || '').localeCompare(
                                                b.name || '',
                                            ),
                                    );
                                });
                                setNestedReferrer(savedReferrer.id.toString());
                                setNestedErrors((prev) => ({
                                    ...prev,
                                    referrer: '',
                                }));
                                toast.success(
                                    `Médico "${savedReferrer.name}" seleccionado automáticamente`,
                                );
                            }

                            invalidateSpecimenCatalogsCache();
                            reloadReferrers(savedReferrer?.id);
                        }}
                        onSwitchToCreateNew={(formData) => {
                            setReferrerInitialData(formData);
                            setEditingReferrer(null);
                        }}
                        onSelectExistingReferrer={(existingReferrer) => {
                            if (existingReferrer?.id) {
                                setLocalReferrers((prev) => {
                                    const exists = prev.some(
                                        (r) => r.id === existingReferrer.id,
                                    );

                                    if (exists) {
                                        return prev.map((r) =>
                                            r.id === existingReferrer.id
                                                ? existingReferrer
                                                : r,
                                        );
                                    }

                                    return [...prev, existingReferrer].sort(
                                        (a, b) =>
                                            (a.name || '').localeCompare(
                                                b.name || '',
                                            ),
                                    );
                                });
                            }

                            setNestedReferrer(existingReferrer.id.toString());
                            setNestedErrors((prev) => ({
                                ...prev,
                                referrer: '',
                            }));
                            setIsReferrerSheetOpen(false);
                            toast.info(
                                `Se seleccionó el remitente existente: ${existingReferrer.name} (${existingReferrer.notes || 'Sin hospital'})`,
                            );
                            invalidateSpecimenCatalogsCache();
                            reloadReferrers(existingReferrer.id);
                        }}
                    />
                </SheetContent>
            </Sheet>

            <Sheet
                open={isSpecimenTypeSheetOpen}
                onOpenChange={setIsSpecimenTypeSheetOpen}
            >
                <SheetContent
                    side="right"
                    className="z-[100] w-full max-w-[450px] overflow-y-auto sm:max-w-[650px]"
                    overlayClassName="z-[100]"
                >
                    <HeadingSheet
                        title="Nuevo Tipo de Muestra"
                        description="Ingrese los datos del tipo de muestra a registrar en el sistema."
                    />
                    <SpecimenTypeForm
                        specimenType={null}
                        onSuccess={() => setIsSpecimenTypeSheetOpen(false)}
                    />
                </SheetContent>
            </Sheet>

            <Sheet
                open={isSequenceSheetOpen}
                onOpenChange={setIsSequenceSheetOpen}
            >
                <SheetContent
                    side="right"
                    className="z-[100] w-full max-w-[450px] overflow-y-auto sm:max-w-[650px]"
                    overlayClassName="z-[100]"
                >
                    <HeadingSheet
                        title="Nueva Secuencia de Numeración"
                        description="Configure una secuencia de numeración correlativa."
                    />
                    <div className="-mx-5 mt-4 px-5">
                        {isSequenceSheetOpen && (
                            <SequenceForm
                                locations={locations}
                                specimenTypes={specimenTypes}
                                defaultLocationId={
                                    activeLocationId || undefined
                                }
                                defaultSpecimenTypeId={
                                    nestedSpecimenType
                                        ? parseInt(nestedSpecimenType)
                                        : undefined
                                }
                                sequences={localSequences}
                                onSuccess={() => {
                                    setIsSequenceSheetOpen(false);
                                }}
                            />
                        )}
                    </div>
                </SheetContent>
            </Sheet>

            <SpecimenTypeExaminationSheet
                examination={null}
                specimenTypes={specimenTypes}
                open={isExaminationSheetOpen}
                onOpenChange={setIsExaminationSheetOpen}
                defaultSpecimenTypeId={nestedSpecimenType || undefined}
                className="z-[100] w-full max-w-[450px] overflow-y-auto sm:max-w-[650px]"
                overlayClassName="z-[100]"
            />

            <CategorySheet
                category={null}
                open={isCategorySheetOpen}
                onOpenChange={setIsCategorySheetOpen}
                className="z-[100] w-full max-w-[450px] overflow-y-auto sm:max-w-[650px]"
                overlayClassName="z-[100]"
            />

            {/* CONFIRMACIÓN DE DIÁLOGO SHADCN (ALERTDIALOG) */}
            <SpecimenGroupInvoiceSummaryAlertDialog
                open={showConfirm}
                onOpenChange={setShowConfirm}
                customerName={selectedGlobalCustomerData?.name}
                specimens={specimens}
                specimenTypes={specimenTypes}
                examinations={examinations}
                paymentTypeLabel={getPaymentTypeLabel(paymentType)}
                specimensBaseTotal={specimensBaseTotal}
                customAmountEnabled={customAmountEnabled}
                customAmountVal={customAmountVal}
                customAmountReason={customAmountReason}
                globalDiscountTotal={globalDiscountTotal}
                specimensAutoDiscount={specimensAutoDiscount}
                specimensAdditionalDiscount={specimensAdditionalDiscount}
                finalSubtotalVal={finalSubtotalVal}
                onConfirm={submitGroupForm}
            />

            <RegenerateSequenceCodeDialog
                open={Boolean(regenerateTarget)}
                onOpenChange={(nextOpen) => {
                    if (!nextOpen) {
                        setRegenerateTarget(null);
                    }
                }}
                currentCode={regenerateTarget?.currentCode || null}
                isLoading={isRegeneratingCode}
                onConfirm={handleConfirmRegenerateCode}
            />
        </>
    );
}
