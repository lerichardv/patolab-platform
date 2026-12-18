<?php

namespace App\Http\Controllers;

use App\Jobs\SendSpecimenGroupEmailJob;
use App\Models\CaiRange;
use App\Models\Credit;
use App\Models\Customer;
use App\Models\Inventory;
use App\Models\InventoryMovement;
use App\Models\Invoice;
use App\Models\InvoiceSpecimen;
use App\Models\Location;
use App\Models\PrioritySpecimenOrder;
use App\Models\Product;
use App\Models\Sequence;
use App\Models\Setting;
use App\Models\Specimen;
use App\Models\SpecimenGroup;
use App\Models\SpecimenGroupCustomer;
use App\Models\SpecimenReport;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Services\InvoiceCalculationService;
use App\Services\InvoicePaymentService;
use App\Services\InvoicePdfService;
use App\Services\SpecimenSequenceService;
use App\Services\WhatsAppService;
use Carbon\Carbon;
use Illuminate\Http\File;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Spatie\Browsershot\Browsershot;

class SpecimenGroupController extends Controller
{
    public function store(Request $request)
    {
        if ($request->has('specimens') && is_string($request->input('specimens'))) {
            $decoded = json_decode($request->input('specimens'), true);
            if (is_array($decoded)) {
                $request->merge(['specimens' => $decoded]);
            }
        }

        $validated = $request->validate([
            'global_customer_id' => 'required|exists:customers,id',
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
            'has_initial_payment' => 'nullable|boolean',
            'initial_payment_amount' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|numeric|min:0.01' : 'nullable|numeric|min:0',
            'initial_payment_type' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|in:cash,credit card,bank transfer,check' : 'nullable',
            'custom_amount_enabled' => 'nullable|boolean',
            'custom_amount' => 'nullable|numeric|min:0',
            'custom_amount_reason' => 'nullable|string|max:255',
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
            ],

            // Validation of specimens array
            'specimens' => 'required|array|min:1',
            'specimens.*.customer' => 'required|exists:customers,id',
            'specimens.*.specimen_type' => 'required|exists:specimen_type,id',
            'specimens.*.reserved_code' => 'nullable|string|distinct|unique:specimen,sequence_code',
            'specimens.*.specimen_type_examination' => 'required',
            'specimens.*.specimen_category' => 'required|exists:specimen_category,id',
            'specimens.*.referrer' => 'required|exists:referrers,id',
            'specimens.*.anatomic_site' => 'nullable|string|max:255',
            'specimens.*.diagnosis' => 'nullable|string',
            'specimens.*.clinical_notes' => 'nullable|string',
            'specimens.*.status' => 'required|string',
            'specimens.*.priority_id' => 'required|exists:priorities,id',
            'specimens.*.sample_collection_date' => 'nullable|date',
            'specimens.*.auto_received_at' => 'nullable|boolean',
            'specimens.*.received_at' => 'nullable|date',
            'specimens.*.is_manual_delivery_date_intern_enabled' => 'nullable|boolean',
            'specimens.*.delivery_date_intern_unit' => 'nullable|in:minutes,hours,days,weeks',
            'specimens.*.delivery_date_intern_quantity' => 'nullable|integer|min:0',
            'specimens.*.is_manual_delivery_date_enabled' => 'nullable|boolean',
            'specimens.*.delivery_date_unit' => 'nullable|in:minutes,hours,days,weeks',
            'specimens.*.delivery_date_quantity' => 'nullable|integer|min:0',

            // Nested pricing config for each specimen
            'specimens.*.selected_price' => 'required|string',
            'specimens.*.custom_specimen_price' => 'nullable|numeric|min:0',
            'specimens.*.quantity' => 'required|integer|min:1',
            'specimens.*.age_discount_type' => 'nullable|string|in:third,fourth',
            'specimens.*.age_discount_amount' => 'nullable|numeric|min:0',
            'specimens.*.additional_discount_enabled' => 'nullable|boolean',
            'specimens.*.additional_discount' => 'nullable|numeric|min:0',

            // Nested itemized examinations
            'specimens.*.examinations' => 'nullable|array',
            'specimens.*.examinations.*.examination_id' => 'required|exists:specimen_type_examination,id',
            'specimens.*.examinations.*.quantity' => 'required|integer|min:1',
            'specimens.*.examinations.*.selected_price' => 'required|string',
            'specimens.*.examinations.*.custom_specimen_price' => 'nullable|numeric|min:0',
            'specimens.*.examinations.*.additional_discount_enabled' => 'nullable|boolean',
            'specimens.*.examinations.*.additional_discount' => 'nullable|numeric|min:0',
            'specimens.*.examinations.*.age_discount_type' => 'nullable|string|in:third,fourth',
            'specimens.*.examinations.*.age_discount_amount' => 'nullable|numeric|min:0',

            // Insumos for each specimen
            'specimens.*.insumos' => 'nullable|array',
            'specimens.*.insumos.*.id' => 'required|exists:products,id',
            'specimens.*.insumos.*.quantity' => 'required|integer|min:1',
            'specimens.*.insumos.*.price' => 'required|numeric|min:0',
        ], [
            'specimens.*.reserved_code.unique' => SpecimenSequenceService::duplicateCodeMessage(':input'),
            'specimens.*.reserved_code.distinct' => 'El código reservado (:input) está repetido en otra muestra de este grupo. Haga clic en el botón "Regenerar código" junto al código duplicado e intente guardar nuevamente.',
        ]);

        $group = null;
        $invoice = null;

