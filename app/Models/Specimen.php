<?php

namespace App\Models;

use App\Jobs\SendSpecimenEmailJob;
use App\Services\SpecimenStatusService;
use App\Traits\Auditable;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Representa una muestra o examen (espécimen) en el sistema.
 *
 * @property int|null $specimen_type_examination @deprecated The specimen_type_examination column won't be used anymore and is being populated only for legacy support but soon will be deleted. Use \App\Models\SpecimenExamination instead.
 */
class Specimen extends Model
{
    use Auditable;
    use HasFactory;

    public const STATUS_DATE_COLUMNS = [
        'received' => 'received_at',
        'macroscopic_review' => 'macroscopic_review_at',
        'processing' => 'processing_at',
        'microscopic_review' => 'microscopic_review_at',
        'finalized' => 'finalized_at',
        'delivered' => 'delivered_at',
        'cancelled' => 'cancelled_at',
    ];

    protected static function booted()
    {
        static::creating(function ($specimen) {
            $column = self::STATUS_DATE_COLUMNS[$specimen->status] ?? null;
            if ($column && is_null($specimen->{$column})) {
                $specimen->{$column} = now();
            }
        });

        static::created(function ($specimen) {
            if (! $specimen->group_id) {
                SendSpecimenEmailJob::dispatch($specimen, 'created');
            }
        });

        static::updating(function ($specimen) {
            if ($specimen->isDirty('status')) {
                $column = self::STATUS_DATE_COLUMNS[$specimen->status] ?? null;
                if ($column && ! $specimen->isDirty($column)) {
                    if ($column !== 'received_at' || ($specimen->auto_received_at ?? true)) {
                        $specimen->{$column} = now();
                    }
                }
            }
        });

        static::updated(function ($specimen) {
            if ($specimen->wasChanged('status') && $specimen->status === 'finalized') {
                if (! $specimen->group_id) {
                    SendSpecimenEmailJob::dispatch($specimen, 'finalized')->delay(now()->addHour());
                }
            }
        });
    }

    protected $table = 'specimen';

    protected $attributes = [
        'auto_received_at' => true,
    ];

    public const STATUS_COLORS = [
        'received' => '#3b82f6',           // blue-500
        'macroscopic_review' => '#8b5cf6', // violet-500
        'processing' => '#f59e0b',         // amber-500
        'microscopic_review' => '#d946ef', // fuchsia-500
        'finalized' => '#10b981',          // emerald-500
        'delivered' => '#64748b',          // slate-500
        'cancelled' => '#ef4444',          // red-500
    ];

    protected $fillable = [
        'sequence_code',
        'customer',
        'location_id',
        'specimen_type',
        // @deprecated The specimen_type_examination column won't be used anymore and is being populated only for legacy support but soon will be deleted. Must use \App\Models\SpecimenExamination instead.
        'specimen_type_examination',
        'specimen_category',
        'referrer',
        'anatomic_site',
        'diagnosis',
        'clinical_notes',
        'status',
        'received_at',
        'auto_received_at',
        'macroscopic_review_at',
        'processing_at',
        'microscopic_review_at',
        'finalized_at',
        'commissions_configured_at',
        'commissions_configured_by',
        'commissions_approved_at',
        'commissions_approved_by',
        'is_positive_cytology',
        'delivered_at',
        'medical_order_file',
        'priority_id',
        'active',
        'access_token',
        'delivery_token',
        'is_group',
        'group_id',
        'report_id',
        'cancellation_reason',
        'cancelled_at',
        'cancelled_by_id',
        'move_reason',
        'moved_at',
        'sample_collection_date',
        'sample_collection_date_na',
        'is_manual_delivery_date_intern_enabled',
        'delivery_date_intern_unit',
        'delivery_date_intern_quantity',
        'is_manual_delivery_date_enabled',
        'delivery_date_unit',
        'delivery_date_quantity',
    ];

    protected $casts = [
        'active' => 'boolean',
        'is_group' => 'boolean',
        'sample_collection_date_na' => 'boolean',
        'is_manual_delivery_date_intern_enabled' => 'boolean',
        'delivery_date_intern_quantity' => 'integer',
        'is_manual_delivery_date_enabled' => 'boolean',
        'is_positive_cytology' => 'boolean',
        'commissions_configured_at' => 'datetime',
        'commissions_approved_at' => 'datetime',
        'delivery_date_quantity' => 'integer',
        'received_at' => 'datetime',
        'auto_received_at' => 'boolean',
        'macroscopic_review_at' => 'datetime',
        'processing_at' => 'datetime',
        'microscopic_review_at' => 'datetime',
        'finalized_at' => 'datetime',
        'delivered_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'moved_at' => 'datetime',
        'sample_collection_date' => 'date',
    ];

