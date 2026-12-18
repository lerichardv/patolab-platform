<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\CaiRange;
use App\Models\Credit;
use App\Models\Customer;
use App\Models\Inventory;
use App\Models\InventoryMovement;
use App\Models\Invoice;
use App\Models\InvoiceSpecimen;
use App\Models\Location;
use App\Models\Priority;
use App\Models\PrioritySpecimenOrder;
use App\Models\Product;
use App\Models\Referrer;
use App\Models\Sequence;
use App\Models\Setting;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenCollaborator;
use App\Models\SpecimenReport;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\SpecimenTypeTemplate;
use App\Models\SpecimenUser;
use App\Models\User;
use App\Services\CommissionService;
use App\Services\DateFilterService;
use App\Services\ImageOptimizerService;
use App\Services\InvoiceCalculationService;
use App\Services\InvoicePaymentService;
use App\Services\InvoicePdfService;
use App\Services\ReportPdfService;
use App\Services\ResendService;
use App\Services\SpecimenBoardQueryService;
use App\Services\SpecimenSequenceService;
use App\Services\SpecimenStatusService;
use App\Services\WhatsAppService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

class SpecimenController extends Controller
{
    public const KANBAN_PER_PAGE = 25;

    public function index(Request $request, SpecimenBoardQueryService $queryService)
    {
        Gate::authorize('specimens.view');

        $filters = $this->resolveKanbanFilters($request, queueCookies: true);

        $resolveBoard = fn (): array => $queryService->resolveBoardData(
            $filters,
            perPage: self::KANBAN_PER_PAGE,
            priorityOrderDirection: 'desc',
            includeAvailableGroups: true,
            forMyAssignments: false,
        );

        $shouldLoadSync = app()->runningUnitTests()
            && ! $request->hasHeader('X-Inertia-Partial-Data')
            && ! $request->has('test_defer');

        $syncBoard = $shouldLoadSync ? $resolveBoard() : null;

        return Inertia::render('specimens/index', [
            'priorities' => $syncBoard !== null
                ? $syncBoard['priorities']
                : Inertia::defer(fn () => $resolveBoard()['priorities']),
            'availableGroups' => $syncBoard !== null
                ? $syncBoard['available_groups']
                : Inertia::defer(fn () => $resolveBoard()['available_groups']),
            'specimenTypes' => SpecimenType::with('activeStates')->where('active', true)->get(),
            'examinations' => SpecimenTypeExamination::where('active', true)->with('prices')->get(),
            'settings' => Setting::all()->pluck('setting_value', 'setting_key'),
            'usersList' => User::where('active', true)->orderBy('name')->get(['id', 'name', 'email', 'role_id']),
            'filters' => [
                'status' => $filters['statuses'],
                'specimen_type_id' => SpecimenBoardQueryService::formatIdListFilter($filters['specimen_type_ids']),
                'examination_id' => SpecimenBoardQueryService::formatIdListFilter($filters['examination_ids']),
                'date_from' => $filters['date_from'],
                'date_to' => $filters['date_to'],
                'search' => $filters['raw_search'],
                'group_id' => $filters['group_id'] !== null ? (string) $filters['group_id'] : 'all',
                'expired_only' => $filters['expired_only'],
                'sort_order' => $filters['sort_order'],
            ],
        ]);
    }

    public function loadMore(Request $request, SpecimenBoardQueryService $queryService): JsonResponse
    {
        Gate::authorize('specimens.view');

        $validated = $request->validate([
            'priority_id' => 'required|integer|exists:priorities,id',
            'page' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|min:1|max:50',
        ]);

        $filters = $this->resolveKanbanFilters($request, queueCookies: false);

        $result = $queryService->loadMoreForPriority(
            priorityId: (int) $validated['priority_id'],
            page: (int) ($validated['page'] ?? 2),
            perPage: (int) ($validated['per_page'] ?? self::KANBAN_PER_PAGE),
            filters: $filters,
            forMyAssignments: false,
        );

        return response()->json($result);
    }

    /**
     * Resolve and normalize Kanban board filters from request and user cookies.
     *
     * @return array<string, mixed>
     */
    protected function resolveKanbanFilters(Request $request, bool $queueCookies): array
    {
        $userId = (int) auth()->id();

        $statuses = SpecimenBoardQueryService::resolveStatuses(
            $request->get('status'),
            $request->cookie("status_filter_specimens_user_{$userId}"),
            $request->has('status'),
        );

        if ($queueCookies && $request->has('status')) {
            cookie()->queue(cookie("status_filter_specimens_user_{$userId}", json_encode($statuses), 525600, null, null, null, false));
        }

        $specimenTypeIds = SpecimenBoardQueryService::parseIdListFilter($request->get('specimen_type_id'));
        $examinationIds = SpecimenBoardQueryService::parseIdListFilter($request->get('examination_id'));

        $resolvedDates = DateFilterService::resolveFilter(
            $request->cookie("date_filter_specimens_user_{$userId}"),
            $request->get('date_from'),
            $request->get('date_to'),
        );

        if ($queueCookies && ($request->has('date_from') || $request->has('date_to'))) {
            cookie()->queue(DateFilterService::getCookieToQueue(
                "date_filter_specimens_user_{$userId}",
                $resolvedDates['from'],
                $resolvedDates['to'],
                $resolvedDates['range'],
            ));
        }

        $rawGroupId = $request->get('group_id');
        $groupId = ($rawGroupId !== null && $rawGroupId !== '' && $rawGroupId !== 'all' && is_numeric($rawGroupId))
            ? (int) $rawGroupId
            : null;

        $rawSearch = trim((string) ($request->get('search') ?? ''));
        $search = mb_strlen($rawSearch) >= SpecimenBoardQueryService::MIN_SEARCH_LENGTH ? $rawSearch : null;

        return [
            'statuses' => $statuses,
            'specimen_type_ids' => $specimenTypeIds,
            'examination_ids' => $examinationIds,
            'date_from' => $resolvedDates['from'],
            'date_to' => $resolvedDates['to'],
            'group_id' => $groupId,
            'search' => $search,
            'raw_search' => $rawSearch,
            'expired_only' => $request->boolean('expired_only'),
            'sort_order' => $request->get('sort_order') === 'asc' ? 'asc' : 'desc',
            'exact_specimen_code' => $request->get('specimen') ?: null,
        ];
    }