        try {
            DB::transaction(function () use ($request, $validated, &$group, &$invoice) {
                $isCredit = $validated['payment_type'] === 'credit';
                $caiRange = CaiRange::where('status', 'active')->lockForUpdate()->first();
                if (! $caiRange && ! $isCredit) {
                    throw new \Exception('No hay un rango CAI activo configurado en el sistema.');
                }

                $defaultLocationId = Setting::where('setting_key', 'default_location_id')->value('setting_value');
                $locationId = $caiRange ? $caiRange->location_id : ($defaultLocationId ? (int) $defaultLocationId : (Location::first()?->id ?? 1));

                // Calculate overall totals from specimens
                $totalAmount = 0.00;
                $totalDiscount = 0.00;
                $totalQuantity = 0;
                $totalAgeDiscount = 0.00;
                $firstAgeDiscountType = null;
                $specimensData = $validated['specimens'];

                // Preload specimen type examinations with prices to optimize queries
                $examinationIds = collect($specimensData)->flatMap(function ($s) {
                    $examItems = ! empty($s['examinations']) && is_array($s['examinations']) ? $s['examinations'] : [];
                    if (! empty($examItems)) {
                        return array_column($examItems, 'examination_id');
                    }

                    return explode(',', $s['specimen_type_examination'] ?? '');
                })->filter()->unique()->toArray();
                $examinations = SpecimenTypeExamination::with('prices')->whereIn('id', $examinationIds)->get()->keyBy('id');

                $settingsMap = Setting::all()->pluck('setting_value', 'setting_key')->toArray();

                foreach ($specimensData as $specData) {
                    $examItems = ! empty($specData['examinations']) && is_array($specData['examinations']) ? $specData['examinations'] : [];
                    if (empty($examItems) && ! empty($specData['specimen_type_examination'])) {
                        $examIds = explode(',', $specData['specimen_type_examination']);
                        foreach ($examIds as $examId) {
                            if (is_numeric($examId)) {
                                $examItems[] = [
                                    'examination_id' => (int) $examId,
                                    'quantity' => (int) ($specData['quantity'] ?? 1),
                                    'selected_price' => $specData['selected_price'] ?? null,
                                    'custom_specimen_price' => $specData['custom_specimen_price'] ?? '0',
                                    'additional_discount_enabled' => $specData['additional_discount_enabled'] ?? false,
                                    'additional_discount' => $specData['additional_discount'] ?? '0',
                                    'age_discount_type' => $specData['age_discount_type'] ?? null,
                                    'age_discount_amount' => $specData['age_discount_amount'] ?? '0',
                                ];
                            }
                        }
                    }

                    foreach ($examItems as $item) {
                        if (empty($item['examination_id'])) {
                            continue;
                        }

                        $calcItem = InvoiceCalculationService::calculateItem($item, null, $settingsMap);

                        $qty = $calcItem['quantity'];
                        $basePrice = $calcItem['amount'];
                        $disc = $calcItem['discount'];
                        $ageDiscount = $calcItem['age_discount_amount'] ?? 0.00;

                        $totalAmount += $basePrice * $qty;
                        $totalDiscount += $disc;
                        $totalQuantity += $qty;
                        $totalAgeDiscount += $ageDiscount;

                        if (! empty($item['age_discount_type']) && ! $firstAgeDiscountType) {
                            $firstAgeDiscountType = $item['age_discount_type'];
                        }
                    }
                }

                // Add custom amount if enabled
                $isCustomAmount = ! empty($validated['custom_amount_enabled']) && (float) ($validated['custom_amount'] ?? 0) > 0;
                $customAmountVal = $isCustomAmount ? (float) $validated['custom_amount'] : 0.00;
                $customAmountReasonVal = $isCustomAmount ? ($validated['custom_amount_reason'] ?? null) : null;

                $subtotal = ($totalAmount + $customAmountVal) - $totalDiscount;
                if ($subtotal < 0) {
                    $subtotal = 0.00;
                }

                if ($request->boolean('has_initial_payment') && (float) $validated['initial_payment_amount'] > $subtotal) {
                    throw ValidationException::withMessages([
                        'initial_payment_amount' => ['El monto del pago inicial no puede superar el total de la factura (L. '.number_format($subtotal, 2).').'],
                    ]);
                }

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

                // Save proof of payment file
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

                // Credit management
                $creditId = null;
                $initialPaymentAmount = 0.00;
                $credit = null;
                if ($validated['payment_type'] === 'credit') {
                    $initialPaymentAmount = $request->boolean('has_initial_payment') ? (float) $validated['initial_payment_amount'] : 0.00;
                    $credit = Credit::create([
                        'customer_id' => $validated['global_customer_id'],
                        'credit_amount' => $subtotal,
                        'amount_paid' => $initialPaymentAmount,
                        'amount_remaining' => $subtotal - $initialPaymentAmount,
                        'specimen_id' => null,
                        'is_group' => true,
                        'group_id' => null,
                    ]);
                    $creditId = $credit->id;
                }

                $totalPaid = in_array($validated['payment_type'], ['cash', 'credit card', 'bank transfer', 'check', 'mixed']) ? $subtotal : $initialPaymentAmount;

                // Create primary Group Invoice
                $invoice = Invoice::create([
                    'full_invoice_number' => $fullInvoiceNumber,
                    'invoice_number' => $invoiceNumber,
                    'cai_range_id' => $caiRangeId,
                    'customer_id' => $validated['global_customer_id'],
                    'created_by_id' => auth()->id(),
                    'specimen_id' => null, // Left null since it is linked to a group
                    'payment_type' => $validated['payment_type'],
                    'invoice_date' => $fullInvoiceNumber ? now() : null,
                    'credit_payment_id' => $creditId,
                    'quantity' => $totalQuantity,
                    'amount' => $totalAmount,
                    'discount' => $totalDiscount,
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
                    'age_discount_type' => $firstAgeDiscountType,
                    'age_discount_amount' => $totalAgeDiscount,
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
                    'is_group' => true,
                    'group_id' => null, // Set in the next step
                ]);

                if ($invoice->payment_type === 'mixed') {
                    InvoicePaymentService::syncPayments($invoice, $request->input('payments', []), $request);
                } else {
                    $invoice->payments()->delete();
                }

                // Get Global Customer
                $globalCustomer = Customer::findOrFail($validated['global_customer_id']);

                // Create SpecimenGroup
                $groupName = $globalCustomer->name.' - '.count($specimensData).' Muestras';
                $group = SpecimenGroup::create([
                    'name' => $groupName,
                    'invoice_id' => $invoice->id,
                    'customer_id' => $globalCustomer->id,
                    'access_token' => Str::random(32),
                ]);

                // Update Invoice and Credit with group_id
                $invoice->update(['group_id' => $group->id]);
                if ($credit) {
                    $credit->update(['group_id' => $group->id]);
                }

                // Link Global Customer to Specimen Group
                SpecimenGroupCustomer::create([
                    'customer_id' => $globalCustomer->id,
                    'specimen_group_id' => $group->id,
                ]);

                // Create each specimen and its supplies
                $createdSpecimensDataForPdf = [];
                $calculatedItems = [];
                $assignedCodesInBatch = [];
                foreach ($specimensData as $index => $specData) {
                    $sequenceCode = $specData['reserved_code'] ?? null;
                    if (! $sequenceCode) {
                        $sequence = Sequence::where('location_id', $locationId)
                            ->where('specimen_type', $specData['specimen_type'])
                            ->where('active', true)
                            ->lockForUpdate()
                            ->first();

                        if (! $sequence) {
                            throw new \Exception('No hay una secuencia de numeración activa configurada para esta sucursal y tipo de muestra: '.$specData['specimen_type']);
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

                        $sequence->increment('current_sequence');
                    }

                    SpecimenSequenceService::assertCodeAvailableOrFail(
                        $sequenceCode,
                        $assignedCodesInBatch,
                        "specimens.{$index}.reserved_code"
                    );

                    // Handle medical order file if present
                    $medOrderPath = null;
                    $fileKey = "specimens.{$index}.medical_order_file";
                    $underscoreKey = "specimens_{$index}_medical_order_file";
                    $uploadedFile = $request->file($fileKey)
                        ?? ($request->allFiles()[$fileKey] ?? null)
                        ?? ($request->file($underscoreKey) ?? null)
                        ?? ($request->allFiles()[$underscoreKey] ?? null)
                        ?? ($specData['medical_order_file'] ?? null);
                    if ($uploadedFile instanceof UploadedFile) {
                        $medOrderPath = $this->storeUploadedFile($uploadedFile, 'medical_orders');
                    }

                    $examItems = ! empty($specData['examinations']) && is_array($specData['examinations']) ? $specData['examinations'] : [];
                    if (empty($examItems) && ! empty($specData['specimen_type_examination'])) {
                        $examIds = explode(',', $specData['specimen_type_examination']);
                        foreach ($examIds as $examId) {
                            if (is_numeric($examId)) {
                                $examItems[] = [
                                    'examination_id' => (int) $examId,
                                    'quantity' => (int) ($specData['quantity'] ?? 1),
                                    'selected_price' => $specData['selected_price'] ?? null,
                                    'custom_specimen_price' => $specData['custom_specimen_price'] ?? '0',
                                    'additional_discount_enabled' => $specData['additional_discount_enabled'] ?? false,
                                    'additional_discount' => $specData['additional_discount'] ?? '0',
                                    'age_discount_type' => $specData['age_discount_type'] ?? null,
                                    'age_discount_amount' => $specData['age_discount_amount'] ?? '0',
                                ];
                            }
                        }
                    }

                    $primaryExamId = ! empty($examItems[0]['examination_id'])
                        ? (int) $examItems[0]['examination_id']
                        : (is_numeric($specData['specimen_type_examination'] ?? null) ? (int) $specData['specimen_type_examination'] : null);

                    $specimen = Specimen::create([
                        'sequence_code' => $sequenceCode,
                        'customer' => $specData['customer'],
                        'specimen_type' => $specData['specimen_type'],
                        'specimen_type_examination' => $primaryExamId,
                        'specimen_category' => $specData['specimen_category'],
                        'referrer' => $specData['referrer'],
                        'anatomic_site' => $specData['anatomic_site'] ?? '',
                        'diagnosis' => $specData['diagnosis'] ?? '',
                        'clinical_notes' => $specData['clinical_notes'] ?? '',
                        'status' => $specData['status'],
                        'priority_id' => $specData['priority_id'],
                        'medical_order_file' => $medOrderPath,
                        'access_token' => Str::random(32),
                        'delivery_token' => Str::random(32),
                        'is_group' => true,
                        'group_id' => $group->id,
                        'location_id' => $locationId,
                        'sample_collection_date' => ! empty($specData['sample_collection_date'])
                            ? $specData['sample_collection_date']
                            : now()->toDateString(),
                        'auto_received_at' => array_key_exists('auto_received_at', $specData)
                            ? filter_var($specData['auto_received_at'], FILTER_VALIDATE_BOOLEAN)
                            : true,
                        'received_at' => (array_key_exists('auto_received_at', $specData) && ! filter_var($specData['auto_received_at'], FILTER_VALIDATE_BOOLEAN))
                            ? (! empty($specData['received_at']) ? Carbon::parse($specData['received_at'])->format('Y-m-d 00:00:00') : now())
                            : now(),
                        'is_manual_delivery_date_intern_enabled' => ! empty($specData['is_manual_delivery_date_intern_enabled']),
                        'delivery_date_intern_unit' => $specData['delivery_date_intern_unit'] ?? 'minutes',
                        'delivery_date_intern_quantity' => (int) ($specData['delivery_date_intern_quantity'] ?? 0),
                        'is_manual_delivery_date_enabled' => ! empty($specData['is_manual_delivery_date_enabled']),
                        'delivery_date_unit' => $specData['delivery_date_unit'] ?? 'minutes',
                        'delivery_date_quantity' => (int) ($specData['delivery_date_quantity'] ?? 0),
                    ]);

                    // Sync all examinations to specimen_examinations pivot table
                    $examIds = array_filter(array_column($examItems, 'examination_id'));
                    if (! empty($examIds)) {
                        $specimen->examinations()->sync($examIds);
                    }

                    // Process each examination item for this specimen into invoice_specimens
                    foreach ($examItems as $item) {
                        if (empty($item['examination_id'])) {
                            continue;
                        }

                        $calcItem = InvoiceCalculationService::calculateItem($item, null, $settingsMap);
                        $calculatedItems[] = $calcItem;

                        $itemQty = $calcItem['quantity'];
                        $isPaid = $validated['payment_type'] !== 'credit';
                        $qtyPaid = $isPaid ? $itemQty : 0;
                        if ($validated['payment_type'] === 'credit') {
                            $scaledSub = $calcItem['subtotal'];
                            if ($initialPaymentAmount >= $scaledSub) {
                                $isPaid = true;
                                $qtyPaid = $itemQty;
                                $initialPaymentAmount -= $scaledSub;
                            }
                        }

                        InvoiceSpecimen::create(array_merge($calcItem, [
                            'invoice_id' => $invoice->id,
                            'specimen_id' => $specimen->id,
                            'is_group' => true,
                            'group_id' => $group->id,
                            'credit_id' => $creditId,
                            'is_paid' => $isPaid,
                            'quantity_paid' => $qtyPaid,
                        ]));
                    }

                    // Create Kanban Order record
                    $maxOrder = PrioritySpecimenOrder::where('priority_id', $specData['priority_id'])->max('order') ?? 0;
                    PrioritySpecimenOrder::create([
                        'priority_id' => $specData['priority_id'],
                        'specimen_id' => $specimen->id,
                        'order' => $maxOrder + 1,
                    ]);

                    // Process insumos/supplies for this specimen
                    if (! empty($specData['insumos'])) {
                        foreach ($specData['insumos'] as $insumo) {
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

                    // Add to temporary list for PDF render
                    $typeName = SpecimenType::find($specData['specimen_type'])->name;
                    $examName = SpecimenTypeExamination::find($primaryExamId)?->name ?? 'Análisis';
                    $firstSpec = InvoiceSpecimen::where('invoice_id', $invoice->id)
                        ->where('specimen_id', $specimen->id)
                        ->first();
                    $firstExamCalc = $firstSpec ? [
                        'amount' => (float) $firstSpec->amount,
                        'discount' => (float) $firstSpec->discount,
                        'quantity' => (int) $firstSpec->quantity,
                    ] : ['amount' => 0, 'discount' => 0, 'quantity' => 1];

                    $createdSpecimensDataForPdf[] = [
                        'sequence_code' => $sequenceCode,
                        'exam_name' => $typeName.' - '.$examName,
                        'patient_name' => Customer::find($specData['customer'])->name,
                        'price' => $firstExamCalc['amount'] ?? 0,
                        'discount' => $firstExamCalc['discount'] ?? 0,
                        'age_discount_type' => $specData['age_discount_type'] ?? null,
                        'age_discount_amount' => (float) ($specData['age_discount_amount'] ?? 0.00),
                        'additional_discount_enabled' => ! empty($specData['additional_discount_enabled']),
                        'additional_discount' => (float) ($specData['additional_discount'] ?? 0.00),
                        'quantity' => $firstExamCalc['quantity'] ?? 1,
                    ];
                }

                // Consolidate totals across all calculated items and update Invoice header
                $consolidated = InvoiceCalculationService::calculateConsolidatedTotals($calculatedItems, 0.0, $customAmountVal);
                $invoice->update(array_merge($consolidated, [
                    'total_paid' => in_array($validated['payment_type'], ['cash', 'credit card', 'bank transfer', 'check']) ? $consolidated['total'] : $initialPaymentAmount,
                ]));

                // CAI tracking
                if (! $isCredit && $caiRange) {
                    $caiRange->increment('last_used_number');
                    if ($caiRange->last_used_number >= $caiRange->end_number) {
                        $caiRange->update(['status' => 'exhausted']);
                    }
                }

                try {
                    // Compile Group PDF Invoice
                    $invoice->load(['creditRelation']);
                    $totalWords = $this->numberToSpanishWords($invoice->total);
                    $customer = $globalCustomer;
                    $location = $caiRange ? Location::find($caiRange->location_id) : (Location::find($locationId) ?? Location::first());

                    // We pass the explicit specimens array to handle grouping inside layout
                    $htmlContent = view('pdf.invoice', [
                        'invoice' => $invoice,
                        'caiRange' => $caiRange,
                        'customer' => $customer,
                        'location' => $location,
                        'totalWords' => $totalWords,
                        'groupSpecimens' => $createdSpecimensDataForPdf,
                    ])->render();

                    $filename = 'invoice_'.$invoice->id.'_'.time().'.pdf';
                    $pdfPath = 'invoices/'.$filename;

                    $browsershot = Browsershot::html($htmlContent);

                    if (app()->environment('production')) {
                        $browsershot->setIncludePath(env('BROWSERSHOT_INCLUDE_PATH', '$PATH:/usr/local/bin:/usr/bin'))
                            ->setNodeBinary(env('BROWSERSHOT_NODE_BINARY', '/usr/local/bin/node'))
                            ->setNpmBinary(env('BROWSERSHOT_NPM_BINARY', '/usr/local/bin/npm'))
                            ->setChromePath(env('BROWSERSHOT_CHROME_PATH', '/usr/bin/google-chrome-stable'));
                    } elseif (env('PUPPETEER_EXECUTABLE_PATH')) {
                        $browsershot->setChromePath(env('PUPPETEER_EXECUTABLE_PATH'));
                    }

                    $pdfContent = $browsershot->addChromiumArguments([
                        'disable-crash-reporter',
                        'disable-dev-shm-usage',
                        'no-sandbox',
                    ])
                        ->noSandbox()
                        ->margins(10, 10, 10, 10)
                        ->format('A4')
                        ->pdf();

                    Storage::disk('public')->put($pdfPath, $pdfContent);
                    $invoice->update(['invoice_file' => $pdfPath]);
                } catch (\Throwable $e) {
                    Log::warning('Error generating specimen group invoice PDF: '.$e->getMessage());
                }
            });
        } catch (\Throwable $e) {
            if (SpecimenSequenceService::isSequenceCodeUniqueViolation($e)) {
                $conflictingCode = SpecimenSequenceService::extractConflictingCodeFromException($e);
                $errorKey = $this->resolveConflictingReservedCodeKey($validated['specimens'] ?? [], $conflictingCode);

                throw ValidationException::withMessages([
                    $errorKey => [SpecimenSequenceService::duplicateCodeMessage($conflictingCode)],
                ]);
            }

            throw $e;
        }

        // Enviar email del grupo de muestras al cliente principal
        try {
            SendSpecimenGroupEmailJob::dispatch($group, 'created');
        } catch (\Exception $e) {
            Log::error('Error despachando el Job de email del grupo de muestras: '.$e->getMessage());
        }

        // Enviar notificación de WhatsApp al paciente (cliente de facturación global)
        try {
            $customer = Customer::find($validated['global_customer_id']);
            if ($customer) {
                $link = route('specimen-groups.show-public', [
                    'id' => $group->id,
                    'token' => $group->access_token,
                ]);
                $patientName = $customer->name;
                $message = "Hola, {$patientName}. Su grupo de muestras ha sido registrado en Patolab. Puede ver el progreso de su análisis en el siguiente enlace: {$link}";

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
            }
        } catch (\Exception $e) {
            Log::error('Error enviando notificación de WhatsApp del grupo: '.$e->getMessage());
        }

        $responseData = [
            'success' => 'Grupo de muestras y factura creados con éxito.',
            'new_invoice_id' => $invoice->id,
            'new_invoice_url' => asset('storage/'.$invoice->invoice_file),
        ];

        return redirect()->back()->with($responseData);
    }

    public function addSpecimens(Request $request, SpecimenGroup $group)
    {
        if ($request->has('specimens') && is_string($request->input('specimens'))) {
            $decoded = json_decode($request->input('specimens'), true);
            if (is_array($decoded)) {
                $request->merge(['specimens' => $decoded]);
            }
        }

        $validated = $request->validate([
            'payment_type' => 'required|in:cash,credit card,bank transfer,check,credit',
            'has_initial_payment' => 'nullable|boolean',
            'initial_payment_amount' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|numeric|min:0.01' : 'nullable|numeric|min:0',
            'initial_payment_type' => ($request->input('payment_type') === 'credit' && $request->boolean('has_initial_payment')) ? 'required|in:cash,credit card,bank transfer,check' : 'nullable',
            'custom_amount_enabled' => 'nullable|boolean',
            'custom_amount' => 'nullable|numeric|min:0',
            'custom_amount_reason' => 'nullable|string|max:255',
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
            ],

            // Validation of specimens array
            'specimens' => 'required|array|min:1',
            'specimens.*.id' => 'nullable|exists:specimen,id',
            'specimens.*.customer' => 'required|exists:customers,id',
            'specimens.*.specimen_type' => 'required|exists:specimen_type,id',
            'specimens.*.reserved_code' => 'nullable|string|distinct|unique:specimen,sequence_code',
            'specimens.*.specimen_type_examination' => 'required',
            'specimens.*.specimen_category' => 'required|exists:specimen_category,id',
            'specimens.*.referrer' => 'required|exists:referrers,id',
            'specimens.*.anatomic_site' => 'nullable|string|max:255',
            'specimens.*.diagnosis' => 'nullable|string',
            'specimens.*.clinical_notes' => 'nullable|string',
            'specimens.*.status' => 'required|string',
            'specimens.*.priority_id' => 'required|exists:priorities,id',
            'specimens.*.sample_collection_date' => 'nullable|date',
            'specimens.*.auto_received_at' => 'nullable|boolean',
            'specimens.*.received_at' => 'nullable|date',
            'specimens.*.is_manual_delivery_date_intern_enabled' => 'nullable|boolean',
            'specimens.*.delivery_date_intern_unit' => 'nullable|in:minutes,hours,days,weeks',
            'specimens.*.delivery_date_intern_quantity' => 'nullable|integer|min:0',
            'specimens.*.is_manual_delivery_date_enabled' => 'nullable|boolean',
            'specimens.*.delivery_date_unit' => 'nullable|in:minutes,hours,days,weeks',
            'specimens.*.delivery_date_quantity' => 'nullable|integer|min:0',

            // Nested pricing config for each specimen
            'specimens.*.selected_price' => 'required|string',
            'specimens.*.custom_specimen_price' => 'nullable|numeric|min:0',
            'specimens.*.quantity' => 'required|integer|min:1',
            'specimens.*.age_discount_type' => 'nullable|string|in:third,fourth',
            'specimens.*.age_discount_amount' => 'nullable|numeric|min:0',
            'specimens.*.additional_discount_enabled' => 'nullable|boolean',
            'specimens.*.additional_discount' => 'nullable|numeric|min:0',

            // Nested itemized examinations
            'specimens.*.examinations' => 'nullable|array',
            'specimens.*.examinations.*.examination_id' => 'required|exists:specimen_type_examination,id',
            'specimens.*.examinations.*.quantity' => 'required|integer|min:1',
            'specimens.*.examinations.*.selected_price' => 'required|string',
            'specimens.*.examinations.*.custom_specimen_price' => 'nullable|numeric|min:0',
            'specimens.*.examinations.*.additional_discount_enabled' => 'nullable|boolean',
            'specimens.*.examinations.*.additional_discount' => 'nullable|numeric|min:0',
            'specimens.*.examinations.*.age_discount_type' => 'nullable|string|in:third,fourth',
            'specimens.*.examinations.*.age_discount_amount' => 'nullable|numeric|min:0',

            // Insumos for each specimen
            'specimens.*.insumos' => 'nullable|array',
            'specimens.*.insumos.*.id' => 'required|exists:products,id',
            'specimens.*.insumos.*.quantity' => 'required|integer|min:1',
            'specimens.*.insumos.*.price' => 'required|numeric|min:0',
        ], [
            'specimens.*.reserved_code.unique' => SpecimenSequenceService::duplicateCodeMessage(':input'),
            'specimens.*.reserved_code.distinct' => 'El código reservado (:input) está repetido en otra muestra de este grupo. Haga clic en el botón "Regenerar código" junto al código duplicado e intente guardar nuevamente.',
        ]);

        $invoice = $group->invoice;
        if (! $invoice) {
            throw new \Exception('No se encontró la factura de este grupo de muestras.');
        }

        if ($invoice->payment_type !== 'credit') {
            throw ValidationException::withMessages([
                'payment_type' => ['No se pueden agregar muestras a un grupo cuya factura no sea al crédito.'],
            ]);
        }

        $invoice->load('creditRelation');
        $credit = $invoice->creditRelation ?? Credit::where('group_id', $group->id)->first();

        $hasInvoiceNumber = ! empty($invoice->full_invoice_number) || ! empty($invoice->invoice_number);
        $isInvoiceGenerated = $credit && $credit->status === 'invoice generated';

        if ($hasInvoiceNumber || $isInvoiceGenerated) {
            throw ValidationException::withMessages([
                'payment_type' => ['No se pueden agregar más muestras a un crédito que ya cuenta con un número de factura asignado (#factura).'],
            ]);
        }

        if (! $credit || $credit->amount_remaining <= 0) {
            throw ValidationException::withMessages([
                'payment_type' => ['No se pueden agregar muestras a un grupo cuyo crédito ya esté completamente pagado.'],
            ]);
        }

        try {
            DB::transaction(function () use ($request, $validated, $group, $invoice) {
                $caiRange = $invoice->caiRange;

                $defaultLocationId = Setting::where('setting_key', 'default_location_id')->value('setting_value');
                $locationId = $caiRange ? $caiRange->location_id : ($defaultLocationId ? (int) $defaultLocationId : (Location::first()?->id ?? 1));

                // Calculate overall totals from specimens
                $totalAmount = 0.00;
                $totalDiscount = 0.00;
                $totalQuantity = 0;
                $totalAgeDiscount = 0.00;
                $firstAgeDiscountType = null;
                $specimensData = $validated['specimens'];

                // Preload specimen type examinations with prices to optimize queries
                $examinationIds = collect($specimensData)->pluck('specimen_type_examination')->unique()->toArray();
                $examinations = SpecimenTypeExamination::with('prices')->whereIn('id', $examinationIds)->get()->keyBy('id');

                $settingsMap = Setting::all()->pluck('setting_value', 'setting_key')->toArray();

                foreach ($specimensData as $specData) {
                    $qty = (int) ($specData['quantity'] ?? 1);

                    $exam = $examinations->get($specData['specimen_type_examination']);
                    $maxPrice = 0.00;
                    if ($exam && $exam->prices->isNotEmpty()) {
                        $maxPrice = (float) $exam->prices->max('amount');
                    }

                    $chosenPrice = $specData['selected_price'] === 'custom'
                        ? (float) ($specData['custom_specimen_price'] ?? 0.00)
                        : (float) $specData['selected_price'];

                    $basePrice = max($maxPrice, $chosenPrice);
                    $listPriceDiscount = max(0.00, $basePrice - $chosenPrice);

                    $ageDiscount = (float) ($specData['age_discount_amount'] ?? 0.00);
                    $additionalDiscount = ! empty($specData['additional_discount_enabled']) ? (float) ($specData['additional_discount'] ?? 0.00) : 0.00;

                    $totalAmount += $basePrice * $qty;
                    $totalDiscount += ($listPriceDiscount + $ageDiscount + $additionalDiscount) * $qty;
                    $totalQuantity += $qty;
                    $totalAgeDiscount += $ageDiscount * $qty;

                    if (! empty($specData['age_discount_type']) && ! $firstAgeDiscountType) {
                        $firstAgeDiscountType = $specData['age_discount_type'];
                    }
                }

                // Add custom amount if enabled
                $isCustomAmount = ! empty($validated['custom_amount_enabled']) && (float) ($validated['custom_amount'] ?? 0) > 0;
                $customAmountVal = $isCustomAmount ? (float) $validated['custom_amount'] : 0.00;
                $customAmountReasonVal = $isCustomAmount ? ($validated['custom_amount_reason'] ?? null) : null;

                $subtotal = ($totalAmount + $customAmountVal) - $totalDiscount;
                if ($subtotal < 0) {
                    $subtotal = 0.00;
                }

                if ($request->boolean('has_initial_payment') && (float) $validated['initial_payment_amount'] > $subtotal) {
                    throw ValidationException::withMessages([
                        'initial_payment_amount' => ['El monto del pago inicial no puede superar el total de la factura (L. '.number_format($subtotal, 2).').'],
                    ]);
                }

                // Save proof of payment file if uploaded
                $proofOfPaymentPath = $invoice->proof_of_payment;
                if ($request->hasFile('proof_of_payment')) {
                    $proofOfPaymentPath = $this->storeUploadedFile($request->file('proof_of_payment'), 'proofs');
                } elseif ($validated['payment_type'] === 'cash') {
                    $proofOfPaymentPath = 'Efectivo';
                } elseif ($validated['payment_type'] === 'credit' && ! $request->boolean('has_initial_payment')) {
                    $proofOfPaymentPath = null;
                }

                // Credit management
                $creditId = $invoice->credit_payment_id;
                $initialPaymentAmount = 0.00;
                $credit = null;

                if ($validated['payment_type'] === 'credit') {
                    $initialPaymentAmount = $request->boolean('has_initial_payment') ? (float) $validated['initial_payment_amount'] : 0.00;
                    if ($creditId) {
                        $credit = Credit::find($creditId);
                    }

                    if ($credit) {
                        $originalInitialPayment = (float) $invoice->total_paid;
                        $difference = $initialPaymentAmount - $originalInitialPayment;
                        $newAmountPaid = max(0.00, $credit->amount_paid + $difference);
                        $newAmountRemaining = max(0.00, $subtotal - $newAmountPaid);

                        $credit->update([
                            'credit_amount' => $subtotal,
                            'amount_paid' => $newAmountPaid,
                            'amount_remaining' => $newAmountRemaining,
                        ]);
                    } else {
                        $credit = Credit::create([
                            'customer_id' => $group->customer_id,
                            'credit_amount' => $subtotal,
                            'amount_paid' => $initialPaymentAmount,
                            'amount_remaining' => $subtotal - $initialPaymentAmount,
                            'specimen_id' => null,
                            'is_group' => true,
                            'group_id' => $group->id,
                        ]);
                        $creditId = $credit->id;
                    }
                } else {
                    if ($creditId) {
                        $credit = Credit::find($creditId);
                        if ($credit) {
                            InvoiceSpecimen::where('credit_id', $credit->id)->update(['credit_id' => null]);
                            $credit->delete();
                        }
                        $creditId = null;
                    }
                }

                $totalPaid = in_array($validated['payment_type'], ['cash', 'credit card', 'bank transfer', 'check', 'mixed']) ? $subtotal : $initialPaymentAmount;

                // Update primary Group Invoice
                $invoice->update([
                    'payment_type' => $validated['payment_type'],
                    'credit_payment_id' => $creditId,
                    'quantity' => $totalQuantity,
                    'amount' => $totalAmount,
                    'discount' => $totalDiscount,
                    'subtotal' => $subtotal,
                    'exempt_amount' => max(0.00, $subtotal - $customAmountVal),
                    'tax_exempt_amount' => $customAmountVal,
                    'total' => $subtotal,
                    'total_paid' => $totalPaid,
                    'proof_of_payment' => $proofOfPaymentPath,
                    'custom_amount' => $customAmountVal,
                    'custom_amount_reason' => $customAmountReasonVal,
                    'age_discount_type' => $firstAgeDiscountType,
                    'age_discount_amount' => $totalAgeDiscount,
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
                    InvoicePaymentService::syncPayments($invoice, $request->input('payments', []), $request);
                } else {
                    $invoice->payments()->delete();
                }
                $activeSpecimenIds = [];
                $createdSpecimensDataForPdf = [];
                $specimensData = $validated['specimens'];
                $calculatedItems = [];
                $assignedCodesInBatch = [];

                // Process specimens
                foreach ($specimensData as $index => $specData) {
                    if (! empty($specData['id'])) {
                        // Existing specimen
                        $specimen = Specimen::findOrFail($specData['id']);
                        if ((int) $specimen->group_id !== (int) $group->id) {
                            throw new \Exception("Muestra con ID {$specData['id']} no pertenece a este grupo.");
                        }

                        $examItems = ! empty($specData['examinations']) && is_array($specData['examinations']) ? $specData['examinations'] : [];
                        if (empty($examItems) && ! empty($specData['specimen_type_examination'])) {
                            $examIds = explode(',', $specData['specimen_type_examination']);
                            foreach ($examIds as $examId) {
                                if (is_numeric($examId)) {
                                    $examItems[] = [
                                        'examination_id' => (int) $examId,
                                        'quantity' => (int) ($specData['quantity'] ?? 1),
                                        'selected_price' => $specData['selected_price'] ?? null,
                                        'custom_specimen_price' => $specData['custom_specimen_price'] ?? '0',
                                        'additional_discount_enabled' => $specData['additional_discount_enabled'] ?? false,
                                        'additional_discount' => $specData['additional_discount'] ?? '0',
                                        'age_discount_type' => $specData['age_discount_type'] ?? null,
                                        'age_discount_amount' => $specData['age_discount_amount'] ?? '0',
                                    ];
                                }
                            }
                        }

                        $primaryExamId = ! empty($examItems[0]['examination_id'])
                            ? (int) $examItems[0]['examination_id']
                            : (is_numeric($specData['specimen_type_examination'] ?? null) ? (int) $specData['specimen_type_examination'] : null);

                        $updateFields = [
                            'specimen_type_examination' => $primaryExamId,
                        ];
                        if (isset($specData['specimen_category'])) {
                            $updateFields['specimen_category'] = $specData['specimen_category'];
                        }
                        if (isset($specData['priority_id'])) {
                            $updateFields['priority_id'] = $specData['priority_id'];
                        }
                        if (array_key_exists('sample_collection_date', $specData)) {
                            $updateFields['sample_collection_date'] = $specData['sample_collection_date'];
                        }
                        if (array_key_exists('auto_received_at', $specData)) {
                            $autoReceivedAt = filter_var($specData['auto_received_at'], FILTER_VALIDATE_BOOLEAN);
                            $updateFields['auto_received_at'] = $autoReceivedAt;
                            if ($autoReceivedAt) {
                                $autoDate = $specimen->getAutomaticReceivedAt() ?? now();
                                $updateFields['received_at'] = $autoDate;
                                if ($specimen->report_id) {
                                    SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $autoDate->format('Y-m-d')]);
                                }
                            } else {
                                if (! empty($specData['received_at'])) {
                                    $dateStr = substr($specData['received_at'], 0, 10);
                                    $updateFields['received_at'] = $dateStr.' 00:00:00';
                                    if ($specimen->report_id) {
                                        SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $dateStr]);
                                    }
                                }
                            }
                        } elseif (! empty($specData['received_at'])) {
                            $dateStr = substr($specData['received_at'], 0, 10);
                            $updateFields['received_at'] = $dateStr.' 00:00:00';
                            if ($specimen->report_id) {
                                SpecimenReport::where('id', $specimen->report_id)->update(['report_date' => $dateStr]);
                            }
                        }
                        if (array_key_exists('is_manual_delivery_date_intern_enabled', $specData)) {
                            $updateFields['is_manual_delivery_date_intern_enabled'] = ! empty($specData['is_manual_delivery_date_intern_enabled']);
                        }
                        if (isset($specData['delivery_date_intern_unit'])) {
                            $updateFields['delivery_date_intern_unit'] = $specData['delivery_date_intern_unit'];
                        }
                        if (array_key_exists('delivery_date_intern_quantity', $specData)) {
                            $updateFields['delivery_date_intern_quantity'] = (int) $specData['delivery_date_intern_quantity'];
                        }
                        if (array_key_exists('is_manual_delivery_date_enabled', $specData)) {
                            $updateFields['is_manual_delivery_date_enabled'] = ! empty($specData['is_manual_delivery_date_enabled']);
                        }
                        if (isset($specData['delivery_date_unit'])) {
                            $updateFields['delivery_date_unit'] = $specData['delivery_date_unit'];
                        }
                        if (array_key_exists('delivery_date_quantity', $specData)) {
                            $updateFields['delivery_date_quantity'] = (int) $specData['delivery_date_quantity'];
                        }

                        $specimen->update($updateFields);

                        $examIds = array_filter(array_column($examItems, 'examination_id'));
                        if (! empty($examIds)) {
                            $specimen->examinations()->sync($examIds);
                        }

                        // Delete obsolete InvoiceSpecimen records for this specimen
                        InvoiceSpecimen::where('invoice_id', $invoice->id)
                            ->where('specimen_id', $specimen->id)
                            ->whereNotIn('examination_id', $examIds)
                            ->delete();

                        // Update/Create InvoiceSpecimen rows
                        foreach ($examItems as $item) {
                            if (empty($item['examination_id'])) {
                                continue;
                            }

                            $calcItem = InvoiceCalculationService::calculateItem($item, null, $settingsMap);

                            $itemQty = $calcItem['quantity'];
                            $isPaid = $validated['payment_type'] !== 'credit';
                            $qtyPaid = $isPaid ? $itemQty : 0;
                            if ($validated['payment_type'] === 'credit') {
                                $scaledSub = $calcItem['subtotal'];
                                if ($initialPaymentAmount >= $scaledSub) {
                                    $isPaid = true;
                                    $qtyPaid = $itemQty;
                                    $initialPaymentAmount -= $scaledSub;
                                }
                            }

                            InvoiceSpecimen::updateOrCreate(
                                [
                                    'invoice_id' => $invoice->id,
                                    'specimen_id' => $specimen->id,
                                    'examination_id' => $item['examination_id'],
                                ],
                                array_merge($calcItem, [
                                    'credit_id' => $creditId,
                                    'group_id' => $group->id,
                                    'is_group' => true,
                                    'is_paid' => $isPaid,
                                    'quantity_paid' => $qtyPaid,
                                ])
                            );
                        }

                        $sequenceCode = $specimen->sequence_code;
                        if ($sequenceCode) {
                            $assignedCodesInBatch[] = $sequenceCode;
                        }
                        $activeSpecimenIds[] = $specimen->id;

                    } else {
                        // NEW specimen!
                        $sequenceCode = $specData['reserved_code'] ?? null;
                        if (! $sequenceCode) {
                            $sequence = Sequence::where('location_id', $locationId)
                                ->where('specimen_type', $specData['specimen_type'])
                                ->where('active', true)
                                ->lockForUpdate()
                                ->first();

                            if (! $sequence) {
                                throw new \Exception('No hay una secuencia de numeración activa configurada para esta sucursal y tipo de muestra: '.$specData['specimen_type']);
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
                        }

                        SpecimenSequenceService::assertCodeAvailableOrFail(
                            $sequenceCode,
                            $assignedCodesInBatch,
                            "specimens.{$index}.reserved_code"
                        );

                        $medOrderPath = null;
                        $fileKey = "specimens.{$index}.medical_order_file";
                        $underscoreKey = "specimens_{$index}_medical_order_file";
                        $uploadedFile = $request->file($fileKey)
                            ?? ($request->allFiles()[$fileKey] ?? null)
                            ?? ($request->file($underscoreKey) ?? null)
                            ?? ($request->allFiles()[$underscoreKey] ?? null)
                            ?? ($specData['medical_order_file'] ?? null);
                        if ($uploadedFile instanceof UploadedFile) {
                            $medOrderPath = $this->storeUploadedFile($uploadedFile, 'medical_orders');
                        }

                        $examItems = ! empty($specData['examinations']) && is_array($specData['examinations']) ? $specData['examinations'] : [];
                        if (empty($examItems) && ! empty($specData['specimen_type_examination'])) {
                            $examIds = explode(',', $specData['specimen_type_examination']);
                            foreach ($examIds as $examId) {
                                if (is_numeric($examId)) {
                                    $examItems[] = [
                                        'examination_id' => (int) $examId,
                                        'quantity' => (int) ($specData['quantity'] ?? 1),
                                        'selected_price' => $specData['selected_price'] ?? null,
                                        'custom_specimen_price' => $specData['custom_specimen_price'] ?? '0',
                                        'additional_discount_enabled' => $specData['additional_discount_enabled'] ?? false,
                                        'additional_discount' => $specData['additional_discount'] ?? '0',
                                        'age_discount_type' => $specData['age_discount_type'] ?? null,
                                        'age_discount_amount' => $specData['age_discount_amount'] ?? '0',
                                    ];
                                }
                            }
                        }

                        $primaryExamId = ! empty($examItems[0]['examination_id'])
                            ? (int) $examItems[0]['examination_id']
                            : (is_numeric($specData['specimen_type_examination'] ?? null) ? (int) $specData['specimen_type_examination'] : null);

                        $specimen = Specimen::create([
                            'sequence_code' => $sequenceCode,
                            'customer' => $specData['customer'],
                            'specimen_type' => $specData['specimen_type'],
                            'specimen_type_examination' => $primaryExamId,
                            'specimen_category' => $specData['specimen_category'],
                            'referrer' => $specData['referrer'],
                            'anatomic_site' => $specData['anatomic_site'] ?? '',
                            'diagnosis' => $specData['diagnosis'] ?? '',
                            'clinical_notes' => $specData['clinical_notes'] ?? '',
                            'status' => $specData['status'],
                            'priority_id' => $specData['priority_id'],
                            'medical_order_file' => $medOrderPath,
                            'access_token' => Str::random(32),
                            'delivery_token' => Str::random(32),
                            'is_group' => true,
                            'group_id' => $group->id,
                            'sample_collection_date' => ! empty($specData['sample_collection_date'])
                                ? $specData['sample_collection_date']
                                : now()->toDateString(),
                            'auto_received_at' => array_key_exists('auto_received_at', $specData)
                                ? filter_var($specData['auto_received_at'], FILTER_VALIDATE_BOOLEAN)
                                : true,
                            'received_at' => (array_key_exists('auto_received_at', $specData) && ! filter_var($specData['auto_received_at'], FILTER_VALIDATE_BOOLEAN))
                                ? (! empty($specData['received_at']) ? Carbon::parse($specData['received_at'])->format('Y-m-d 00:00:00') : now())
                                : now(),
                            'is_manual_delivery_date_intern_enabled' => ! empty($specData['is_manual_delivery_date_intern_enabled']),
                            'delivery_date_intern_unit' => $specData['delivery_date_intern_unit'] ?? 'minutes',
                            'delivery_date_intern_quantity' => (int) ($specData['delivery_date_intern_quantity'] ?? 0),
                            'is_manual_delivery_date_enabled' => ! empty($specData['is_manual_delivery_date_enabled']),
                            'delivery_date_unit' => $specData['delivery_date_unit'] ?? 'minutes',
                            'delivery_date_quantity' => (int) ($specData['delivery_date_quantity'] ?? 0),
                        ]);

                        $examIds = array_filter(array_column($examItems, 'examination_id'));
                        if (! empty($examIds)) {
                            $specimen->examinations()->sync($examIds);
                        }

                        foreach ($examItems as $item) {
                            if (empty($item['examination_id'])) {
                                continue;
                            }

                            $calcItem = InvoiceCalculationService::calculateItem($item, null, $settingsMap);

                            $itemQty = $calcItem['quantity'];
                            $isPaid = $validated['payment_type'] !== 'credit';
                            $qtyPaid = $isPaid ? $itemQty : 0;
                            if ($validated['payment_type'] === 'credit') {
                                $scaledSub = $calcItem['subtotal'];
                                if ($initialPaymentAmount >= $scaledSub) {
                                    $isPaid = true;
                                    $qtyPaid = $itemQty;
                                    $initialPaymentAmount -= $scaledSub;
                                }
                            }

                            InvoiceSpecimen::create(array_merge($calcItem, [
                                'invoice_id' => $invoice->id,
                                'specimen_id' => $specimen->id,
                                'is_group' => true,
                                'group_id' => $group->id,
                                'credit_id' => $creditId,
                                'is_paid' => $isPaid,
                                'quantity_paid' => $qtyPaid,
                            ]));
                        }

                        $maxOrder = PrioritySpecimenOrder::where('priority_id', $specData['priority_id'])->max('order') ?? 0;
                        PrioritySpecimenOrder::create([
                            'priority_id' => $specData['priority_id'],
                            'specimen_id' => $specimen->id,
                            'order' => $maxOrder + 1,
                        ]);

                        if (! empty($specData['insumos'])) {
                            foreach ($specData['insumos'] as $insumo) {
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

                        $activeSpecimenIds[] = $specimen->id;
                    }

                    $firstSpec = InvoiceSpecimen::where('invoice_id', $invoice->id)
                        ->where('specimen_id', $specimen->id)
                        ->first();
                    $firstExamCalc = $firstSpec ? [
                        'amount' => (float) $firstSpec->amount,
                        'discount' => (float) $firstSpec->discount,
                        'quantity' => (int) $firstSpec->quantity,
                    ] : ['amount' => 0, 'discount' => 0, 'quantity' => 1];

                    $typeName = SpecimenType::find($specData['specimen_type'])->name;
                    $examName = SpecimenTypeExamination::find($primaryExamId)?->name ?? 'Análisis';
                    $createdSpecimensDataForPdf[] = [
                        'sequence_code' => $sequenceCode,
                        'exam_name' => $typeName.' - '.$examName,
                        'patient_name' => Customer::find($specData['customer'])->name,
                        'price' => $firstExamCalc['amount'],
                        'discount' => $firstExamCalc['discount'],
                        'age_discount_type' => $specData['age_discount_type'] ?? null,
                        'age_discount_amount' => (float) ($specData['age_discount_amount'] ?? 0.00),
                        'additional_discount_enabled' => ! empty($specData['additional_discount_enabled']),
                        'additional_discount' => (float) ($specData['additional_discount'] ?? 0.00),
                        'quantity' => $firstExamCalc['quantity'],
                    ];
                }

                // Consolidate totals across all calculated items currently linked to the invoice
                $allInvoiceSpecimens = InvoiceSpecimen::where('invoice_id', $invoice->id)->get();
                $calculatedItemsForConsolidation = [];
                foreach ($allInvoiceSpecimens as $invSpec) {
                    $calculatedItemsForConsolidation[] = [
                        'amount' => (float) $invSpec->amount,
                        'discount' => (float) $invSpec->discount,
                        'quantity' => (int) $invSpec->quantity,
                        'subtotal' => (float) $invSpec->subtotal,
                        'exempt_amount' => (float) $invSpec->exempt_amount,
                        'taxable_amount_15' => (float) $invSpec->taxable_amount_15,
                        'taxable_amount_18' => (float) $invSpec->taxable_amount_18,
                        'isv_15' => (float) $invSpec->isv_15,
                        'isv_18' => (float) $invSpec->isv_18,
                        'total' => (float) $invSpec->total,
                    ];
                }

                $consolidated = InvoiceCalculationService::calculateConsolidatedTotals($calculatedItemsForConsolidation, 0.0, $customAmountVal);
                $invoice->update(array_merge($consolidated, [
                    'total_paid' => in_array($validated['payment_type'], ['cash', 'credit card', 'bank transfer', 'check']) ? $consolidated['total'] : $initialPaymentAmount,
                ]));

                if ($credit) {
                    $credit->update([
                        'credit_amount' => $consolidated['total'],
                        'amount_remaining' => max(0, $consolidated['total'] - (float) $credit->amount_paid),
                    ]);
                }

                // Update Group Name with the new count of active specimens
                $globalCustomer = Customer::findOrFail($group->customer_id);
                $newTotalSpecimensCount = count($activeSpecimenIds);
                $group->update([
                    'name' => $globalCustomer->name.' - '.$newTotalSpecimensCount.' Muestras',
                ]);

                // Re-compile and generate PDF
                try {
                    $invoice->load(['creditRelation']);
                    $totalWords = $this->numberToSpanishWords($invoice->total);
                    $customer = $globalCustomer;
                    $location = Location::findOrFail($locationId);

                    $htmlContent = view('pdf.invoice', [
                        'invoice' => $invoice,
                        'caiRange' => $caiRange,
                        'customer' => $customer,
                        'location' => $location,
                        'totalWords' => $totalWords,
                        'groupSpecimens' => $createdSpecimensDataForPdf,
                    ])->render();

                    if (! empty($invoice->invoice_file) && Storage::disk('public')->exists($invoice->invoice_file)) {
                        Storage::disk('public')->delete($invoice->invoice_file);
                    }

                    $filename = 'invoice_'.$invoice->id.'_'.time().'.pdf';
                    $pdfPath = 'invoices/'.$filename;

                    $browsershot = Browsershot::html($htmlContent);

                    if (app()->environment('production')) {
                        $browsershot->setIncludePath(env('BROWSERSHOT_INCLUDE_PATH', '$PATH:/usr/local/bin:/usr/bin'))
                            ->setNodeBinary(env('BROWSERSHOT_NODE_BINARY', '/usr/local/bin/node'))
                            ->setNpmBinary(env('BROWSERSHOT_NPM_BINARY', '/usr/local/bin/npm'))
                            ->setChromePath(env('BROWSERSHOT_CHROME_PATH', '/usr/bin/google-chrome-stable'));
                    } elseif (env('PUPPETEER_EXECUTABLE_PATH')) {
                        $browsershot->setChromePath(env('PUPPETEER_EXECUTABLE_PATH'));
                    }

                    $pdfContent = $browsershot->addChromiumArguments([
                        'disable-crash-reporter',
                        'disable-dev-shm-usage',
                        'no-sandbox',
                    ])
                        ->noSandbox()
                        ->margins(10, 10, 10, 10)
                        ->format('A4')
                        ->pdf();

                    Storage::disk('public')->put($pdfPath, $pdfContent);
                    $invoice->update(['invoice_file' => $pdfPath]);
                } catch (\Throwable $e) {
                    Log::warning('Error regenerating specimen group invoice PDF: '.$e->getMessage());
                }
            });
        } catch (\Throwable $e) {
            if (SpecimenSequenceService::isSequenceCodeUniqueViolation($e)) {
                $conflictingCode = SpecimenSequenceService::extractConflictingCodeFromException($e);
                $errorKey = $this->resolveConflictingReservedCodeKey($validated['specimens'] ?? [], $conflictingCode);

                throw ValidationException::withMessages([
                    $errorKey => [SpecimenSequenceService::duplicateCodeMessage($conflictingCode)],
                ]);
            }

            throw $e;
        }

        try {
            SendSpecimenGroupEmailJob::dispatch($group, 'created');
        } catch (\Exception $e) {
            Log::error('Error despachando el Job de email del grupo de muestras: '.$e->getMessage());
        }

        try {
            $customer = Customer::find($group->customer_id);
            if ($customer) {
                $link = route('specimen-groups.show-public', [
                    'id' => $group->id,
                    'token' => $group->access_token,
                ]);
                $patientName = $customer->name;
                $message = "Hola, {$patientName}. Su grupo de muestras ha sido actualizado en Patolab. Puede ver el progreso de su análisis en el siguiente enlace: {$link}";

                $phone = $customer->phone;
                $cleanPhone = preg_replace('/\D/', '', $phone);
                if (strlen($cleanPhone) === 8) {
                    $cleanPhone = '504'.$cleanPhone;
                }

                if (config('app.env') !== 'production') {
                    $cleanPhone = '50433666885';
                }

                if (! empty($cleanPhone)) {
                    $whatsapp = app(WhatsAppService::class);
                    $whatsapp->sendText($cleanPhone, $message);
                }
            }
        } catch (\Exception $e) {
            Log::error('Error enviando notificación de WhatsApp del grupo: '.$e->getMessage());
        }

        $responseData = [
            'success' => 'Grupo de muestras y factura actualizados con éxito.',
            'new_invoice_id' => $invoice->id,
            'new_invoice_url' => asset('storage/'.$invoice->invoice_file),
        ];

        return redirect()->back()->with($responseData);
    }

    /**
     * Resolve the validation error key matching the conflicting reserved code inside a specimens array.
     *
     * @param  array<int, array<string, mixed>>  $specimens
     */
    protected function resolveConflictingReservedCodeKey(array $specimens, ?string $conflictingCode): string
    {
        if ($conflictingCode !== null) {
            foreach ($specimens as $idx => $spec) {
                if (($spec['reserved_code'] ?? null) === $conflictingCode) {
                    return "specimens.{$idx}.reserved_code";
                }
            }
        }

        return 'reserved_code';
    }

    protected function storeUploadedFile(UploadedFile $file, string $folder): string
    {
        $mime = $file->getMimeType();
        if (! str_starts_with($mime, 'image/')) {
            return $file->store($folder, 'public');
        }

        $gdImage = null;
        if ($mime === 'image/jpeg' || $mime === 'image/jpg') {
            $gdImage = @imagecreatefromjpeg($file->getRealPath());
        } elseif ($mime === 'image/png') {
            $gdImage = @imagecreatefrompng($file->getRealPath());
        } elseif ($mime === 'image/gif') {
            $gdImage = @imagecreatefromgif($file->getRealPath());
        } elseif ($mime === 'image/webp') {
            if (function_exists('imagecreatefromwebp')) {
                $gdImage = @imagecreatefromwebp($file->getRealPath());
            }
        }

        if (! $gdImage) {
            return $file->store($folder, 'public');
        }

        $originalWidth = imagesx($gdImage);
        $originalHeight = imagesy($gdImage);

        $minScale = 1.0;
        if ($originalWidth > 1000 && $originalHeight > 1000) {
            $minScale = max(1000 / $originalWidth, 1000 / $originalHeight);
        }

        $quality = 90;
        $scale = 1.0;
        $tempPath = tempnam(sys_get_temp_dir(), 'img_opt_');

        while (true) {
            $w = (int) ($originalWidth * $scale);
            $h = (int) ($originalHeight * $scale);

            $tmpImg = imagecreatetruecolor($w, $h);
            imagefill($tmpImg, 0, 0, imagecolorallocate($tmpImg, 255, 255, 255));
            imagecopyresampled($tmpImg, $gdImage, 0, 0, 0, 0, $w, $h, $originalWidth, $originalHeight);

            imagejpeg($tmpImg, $tempPath, $quality);
            imagedestroy($tmpImg);

            $filesize = filesize($tempPath);
            if ($filesize <= 300 * 1024) {
                break;
            }

            if ($scale > $minScale) {
                $scale = max($minScale, $scale - 0.1);

                continue;
            }

            if ($quality > 10) {
                $quality -= 10;

                continue;
            }

            break;
        }

        imagedestroy($gdImage);

        $filename = Str::random(40).'.jpg';
        Storage::disk('public')->putFileAs($folder, new File($tempPath), $filename);
        @unlink($tempPath);

        return $folder.'/'.$filename;
    }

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

    public function showPublic(Request $request, $id)
    {
        $token = $request->query('token');
        if (! $token) {
            $token = $request->input('token');
        }

        $group = SpecimenGroup::where('id', $id)
            ->where('access_token', $token)
            ->with([
                'specimens.customerRelation',
                'specimens.type.activeStates',
                'specimens.examination',
                'specimens.specimenExaminations.examination',
                'specimens.category',
                'specimens.referrerRelation',
                'specimens.priority',
                'specimens.report:id,is_positive',
                'invoice',
                'customer',
            ])
            ->first();

        if (! $group) {
            $exists = SpecimenGroup::where('id', $id)->exists();
            if ($exists) {
                abort(403, 'Acceso no autorizado o token inválido.');
            }
            abort(404, 'Grupo de muestras no encontrado.');
        }

        return Inertia::render('specimens/public-group-progress', [
            'group' => $group,
        ]);
    }

    public function search(Request $request)
    {
        $term = $request->input('q');

        $groupsPaginated = SpecimenGroup::with([
            'invoice',
            'customer',
            'specimens' => function ($q) {
                $q->select('id', 'group_id', 'sequence_code');
            },
        ])
            ->whereHas('invoice', function ($iq) {
                $iq->where('payment_type', 'credit')
                    ->where(function ($invQ) {
                        $invQ->whereNull('full_invoice_number')
                            ->orWhere('full_invoice_number', '');
                    })
                    ->where(function ($invQ) {
                        $invQ->whereNull('invoice_number')
                            ->orWhere('invoice_number', '');
                    })
                    ->whereHas('creditRelation', function ($cq) {
                        $cq->where('amount_remaining', '>', 0)
                            ->where('status', '!=', 'invoice generated');
                    });
            })
            ->when($term, function ($query, $term) {
                $query->where(function ($q) use ($term) {
                    $q->where('name', 'like', "%{$term}%")
                        ->orWhereHas('invoice', function ($q2) use ($term) {
                            $q2->where('full_invoice_number', 'like', "%{$term}%");
                        })
                        ->orWhereHas('specimens', function ($q3) use ($term) {
                            $q3->where('sequence_code', 'like', "%{$term}%");
                        });
                });
            })
            ->latest()
            ->paginate(6);

        // Format for select dialog
        $formattedData = collect($groupsPaginated->items())->map(function ($group) {
            $hasInvoiceNumber = ! empty($group->invoice?->full_invoice_number) || ! empty($group->invoice?->invoice_number);
            $credit = $group->invoice?->creditRelation ?? Credit::where('group_id', $group->id)->first();
            $isInvoiceGenerated = $credit && $credit->status === 'invoice generated';

            return [
                'id' => $group->id,
                'name' => $group->name,
                'full_invoice_number' => $group->invoice?->full_invoice_number ?? 'Sin factura',
                'customer_name' => $group->customer?->name ?? 'Desconocido',
                'has_invoice_number' => $hasInvoiceNumber,
                'can_add_specimens' => ! $hasInvoiceNumber && ! $isInvoiceGenerated && ($credit && $credit->amount_remaining > 0),
                'specimen_codes' => $group->specimens->map(function ($s) {
                    return $s->sequence_code ?? 'Sin código';
                })->toArray(),
            ];
        });

        return response()->json([
            'data' => $formattedData,
            'current_page' => $groupsPaginated->currentPage(),
            'last_page' => $groupsPaginated->lastPage(),
            'total' => $groupsPaginated->total(),
            'per_page' => $groupsPaginated->perPage(),
        ]);
    }

    public function details(SpecimenGroup $group)
    {
        $group->load([
            'customer',
            'invoice.creditRelation',
            'invoice.transferBank',
            'invoice.caiRange',
            'specimens.type',
            'specimens.customerRelation',
            'specimens.examination.prices',
            'specimens.examinations',
            'specimens.specimenExaminations.examination',
            'specimens.category',
            'specimens.referrerRelation',
            'specimens.priority',
            'specimens.cancelledBy',
            'specimens.invoiceGroupSpecimen',
            'specimens.invoiceSpecimens',
            'specimens.products',
        ]);

        $invoice = $group->invoice;
        $hasInvoiceNumber = ! empty($invoice?->full_invoice_number) || ! empty($invoice?->invoice_number);
        $credit = $invoice?->creditRelation ?? Credit::where('group_id', $group->id)->first();
        $isInvoiceGenerated = $credit && $credit->status === 'invoice generated';

        $data = $group->toArray();
        $data['can_add_specimens'] = ($invoice?->payment_type === 'credit')
            && ! $hasInvoiceNumber
            && ! $isInvoiceGenerated
            && ($credit && $credit->amount_remaining > 0);
        $data['has_invoice_number'] = $hasInvoiceNumber;

        return response()->json($data);
    }

    public function customerInfo(SpecimenGroup $group)
    {
        $group->load([
            'customer',
            'invoice.creditRelation',
            'specimens:id,group_id,sequence_code,customer',
        ]);

        $invoice = $group->invoice;
        $credit = $invoice?->creditRelation ?? Credit::where('group_id', $group->id)->first();

        return response()->json([
            'id' => $group->id,
            'name' => $group->name,
            'customer_id' => $group->customer_id,
            'customer' => $group->customer ? [
                'id' => $group->customer->id,
                'name' => $group->customer->name,
                'id_number' => $group->customer->id_number,
                'type' => $group->customer->type,
                'phone' => $group->customer->phone,
                'email' => $group->customer->email,
            ] : null,
            'specimens_count' => $group->specimens->count(),
            'invoice' => $invoice ? [
                'id' => $invoice->id,
                'full_invoice_number' => $invoice->full_invoice_number ?? 'Sin número',
                'payment_type' => $invoice->payment_type,
                'total' => (float) $invoice->total,
            ] : null,
            'credit' => $credit ? [
                'id' => $credit->id,
                'amount_remaining' => (float) $credit->amount_remaining,
                'credit_amount' => (float) $credit->credit_amount,
                'status' => $credit->status,
            ] : null,
        ]);
    }

    public function updateCustomer(Request $request, SpecimenGroup $group)
    {
        $validated = $request->validate([
            'customer_id' => 'required|exists:customers,id',
        ]);

        $newCustomer = Customer::findOrFail($validated['customer_id']);

        DB::transaction(function () use ($group, $newCustomer) {
            $group->load(['specimens', 'invoice']);

            $specimenCount = $group->specimens->count();
            $newGroupName = $newCustomer->name.' - '.$specimenCount.' '.($specimenCount === 1 ? 'Muestra' : 'Muestras');

            // 1. Update SpecimenGroup
            $group->update([
                'customer_id' => $newCustomer->id,
                'name' => $newGroupName,
            ]);

            // 2. Update SpecimenGroupCustomer pivot
            $group->customers()->sync([$newCustomer->id]);

            // 3. Update primary Invoice and any other invoices linked to the group
            Invoice::where('group_id', $group->id)->update([
                'customer_id' => $newCustomer->id,
            ]);

            if ($group->invoice_id) {
                $primaryInvoice = Invoice::find($group->invoice_id);
                if ($primaryInvoice) {
                    $primaryInvoice->update(['customer_id' => $newCustomer->id]);

                    try {
                        app(InvoicePdfService::class)->generateAndStoreInvoice($primaryInvoice);
                    } catch (\Throwable $e) {
                        Log::warning('Error regenerating invoice PDF on group customer update: '.$e->getMessage());
                    }
                }
            }

            // 4. Update Credit and related credit payment invoices
            $credit = Credit::where('group_id', $group->id)
                ->orWhere('id', $group->invoice?->credit_payment_id)
                ->first();

            if ($credit) {
                $credit->update(['customer_id' => $newCustomer->id]);

                Invoice::where('credit_payment_id', $credit->id)->update([
                    'customer_id' => $newCustomer->id,
                ]);
            }
        });

        return redirect()->back()->with('success', 'Cliente principal del grupo de muestras actualizado con éxito.');
    }

    public function mergeData(SpecimenGroup $group)
    {
        $group->load([
            'customer',
            'invoice.creditRelation',
            'invoice.caiRange',
            'credit',
            'specimens.type',
            'specimens.customerRelation',
            'specimens.examination',
            'specimens.specimenExaminations.examination',
            'specimens.invoiceSpecimens',
        ]);

        $invoice = $group->invoice;
        $credit = $invoice?->creditRelation ?? $group->credit ?? Credit::where('group_id', $group->id)->first();

        $invoiceSpecimens = $invoice
            ? $invoice->invoiceSpecimens()->with('examination')->get()
            : InvoiceSpecimen::where('group_id', $group->id)->with('examination')->get();

        $hasInvoiceNumber = ! empty($invoice?->full_invoice_number) || ! empty($invoice?->invoice_number);

        return response()->json([
            'id' => $group->id,
            'name' => $group->name,
            'customer_id' => $group->customer_id,
            'customer' => $group->customer ? [
                'id' => $group->customer->id,
                'name' => $group->customer->name,
                'id_number' => $group->customer->id_number,
                'type' => $group->customer->type,
            ] : null,
            'specimens_count' => $group->specimens->count(),
            'specimens' => $group->specimens->map(function ($s) {
                return [
                    'id' => $s->id,
                    'sequence_code' => $s->sequence_code,
                    'status' => $s->status,
                    'status_color' => $s->status_color,
                    'customer_name' => $s->customerRelation?->name,
                    'type_name' => $s->type?->name,
                    'examination_name' => $s->examination?->name ?? $s->specimenExaminations->first()?->examination?->name ?? 'Examen',
                ];
            }),
            'invoice' => $invoice ? [
                'id' => $invoice->id,
                'invoice_number' => $invoice->invoice_number,
                'full_invoice_number' => $invoice->full_invoice_number,
                'has_invoice_number' => $hasInvoiceNumber,
                'payment_type' => $invoice->payment_type,
                'amount' => (float) $invoice->amount,
                'discount' => (float) $invoice->discount,
                'subtotal' => (float) $invoice->subtotal,
                'total' => (float) $invoice->total,
                'total_paid' => (float) $invoice->total_paid,
                'invoice_file' => $invoice->invoice_file,
                'invoice_file_url' => $invoice->invoice_file ? asset('storage/'.$invoice->invoice_file) : null,
            ] : null,
            'credit' => $credit ? [
                'id' => $credit->id,
                'credit_amount' => (float) $credit->credit_amount,
                'amount_paid' => (float) $credit->amount_paid,
                'amount_remaining' => (float) $credit->amount_remaining,
                'status' => $credit->status,
                'created_at' => $credit->created_at?->format('d/m/Y H:i'),
            ] : null,
            'invoice_specimens_count' => $invoiceSpecimens->count(),
        ]);
    }

    public function searchMergeCandidates(Request $request)
    {
        $excludeId = $request->integer('exclude_id');
        $term = $request->input('q');

        $targetGroup = $excludeId ? SpecimenGroup::with(['invoice.creditRelation', 'credit'])->find($excludeId) : null;
        $targetHasCredit = $targetGroup ? (
            ($targetGroup->invoice?->payment_type === 'credit')
            || ($targetGroup->invoice?->credit_payment_id !== null)
            || ($targetGroup->credit !== null)
            || Credit::where('group_id', $targetGroup->id)->exists()
        ) : false;

        $query = SpecimenGroup::with([
            'invoice.creditRelation',
            'credit',
            'customer',
            'specimens:id,group_id,sequence_code,customer',
        ])
            ->when($excludeId, function ($q, $excludeId) {
                $q->where('id', '!=', $excludeId);
            });

        if ($term) {
            $query->where(function ($q) use ($term) {
                $q->where('name', 'like', "%{$term}%")
                    ->orWhereHas('invoice', function ($q2) use ($term) {
                        $q2->where('full_invoice_number', 'like', "%{$term}%")
                            ->orWhere('invoice_number', 'like', "%{$term}%");
                    })
                    ->orWhereHas('specimens', function ($q3) use ($term) {
                        $q3->where('sequence_code', 'like', "%{$term}%");
                    })
                    ->orWhereHas('customer', function ($q4) use ($term) {
                        $q4->where('name', 'like', "%{$term}%");
                    });
            });
        }

        $candidatesPaginated = $query->latest()->paginate(8);

        $formattedData = collect($candidatesPaginated->items())->map(function ($group) use ($targetGroup, $targetHasCredit) {
            $invoice = $group->invoice;
            $hasInvoiceNumber = ! empty($invoice?->full_invoice_number) || ! empty($invoice?->invoice_number);
            $hasCredit = ($invoice?->payment_type === 'credit')
                || ($invoice?->credit_payment_id !== null)
                || ($group->credit !== null)
                || Credit::where('group_id', $group->id)->exists();

            return [
                'id' => $group->id,
                'name' => $group->name,
                'customer_name' => $group->customer?->name ?? 'Sin cliente',
                'full_invoice_number' => $invoice?->full_invoice_number ?: ($invoice?->invoice_number ?: null),
                'has_invoice_number' => $hasInvoiceNumber,
                'payment_type' => $invoice?->payment_type ?? 'Sin pago',
                'has_credit' => $hasCredit,
                'is_compatible' => $targetGroup ? ($targetHasCredit === $hasCredit) : true,
                'total' => (float) ($invoice?->total ?? 0),
                'specimens_count' => $group->specimens->count(),
                'specimen_codes' => $group->specimens->map(fn ($s) => $s->sequence_code)->filter()->values()->toArray(),
            ];
        });

        return response()->json([
            'data' => $formattedData,
            'current_page' => $candidatesPaginated->currentPage(),
            'last_page' => $candidatesPaginated->lastPage(),
            'total' => $candidatesPaginated->total(),
            'target_has_credit' => $targetHasCredit,
        ]);
    }

    public function merge(Request $request, SpecimenGroup $group)
    {
        $validated = $request->validate([
            'origin_group_id' => [
                'required',
                'integer',
                'exists:specimen_groups,id',
                function ($attribute, $value, $fail) use ($group) {
                    if ((int) $value === (int) $group->id) {
                        $fail('El grupo origen no puede ser igual al grupo destino.');
                    }
                },
            ],
            'target_invoice_id' => 'nullable|integer',
            'target_credit_id' => 'nullable|integer',
        ]);

        $targetGroup = $group;
        $originGroup = SpecimenGroup::with(['invoice.creditRelation', 'credit', 'specimens', 'customer'])->findOrFail($validated['origin_group_id']);

        if ($originGroup->specimens->isEmpty()) {
            throw ValidationException::withMessages([
                'origin_group_id' => ['El grupo origen no contiene muestras para transferir.'],
            ]);
        }

        $targetInvoice = $targetGroup->invoice;
        $originInvoice = $originGroup->invoice;

        $targetCredit = $targetInvoice?->creditRelation ?? $targetGroup->credit ?? Credit::where('group_id', $targetGroup->id)->first();
        $originCredit = $originInvoice?->creditRelation ?? $originGroup->credit ?? Credit::where('group_id', $originGroup->id)->first();

        $targetHasCredit = ($targetInvoice?->payment_type === 'credit')
            || ($targetInvoice?->credit_payment_id !== null)
            || ($targetCredit !== null);

        $originHasCredit = ($originInvoice?->payment_type === 'credit')
            || ($originInvoice?->credit_payment_id !== null)
            || ($originCredit !== null);

        if ($targetHasCredit || $originHasCredit) {
            if (! $targetHasCredit || ! $originHasCredit) {
                throw ValidationException::withMessages([
                    'origin_group_id' => ['Si alguno de los grupos tiene un crédito asociado, ambos grupos deben ser a crédito para poder fusionarse.'],
                ]);
            }
        }

        $targetHasInvoiceNumber = ! empty($targetInvoice?->full_invoice_number) || ! empty($targetInvoice?->invoice_number);
        $originHasInvoiceNumber = ! empty($originInvoice?->full_invoice_number) || ! empty($originInvoice?->invoice_number);

        $requestedInvoiceId = $request->input('target_invoice_id');
        $survivingInvoice = null;
        $emptyInvoice = null;

        if ($targetHasInvoiceNumber && $originHasInvoiceNumber) {
            // Both have invoice numbers - respect user selection
            if ($requestedInvoiceId && (int) $requestedInvoiceId === (int) $originInvoice?->id) {
                $survivingInvoice = $originInvoice;
                $emptyInvoice = $targetInvoice;
            } else {
                $survivingInvoice = $targetInvoice;
                $emptyInvoice = $originInvoice;
            }
        } elseif ($originHasInvoiceNumber && ! $targetHasInvoiceNumber) {
            // Only origin has invoice number - keep origin invoice
            $survivingInvoice = $originInvoice;
            $emptyInvoice = $targetInvoice;
        } else {
            // Only target has invoice number, or neither has invoice number - keep target invoice
            $survivingInvoice = $targetInvoice ?? $originInvoice;
            $emptyInvoice = ($survivingInvoice?->id === $targetInvoice?->id) ? $originInvoice : $targetInvoice;
        }

        // Credit resolution: respect user selection when both groups have credits
        $requestedCreditId = $request->input('target_credit_id');
        $survivingCredit = null;
        $dissolvedCredit = null;

        if ($targetCredit && $originCredit) {
            if ($requestedCreditId && (int) $requestedCreditId === (int) $originCredit->id) {
                $survivingCredit = $originCredit;
                $dissolvedCredit = $targetCredit;
            } else {
                $survivingCredit = $targetCredit;
                $dissolvedCredit = $originCredit;
            }
        } elseif ($originCredit && ! $targetCredit) {
            $survivingCredit = $originCredit;
            $dissolvedCredit = null;
        } else {
            $survivingCredit = $targetCredit;
            $dissolvedCredit = null;
        }

        DB::transaction(function () use (
            $targetGroup,
            $originGroup,
            $targetInvoice,
            $originInvoice,
            &$survivingInvoice,
            $emptyInvoice,
            &$survivingCredit,
            $dissolvedCredit,
            $targetCredit,
            $originCredit
        ) {
            // 1. Move specimens from origin group to target group
            $originSpecimenIds = $originGroup->specimens->pluck('id')->toArray();
            Specimen::whereIn('id', $originSpecimenIds)->update([
                'group_id' => $targetGroup->id,
                'is_group' => true,
            ]);

            // 2. Pivot customers sync
            $originCustomerIds = SpecimenGroupCustomer::where('specimen_group_id', $originGroup->id)
                ->pluck('customer_id')
                ->toArray();
            if ($originGroup->customer_id) {
                $originCustomerIds[] = $originGroup->customer_id;
            }
            foreach (array_unique(array_filter($originCustomerIds)) as $cId) {
                SpecimenGroupCustomer::firstOrCreate([
                    'specimen_group_id' => $targetGroup->id,
                    'customer_id' => $cId,
                ]);
            }
            SpecimenGroupCustomer::where('specimen_group_id', $originGroup->id)->delete();

            // 3. Re-assign Surviving Invoice and Credit to Target Group
            if ($survivingInvoice && $targetGroup->invoice_id !== $survivingInvoice->id) {
                $targetGroup->update(['invoice_id' => $survivingInvoice->id]);
                $survivingInvoice->update(['group_id' => $targetGroup->id]);
            }

            if ($survivingCredit && $survivingCredit->group_id !== $targetGroup->id) {
                $survivingCredit->update(['group_id' => $targetGroup->id]);
            }

            // 4. Update InvoiceSpecimens
            if ($survivingInvoice) {
                InvoiceSpecimen::where('group_id', $originGroup->id)
                    ->orWhere(function ($q) use ($emptyInvoice) {
                        if ($emptyInvoice) {
                            $q->where('invoice_id', $emptyInvoice->id);
                        }
                    })
                    ->update([
                        'group_id' => $targetGroup->id,
                        'invoice_id' => $survivingInvoice->id,
                        'credit_id' => $survivingCredit?->id,
                        'is_group' => true,
                        'updated_at' => now(),
                    ]);

                // Ensure all target items also have the surviving invoice and credit
                InvoiceSpecimen::where('group_id', $targetGroup->id)->update([
                    'invoice_id' => $survivingInvoice->id,
                    'credit_id' => $survivingCredit?->id,
                    'is_group' => true,
                    'updated_at' => now(),
                ]);

                // 5. Recalculate Surviving Invoice Totals
                $allIgs = InvoiceSpecimen::where('invoice_id', $survivingInvoice->id)->get();

                $newAmount = (float) $allIgs->sum('amount');
                $newDiscount = (float) $allIgs->sum('discount');
                $newSubtotal = (float) $allIgs->sum('subtotal');
                $newExempt = (float) $allIgs->sum('exempt_amount');
                $newTax15 = (float) $allIgs->sum('taxable_amount_15');
                $newTax18 = (float) $allIgs->sum('taxable_amount_18');
                $newIsv15 = (float) $allIgs->sum('isv_15');
                $newIsv18 = (float) $allIgs->sum('isv_18');
                $newTotal = (float) $allIgs->sum('total');
                $newQty = (int) $allIgs->sum('quantity');

                $combinedPaid = (float) ($targetInvoice?->total_paid ?? 0) + (float) ($originInvoice?->total_paid ?? 0);

                $survivingInvoice->update([
                    'amount' => $newAmount,
                    'discount' => $newDiscount,
                    'subtotal' => $newSubtotal,
                    'exempt_amount' => $newExempt,
                    'tax_exempt_amount' => 0.00,
                    'taxable_amount_15' => $newTax15,
                    'taxable_amount_18' => $newTax18,
                    'isv_15' => $newIsv15,
                    'isv_18' => $newIsv18,
                    'total' => $newTotal,
                    'quantity' => $newQty ?: $allIgs->unique('specimen_id')->count(),
                    'total_paid' => $combinedPaid,
                    'group_id' => $targetGroup->id,
                    'credit_payment_id' => $survivingCredit?->id,
                ]);
            }

            // 6. Recalculate Credit if applicable
            if ($survivingCredit && $survivingInvoice) {
                $combinedCreditPaid = (float) ($targetCredit?->amount_paid ?? 0) + (float) ($originCredit?->amount_paid ?? 0);
                $newRemaining = max(0, (float) $survivingInvoice->total - $combinedCreditPaid);

                if ($dissolvedCredit && $dissolvedCredit->id !== $survivingCredit->id) {
                    Invoice::where('credit_payment_id', $dissolvedCredit->id)
                        ->where('id', '!=', $emptyInvoice?->id)
                        ->update(['credit_payment_id' => $survivingCredit->id]);
                }

                $survivingCredit->update([
                    'credit_amount' => (float) $survivingInvoice->total,
                    'amount_paid' => $combinedCreditPaid,
                    'amount_remaining' => $newRemaining,
                    'status' => $newRemaining <= 0 ? 'paid' : 'pending',
                    'group_id' => $targetGroup->id,
                    'customer_id' => $targetGroup->customer_id ?? $survivingCredit->customer_id,
                ]);
            }

            // 7. Delete Dissolved Credit
            if ($dissolvedCredit && $dissolvedCredit->id !== $survivingCredit?->id) {
                $dissolvedCredit->delete();
            }

            // 8. Delete Empty Invoice
            if ($emptyInvoice && $emptyInvoice->id !== $survivingInvoice?->id) {
                if ($emptyInvoice->invoice_file && Storage::disk('public')->exists($emptyInvoice->invoice_file)) {
                    Storage::disk('public')->delete($emptyInvoice->invoice_file);
                }
                $emptyInvoice->delete();
            }

            // 9. Update Target Group Name & Count
            $totalCount = Specimen::where('group_id', $targetGroup->id)->count();
            $targetCustomer = $targetGroup->customer;
            $targetGroup->update([
                'name' => ($targetCustomer ? $targetCustomer->name : 'Grupo').' - '.$totalCount.' '.($totalCount === 1 ? 'Muestra' : 'Muestras'),
            ]);

            // 10. Delete Origin Group
            $originGroup->delete();
        });

        // 11. Regenerate Surviving Invoice PDF
        if ($survivingInvoice) {
            try {
                app(InvoicePdfService::class)->generateAndStoreInvoice($survivingInvoice->fresh());
            } catch (\Throwable $e) {
                Log::warning('Error regenerating invoice PDF during group merge: '.$e->getMessage());
            }
        }

        return redirect()->back()->with([
            'success' => 'Grupos de muestras fusionados con éxito.',
            'target_group_id' => $targetGroup->id,
            'invoice_id' => $survivingInvoice?->id,
        ]);
    }
}