    protected $appends = [
        'status_color',
        'status_label',
        'expected_finalization_date',
        'expected_internal_finalization_date',
        'next_status',
        'next_status_label',
    ];

    public function resolveRouteBinding($value, $field = null)
    {
        return $this->where('id', $value)
            ->orWhere('sequence_code', $value)
            ->firstOrFail();
    }

    public function cancelledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by_id');
    }

    public function getStatusColorAttribute(): string
    {
        return self::STATUS_COLORS[$this->status] ?? '#cbd5e1';
    }

    public function getStatusLabelAttribute(): string
    {
        return SpecimenTypeState::ALL_STATUSES[$this->status]['label'] ?? ucfirst(str_replace('_', ' ', (string) $this->status));
    }

    public function getNextStatusAttribute(): ?string
    {
        return app(SpecimenStatusService::class)->getNextStatus($this);
    }

    public function getNextStatusLabelAttribute(): ?string
    {
        $next = $this->next_status;

        if (! $next) {
            return null;
        }

        return SpecimenTypeState::ALL_STATUSES[$next]['label'] ?? ucfirst(str_replace('_', ' ', $next));
    }

    public function customerRelation(): BelongsTo
    {
        return $this->belongsTo(Customer::class, 'customer');
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'location_id');
    }

    public function type(): BelongsTo
    {
        return $this->belongsTo(SpecimenType::class, 'specimen_type');
    }

    /**
     * @deprecated The examination relationship based on specimen_type_examination won't be used anymore and is being populated only for legacy support but soon will be deleted. Must use examinations() or specimenExaminations() via \App\Models\SpecimenExamination instead.
     */
    public function examination(): BelongsTo
    {
        return $this->belongsTo(SpecimenTypeExamination::class, 'specimen_type_examination');
    }

    public function specimenExaminations(): HasMany
    {
        return $this->hasMany(SpecimenExamination::class, 'specimen_id');
    }

    public function examinations(): BelongsToMany
    {
        return $this->belongsToMany(SpecimenTypeExamination::class, 'specimen_examinations', 'specimen_id', 'examination_id');
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(SpecimenCategory::class, 'specimen_category');
    }

    public function getExpectedFinalizationDateAttribute(): ?Carbon
    {
        $baseDate = $this->created_at ?? $this->received_at;
        if (! $baseDate) {
            return null;
        }

        if ($this->is_manual_delivery_date_enabled) {
            $unit = $this->delivery_date_unit;
            $quantity = $this->delivery_date_quantity;
        } else {
            if ($this->relationLoaded('category') && $this->category && ! array_key_exists('unit', $this->category->getAttributes())) {
                $this->unsetRelation('category');
                $this->load('category');
            }

            if (! $this->category || ! $this->category->unit || ! $this->category->quantity) {
                return null;
            }

            $unit = $this->category->unit;
            $quantity = $this->category->quantity;
        }

        if (! $unit || ! $quantity) {
            return null;
        }

        $createdAt = Carbon::parse($baseDate);

        switch ($unit) {
            case 'minutes':
                for ($i = 0; $i < $quantity; $i++) {
                    $createdAt->addMinute();
                    while ($createdAt->isWeekend()) {
                        $createdAt->addDay();
                    }
                }

                return $createdAt;
            case 'hours':
                for ($i = 0; $i < $quantity; $i++) {
                    $createdAt->addHour();
                    while ($createdAt->isWeekend()) {
                        $createdAt->addDay();
                    }
                }

                return $createdAt;
            case 'weeks':
                return $createdAt->addWeekdays($quantity * 5);
            case 'days':
            default:
                return $createdAt->addWeekdays($quantity);
        }
    }

    public function getExpectedInternalFinalizationDateAttribute(): ?Carbon
    {
        $baseDate = $this->created_at ?? $this->received_at;
        if (! $baseDate) {
            return null;
        }

        if ($this->is_manual_delivery_date_intern_enabled) {
            $unit = $this->delivery_date_intern_unit;
            $quantity = $this->delivery_date_intern_quantity;
        } else {
            if ($this->relationLoaded('category') && $this->category && ! array_key_exists('intern_unit', $this->category->getAttributes())) {
                $this->unsetRelation('category');
                $this->load('category');
            }

            if (! $this->category || ! $this->category->intern_unit || ! $this->category->intern_quantity) {
                return null;
            }

            $unit = $this->category->intern_unit;
            $quantity = $this->category->intern_quantity;
        }

        if (! $unit || ! $quantity) {
            return null;
        }

        $createdAt = Carbon::parse($baseDate);

        switch ($unit) {
            case 'minutes':
                for ($i = 0; $i < $quantity; $i++) {
                    $createdAt->addMinute();
                    while ($createdAt->isWeekend()) {
                        $createdAt->addDay();
                    }
                }

                return $createdAt;
            case 'hours':
                for ($i = 0; $i < $quantity; $i++) {
                    $createdAt->addHour();
                    while ($createdAt->isWeekend()) {
                        $createdAt->addDay();
                    }
                }

                return $createdAt;
            case 'weeks':
                return $createdAt->addWeekdays($quantity * 5);
            case 'days':
            default:
                return $createdAt->addWeekdays($quantity);
        }
    }

    public function referrerRelation(): BelongsTo
    {
        return $this->belongsTo(Referrer::class, 'referrer');
    }

    public function products(): BelongsToMany
    {
        return $this->belongsToMany(Product::class, 'specimen_products', 'specimen', 'product')
            ->withPivot(['quantity', 'price'])
            ->withTimestamps();
    }

    public function priority(): BelongsTo
    {
        return $this->belongsTo(Priority::class, 'priority_id');
    }

    /**
     * Obtiene los usuarios asignados a la muestra.
     */
    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'specimen_user', 'specimen_id', 'user_id')
            ->using(SpecimenUser::class)
            ->withPivot(['macroscopy_access', 'microscopy_access', 'assigned_by'])
            ->withTimestamps();
    }

    /**
     * Obtiene los colaboradores asignados a la muestra.
     */
    public function collaborators(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'specimen_collaborators', 'specimen_id', 'user_id')
            ->using(SpecimenCollaborator::class)
            ->withPivot(['macroscopy_access', 'microscopy_access', 'assigned_by'])
            ->withTimestamps();
    }

    public function invoiceRelation(): HasOne
    {
        return $this->hasOne(Invoice::class, 'specimen_id');
    }

    public function report(): BelongsTo
    {
        return $this->belongsTo(SpecimenReport::class, 'report_id');
    }

    public function group(): BelongsTo
    {
        return $this->belongsTo(SpecimenGroup::class, 'group_id');
    }

    /**
     * Obtiene las comisiones generadas por este espécimen.
     */
    public function commissions(): HasMany
    {
        return $this->hasMany(UserCommission::class, 'specimen_id');
    }

    public function commissionsApprovedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'commissions_approved_by');
    }

    /**
     * Get the invoice breakdown record for this specimen.
     */
    public function invoiceGroupSpecimen(): HasOne
    {
        return $this->hasOne(InvoiceSpecimen::class, 'specimen_id');
    }

    /**
     * Get the invoice breakdown record for this specimen.
     */
    public function invoiceSpecimen(): HasOne
    {
        return $this->hasOne(InvoiceSpecimen::class, 'specimen_id');
    }

    /**
     * Get all invoice breakdown records for this specimen.
     */
    public function invoiceSpecimens(): HasMany
    {
        return $this->hasMany(InvoiceSpecimen::class, 'specimen_id');
    }

    /**
     * Obtiene las órdenes de trabajo asociadas al espécimen.
     */
    public function workOrders(): HasMany
    {
        return $this->hasMany(WorkOrder::class, 'specimen_id');
    }

    /**
     * Obtiene los cortes asociados al espécimen.
     */
    public function cuttings(): HasMany
    {
        return $this->hasMany(Cutting::class, 'specimen_id');
    }

    /**
     * Get the automatic reception date for the specimen.
     */
    public function getAutomaticReceivedAt(): ?Carbon
    {
        $auditLog = AuditLog::where('table', $this->getTable())
            ->where('row_id', $this->getKey())
            ->where('action', 'create')
            ->where('column', 'received_at')
            ->first();

        if ($auditLog && ! empty($auditLog->new_value)) {
            return Carbon::parse($auditLog->new_value);
        }

        $statusLog = AuditLog::where('table', $this->getTable())
            ->where('row_id', $this->getKey())
            ->where('column', 'status')
            ->where('new_value', 'received')
            ->orderBy('created_at', 'asc')
            ->first();

        if ($statusLog) {
            return Carbon::parse($statusLog->created_at);
        }

        return $this->created_at ? Carbon::parse($this->created_at) : now();
    }
}