    public function store(Request $request)
    {
        Gate::authorize('specimens.create');
        $validated = $request->validate([
            'customer' => 'required|exists:customers,id',
            'has_individual_customer' => 'nullable|boolean',
            'individual_customer_id' => 'nullable|exists:customers,id',
            'specimen_type' => 'required|exists:specimen_type,id',
            'reserved_code' => 'nullable|string|unique:specimen,sequence_code',
            'specimen_type_examination' => 'required|exists:specimen_type_examination,id',
            'specimen_category' => 'required|exists:specimen_category,id',
            'referrer' => 'required|exists:referrers,id',
            'anatomic_site' => 'nullable|string|max:255',
            'diagnosis' => 'nullable|string',
            'clinical_notes' => 'nullable|string',
            'status' => 'required|string',
            'priority_id' => 'required|exists:priorities,id',
            'sample_collection_date' => 'nullable|date',
            'auto_received_at' => 'nullable|boolean',
            'received_at' => 'nullable|date',
            'is_manual_delivery_date_intern_enabled' => 'nullable|boolean',
            'delivery_date_intern_unit' => 'nullable|in:minutes,hours,days,weeks',
            'delivery_date_intern_quantity' => 'nullable|integer|min:0',
            'is_manual_delivery_date_enabled' => 'nullable|boolean',
            'delivery_date_unit' => 'nullable|in:minutes,hours,days,weeks',
            'delivery_date_quantity' => 'nullable|integer|min:0',
            'medical_order_file' => [
                'nullable',
                'file',
                'mimes:pdf,jpg,jpeg,png,webp,gif',
                function ($attribute, $value, $fail) {
                    if ($value instanceof UploadedFile) {
                        $mime = $value->getMimeType();
                        $isImage = str_starts_with($mime, 'image/');
                        $sizeInKb = $value->getSize() / 1024;
                        if ($isImage) {
                            if ($sizeInKb > 10240) {
                                $fail('El archivo de imagen no debe superar los 10 MB.');
                            }
                        } else {
                            if ($sizeInKb > 30720) {
                                $fail('El archivo de orden médica no debe superar los 30 MB.');
                            }
                        }
                    }
                },
            ],
            'quantity' => 'required|integer|min:1',
            'amount' => 'required|numeric|min:0',
            'discount' => 'required|numeric|min:0',
            'payment_type' => 'required|in:cash,credit card,bank transfer,check,credit,mixed',
            'payments' => 'nullable|array',
            'payments.*.payment_method' => 'required_with:payments|in:cash,credit card,bank transfer,check',
            'payments.*.amount' => 'required_with:payments|numeric|min:0.01',
            'payments.*.payment_date' => 'nullable|date',
            'payments.*.check_number' => 'nullable|string|max:100',
            'payments.*.card_last_4' => 'nullable|string|max:10',
            'payments.*.card_expiration' => 'nullable|string|max:10',
            'payments.*.card_authorization_code' => 'nullable|string|max:100',
            'payments.*.transfer_bank_id' => 'nullable|exists:banks,id',
            'payments.*.transfer_authorization_code' => 'nullable|string|max:100',
            'payments.*.proof_of_payment' => 'nullable',
            'has_initial_payment' => $request->input('payment_type') === 'credit' ? 'nullable|boolean' : 'nullable',
            'initial_payment_amount' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|numeric|min:0.01' : 'nullable|numeric|min:0',
            'initial_payment_type' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|in:cash,credit card,bank transfer,check' : 'nullable',
            'custom_amount_enabled' => 'nullable|boolean',
            'custom_amount' => 'nullable|numeric|min:0',
            'custom_amount_reason' => 'nullable|string|max:255',
            'age_discount_type' => 'nullable|string|in:third,fourth',
            'age_discount_amount' => 'nullable|numeric|min:0',
            'payment_method_date' => 'nullable|date',
            'cash_value' => 'nullable|numeric|min:0',
            'check_number' => 'nullable|string|max:255',
            'check_value' => 'nullable|numeric|min:0',
            'card_last_4' => 'nullable|string|max:4',
            'card_value_charged' => 'nullable|numeric|min:0',
            'card_expiration' => 'nullable|string|max:10',
            'card_authorization_code' => 'nullable|string|max:255',
            'transfer_bank_id' => 'nullable|exists:banks,id',
            'transfer_value' => 'nullable|numeric|min:0',
            'transfer_authorization_code' => 'nullable|string|max:255',
            'proof_of_payment' => [
                (
                    $request->input('payment_type') === 'cash' ||
                    $request->input('payment_type') === 'mixed' ||
                    ($request->input('payment_type') === 'credit' && ! $request->boolean('has_initial_payment')) ||
                    ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment') && $request->input('initial_payment_type') === 'cash')
                ) ? 'nullable' : 'required',
                'file',
                'mimes:pdf,jpg,jpeg,png,webp,gif',
                function ($attribute, $value, $fail) {
                    if ($value instanceof UploadedFile) {
                        $mime = $value->getMimeType();
                        $isImage = str_starts_with($mime, 'image/');
                        $sizeInKb = $value->getSize() / 1024;
                        if ($isImage) {
                            if ($sizeInKb > 10240) {
                                $fail('El archivo de comprobante no debe superar los 10 MB.');
                            }
                        } else {
                            if ($sizeInKb > 30720) {
                                $fail('El archivo de comprobante no debe superar los 30 MB.');
                            }
                        }
                    }
                },
            ],
            'insumos' => 'nullable|array',
            'insumos.*.id' => 'required|exists:products,id',
            'insumos.*.quantity' => 'required|integer|min:1',
            'insumos.*.price' => 'required|numeric|min:0',
        ], [
            'reserved_code.unique' => SpecimenSequenceService::duplicateCodeMessage(':input'),
        ]);

        $specimen = null;
        $invoice = null;
        $paymentInvoice = null;

        try {
            DB::transaction(function () use ($request, $validated, &$specimen, &$invoice, &$paymentInvoice) {
                $isCredit = $validated['payment_type'] === 'credit';
                $caiRange = CaiRange::where('status', 'active')->lockForUpdate()->first();
                if (! $caiRange && ! $isCredit) {
                    throw new \Exception('No hay un rango CAI activo configurado en el sistema.');
                }

                $defaultLocationId = Setting::where('setting_key', 'default_location_id')->value('setting_value');
                $locationId = $caiRange ? $caiRange->location_id : ($defaultLocationId ? (int) $defaultLocationId : (Location::first()?->id ?? 1));

                $sequenceCode = $validated['reserved_code'] ?? null;
                if (! $sequenceCode) {
                    $sequence = Sequence::where('location_id', $locationId)
                        ->where('specimen_type', $validated['specimen_type'])
                        ->where('active', true)
                        ->lockForUpdate()
                        ->first();

                    if (! $sequence) {
                        throw new \Exception('No hay una secuencia de numeración activa configurada para esta sucursal y tipo de muestra.');
                    }

                    // Find next available sequence code
                    $currentMonth = now()->format('m');
                    $currentYear = now()->format('Y');
                    do {
                        $paddedSeq = str_pad($sequence->current_sequence, $sequence->fill ?? 4, '0', STR_PAD_LEFT);
                        $paddedMonth = str_pad($currentMonth, 2, '0', STR_PAD_LEFT);
                        $sequenceCode = $sequence->prefix.$sequence->separator.$paddedSeq.$sequence->separator.$paddedMonth.$sequence->separator.$currentYear;

                        $exists = Specimen::where('sequence_code', $sequenceCode)->exists();
                        if ($exists) {
                            $sequence->increment('current_sequence');
                        }
                    } while ($exists);

                    // Increment current sequence
                    $sequence->increment('current_sequence');
                }

                $assignedInBatch = [];
                SpecimenSequenceService::assertCodeAvailableOrFail($sequenceCode, $assignedInBatch, 'reserved_code');

                $specimenData = $validated;
                $autoReceivedAt = $request->has('auto_received_at')
                    ? $request->boolean('auto_received_at')
                    : true;
                $specimenData['auto_received_at'] = $autoReceivedAt;
                if ($autoReceivedAt) {
                    $specimenData['received_at'] = now();
                } else {
                    $specimenData['received_at'] = ! empty($validated['received_at'])
                        ? Carbon::parse($validated['received_at'])->format('Y-m-d 00:00:00')
                        : now();
                }
                unset(
                    $specimenData['reserved_code'],
                    $specimenData['quantity'],
                    $specimenData['amount'],
                    $specimenData['discount'],
                    $specimenData['payment_type'],
                    $specimenData['proof_of_payment'],
                    $specimenData['insumos'],
                    $specimenData['has_initial_payment'],
                    $specimenData['initial_payment_amount'],
                    $specimenData['initial_payment_type'],
                    $specimenData['payment_method_date'],
                    $specimenData['cash_value'],
                    $specimenData['check_number'],
                    $specimenData['check_value'],
                    $specimenData['card_last_4'],
                    $specimenData['card_value_charged'],
                    $specimenData['card_expiration'],
                    $specimenData['card_authorization_code'],
                    $specimenData['transfer_bank_id'],
                    $specimenData['transfer_value'],
                    $specimenData['transfer_authorization_code']
                );

                if ($request->hasFile('medical_order_file')) {
                    $path = $this->storeUploadedFile($request->file('medical_order_file'), 'medical_orders');
                    $specimenData['medical_order_file'] = $path;
                }

                $specimenData['sequence_code'] = $sequenceCode;
                $specimenData['location_id'] = $locationId;
                $specimenData['access_token'] = Str::random(32);
                $specimenData['delivery_token'] = Str::random(32);

                $specimen = Specimen::create($specimenData);

                if (! empty($validated['insumos'])) {
                    foreach ($validated['insumos'] as $insumo) {
                        $specimen->products()->attach($insumo['id'], [
                            'quantity' => $insumo['quantity'],
                            'price' => $insumo['price'],
                        ]);

                        $remaining = (int) $insumo['quantity'];
                        $inventories = Inventory::where('product', $insumo['id'])
                            ->where('active', true)
                            ->where('quantity', '>', 0)
                            ->orderBy('id', 'asc')
                            ->get();

                        $totalAvailableStock = $inventories->sum('quantity');

                        if ($totalAvailableStock < $remaining) {
                            $product = Product::find($insumo['id']);
                            throw new \Exception('Stock insuficiente para el insumo: '.($product ? $product->name : 'ID '.$insumo['id']).". Solicitado: {$remaining}, Disponible: {$totalAvailableStock}.");
                        }

                        foreach ($inventories as $inv) {
                            if ($remaining <= 0) {
                                break;
                            }

                            $before = $inv->quantity;
                            if ($inv->quantity >= $remaining) {
                                $inv->quantity -= $remaining;
                                $inv->save();

                                $this->logInventoryMovement($inv, -$remaining, $before, $inv->quantity);
                                $remaining = 0;
                            } else {
                                $subtracted = $inv->quantity;
                                $remaining -= $subtracted;
                                $inv->quantity = 0;
                                $inv->save();

                                $this->logInventoryMovement($inv, -$subtracted, $before, 0);
                            }
                        }
                    }
                }

                $maxOrder = PrioritySpecimenOrder::where('priority_id', $validated['priority_id'])->max('order') ?? 0;
                PrioritySpecimenOrder::create([
                    'priority_id' => $validated['priority_id'],
                    'specimen_id' => $specimen->id,
                    'order' => $maxOrder + 1,
                ]);

                $invoiceNumber = null;
                $fullInvoiceNumber = null;
                $caiRangeId = null;

                if (! $isCredit && $caiRange) {
                    do {
                        $nextNumber = $caiRange->last_used_number + 1;
                        $invoiceNumber = str_pad($nextNumber, 8, '0', STR_PAD_LEFT);
                        $fullInvoiceNumber = $caiRange->full_prefix.$invoiceNumber;

                        $exists = Invoice::where('full_invoice_number', $fullInvoiceNumber)->exists();
                        if ($exists) {
                            $caiRange->increment('last_used_number');
                            if ($caiRange->last_used_number >= $caiRange->end_number) {
                                $caiRange->update(['status' => 'exhausted']);
                                throw new \Exception('El rango CAI activo se ha agotado al buscar un número de factura disponible.');
                            }
                        }
                    } while ($exists);
                    $caiRangeId = $caiRange->id;
                }

                $proofOfPaymentPath = null;
                if ($validated['payment_type'] === 'credit') {
                    if ($request->boolean('has_initial_payment')) {
                        if (in_array($request->input('initial_payment_type'), ['credit card', 'bank transfer', 'check']) && $request->hasFile('proof_of_payment')) {
                            $proofOfPaymentPath = $this->storeUploadedFile($request->file('proof_of_payment'), 'proofs');
                        } else {
                            $proofOfPaymentPath = null;
                        }
                    } else {
                        $proofOfPaymentPath = null;
                    }
                } elseif ($request->hasFile('proof_of_payment')) {
                    $proofOfPaymentPath = $this->storeUploadedFile($request->file('proof_of_payment'), 'proofs');
                } elseif ($validated['payment_type'] === 'mixed') {
                    $proofOfPaymentPath = null;
                } else {
                    $proofOfPaymentPath = 'Efectivo';
                }

                $insumosTotal = 0.00;
                if (! empty($validated['insumos'])) {
                    foreach ($validated['insumos'] as $insumo) {
                        $insumosTotal += (float) $insumo['price'] * (int) $insumo['quantity'];
                    }
                }

                $amount = (float) $validated['amount'];
                $discount = (float) $validated['discount'];
                $subtotal = $amount - $discount;

                if ($validated['payment_type'] === 'mixed') {
                    InvoicePaymentService::validateTotal($request->input('payments', []), $subtotal);
                }

                if ($request->boolean('has_initial_payment') && (float) $validated['initial_payment_amount'] > $subtotal) {
                    throw ValidationException::withMessages([
                        'initial_payment_amount' => ['El monto del pago inicial no puede superar el total de la factura (L. '.number_format($subtotal, 2).').'],
                    ]);
                }

                $creditId = null;
                $initialPaymentAmount = 0.00;
                if ($validated['payment_type'] === 'credit') {
                    $initialPaymentAmount = $request->boolean('has_initial_payment') ? (float) $validated['initial_payment_amount'] : 0.00;
                    $credit = Credit::create([
                        'customer_id' => $specimen->customer,
                        'credit_amount' => $subtotal,
                        'amount_paid' => $initialPaymentAmount,
                        'amount_remaining' => $subtotal - $initialPaymentAmount,
                        'specimen_id' => $specimen->id,
                    ]);
                    $creditId = $credit->id;
                }

                $isCustomAmount = ! empty($validated['custom_amount_enabled']) && (float) ($validated['custom_amount'] ?? 0) > 0;
                $customAmountVal = $isCustomAmount ? (float) $validated['custom_amount'] : 0.00;
                $customAmountReasonVal = $isCustomAmount ? ($validated['custom_amount_reason'] ?? null) : null;

                $totalPaid = in_array($validated['payment_type'], ['cash', 'credit card', 'bank transfer', 'check', 'mixed']) ? $subtotal : $initialPaymentAmount;

                $qty = (int) ($validated['quantity'] ?? 1);
                $basePriceTotal = $amount - $customAmountVal;
                $unitPrice = $qty > 0 ? ($basePriceTotal / $qty) : $basePriceTotal;

                $individualCustomerId = ($request->boolean('has_individual_customer') && $request->filled('individual_customer_id'))
                    ? (int) $request->input('individual_customer_id')
                    : (int) $specimen->customer;

                $invoice = Invoice::create([
                    'full_invoice_number' => $fullInvoiceNumber,
                    'invoice_number' => $invoiceNumber,
                    'cai_range_id' => $caiRangeId,
                    'customer_id' => $specimen->customer,
                    'individual_customer_id' => $individualCustomerId,
                    'created_by_id' => auth()->id(),
                    'specimen_id' => $specimen->id,
                    'payment_type' => $validated['payment_type'],
                    'invoice_date' => $fullInvoiceNumber ? now() : null,
                    'credit_payment_id' => $creditId,
                    'quantity' => $qty,
                    'amount' => $unitPrice,
                    'discount' => $discount,
                    'subtotal' => $subtotal,
                    'exempt_amount' => max(0.00, $subtotal - $customAmountVal),
                    'tax_exempt_amount' => $customAmountVal,
                    'taxable_amount_15' => 0.00,
                    'taxable_amount_18' => 0.00,
                    'isv_15' => 0.00,
                    'isv_18' => 0.00,
                    'total' => $subtotal,
                    'total_paid' => $totalPaid,
                    'proof_of_payment' => $proofOfPaymentPath,
                    'invoice_file' => '',
                    'custom_amount' => $customAmountVal,
                    'custom_amount_reason' => $customAmountReasonVal,
                    'age_discount_type' => $validated['age_discount_type'] ?? null,
                    'age_discount_amount' => (float) ($validated['age_discount_amount'] ?? 0.00),
                    'payment_method_date' => $validated['payment_method_date'] ?? null,
                    'cash_value' => isset($validated['cash_value']) ? (float) $validated['cash_value'] : null,
                    'check_number' => $validated['check_number'] ?? null,
                    'check_value' => isset($validated['check_value']) ? (float) $validated['check_value'] : null,
                    'card_last_4' => $validated['card_last_4'] ?? null,
                    'card_value_charged' => isset($validated['card_value_charged']) ? (float) $validated['card_value_charged'] : null,
                    'card_expiration' => $validated['card_expiration'] ?? null,
                    'card_authorization_code' => $validated['card_authorization_code'] ?? null,
                    'transfer_bank_id' => $validated['transfer_bank_id'] ?? null,
                    'transfer_value' => isset($validated['transfer_value']) ? (float) $validated['transfer_value'] : null,
                    'transfer_authorization_code' => $validated['transfer_authorization_code'] ?? null,
                ]);

                if ($invoice->payment_type === 'mixed') {
                    InvoicePaymentService::savePayments($invoice, $request->input('payments', []), $request);
                }

                $calculatedItems = [];
                $settingsMap = Setting::all()->pluck('setting_value', 'setting_key')->toArray();

                if ($request->has('examinations') && is_array($request->input('examinations')) && count($request->input('examinations')) > 0) {
                    $examItems = $request->input('examinations');
                    $examIds = array_filter(array_column($examItems, 'examination_id'));
                    if (count($examIds) > 0) {
                        $specimen->examinations()->sync($examIds);
                    }

                    foreach ($examItems as $item) {
                        if (empty($item['examination_id'])) {
                            continue;
                        }
                        $calcItem = InvoiceCalculationService::calculateItem($item, null, $settingsMap);
                        $calculatedItems[] = $calcItem;

                        InvoiceSpecimen::create(array_merge($calcItem, [
                            'invoice_id' => $invoice->id,
                            'specimen_id' => $specimen->id,
                            'is_group' => false,
                            'group_id' => null,
                            'credit_id' => $creditId,
                            'is_paid' => $validated['payment_type'] !== 'credit',
                            'quantity_paid' => $validated['payment_type'] !== 'credit' ? $calcItem['quantity'] : 0,
                        ]));
                    }
                } else {
                    if ($specimen->specimen_type_examination) {
                        $specimen->examinations()->sync([$specimen->specimen_type_examination]);
                    }

                    $legacyItem = [
                        'examination_id' => $specimen->specimen_type_examination,
                        'quantity' => $qty,
                        'amount' => $unitPrice,
                        'selected_price' => null,
                        'custom_specimen_price' => $customAmountVal,
                        'additional_discount_enabled' => false,
                        'additional_discount' => 0.00,
                        'age_discount_type' => $validated['age_discount_type'] ?? null,
                        'age_discount_amount' => (float) ($validated['age_discount_amount'] ?? 0.00),
                    ];
                    $calcItem = InvoiceCalculationService::calculateItem($legacyItem, null, $settingsMap);
                    $calculatedItems[] = $calcItem;

                    InvoiceSpecimen::create(array_merge($calcItem, [
                        'invoice_id' => $invoice->id,
                        'specimen_id' => $specimen->id,
                        'is_group' => false,
                        'group_id' => null,
                        'credit_id' => $creditId,
                        'is_paid' => $validated['payment_type'] !== 'credit',
                        'quantity_paid' => $validated['payment_type'] !== 'credit' ? $qty : 0,
                    ]));
                }

                // Consolidate totals and update Invoice header
                $insumosTotal = (float) ($insumosTotalVal ?? 0.0);
                $customExtra = $isCustomAmount ? $customAmountVal : 0.0;
                $consolidated = InvoiceCalculationService::calculateConsolidatedTotals($calculatedItems, $insumosTotal, $customExtra);
                $invoice->update($consolidated);

                if (! $isCredit && $caiRange) {
                    $caiRange->increment('last_used_number');
                    if ($caiRange->last_used_number >= $caiRange->end_number) {
                        $caiRange->update(['status' => 'exhausted']);
                    }
                }

                try {
                    app(InvoicePdfService::class)->generateAndStoreInvoice($invoice);
                } catch (\Throwable $e) {
                    Log::warning('Error generating specimen invoice PDF: '.$e->getMessage());
                }
            });
        } catch (\Throwable $e) {
            if (SpecimenSequenceService::isSequenceCodeUniqueViolation($e)) {
                $conflictingCode = SpecimenSequenceService::extractConflictingCodeFromException($e)
                    ?? ($validated['reserved_code'] ?? null);

                throw ValidationException::withMessages([
                    'reserved_code' => [SpecimenSequenceService::duplicateCodeMessage($conflictingCode)],
                ]);
            }

            throw $e;
        }

        // Enviar notificación de WhatsApp al paciente
        try {
            $customer = Customer::find($specimen->customer);
            if ($customer) {
                $link = route('specimens.show-public', [
                    'specimen_code' => $specimen->sequence_code,
                    'token' => $specimen->access_token,
                ]);
                $patientName = $customer->name;
                $message = "Hola, {$patientName}. Su muestra con código {$specimen->sequence_code} ha sido registrada en Patolab. Puede ver el progreso de su análisis en el siguiente enlace: {$link}";

                $phone = $customer->phone;
                $cleanPhone = preg_replace('/\D/', '', $phone);
                if (strlen($cleanPhone) === 8) {
                    $cleanPhone = '504'.$cleanPhone;
                }

                // All messages will be sent to +504 3366-6885 while testing
                if (config('app.env') !== 'production') {
                    $cleanPhone = '50433666885';
                }

                if (! empty($cleanPhone)) {
                    $whatsapp = app(WhatsAppService::class);
                    $whatsapp->sendText($cleanPhone, $message);
                }

                Log::info('Mensaje enviado: '.$message);

            }
        } catch (\Exception $e) {
            Log::error('Error enviando notificación de WhatsApp: '.$e->getMessage());
        }

        $responseData = [
            'success' => 'Muestra y factura creadas con éxito.',
            'new_specimen_id' => $specimen->id,
            'new_invoice_id' => $invoice->id,

            'new_invoice_url' => asset('storage/'.$invoice->invoice_file),
        ];

        if ($paymentInvoice) {
            $responseData['new_payment_invoice_url'] = asset('storage/'.$paymentInvoice->invoice_file);
        }

        return redirect()->back()->with($responseData);
    }

    public function update(Request $request, Specimen $specimen)
    {
        Gate::authorize('specimens.edit');
        $validated = $request->validate([
            'customer' => 'required|exists:customers,id',
            'has_individual_customer' => 'nullable|boolean',
            'individual_customer_id' => 'nullable|exists:customers,id',
            'specimen_type' => 'required|exists:specimen_type,id',
            'reserved_code' => 'nullable|string|unique:specimen,sequence_code,'.$specimen->id,
            'specimen_type_examination' => 'required|exists:specimen_type_examination,id',
            'specimen_category' => 'required|exists:specimen_category,id',
            'referrer' => 'required|exists:referrers,id',
            'anatomic_site' => 'nullable|string|max:255',
            'diagnosis' => 'nullable|string',
            'clinical_notes' => 'nullable|string',
            'status' => 'required|string',
            'priority_id' => 'required|exists:priorities,id',
            'sample_collection_date' => 'nullable|date',
            'auto_received_at' => 'nullable|boolean',
            'received_at' => 'nullable|date',
            'is_manual_delivery_date_intern_enabled' => 'nullable|boolean',
            'delivery_date_intern_unit' => 'nullable|in:minutes,hours,days,weeks',
            'delivery_date_intern_quantity' => 'nullable|integer|min:0',
            'is_manual_delivery_date_enabled' => 'nullable|boolean',
            'delivery_date_unit' => 'nullable|in:minutes,hours,days,weeks',
            'delivery_date_quantity' => 'nullable|integer|min:0',
            'medical_order_file' => [
                'nullable',
                'file',
                'mimes:pdf,jpg,jpeg,png,webp,gif',
                function ($attribute, $value, $fail) {
                    if ($value instanceof UploadedFile) {
                        $mime = $value->getMimeType();
                        $isImage = str_starts_with($mime, 'image/');
                        $sizeInKb = $value->getSize() / 1024;
                        if ($isImage) {
                            if ($sizeInKb > 10240) {
                                $fail('El archivo de imagen no debe superar los 10 MB.');
                            }
                        } else {
                            if ($sizeInKb > 30720) {
                                $fail('El archivo de orden médica no debe superar los 30 MB.');
                            }
                        }
                    }
                },
            ],
            'payment_type' => 'nullable|in:cash,credit card,bank transfer,check,credit,mixed',
            'payments' => 'nullable|array',
            'payments.*.payment_method' => 'required_with:payments|in:cash,credit card,bank transfer,check',
            'payments.*.amount' => 'required_with:payments|numeric|min:0.01',
            'payments.*.payment_date' => 'nullable|date',
            'payments.*.check_number' => 'nullable|string|max:100',
            'payments.*.card_last_4' => 'nullable|string|max:10',
            'payments.*.card_expiration' => 'nullable|string|max:10',
            'payments.*.card_authorization_code' => 'nullable|string|max:100',
            'payments.*.transfer_bank_id' => 'nullable|exists:banks,id',
            'payments.*.transfer_authorization_code' => 'nullable|string|max:100',
            'payments.*.proof_of_payment' => 'nullable',
            'has_initial_payment' => $request->input('payment_type') === 'credit' ? 'nullable|boolean' : 'nullable',
            'initial_payment_amount' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|numeric|min:0.01' : 'nullable|numeric|min:0',
            'initial_payment_type' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|in:cash,credit card,bank transfer,check' : 'nullable',
            'payment_method_date' => 'nullable|date',
            'cash_value' => 'nullable|numeric|min:0',
            'check_number' => 'nullable|string|max:255',
            'check_value' => 'nullable|numeric|min:0',
            'card_last_4' => 'nullable|string|max:4',
            'card_value_charged' => 'nullable|numeric|min:0',
            'card_expiration' => 'nullable|string|max:10',
            'card_authorization_code' => 'nullable|string|max:255',
            'transfer_bank_id' => 'nullable|exists:banks,id',
            'transfer_value' => 'nullable|numeric|min:0',
            'transfer_authorization_code' => 'nullable|string|max:255',
            'proof_of_payment' => [
                'nullable',
                'file',
                'mimes:pdf,jpg,jpeg,png,webp,gif',
                function ($attribute, $value, $fail) {
                    if ($value instanceof UploadedFile) {
                        $mime = $value->getMimeType();
                        $isImage = str_starts_with($mime, 'image/');
                        $sizeInKb = $value->getSize() / 1024;
                        if ($isImage) {
                            if ($sizeInKb > 10240) {
                                $fail('El archivo de comprobante no debe superar los 10 MB.');
                            }
                        } else {
                            if ($sizeInKb > 30720) {
                                $fail('El archivo de comprobante no debe superar los 30 MB.');
                            }
                        }
                    }
                },
            ],
            'regenerate_pdf' => 'nullable|boolean',
            'quantity' => 'nullable|integer|min:1',
            'amount' => 'nullable|numeric|min:0',
            'discount' => 'nullable|numeric|min:0',
            'custom_amount_enabled' => 'nullable|boolean',
            'custom_amount' => 'nullable|numeric|min:0',
            'custom_amount_reason' => 'nullable|string|max:255',
            'age_discount_type' => 'nullable|string|in:third,fourth',
            'age_discount_amount' => 'nullable|numeric|min:0',
            'examinations' => 'nullable|array',
            'insumos' => 'nullable|array',
            'insumos.*.id' => 'required|exists:products,id',
            'insumos.*.quantity' => 'required|integer|min:1',
            'insumos.*.price' => 'required|numeric|min:0',
        ], [
            'reserved_code.unique' => SpecimenSequenceService::duplicateCodeMessage(':input'),
        ]);

        $group = $specimen->group ?? ($specimen->group_id ? SpecimenGroup::find($specimen->group_id) : null);
        $invoice = $group ? $group->invoice : $specimen->invoiceRelation;

        if ($invoice) {
            $oldPaymentType = $invoice->payment_type;
            $newPaymentType = $request->input('payment_type');

            if ($oldPaymentType === 'credit' && in_array($newPaymentType, ['credit card', 'bank transfer', 'check'])) {
                if (! $request->hasFile('proof_of_payment')) {
                    throw ValidationException::withMessages([
                        'proof_of_payment' => ['El archivo de comprobante de pago es requerido al cambiar de crédito.'],
                    ]);
                }
            }
        }

        if ($request->hasFile('medical_order_file')) {
            if ($specimen->medical_order_file) {
                Storage::disk('public')->delete($specimen->medical_order_file);
            }
            $path = $this->storeMedicalOrder($request->file('medical_order_file'));
            $validated['medical_order_file'] = $path;
        } else {
            unset($validated['medical_order_file']);
        }

        $oldPriorityId = $specimen->priority_id;

        try {
            DB::transaction(function () use ($specimen, &$validated, $oldPriorityId, $request) {
                $oldSpecimenType = (int) $specimen->specimen_type;
                $newSpecimenType = (int) $validated['specimen_type'];

                if ($oldSpecimenType !== $newSpecimenType) {
                    $sequenceCode = $validated['reserved_code'] ?? null;
                    if (! $sequenceCode) {
                        $locationId = $specimen->location_id;
                        if (! $locationId) {
                            if ($specimen->invoiceRelation && $specimen->invoiceRelation->caiRange) {
                                $locationId = $specimen->invoiceRelation->caiRange->location_id;
                            } else {
                                $caiRange = CaiRange::where('status', 'active')->first();
                                $locationId = $caiRange ? $caiRange->location_id : null;
                            }
                        }

                        if ($locationId) {
                            $sequence = Sequence::where('location_id', $locationId)
                                ->where('specimen_type', $newSpecimenType)
                                ->where('active', true)
                                ->lockForUpdate()
                                ->first();

                            if (! $sequence) {
                                throw new \Exception('No hay una secuencia de numeración activa configurada para esta sucursal y tipo de muestra.');
                            }

                            $currentMonth = now()->format('m');
                            $currentYear = now()->format('Y');
                            do {
                                $paddedSeq = str_pad($sequence->current_sequence, $sequence->fill ?? 4, '0', STR_PAD_LEFT);
                                $paddedMonth = str_pad($currentMonth, 2, '0', STR_PAD_LEFT);
                                $sequenceCode = $sequence->prefix.$sequence->separator.$paddedSeq.$sequence->separator.$paddedMonth.$sequence->separator.$currentYear;

                                $exists = Specimen::where('sequence_code', $sequenceCode)->exists();
                                if ($exists) {
                                    $sequence->increment('current_sequence');
                                }
                            } while ($exists);

                            $sequence->increment('current_sequence');
                            $validated['location_id'] = $locationId;
                        }
                    }

                    if ($sequenceCode) {
                        $assignedInBatch = [];
                        SpecimenSequenceService::assertCodeAvailableOrFail($sequenceCode, $assignedInBatch, 'reserved_code', $specimen->id);
                        $validated['sequence_code'] = $sequenceCode;
                    }
                }

                $oldSpecimenExam = (int) $specimen->specimen_type_examination;
                $newSpecimenExam = (int) $validated['specimen_type_examination'];

                if ($specimen->report_id && ($oldSpecimenType !== $newSpecimenType || $oldSpecimenExam !== $newSpecimenExam)) {
                    $request->validate([
                        'template_id' => 'required|exists:specimen_type_templates,id',
                    ]);

                    $template = SpecimenTypeTemplate::where('id', $request->template_id)
                        ->where('specimen_type_id', $newSpecimenType)
                        ->where('specimen_type_examination_id', $newSpecimenExam)
                        ->where(function ($query) {
                            $query->where('user_id', auth()->id())
                                ->orWhereExists(function ($q) {
                                    $q->select(DB::raw(1))
                                        ->from('user_templates_permissions')
                                        ->whereColumn('user_templates_permissions.template_id', 'specimen_type_templates.id')
                                        ->where('user_templates_permissions.shared_with_id', auth()->id());
                                });
                        })
                        ->first();

                    if (! $template) {
                        throw ValidationException::withMessages([
                            'template_id' => ['La plantilla seleccionada no es válida o no tienes permisos para usarla.'],
                        ]);
                    }

                    $report = SpecimenReport::find($specimen->report_id);
                    if ($report) {
                        $report->update([
                            'macroscopy_html' => $template->macroscopy_html ?? '',
                            'microscopy_html' => $template->microscopy_html ?? '',
                            'diagnosis_html' => $template->diagnosis_html ?? '',
                            'clinical_details_html' => $template->clinical_details_html ?? '',
                            'comments_notes_html' => $template->comments_notes_html ?? '',
                            'protocols_html' => $template->protocols_html ?? '',
                            'legend_html' => $template->legend_html ?? '',
                            'open_text_html' => $template->open_text_html ?? '',
                            'open_text_label' => $template->open_text_label ?? 'Texto Libre',
                            'addendum_html' => $template->addendum_html ?? '',
                            'sections_order' => $template->sections_order ?? null,
                            'headings_toggles' => $template->headings_toggles ?? null,
                        ]);

                        DB::table('specimen_reports')->where('id', $report->id)->update([
                            'yjs_macroscopy_state' => null,
                            'yjs_microscopy_state' => null,
                            'yjs_diagnosis_state' => null,
                            'yjs_report_date_state' => null,
                            'yjs_clinical_details_state' => null,
                            'yjs_comments_notes_state' => null,
                            'yjs_protocols_state' => null,
                            'yjs_legend_state' => null,
                            'yjs_open_text_state' => null,
                            'yjs_addendum_state' => null,
                        ]);
                    }
                }

                if ($request->has('auto_received_at')) {
                    $autoReceivedAt = $request->boolean('auto_received_at');
                    $validated['auto_received_at'] = $autoReceivedAt;
                    if ($autoReceivedAt) {
                        $autoDate = $specimen->getAutomaticReceivedAt() ?? now();
                        $validated['received_at'] = $autoDate;
                        if ($specimen->report_id) {
                            SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $autoDate->format('Y-m-d')]);
                        }
                    } else {
                        if (! empty($validated['received_at'])) {
                            $dateStr = substr($validated['received_at'], 0, 10);
                            $validated['received_at'] = $dateStr.' 00:00:00';
                            if ($specimen->report_id) {
                                SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $dateStr]);
                            }
                        }
                    }
                } elseif ($request->has('received_at')) {
                    if (! empty($validated['received_at'])) {
                        $dateStr = substr($validated['received_at'], 0, 10);
                        $validated['received_at'] = $dateStr.' 00:00:00';
                        if ($specimen->report_id) {
                            SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $dateStr]);
                        }
                    }
                }

                if (isset($validated['status']) && $validated['status'] !== $specimen->status) {
                    $isTerminal = in_array($specimen->status, ['finalized', 'delivered', 'cancelled']);
                    $canEditStatus = $isTerminal
                        ? ($request->user() && $request->user()->can('specimens.manage_finalized_status'))
                        : ($request->user() && ($request->user()->can('specimens.manage_status') || $request->user()->can('specimens.manage_finalized_status')));

                    if ($canEditStatus) {
                        $statusService = app(SpecimenStatusService::class);
                        $statusService->transition($specimen, $validated['status'], [
                            'user' => $request->user(),
                            'cancellation_reason' => $request->input('cancellation_reason') ?? null,
                        ]);
                    }
                }
                unset($validated['status']);

                $specimen->update($validated);

                if ($request->has('examinations') && is_array($request->input('examinations')) && count($request->input('examinations')) > 0) {
                    $examItems = $request->input('examinations');
                    $examIds = array_filter(array_column($examItems, 'examination_id'));
                    if (count($examIds) > 0) {
                        $specimen->examinations()->sync($examIds);
                    }
                } else {
                    if (isset($validated['specimen_type_examination'])) {
                        $specimen->examinations()->sync([$validated['specimen_type_examination']]);
                    }
                }

                if ($oldPriorityId != $validated['priority_id']) {
                    PrioritySpecimenOrder::where('specimen_id', $specimen->id)
                        ->where('priority_id', '!=', $validated['priority_id'])
                        ->delete();

                    $maxOrder = PrioritySpecimenOrder::where('priority_id', $validated['priority_id'])->max('order') ?? 0;
                    PrioritySpecimenOrder::updateOrCreate(
                        ['priority_id' => $validated['priority_id'], 'specimen_id' => $specimen->id],
                        ['order' => $maxOrder + 1]
                    );
                }

                // Payment type logic & Invoice items recalculation
                $invoice = $specimen->is_group && $specimen->group
                    ? $specimen->group->invoice
                    : $specimen->invoiceRelation;

                if ($invoice && $request->has('examinations') && is_array($request->input('examinations')) && count($request->input('examinations')) > 0) {
                    $examItems = $request->input('examinations');
                    InvoiceSpecimen::where('invoice_id', $invoice->id)->where('specimen_id', $specimen->id)->delete();

                    $calculatedItems = [];
                    $settingsMap = Setting::all()->pluck('setting_value', 'setting_key')->toArray();
                    $creditId = $invoice->credit_payment_id;

                    foreach ($examItems as $item) {
                        if (empty($item['examination_id'])) {
                            continue;
                        }
                        $calcItem = InvoiceCalculationService::calculateItem($item, null, $settingsMap);
                        $calculatedItems[] = $calcItem;

                        InvoiceSpecimen::create(array_merge($calcItem, [
                            'invoice_id' => $invoice->id,
                            'specimen_id' => $specimen->id,
                            'is_group' => (bool) $specimen->is_group,
                            'group_id' => $specimen->is_group ? $specimen->group_id : null,
                            'credit_id' => $creditId,
                            'is_paid' => $invoice->payment_type !== 'credit',
                            'quantity_paid' => $invoice->payment_type !== 'credit' ? $calcItem['quantity'] : 0,
                        ]));
                    }

                    $insumosTotal = 0.00;
                    if (! empty($validated['insumos'])) {
                        foreach ($validated['insumos'] as $insumo) {
                            $insumosTotal += (float) $insumo['price'] * (int) $insumo['quantity'];
                        }
                    }

                    $isCustomAmount = ! empty($request->input('custom_amount_enabled')) && (float) ($request->input('custom_amount') ?? 0) > 0;
                    $customAmountVal = $isCustomAmount ? (float) $request->input('custom_amount') : 0.00;
                    $customAmountReasonVal = $isCustomAmount ? ($request->input('custom_amount_reason') ?? null) : null;

                    if ($specimen->is_group && $specimen->group) {
                        $allGroupInvoiceItems = InvoiceSpecimen::where('invoice_id', $invoice->id)->get()->map(function ($row) {
                            return [
                                'quantity' => $row->quantity,
                                'amount' => (float) $row->amount,
                                'discount' => (float) $row->discount,
                                'subtotal' => (float) $row->subtotal,
                            ];
                        })->toArray();

                        $groupInsumosTotal = 0.00;
                        foreach ($specimen->group->specimens as $grpSpec) {
                            foreach ($grpSpec->products as $prod) {
                                $groupInsumosTotal += (float) ($prod->pivot->price ?? $prod->price) * (int) ($prod->pivot->quantity ?? 1);
                            }
                        }

                        $customAmountVal = (float) ($invoice->custom_amount ?? 0.00);
                        $consolidated = InvoiceCalculationService::calculateConsolidatedTotals($allGroupInvoiceItems, $groupInsumosTotal, $customAmountVal);

                        $invoiceUpdateData = $consolidated;
                        if ($invoice->payment_type !== 'credit') {
                            $invoiceUpdateData['total_paid'] = $consolidated['total'];
                        }
                        $invoice->update($invoiceUpdateData);
                    } else {
                        $consolidated = InvoiceCalculationService::calculateConsolidatedTotals($calculatedItems, $insumosTotal, $customAmountVal);

                        $invoiceUpdateData = array_merge($consolidated, [
                            'custom_amount' => $customAmountVal,
                            'custom_amount_reason' => $customAmountReasonVal,
                            'age_discount_type' => $request->input('age_discount_type') ?? null,
                            'age_discount_amount' => (float) ($request->input('age_discount_amount') ?? 0.00),
                        ]);

                        if ($invoice->payment_type !== 'credit') {
                            $invoiceUpdateData['total_paid'] = $consolidated['total'];
                        }

                        $invoice->update($invoiceUpdateData);
                    }

                    if ($invoice->creditRelation) {
                        $initialPaymentAmount = (float) $invoice->creditRelation->amount_paid;
                        $invoice->creditRelation->update([
                            'credit_amount' => $consolidated['total'],
                            'amount_remaining' => max(0, $consolidated['total'] - $initialPaymentAmount),
                        ]);
                    }
                } elseif ($invoice && $request->has('amount')) {
                    $amount = (float) $request->input('amount');
                    $discount = (float) ($request->input('discount') ?? 0.00);
                    $subtotal = $amount - $discount;
                    $qty = (int) ($request->input('quantity') ?? 1);

                    $invoice->update([
                        'quantity' => $qty,
                        'amount' => $amount,
                        'discount' => $discount,
                        'subtotal' => $subtotal,
                        'exempt_amount' => $subtotal,
                        'tax_exempt_amount' => 0.00,
                        'total' => $subtotal,
                        'total_paid' => $invoice->payment_type !== 'credit' ? $subtotal : $invoice->total_paid,
                    ]);
                }

                if ($invoice && $request->filled('payment_type')) {
                    $newPaymentType = $request->input('payment_type');
                    $oldPaymentType = $invoice->payment_type;

                    if ($newPaymentType !== $oldPaymentType) {
                        if ($oldPaymentType === 'credit') {
                            $credit = $invoice->creditRelation;
                            if ($credit) {
                                $hasPayments = $credit->invoices()->where('invoice_type', 'credit payment')->exists();
                                if ($hasPayments) {
                                    throw ValidationException::withMessages([
                                        'payment_type' => ['No se puede cambiar el método de pago porque el crédito ya tiene pagos registrados.'],
                                    ]);
                                }
                                $credit->delete();
                            }
                        }
                    }

                    // File upload for proof of payment
                    $proofOfPaymentPath = $invoice->proof_of_payment;
                    if ($request->hasFile('proof_of_payment')) {
                        if ($proofOfPaymentPath && $proofOfPaymentPath !== 'Efectivo' && Storage::disk('public')->exists($proofOfPaymentPath)) {
                            Storage::disk('public')->delete($proofOfPaymentPath);
                        }
                        $proofOfPaymentPath = $this->storeUploadedFile($request->file('proof_of_payment'), 'proofs');
                    } elseif ($newPaymentType === 'cash') {
                        $proofOfPaymentPath = 'Efectivo';
                    }

                    if ($newPaymentType === 'credit') {
                        $initialPaymentAmount = $request->boolean('has_initial_payment') ? (float) $request->input('initial_payment_amount') : 0.00;

                        // Create or update credit
                        $credit = $invoice->creditRelation;
                        if ($credit) {
                            $credit->update([
                                'customer_id' => $validated['customer'],
                                'credit_amount' => $invoice->total,
                                'amount_paid' => $initialPaymentAmount,
                                'amount_remaining' => $invoice->total - $initialPaymentAmount,
                            ]);
                        } else {
                            $credit = Credit::create([
                                'customer_id' => $validated['customer'],
                                'credit_amount' => $invoice->total,
                                'amount_paid' => $initialPaymentAmount,
                                'amount_remaining' => $invoice->total - $initialPaymentAmount,
                                'specimen_id' => $specimen->id,
                                'is_group' => $specimen->is_group,
                                'group_id' => $specimen->group_id,
                            ]);
                        }

                        $invoice->update([
                            'payment_type' => 'credit',
                            'credit_payment_id' => $credit->id,
                            'total_paid' => $initialPaymentAmount,
                            'proof_of_payment' => $proofOfPaymentPath,
                            'payment_method_date' => $request->input('payment_method_date'),
                            'cash_value' => $request->input('initial_payment_type') === 'cash' ? $initialPaymentAmount : null,
                            'check_number' => $request->input('initial_payment_type') === 'check' ? $request->input('check_number') : null,
                            'check_value' => $request->input('initial_payment_type') === 'check' ? $initialPaymentAmount : null,
                            'card_last_4' => $request->input('initial_payment_type') === 'credit card' ? $request->input('card_last_4') : null,
                            'card_value_charged' => $request->input('initial_payment_type') === 'credit card' ? $initialPaymentAmount : null,
                            'card_expiration' => $request->input('initial_payment_type') === 'credit card' ? $request->input('card_expiration') : null,
                            'card_authorization_code' => $request->input('initial_payment_type') === 'credit card' ? $request->input('card_authorization_code') : null,
                            'transfer_bank_id' => $request->input('initial_payment_type') === 'bank transfer' ? $request->input('transfer_bank_id') : null,
                            'transfer_value' => $request->input('initial_payment_type') === 'bank transfer' ? $initialPaymentAmount : null,
                            'transfer_authorization_code' => $request->input('initial_payment_type') === 'bank transfer' ? $request->input('transfer_authorization_code') : null,
                            'exempt_amount' => $invoice->subtotal,
                            'tax_exempt_amount' => 0.00,
                            'taxable_amount_15' => 0.00,
                            'taxable_amount_18' => 0.00,
                            'isv_15' => 0.00,
                            'isv_18' => 0.00,
                        ]);

                        if ($newPaymentType === 'mixed') {
                            InvoicePaymentService::syncPayments($invoice, $request->input('payments', []), $request);
                        } else {
                            $invoice->payments()->delete();
                        }
                    } else {
                        $invoice->update([
                            'payment_type' => $newPaymentType,
                            'credit_payment_id' => null,
                            'total_paid' => $invoice->total,
                            'proof_of_payment' => $proofOfPaymentPath,
                            'payment_method_date' => $request->input('payment_method_date'),
                            'cash_value' => $newPaymentType === 'cash' ? $invoice->total : null,
                            'check_number' => $newPaymentType === 'check' ? $request->input('check_number') : null,
                            'check_value' => $newPaymentType === 'check' ? $invoice->total : null,
                            'card_last_4' => $newPaymentType === 'credit card' ? $request->input('card_last_4') : null,
                            'card_value_charged' => $newPaymentType === 'credit card' ? $invoice->total : null,
                            'card_expiration' => $newPaymentType === 'credit card' ? $request->input('card_expiration') : null,
                            'card_authorization_code' => $newPaymentType === 'credit card' ? $request->input('card_authorization_code') : null,
                            'transfer_bank_id' => $newPaymentType === 'bank transfer' ? $request->input('transfer_bank_id') : null,
                            'transfer_value' => $newPaymentType === 'bank transfer' ? $invoice->total : null,
                            'transfer_authorization_code' => $newPaymentType === 'bank transfer' ? $request->input('transfer_authorization_code') : null,
                            'exempt_amount' => $invoice->subtotal,
                            'tax_exempt_amount' => 0.00,
                            'taxable_amount_15' => 0.00,
                            'taxable_amount_18' => 0.00,
                            'isv_15' => 0.00,
                            'isv_18' => 0.00,
                        ]);

                        if ($newPaymentType === 'mixed') {
                            InvoicePaymentService::syncPayments($invoice, $request->input('payments', []), $request);
                        } else {
                            $invoice->payments()->delete();
                        }
                    }
                }

                // Sync invoice customer to match specimen's customer
                if ($invoice && ! $specimen->is_group && $invoice->customer_id != $validated['customer']) {
                    $invoice->update(['customer_id' => $validated['customer']]);
                    if ($invoice->credit_payment_id) {
                        $credit = Credit::find($invoice->credit_payment_id);
                        if ($credit) {
                            $credit->update(['customer_id' => $validated['customer']]);
                        }
                    }
                }

                if ($invoice && ! $specimen->is_group) {
                    $individualCustomerId = ($request->boolean('has_individual_customer') && $request->filled('individual_customer_id'))
                        ? (int) $request->input('individual_customer_id')
                        : (int) $validated['customer'];

                    $invoice->update([
                        'individual_customer_id' => $individualCustomerId,
                    ]);
                }
            });
        } catch (\Throwable $e) {
            if (SpecimenSequenceService::isSequenceCodeUniqueViolation($e)) {
                $conflictingCode = SpecimenSequenceService::extractConflictingCodeFromException($e)
                    ?? ($validated['reserved_code'] ?? null);

                throw ValidationException::withMessages([
                    'reserved_code' => [SpecimenSequenceService::duplicateCodeMessage($conflictingCode)],
                ]);
            }

            throw $e;
        }

        $group = $specimen->group ?? ($specimen->group_id ? SpecimenGroup::find($specimen->group_id) : null);
        $invoice = $group ? $group->invoice : $specimen->invoiceRelation;

        if ($request->boolean('regenerate_pdf', true) && $invoice) {
            try {
                app(InvoicePdfService::class)->generateAndStoreInvoice($invoice);
            } catch (\Exception $e) {
                \Log::warning('Error regenerating invoice PDF: '.$e->getMessage());
            }
        }

        return redirect()->back();
    }

    public function updateOrder(Request $request)
    {
        Gate::authorize('specimens.edit');
        $validated = $request->validate([
            'items' => 'required|array',
            'items.*.id' => 'required|integer|exists:specimen,id',
            'items.*.priority_id' => 'required|integer|exists:priorities,id',
            'items.*.order' => 'required|integer',
        ]);

        DB::transaction(function () use ($validated) {
            $touchedByPriority = [];

            foreach ($validated['items'] as $item) {
                $specimen = Specimen::find($item['id']);
                if ($specimen && $specimen->priority_id != $item['priority_id']) {
                    $specimen->update(['priority_id' => $item['priority_id']]);
                }

                PrioritySpecimenOrder::where('specimen_id', $item['id'])
                    ->where('priority_id', '!=', $item['priority_id'])
                    ->delete();

                PrioritySpecimenOrder::updateOrCreate(
                    ['priority_id' => $item['priority_id'], 'specimen_id' => $item['id']],
                    ['order' => $item['order']]
                );

                $priorityId = (int) $item['priority_id'];
                $touchedByPriority[$priorityId]['ids'][] = (int) $item['id'];
                $touchedByPriority[$priorityId]['max_order'] = max(
                    $touchedByPriority[$priorityId]['max_order'] ?? 0,
                    (int) $item['order']
                );
            }

            // Re-sequence any unloaded specimens in touched priority columns so they remain ordered after loaded items.
            foreach ($touchedByPriority as $priorityId => $meta) {
                $remainingOrders = PrioritySpecimenOrder::where('priority_id', $priorityId)
                    ->whereNotIn('specimen_id', $meta['ids'])
                    ->orderBy('order', 'asc')
                    ->get();

                $nextOrder = $meta['max_order'] + 1;
                foreach ($remainingOrders as $orderRow) {
                    if ($orderRow->order < $nextOrder) {
                        $orderRow->update(['order' => $nextOrder]);
                    }
                    $nextOrder = max($nextOrder, $orderRow->order) + 1;
                }
            }
        });

        return redirect()->back();
    }

    public function destroy(Specimen $specimen)
    {
        Gate::authorize('specimens.delete');
        $specimen->update(['active' => false]);

        return redirect()->back();
    }

    /**
     * Optimiza y almacena una imagen de orden médica como JPG, o almacena un PDF directamente.
     */
    protected function storeMedicalOrder(UploadedFile $file): string
    {
        return app(ImageOptimizerService::class)->optimizeAndStore($file, 'medical_orders');
    }

    /**
     * Optimiza y almacena un archivo (imagen o PDF) en un directorio específico de storage/public.
     */
    protected function storeUploadedFile(UploadedFile $file, string $folder): string
    {
        return app(ImageOptimizerService::class)->optimizeAndStore($file, $folder);
    }

    /**
     * Convierte un valor numérico a su representación en palabras en español con centavos.
     */
    protected function numberToSpanishWords(float $number): string
    {
        $amount = number_format($number, 2, '.', '');
        $parts = explode('.', $amount);
        $integerPart = (int) $parts[0];
        $decimalPart = $parts[1];

        if ($integerPart === 0) {
            $integerWords = 'CERO';
        } else {
            $integerWords = $this->numberToSpanishWordsHelper($integerPart);
        }

        return $integerWords.' CON '.$decimalPart.'/100';
    }

    protected function numberToSpanishWordsHelper(int $number): string
    {
        $units = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE'];
        $tens = ['', 'DIEZ', 'VEINTE', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
        $teens = ['DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISEIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE'];
        $twenties = ['VEINTE', 'VEINTIUNO', 'VEINTIDOS', 'VEINTITRES', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISEIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
        $hundreds = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

        if ($number < 10) {
            return $units[$number];
        }
        if ($number < 20) {
            return $teens[$number - 10];
        }
        if ($number < 30) {
            return $twenties[$number - 20];
        }
        if ($number < 100) {
            $ten = (int) ($number / 10);
            $unit = $number % 10;

            return $tens[$ten].($unit > 0 ? ' Y '.$units[$unit] : '');
        }
        if ($number < 1000) {
            if ($number === 100) {
                return 'CIEN';
            }
            $hundred = (int) ($number / 100);
            $remainder = $number % 100;

            return $hundreds[$hundred].($remainder > 0 ? ' '.$this->numberToSpanishWordsHelper($remainder) : '');
        }
        if ($number < 1000000) {
            $thousands = (int) ($number / 1000);
            $remainder = $number % 1000;
            $prefix = $thousands === 1 ? 'MIL' : $this->numberToSpanishWordsHelper($thousands).' MIL';

            return $prefix.($remainder > 0 ? ' '.$this->numberToSpanishWordsHelper($remainder) : '');
        }
        if ($number < 1000000000) {
            $millions = (int) ($number / 1000000);
            $remainder = $number % 1000000;
            $prefix = $millions === 1 ? 'UN MILLON' : $this->numberToSpanishWordsHelper($millions).' MILLONES';

            return $prefix.($remainder > 0 ? ' '.$this->numberToSpanishWordsHelper($remainder) : '');
        }

        return '';
    }

    /**
     * Registra un movimiento de inventario cuando se descuentan insumos de una muestra.
     */
    private function logInventoryMovement(Inventory $inventory, $quantityAdded, $before, $after)
    {
        InventoryMovement::create([
            'inventory_name' => $inventory->productRelation->name,
            'inventory' => $inventory->id,
            'storage_name' => $inventory->storageRelation->name,
            'storage' => $inventory->storage,
            'quantity_added' => $quantityAdded,
            'quantity_before_update' => $before,
            'quantity_after_update' => $after,
            'movement' => 'removed',
            'user_id' => Auth::id() ?? 1,
        ]);
    }

    public function assignUser(Request $request, Specimen $specimen)
    {
        Gate::authorize('specimens.manage');
        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'macroscopy_access' => 'nullable|boolean',
            'microscopy_access' => 'nullable|boolean',
        ]);

        $macroscopy = $request->boolean('macroscopy_access', false);
        $microscopy = $request->boolean('microscopy_access', false);

        AuditLog::$currentOrigin = 'pathologist-assignment';
        $specimenUser = SpecimenUser::where('specimen_id', $specimen->id)
            ->where('user_id', $validated['user_id'])
            ->first();

        if ($specimenUser) {
            $specimenUser->macroscopy_access = $macroscopy;
            $specimenUser->microscopy_access = $microscopy;
            $specimenUser->assigned_by = Auth::id();
            $isDirty = $specimenUser->isDirty();
            $specimenUser->save();

            if (! $isDirty) {
                AuditLog::create([
                    'audit_session_code' => substr(str_replace('-', '', (string) Str::uuid()), 0, 24),
                    'action' => 'update',
                    'table' => 'specimen_user',
                    'row_id' => $specimenUser->id,
                    'column' => 'assigned_by',
                    'old_value' => (string) $specimenUser->assigned_by,
                    'new_value' => (string) Auth::id(),
                    'user' => Auth::id(),
                    'origin' => AuditLog::$currentOrigin,
                ]);
            }
        } else {
            SpecimenUser::create([
                'specimen_id' => $specimen->id,
                'user_id' => $validated['user_id'],
                'macroscopy_access' => $macroscopy,
                'microscopy_access' => $microscopy,
                'assigned_by' => Auth::id(),
            ]);
        }
        AuditLog::$currentOrigin = 'system';

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Patólogo asignado con éxito.',
                'users' => $specimen->fresh()->users,
                'collaborators' => $specimen->fresh()->collaborators,
            ]);
        }

        return redirect()->back()->with('success', 'Patólogo asignado con éxito.');
    }

    public function unassignUser(Request $request, Specimen $specimen)
    {
        Gate::authorize('specimens.manage');
        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
        ]);

        AuditLog::$currentOrigin = 'pathologist-unassignment';
        $specimenUser = SpecimenUser::where('specimen_id', $specimen->id)
            ->where('user_id', $validated['user_id'])
            ->first();

        if ($specimenUser) {
            $specimenUser->delete();
        }
        AuditLog::$currentOrigin = 'system';

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Patólogo desasignado con éxito.',
                'users' => $specimen->fresh()->users,
                'collaborators' => $specimen->fresh()->collaborators,
            ]);
        }

        return redirect()->back()->with('success', 'Patólogo desasignado con éxito.');
    }

    public function assignCollaborator(Request $request, Specimen $specimen)
    {
        $isAssigned = $specimen->users()->where('user_id', auth()->id())->exists();
        if (! Gate::allows('specimens.manage') && ! $isAssigned) {
            abort(403, 'No tienes permiso para gestionar colaboradores en esta muestra.');
        }

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'macroscopy_access' => 'nullable|boolean',
            'microscopy_access' => 'nullable|boolean',
        ]);

        $macroscopy = $request->boolean('macroscopy_access', false);
        $microscopy = $request->boolean('microscopy_access', false);

        AuditLog::$currentOrigin = 'collaborator-assignment';
        $specimenCollaborator = SpecimenCollaborator::where('specimen_id', $specimen->id)
            ->where('user_id', $validated['user_id'])
            ->first();

        if ($specimenCollaborator) {
            $specimenCollaborator->macroscopy_access = $macroscopy;
            $specimenCollaborator->microscopy_access = $microscopy;
            $specimenCollaborator->assigned_by = Auth::id();
            $isDirty = $specimenCollaborator->isDirty();
            $specimenCollaborator->save();

            if (! $isDirty) {
                AuditLog::create([
                    'audit_session_code' => substr(str_replace('-', '', (string) Str::uuid()), 0, 24),
                    'action' => 'update',
                    'table' => 'specimen_collaborators',
                    'row_id' => $specimenCollaborator->id,
                    'column' => 'assigned_by',
                    'old_value' => (string) $specimenCollaborator->assigned_by,
                    'new_value' => (string) Auth::id(),
                    'user' => Auth::id(),
                    'origin' => AuditLog::$currentOrigin,
                ]);
            }
        } else {
            SpecimenCollaborator::create([
                'specimen_id' => $specimen->id,
                'user_id' => $validated['user_id'],
                'macroscopy_access' => $macroscopy,
                'microscopy_access' => $microscopy,
                'assigned_by' => Auth::id(),
            ]);
        }
        AuditLog::$currentOrigin = 'system';

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Colaborador asignado con éxito.',
                'users' => $specimen->fresh()->users,
                'collaborators' => $specimen->fresh()->collaborators,
            ]);
        }

        return redirect()->back()->with('success', 'Colaborador asignado con éxito.');
    }

    public function unassignCollaborator(Request $request, Specimen $specimen)
    {
        $isAssigned = $specimen->users()->where('user_id', auth()->id())->exists();
        if (! Gate::allows('specimens.manage') && ! $isAssigned) {
            abort(403, 'No tienes permiso para gestionar colaboradores en esta muestra.');
        }

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
        ]);

        AuditLog::$currentOrigin = 'collaborator-unassignment';
        $specimenCollaborator = SpecimenCollaborator::where('specimen_id', $specimen->id)
            ->where('user_id', $validated['user_id'])
            ->first();

        if ($specimenCollaborator) {
            $specimenCollaborator->delete();
        }
        AuditLog::$currentOrigin = 'system';

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Colaborador desasignado con éxito.',
                'users' => $specimen->fresh()->users,
                'collaborators' => $specimen->fresh()->collaborators,
            ]);
        }

        return redirect()->back()->with('success', 'Colaborador desasignado con éxito.');
    }

    public function changeStatus(Request $request, Specimen $specimen, SpecimenStatusService $statusService)
    {
        Gate::authorize('specimens.edit');

        $validated = $request->validate([
            'status' => 'required|string',
            'cancellation_reason' => 'nullable|string',
        ]);

        if ($validated['status'] === 'cancelled' && empty($validated['cancellation_reason'])) {
            $request->validate([
                'cancellation_reason' => 'required|string',
            ], [
                'cancellation_reason.required' => 'El motivo de cancelación es obligatorio.',
            ]);
        }

        $targetStatus = $validated['status'];

        try {
            $statusService->transition($specimen, $targetStatus, [
                'cancellation_reason' => $validated['cancellation_reason'] ?? null,
                'user' => $request->user(),
            ]);
        } catch (ValidationException $e) {
            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'message' => $e->getMessage(),
                    'errors' => $e->errors(),
                ], 422);
            }

            return redirect()->back()->withErrors($e->errors());
        }

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Estado de la muestra actualizado con éxito.',
                'specimen' => $specimen->fresh(),
            ]);
        }

        return redirect()->back()->with('success', 'Estado de la muestra actualizado con éxito.');
    }

    public function advanceStatus(Request $request, Specimen $specimen, SpecimenStatusService $statusService)
    {
        $user = $request->user();
        $isAssigned = DB::table('specimen_user')
            ->where('specimen_id', $specimen->id)
            ->where('user_id', $user->id)
            ->exists()
            || DB::table('specimen_collaborators')
                ->where('specimen_id', $specimen->id)
                ->where('user_id', $user->id)
                ->exists();

        if (! Gate::allows('specimens.edit') && ! ($isAssigned && Gate::allows('my_assignments.view'))) {
            abort(403, 'No tienes permiso para modificar el estado de esta muestra.');
        }

        $nextStatus = $statusService->getNextStatus($specimen);

        if (! $nextStatus) {
            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'message' => 'La muestra no tiene un siguiente estado al que avanzar.',
                ], 422);
            }

            return redirect()->back()->withErrors(['status' => 'La muestra no tiene un siguiente estado al que avanzar.']);
        }

        try {
            $statusService->transition($specimen, $nextStatus, [
                'user' => $user,
            ]);
        } catch (ValidationException $e) {
            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'message' => $e->getMessage(),
                    'errors' => $e->errors(),
                ], 422);
            }

            return redirect()->back()->withErrors($e->errors());
        }

        $meta = $statusService->getStatusMetadata($nextStatus);
        $message = "Muestra avanzada a '{$meta['label']}' con éxito.";

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => $message,
                'next_status' => $nextStatus,
                'specimen' => $specimen->fresh(),
            ]);
        }

        return redirect()->back()->with('success', $message);
    }

    public function bulkAction(Request $request)
    {
        $validated = $request->validate([
            'ids' => 'required|array',
            'ids.*' => 'integer|exists:specimen,id',
            'action' => 'required|string|in:change_status,change_priority,assign_pathologist,unassign_pathologist,delete,assign_collaborator,unassign_collaborator',
            'value' => 'nullable',
            'cancellation_reason' => 'nullable|string',
        ]);

        if ($request->input('action') === 'change_status' && $request->input('value') === 'cancelled') {
            $request->validate([
                'cancellation_reason' => 'required|string',
            ], [
                'cancellation_reason.required' => 'El motivo de cancelación es obligatorio.',
            ]);
        }

        $ids = $validated['ids'];
        $action = $validated['action'];
        $value = $validated['value'] ?? null;
        $cancellationReason = $validated['cancellation_reason'] ?? null;

        if ($action === 'change_status') {
            if (! Gate::allows('specimens.manage_status') && ! Gate::allows('specimens.manage_finalized_status')) {
                abort(403, 'No tienes permiso para modificar estados de muestras.');
            }
        } elseif ($action === 'change_priority') {
            Gate::authorize('specimens.edit');
        } elseif (in_array($action, ['assign_pathologist', 'unassign_pathologist'])) {
            Gate::authorize('specimens.manage');
        } elseif (in_array($action, ['assign_collaborator', 'unassign_collaborator'])) {
            $isAssignedToAll = true;
            if (! Gate::allows('specimens.manage')) {
                foreach ($ids as $id) {
                    $specimen = Specimen::find($id);
                    if (! $specimen || ! $specimen->users()->where('user_id', auth()->id())->exists()) {
                        $isAssignedToAll = false;
                        break;
                    }
                }
            }
            if (! Gate::allows('specimens.manage') && ! $isAssignedToAll) {
                abort(403, 'No tienes permiso para gestionar colaboradores en estas muestras.');
            }
        } elseif ($action === 'delete') {
            Gate::authorize('specimens.delete');
        }

        DB::transaction(function () use ($ids, $action, $value, $cancellationReason, $request) {
            if ($action === 'change_status') {
                $statusService = app(SpecimenStatusService::class);
                $user = $request->user();
                foreach ($ids as $id) {
                    $specimen = Specimen::find($id);
                    if ($specimen && $statusService->canTransitionTo($specimen, $value)) {
                        $isTerminal = in_array($specimen->status, ['finalized', 'delivered', 'cancelled']);
                        if ($isTerminal && $user && ! $user->can('specimens.manage_finalized_status')) {
                            continue;
                        }
                        if (! $isTerminal && $user && ! ($user->can('specimens.manage_status') || $user->can('specimens.manage_finalized_status'))) {
                            continue;
                        }
                        $statusService->transition($specimen, $value, [
                            'cancellation_reason' => $cancellationReason,
                            'user' => $user,
                        ]);
                    }
                }
            } elseif ($action === 'change_priority') {
                Specimen::whereIn('id', $ids)->update(['priority_id' => $value]);

                foreach ($ids as $id) {
                    PrioritySpecimenOrder::where('specimen_id', $id)
                        ->where('priority_id', '!=', $value)
                        ->delete();

                    $maxOrder = PrioritySpecimenOrder::where('priority_id', $value)->max('order') ?? 0;
                    PrioritySpecimenOrder::updateOrCreate(
                        ['priority_id' => $value, 'specimen_id' => $id],
                        ['order' => $maxOrder + 1]
                    );
                }
            } elseif ($action === 'assign_pathologist') {
                $macroscopy = request()->boolean('macroscopy_access', true);
                $microscopy = request()->boolean('microscopy_access', true);
                AuditLog::$currentOrigin = 'bulk-pathologist-assignment';
                foreach ($ids as $id) {
                    $specimenUser = SpecimenUser::where('specimen_id', $id)
                        ->where('user_id', $value)
                        ->first();

                    if ($specimenUser) {
                        $specimenUser->macroscopy_access = $macroscopy;
                        $specimenUser->microscopy_access = $microscopy;
                        $specimenUser->assigned_by = Auth::id();
                        $isDirty = $specimenUser->isDirty();
                        $specimenUser->save();

                        if (! $isDirty) {
                            AuditLog::create([
                                'audit_session_code' => substr(str_replace('-', '', (string) Str::uuid()), 0, 24),
                                'action' => 'update',
                                'table' => 'specimen_user',
                                'row_id' => $specimenUser->id,
                                'column' => 'assigned_by',
                                'old_value' => (string) $specimenUser->assigned_by,
                                'new_value' => (string) Auth::id(),
                                'user' => Auth::id(),
                                'origin' => AuditLog::$currentOrigin,
                            ]);
                        }
                    } else {
                        SpecimenUser::create([
                            'specimen_id' => $id,
                            'user_id' => $value,
                            'macroscopy_access' => $macroscopy,
                            'microscopy_access' => $microscopy,
                            'assigned_by' => Auth::id(),
                        ]);
                    }
                }
                AuditLog::$currentOrigin = 'system';
            } elseif ($action === 'unassign_pathologist') {
                AuditLog::$currentOrigin = 'bulk-pathologist-unassignment';
                foreach ($ids as $id) {
                    $specimenUser = SpecimenUser::where('specimen_id', $id)
                        ->where('user_id', $value)
                        ->first();

                    if ($specimenUser) {
                        $specimenUser->delete();
                    }
                }
                AuditLog::$currentOrigin = 'system';
            } elseif ($action === 'assign_collaborator') {
                $macroscopy = request()->boolean('macroscopy_access', false);
                $microscopy = request()->boolean('microscopy_access', false);
                AuditLog::$currentOrigin = 'bulk-collaborator-assignment';
                foreach ($ids as $id) {
                    $specimenCollaborator = SpecimenCollaborator::where('specimen_id', $id)
                        ->where('user_id', $value)
                        ->first();

                    if ($specimenCollaborator) {
                        $specimenCollaborator->macroscopy_access = $macroscopy;
                        $specimenCollaborator->microscopy_access = $microscopy;
                        $specimenCollaborator->assigned_by = Auth::id();
                        $isDirty = $specimenCollaborator->isDirty();
                        $specimenCollaborator->save();

                        if (! $isDirty) {
                            AuditLog::create([
                                'audit_session_code' => substr(str_replace('-', '', (string) Str::uuid()), 0, 24),
                                'action' => 'update',
                                'table' => 'specimen_collaborators',
                                'row_id' => $specimenCollaborator->id,
                                'column' => 'assigned_by',
                                'old_value' => (string) $specimenCollaborator->assigned_by,
                                'new_value' => (string) Auth::id(),
                                'user' => Auth::id(),
                                'origin' => AuditLog::$currentOrigin,
                            ]);
                        }
                    } else {
                        SpecimenCollaborator::create([
                            'specimen_id' => $id,
                            'user_id' => $value,
                            'macroscopy_access' => $macroscopy,
                            'microscopy_access' => $microscopy,
                            'assigned_by' => Auth::id(),
                        ]);
                    }
                }
                AuditLog::$currentOrigin = 'system';
            } elseif ($action === 'unassign_collaborator') {
                AuditLog::$currentOrigin = 'bulk-collaborator-unassignment';
                foreach ($ids as $id) {
                    $specimenCollaborator = SpecimenCollaborator::where('specimen_id', $id)
                        ->where('user_id', $value)
                        ->first();

                    if ($specimenCollaborator) {
                        $specimenCollaborator->delete();
                    }
                }
                AuditLog::$currentOrigin = 'system';
            } elseif ($action === 'delete') {
                Specimen::whereIn('id', $ids)->update(['active' => false]);
            }
        });

        if ($request->wantsJson()) {
            $updatedSpecimens = in_array($action, ['assign_pathologist', 'unassign_pathologist', 'assign_collaborator', 'unassign_collaborator'])
                ? Specimen::whereIn('id', $ids)->with(['users', 'collaborators'])->get()
                : null;

            return response()->json([
                'success' => true,
                'message' => 'Acción en bulk realizada con éxito.',
                'specimens' => $updatedSpecimens,
            ]);
        }

        return redirect()->back()->with('success', 'Acción en bulk realizada con éxito.');
    }

    public function showPublic(Request $request, $specimen_code)
    {
        $token = $request->query('token');
        if (! $token) {
            $token = $request->input('token');
        }

        $specimen = Specimen::where('sequence_code', $specimen_code)
            ->where('access_token', $token)
            ->where('active', true)
            ->with([
                'customerRelation',
                'type.activeStates',
                'examination',
                'specimenExaminations.examination',
                'category',
                'referrerRelation',
                'group',
                'report:id,is_positive',
            ])
            ->first();

        if (! $specimen) {
            $exists = Specimen::where('sequence_code', $specimen_code)
                ->where('active', true)
                ->exists();
            if ($exists) {
                abort(403, 'Acceso no autorizado o token inválido.');
            }
            abort(404, 'Muestra no encontrada.');
        }

        $justDelivered = false;
        $deliveryToken = $request->query('delivery_token') ?? $request->input('delivery_token');
        if ($deliveryToken && $specimen->delivery_token === $deliveryToken) {
            if ($specimen->status === 'finalized') {
                $specimen->update(['status' => 'delivered']);
                $specimen->refresh();
                $justDelivered = true;
            }
        }

        return Inertia::render('specimens/public-progress', [
            'specimen' => $specimen,
            'just_delivered' => $justDelivered,
        ]);
    }

    public function show(Specimen $specimen)
    {
        Gate::authorize('specimens.view');

        $specimen->load([
            'customerRelation',
            'type',
            'examination',
            'examinations',
            'specimenExaminations.examination',
            'category',
            'referrerRelation',
            'priority',
            'invoiceRelation.creditRelation',
            'invoiceRelation.transferBank',
            'invoiceRelation.caiRange',
            'invoiceRelation.invoiceSpecimens.examination',
            'users',
            'collaborators',
            'group.invoice.creditRelation',
            'group.invoice.transferBank',
            'group.invoice.caiRange',
            'group.invoice.invoiceSpecimens.examination',
            'report' => function ($query) {
                $query->select([
                    'id',
                    'report_code',
                    'report_file',
                    'report_date',
                    'finalization_date',
                    'auto_finalization_date',
                    'generated_at',
                    'report_validation_token',
                ]);
            },
            'cuttings.code',
            'workOrders.task',
            'workOrders.users',
            'cancelledBy',
        ]);

        return response()->json($specimen);
    }

    public function generateReport(Specimen $specimen)
    {
        Gate::authorize('specimens.edit');

        if (! $specimen->report) {
            return redirect()->back()->with('error', 'No hay reporte asociado a esta muestra.');
        }

        try {
            $specimen->report->ensureValidationQrCode();

            app(ReportPdfService::class)->generateAndStoreReport($specimen);

            return redirect()->back()->with('success', 'Reporte generado con éxito.');
        } catch (\Exception $e) {
            Log::error('Error generating report: '.$e->getMessage());

            return redirect()->back()->with('error', 'Error al generar el reporte: '.$e->getMessage());
        }
    }

    public function quickEditMetadata()
    {
        Gate::authorize('specimens.edit');

        return response()->json([
            'referrers' => Referrer::orderBy('name')->get(),
            'categories' => SpecimenCategory::orderBy('name')->get(),
            'priorities' => Priority::orderBy('order', 'desc')->get(),
        ]);
    }

    public function quickUpdate(Request $request, Specimen $specimen)
    {
        Gate::authorize('specimens.edit');

        $validated = $request->validate([
            'referrer' => 'required|exists:referrers,id',
            'specimen_category' => 'required|exists:specimen_category,id',
            'priority_id' => 'required|exists:priorities,id',
            'sample_collection_date' => 'nullable|date',
            'auto_received_at' => 'nullable|boolean',
            'received_at' => 'nullable|date',
            'status' => 'required|string|in:received,macroscopic_review,processing,microscopic_review,finalized,delivered,cancelled',
            'diagnosis' => 'nullable|string',
            'anatomic_site' => 'nullable|string|max:255',
            'clinical_notes' => 'nullable|string',
            'medical_order_file' => [
                'nullable',
                'file',
                'mimes:pdf,jpg,jpeg,png,webp,gif',
                function ($attribute, $value, $fail) {
                    if ($value instanceof UploadedFile) {
                        $mime = $value->getMimeType();
                        $isImage = str_starts_with($mime, 'image/');
                        $sizeInKb = $value->getSize() / 1024;
                        if ($isImage) {
                            if ($sizeInKb > 10240) {
                                $fail('El archivo de imagen no debe superar los 10 MB.');
                            }
                        } else {
                            if ($sizeInKb > 30720) {
                                $fail('El archivo de orden médica no debe superar los 30 MB.');
                            }
                        }
                    }
                },
            ],
        ]);

        if ($request->hasFile('medical_order_file')) {
            if ($specimen->medical_order_file) {
                Storage::disk('public')->delete($specimen->medical_order_file);
            }
            $path = $this->storeMedicalOrder($request->file('medical_order_file'));
            $validated['medical_order_file'] = $path;
        } else {
            unset($validated['medical_order_file']);
        }

        $oldPriorityId = $specimen->priority_id;

        DB::transaction(function () use ($specimen, $validated, $oldPriorityId, $request) {
            if ($request->has('auto_received_at')) {
                $autoReceivedAt = $request->boolean('auto_received_at');
                $validated['auto_received_at'] = $autoReceivedAt;
                if ($autoReceivedAt) {
                    $autoDate = $specimen->getAutomaticReceivedAt() ?? now();
                    $validated['received_at'] = $autoDate;
                    if ($specimen->report_id) {
                        SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $autoDate->format('Y-m-d')]);
                    }
                } else {
                    if (! empty($validated['received_at'])) {
                        $dateStr = substr($validated['received_at'], 0, 10);
                        $validated['received_at'] = $dateStr.' 00:00:00';
                        if ($specimen->report_id) {
                            SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $dateStr]);
                        }
                    }
                }
            } elseif ($request->has('received_at')) {
                if (! empty($validated['received_at'])) {
                    $dateStr = substr($validated['received_at'], 0, 10);
                    $validated['received_at'] = $dateStr.' 00:00:00';
                    if ($specimen->report_id) {
                        SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $dateStr]);
                    }
                }
            }

            if (isset($validated['status']) && $validated['status'] !== $specimen->status) {
                $isTerminal = in_array($specimen->status, ['finalized', 'delivered', 'cancelled']);
                $canEditStatus = $isTerminal
                    ? ($request->user() && $request->user()->can('specimens.manage_finalized_status'))
                    : ($request->user() && ($request->user()->can('specimens.manage_status') || $request->user()->can('specimens.manage_finalized_status')));

                if ($canEditStatus) {
                    $statusService = app(SpecimenStatusService::class);
                    $statusService->transition($specimen, $validated['status'], [
                        'user' => $request->user(),
                        'cancellation_reason' => $request->input('cancellation_reason') ?? null,
                    ]);
                }
            }
            unset($validated['status']);

            $specimen->update($validated);

            if ($oldPriorityId != $validated['priority_id']) {
                PrioritySpecimenOrder::where('specimen_id', $specimen->id)
                    ->where('priority_id', '!=', $validated['priority_id'])
                    ->delete();

                $maxOrder = PrioritySpecimenOrder::where('priority_id', $validated['priority_id'])->max('order') ?? 0;
                PrioritySpecimenOrder::updateOrCreate(
                    ['priority_id' => $validated['priority_id'], 'specimen_id' => $specimen->id],
                    ['order' => $maxOrder + 1]
                );
            }
        });

        return redirect()->back()->with('success', 'Muestra actualizada correctamente.');
    }

    public function reportEmailData(Specimen $specimen): JsonResponse
    {
        if (! Gate::check('specimens.view') && ! Gate::check('specimens.edit') && ! Gate::check('my_assignments.view') && ! Gate::check('report_editor.view')) {
            Gate::authorize('specimens.view');
        }

        $specimen->load(['customerRelation', 'referrerRelation', 'type', 'examination', 'report']);

        $customer = $specimen->customerRelation;
        $referrer = $specimen->referrerRelation;
        $report = $specimen->report;
        $type = $specimen->type;

        $requiresReport = $type ? (bool) $type->requires_report : true;
        $hasReportFile = $report && ! empty($report->report_file) && Storage::disk('public')->exists($report->report_file);

        $suggestedEmails = [];
        if (! empty($customer?->email)) {
            $suggestedEmails[] = [
                'email' => $customer->email,
                'label' => "Paciente ({$customer->name})",
                'type' => 'customer',
            ];
        }
        if (! empty($referrer?->email)) {
            $suggestedEmails[] = [
                'email' => $referrer->email,
                'label' => "Remitente / Médico ({$referrer->name})",
                'type' => 'referrer',
            ];
        }

        return response()->json([
            'specimen' => [
                'id' => $specimen->id,
                'sequence_code' => $specimen->sequence_code,
                'status' => $specimen->status,
                'status_color' => $specimen->status_color,
                'customer_name' => $customer?->name,
                'customer_email' => $customer?->email,
                'referrer_name' => $referrer?->name,
                'referrer_email' => $referrer?->email,
                'examination_name' => $specimen->examination?->name,
                'type_name' => $type?->name,
                'requires_report' => $requiresReport,
                'has_report_file' => $hasReportFile,
                'report_file_name' => $hasReportFile ? basename($report->report_file) : null,
                'report_file_url' => $hasReportFile ? '/storage/'.$report->report_file : null,
                'report_date' => $report?->report_date,
            ],
            'default_subject' => $requiresReport
                ? "Reporte Listo — {$specimen->sequence_code}"
                : "Muestra Finalizada — {$specimen->sequence_code}",
            'suggested_emails' => $suggestedEmails,
        ]);
    }

    public function sendReport(Request $request, Specimen $specimen, ResendService $resend): JsonResponse
    {
        if (! Gate::check('specimens.view') && ! Gate::check('specimens.edit') && ! Gate::check('my_assignments.view') && ! Gate::check('report_editor.view')) {
            Gate::authorize('specimens.view');
        }

        if (! in_array($specimen->status, ['finalized', 'delivered'])) {
            return response()->json([
                'message' => 'El reporte solo puede enviarse cuando la muestra esté finalizada o entregada.',
            ], 422);
        }

        $validated = $request->validate([
            'emails' => 'required|array|min:1',
            'emails.*' => 'required|email|max:255',
            'subject' => 'nullable|string|max:255',
            'custom_message' => 'nullable|string|max:2000',
        ], [
            'emails.required' => 'Debe ingresar al menos un correo electrónico destinatario.',
            'emails.min' => 'Debe ingresar al menos un correo electrónico destinatario.',
            'emails.*.email' => 'Uno o más correos electrónicos no tienen un formato válido.',
        ]);

        $specimen->load(['customerRelation', 'type', 'examination', 'report']);
        $requiresReport = $specimen->type ? (bool) $specimen->type->requires_report : true;

        if ($requiresReport) {
            if (! $specimen->report) {
                return response()->json([
                    'message' => 'No hay un reporte asociado a esta muestra.',
                ], 422);
            }

            if (! $specimen->report->report_file || ! Storage::disk('public')->exists($specimen->report->report_file)) {
                try {
                    $specimen->report->ensureValidationQrCode();
                    app(ReportPdfService::class)->generateAndStoreReport($specimen);
                    $specimen->refresh();
                } catch (\Exception $e) {
                    Log::error("Error generating report PDF before sending email: {$e->getMessage()}");

                    return response()->json([
                        'message' => 'No se pudo generar el archivo PDF del reporte: '.$e->getMessage(),
                    ], 500);
                }
            }
        }

        $attachments = [];
        if ($requiresReport && $specimen->report && $specimen->report->report_file) {
            $reportFile = $specimen->report->report_file;
            if (Storage::disk('public')->exists($reportFile)) {
                $attachments[] = [
                    'content' => base64_encode(Storage::disk('public')->get($reportFile)),
                    'filename' => "Reporte_{$specimen->sequence_code}.pdf",
                ];
            }
        }

        $customer = $specimen->customerRelation;
        $statusUrl = route('specimens.show-public', [
            'specimen_code' => $specimen->sequence_code,
            'token' => $specimen->access_token,
            'delivery_token' => $specimen->delivery_token,
        ]);

        $subject = ! empty($validated['subject'])
            ? $validated['subject']
            : ($requiresReport ? "Reporte Listo — {$specimen->sequence_code}" : "Muestra Finalizada — {$specimen->sequence_code}");

        $htmlContent = view('emails.specimen_finalized', [
            'specimen' => $specimen,
            'customer' => $customer ?? (object) ['name' => 'Estimado(a) Paciente / Cliente'],
            'statusUrl' => $statusUrl,
            'requiresReport' => $requiresReport,
            'customMessage' => $validated['custom_message'] ?? null,
        ])->render();

        $emails = array_values(array_unique($validated['emails']));
        $failedEmails = [];

        foreach ($emails as $email) {
            $sent = $resend->sendEmail($email, $subject, $htmlContent, $attachments);
            if (! $sent) {
                $failedEmails[] = $email;
            }
        }

        if (! empty($failedEmails) && count($failedEmails) === count($emails)) {
            return response()->json([
                'message' => 'No se pudo enviar el correo electrónico. Verifique la configuración del servicio.',
            ], 500);
        }

        if (! empty($failedEmails)) {
            return response()->json([
                'message' => 'El reporte se envió a algunos destinatarios, pero falló para: '.implode(', ', $failedEmails),
                'partial_success' => true,
                'failed_emails' => $failedEmails,
            ], 207);
        }

        $count = count($emails);

        return response()->json([
            'message' => $count === 1
                ? "Reporte enviado exitosamente a {$emails[0]}."
                : "Reporte enviado exitosamente a {$count} destinatarios.",
        ]);
    }

    public function commissionsPreview(Request $request, Specimen $specimen, CommissionService $commissionService): JsonResponse
    {
        $user = $request->user();
        $isAssigned = $specimen->users()->where('user_id', $user->id)->exists()
            || $specimen->collaborators()->where('user_id', $user->id)->exists();

        if (
            ! $user->can('specimens.finalize')
            && ! $user->can('specimens.manage_status')
            && ! $user->can('specimens.manage_finalized_status')
            && ! $user->can('user_commission_rules.view')
            && ! $user->can('user_commission_rules.create')
            && ! $user->can('user_commission_rules.edit')
            && ! $user->can('user_commissions.view_all')
            && ! $user->can('user_commissions.approve')
            && ! $user->can('payroll.view')
            && ! $user->can('payroll.manage')
            && ! $isAssigned
        ) {
            abort(403, 'No tienes permiso para ver la configuración de comisiones de esta muestra.');
        }

        $isPositive = $request->has('is_positive_cytology')
            ? $request->boolean('is_positive_cytology')
            : null;
        $forceRecalculate = $request->boolean('recalculate', false);

        return response()->json(
            $commissionService->buildApprovalPreview($specimen, $isPositive, $forceRecalculate, $user)
        );
    }

    public function approveCommissionsAndFinalize(
        Request $request,
        Specimen $specimen,
        CommissionService $commissionService,
        SpecimenStatusService $statusService
    ) {
        $user = $request->user();
        $shouldFinalize = $request->boolean('finalize', false);
        $shouldApproveAll = $request->boolean('approve_all', false);
        $hasExistingCommissions = $specimen->commissions_configured_at !== null || $specimen->commissions()->exists();

        if ($shouldFinalize && ! $user->can('specimens.finalize')) {
            abort(403, 'No tienes permiso para finalizar esta muestra.');
        }

        if ($shouldApproveAll && ! $user->can('user_commissions.approve')) {
            abort(403, 'No tienes permiso para aprobar las comisiones de esta muestra.');
        }

        $canCreate = $user->can('user_commission_rules.create') || $user->can('user_commission_rules.edit') || $user->can('payroll.manage');
        $canEdit = $user->can('user_commission_rules.edit') || $user->can('payroll.manage');

        if ($hasExistingCommissions && ! $canEdit) {
            abort(403, 'No tienes permiso para editar las comisiones de esta muestra.');
        }

        if (! $hasExistingCommissions && ! $canCreate) {
            abort(403, 'No tienes permiso para crear comisiones en esta muestra.');
        }

        $validated = $request->validate([
            'paid_base_amount' => 'nullable|numeric|min:0',
            'invoiced_base_amount' => 'nullable|numeric|min:0',
            'is_positive_cytology' => 'boolean',
            'finalize' => 'boolean',
            'approve_all' => 'boolean',
            'entries' => 'present|array',
            'entries.*.id' => 'nullable|integer',
            'entries.*.user_id' => 'required|exists:users,id',
            'entries.*.user_commission_rule_id' => 'nullable|exists:user_commission_rules,id',
            'entries.*.participant_role' => 'required|in:pathologist,collaborator',
            'entries.*.phase' => 'required|string|max:32',
            'entries.*.calculation_type' => 'required|in:none,fixed,percentage,mixed',
            'entries.*.fixed_amount' => 'nullable|numeric|min:0',
            'entries.*.percentage_value' => 'nullable|numeric|min:0|max:100',
            'entries.*.split_divisor' => 'nullable|integer|min:1|max:50',
            'entries.*.is_positive_cytology' => 'nullable|boolean',
            'entries.*.paid_base_amount' => 'nullable|numeric|min:0',
            'entries.*.notes' => 'nullable|string|max:500',
            'entries.*.save_as_rule' => 'nullable|boolean',
        ], [
            'entries.*.user_id.required' => 'Seleccione el colaborador o patólogo.',
            'entries.*.calculation_type.in' => 'Tipo de cálculo inválido.',
            'entries.*.percentage_value.max' => 'El porcentaje no puede superar el 100%.',
        ]);

        $canViewAll = $user->can('user_commissions.view_all');
        if (! $canViewAll) {
            foreach ($validated['entries'] as $entry) {
                if ((int) $entry['user_id'] !== (int) $user->id) {
                    abort(403, 'Solo puedes registrar o modificar tus propias comisiones.');
                }
            }
        }

        $resolvedAmounts = $commissionService->resolveSpecimenAmounts($specimen);
        $paidBaseAmount = isset($validated['paid_base_amount'])
            ? (float) $validated['paid_base_amount']
            : $resolvedAmounts['paid_amount'];
        $invoicedBaseAmount = isset($validated['invoiced_base_amount'])
            ? (float) $validated['invoiced_base_amount']
            : $resolvedAmounts['invoiced_amount'];

        try {
            $updatedSpecimen = DB::transaction(function () use (
                $specimen,
                $validated,
                $paidBaseAmount,
                $invoicedBaseAmount,
                $shouldFinalize,
                $shouldApproveAll,
                $canViewAll,
                $user,
                $commissionService,
                $statusService
            ) {
                $commissionService->saveForSpecimen(
                    $specimen,
                    $validated['entries'],
                    [
                        'paid_base_amount' => $paidBaseAmount,
                        'invoiced_base_amount' => $invoicedBaseAmount,
                        'is_positive_cytology' => (bool) ($validated['is_positive_cytology'] ?? false),
                    ],
                    $user,
                    approveAll: $shouldApproveAll,
                    restrictToActor: ! $canViewAll
                );

                $fresh = $specimen->fresh();
                if ($shouldFinalize && ! in_array($fresh->status, ['finalized', 'delivered'], true)) {
                    $fresh = $statusService->transition($fresh, 'finalized', ['user' => $user]);
                }

                return $fresh;
            });
        } catch (ValidationException $e) {
            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'message' => $e->getMessage(),
                    'errors' => $e->errors(),
                ], 422);
            }

            return redirect()->back()->withErrors($e->errors());
        }

        $message = match (true) {
            $shouldApproveAll && $shouldFinalize => 'Comisiones aprobadas y muestra finalizada con éxito.',
            $shouldApproveAll => 'Comisiones aprobadas con éxito.',
            $shouldFinalize => 'Comisiones guardadas y muestra finalizada con éxito.',
            ! $hasExistingCommissions => 'Comisiones creadas en estado pendiente de aprobación.',
            default => 'Comisiones actualizadas correctamente.',
        };

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => $message,
                'specimen' => $updatedSpecimen,
                'preview' => $commissionService->buildApprovalPreview($updatedSpecimen->fresh(), null, false, $user),
            ]);
        }

        return redirect()->back()->with('success', $message);
    }

    public function approveAllCommissions(
        Request $request,
        Specimen $specimen,
        CommissionService $commissionService
    ) {
        $user = $request->user();
        Gate::authorize('user_commissions.approve');

        $canModifyEntries = $user->can('user_commission_rules.edit')
            || $user->can('user_commission_rules.create')
            || $user->can('payroll.manage');

        if ($request->has('entries') && $canModifyEntries) {
            $validated = $request->validate([
                'paid_base_amount' => 'nullable|numeric|min:0',
                'invoiced_base_amount' => 'nullable|numeric|min:0',
                'is_positive_cytology' => 'boolean',
                'entries' => 'present|array',
                'entries.*.id' => 'nullable|integer',
                'entries.*.user_id' => 'required|exists:users,id',
                'entries.*.user_commission_rule_id' => 'nullable|exists:user_commission_rules,id',
                'entries.*.participant_role' => 'required|in:pathologist,collaborator',
                'entries.*.phase' => 'required|string|max:32',
                'entries.*.calculation_type' => 'required|in:none,fixed,percentage,mixed',
                'entries.*.fixed_amount' => 'nullable|numeric|min:0',
                'entries.*.percentage_value' => 'nullable|numeric|min:0|max:100',
                'entries.*.split_divisor' => 'nullable|integer|min:1|max:50',
                'entries.*.is_positive_cytology' => 'nullable|boolean',
                'entries.*.paid_base_amount' => 'nullable|numeric|min:0',
                'entries.*.notes' => 'nullable|string|max:500',
                'entries.*.save_as_rule' => 'nullable|boolean',
            ]);

            $resolvedAmounts = $commissionService->resolveSpecimenAmounts($specimen);

            $commissionService->saveForSpecimen(
                $specimen,
                $validated['entries'],
                [
                    'paid_base_amount' => isset($validated['paid_base_amount'])
                        ? (float) $validated['paid_base_amount']
                        : $resolvedAmounts['paid_amount'],
                    'invoiced_base_amount' => isset($validated['invoiced_base_amount'])
                        ? (float) $validated['invoiced_base_amount']
                        : $resolvedAmounts['invoiced_amount'],
                    'is_positive_cytology' => (bool) ($validated['is_positive_cytology'] ?? false),
                ],
                $user,
                approveAll: true
            );
        } else {
            $commissionService->approveAllForSpecimen($specimen, $user);
        }

        $fresh = $specimen->fresh();
        $message = 'Todas las comisiones de la muestra fueron aprobadas con éxito.';

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => $message,
                'specimen' => $fresh,
                'preview' => $commissionService->buildApprovalPreview($fresh, null, false, $user),
            ]);
        }

        return redirect()->back()->with('success', $message);
    }
}
