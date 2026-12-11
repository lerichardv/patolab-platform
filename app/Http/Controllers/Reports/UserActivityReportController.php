<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\AttendanceRecord;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\PriceQuote;
use App\Models\Specimen;
use App\Models\SpecimenReport;
use App\Models\User;
use App\Models\WorkOrder;
use Carbon\Carbon;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Symfony\Component\HttpFoundation\StreamedResponse;

class UserActivityReportController extends Controller
{
    /**
     * Mapeo de tablas de base de datos a módulos lógicos y etiquetas legibles en español.
     *
     * @var array<string, array{module: string, module_label: string, entity_label: string}>
     */
    protected const TABLE_METADATA = [
        'specimen' => ['module' => 'specimens', 'module_label' => 'Muestras', 'entity_label' => 'Muestra'],
        'specimen_groups' => ['module' => 'specimens', 'module_label' => 'Muestras', 'entity_label' => 'Grupo de Muestras'],
        'specimen_group_customers' => ['module' => 'specimens', 'module_label' => 'Muestras', 'entity_label' => 'Cliente en Grupo'],
        'specimen_user' => ['module' => 'specimens', 'module_label' => 'Muestras', 'entity_label' => 'Asignación de Patólogo'],
        'specimen_collaborators' => ['module' => 'specimens', 'module_label' => 'Muestras', 'entity_label' => 'Colaborador de Muestra'],
        'specimen_examinations' => ['module' => 'specimens', 'module_label' => 'Muestras', 'entity_label' => 'Análisis de Muestra'],
        'specimen_products' => ['module' => 'specimens', 'module_label' => 'Muestras', 'entity_label' => 'Insumo de Muestra'],
        'specimen_reports' => ['module' => 'reports', 'module_label' => 'Informes', 'entity_label' => 'Informe Patológico'],
        'specimen_type_templates' => ['module' => 'reports', 'module_label' => 'Informes', 'entity_label' => 'Plantilla de Informe'],
        'user_templates_permissions' => ['module' => 'reports', 'module_label' => 'Informes', 'entity_label' => 'Permiso de Plantilla'],
        'invoices' => ['module' => 'billing', 'module_label' => 'Facturación y Cobros', 'entity_label' => 'Factura'],
        'invoice_specimens' => ['module' => 'billing', 'module_label' => 'Facturación y Cobros', 'entity_label' => 'Detalle de Factura'],
        'invoice_payments' => ['module' => 'billing', 'module_label' => 'Facturación y Cobros', 'entity_label' => 'Pago de Factura'],
        'credits' => ['module' => 'billing', 'module_label' => 'Facturación y Cobros', 'entity_label' => 'Crédito'],
        'price_quotes' => ['module' => 'billing', 'module_label' => 'Facturación y Cobros', 'entity_label' => 'Cotización'],
        'price_quote_specimens' => ['module' => 'billing', 'module_label' => 'Facturación y Cobros', 'entity_label' => 'Detalle de Cotización'],
        'rentals' => ['module' => 'billing', 'module_label' => 'Facturación y Cobros', 'entity_label' => 'Otro Cobro'],
        'customers' => ['module' => 'customers', 'module_label' => 'Clientes y Remitentes', 'entity_label' => 'Cliente / Paciente'],
        'referrers' => ['module' => 'customers', 'module_label' => 'Clientes y Remitentes', 'entity_label' => 'Remitente'],
        'referrer_types' => ['module' => 'customers', 'module_label' => 'Clientes y Remitentes', 'entity_label' => 'Tipo de Remitente'],
        'work_orders' => ['module' => 'work_orders', 'module_label' => 'Órdenes de Trabajo', 'entity_label' => 'Orden de Trabajo'],
        'work_orders_users' => ['module' => 'work_orders', 'module_label' => 'Órdenes de Trabajo', 'entity_label' => 'Asignación de Orden'],
        'work_order_tasks' => ['module' => 'work_orders', 'module_label' => 'Órdenes de Trabajo', 'entity_label' => 'Tarea de Orden'],
        'work_order_types' => ['module' => 'work_orders', 'module_label' => 'Órdenes de Trabajo', 'entity_label' => 'Tipo de Orden'],
        'delivery_notes' => ['module' => 'work_orders', 'module_label' => 'Órdenes de Trabajo', 'entity_label' => 'Nota de Entrega'],
        'attendance_records' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Registro de Asistencia'],
        'user_commissions' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Comisión Otorgada'],
        'user_commission_rules' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Regla de Comisión'],
        'user_deductions' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Deducción / Préstamo'],
        'payroll_periods' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Período de Planilla'],
        'payroll_entries' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Registro de Planilla'],
        'payroll_deduction_presets' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Tipo de Deducción'],
        'payroll_holidays' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Feriado'],
        'work_schedules' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Horario Laboral'],
        'overtime_rules' => ['module' => 'payroll', 'module_label' => 'Asistencia y Planilla', 'entity_label' => 'Regla de Horas Extras'],
        'inventory' => ['module' => 'inventory', 'module_label' => 'Inventario', 'entity_label' => 'Inventario'],
        'inventory_movements' => ['module' => 'inventory', 'module_label' => 'Inventario', 'entity_label' => 'Movimiento de Inventario'],
        'inventory_purchase_orders' => ['module' => 'inventory', 'module_label' => 'Inventario', 'entity_label' => 'Orden de Compra'],
        'inventory_purchase_order_products' => ['module' => 'inventory', 'module_label' => 'Inventario', 'entity_label' => 'Producto en Orden de Compra'],
        'inventory_providers' => ['module' => 'inventory', 'module_label' => 'Inventario', 'entity_label' => 'Proveedor'],
        'products' => ['module' => 'inventory', 'module_label' => 'Inventario', 'entity_label' => 'Producto'],
        'storage' => ['module' => 'inventory', 'module_label' => 'Inventario', 'entity_label' => 'Almacén'],
        'users' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Usuario'],
        'settings' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Ajuste del Sistema'],
        'locations' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Sucursal'],
        'sequences' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Secuencia'],
        'priorities' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Prioridad'],
        'specimen_type' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Tipo de Muestra'],
        'specimen_type_examination' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Tipo de Análisis'],
        'specimen_category' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Categoría de Muestra'],
        'price_list' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Lista de Precios'],
        'pathologist_examination_durations' => ['module' => 'users_config', 'module_label' => 'Usuarios y Configuración', 'entity_label' => 'Duración de Examen'],
    ];

    /**
     * Etiquetas en español para columnas frecuentes del audit_log.
     *
     * @var array<string, string>
     */
    protected const COLUMN_LABELS = [
        'status' => 'Estado',
        'priority_id' => 'Prioridad',
        'sequence_code' => 'Código de Muestra',
        'customer' => 'Cliente / Paciente',
        'customer_id' => 'Cliente / Paciente',
        'anatomic_site' => 'Sitio Anatómico',
        'diagnosis' => 'Diagnóstico',
        'clinical_notes' => 'Notas Clínicas',
        'macroscopy_html' => 'Descripción Macroscópica',
        'microscopy_html' => 'Descripción Microscópica',
        'diagnosis_html' => 'Diagnóstico (Informe)',
        'clinical_details_html' => 'Datos Clínicos (Informe)',
        'comments_notes_html' => 'Comentarios y Notas',
        'protocols_html' => 'Protocolos',
        'addendum_html' => 'Addendum',
        'finalization_date' => 'Fecha de Finalización',
        'report_date' => 'Fecha del Informe',
        'generated_at' => 'PDF Generado',
        'delivered_at' => 'Fecha de Entrega',
        'received_at' => 'Fecha de Recepción',
        'macroscopy_finalization_datetime' => 'Cierre de Macroscopía',
        'microscopy_finalization_datetime' => 'Cierre de Microscopía',
        'sections_order' => 'Orden de Secciones del Informe',
        'headings_toggles' => 'Títulos Visibles del Informe',
        'open_text_html' => 'Texto Libre del Informe',
        'open_text_label' => 'Título de Texto Libre',
        'legend_html' => 'Leyenda del Informe',
        'report_code' => 'Código del Informe',
        'report_file' => 'Archivo PDF del Informe',
        'auto_finalization_date' => 'Fecha de Finalización Automática',
        'auto_received_at' => 'Fecha de Recepción Automática',
        'sample_collection_date' => 'Fecha de Toma de Muestra',
        'is_positive_cytology' => 'Citología Positiva',
        'commissions_configured_at' => 'Comisiones Configuradas',
        'commissions_approved_at' => 'Comisiones Aprobadas',
        'cancellation_reason' => 'Motivo de Cancelación',
        'total_amount' => 'Monto Total',
        'remaining_amount' => 'Saldo Pendiente',
        'amount' => 'Monto',
        'subtotal' => 'Subtotal',
        'discount' => 'Descuento',
        'total' => 'Total',
        'total_paid' => 'Total Pagado',
        'quantity' => 'Cantidad',
        'is_paid' => 'Pagado',
        'payment_method' => 'Método de Pago',
        'payment_type' => 'Tipo de Pago',
        'approval_status' => 'Estado de Aprobación',
        'commission_amount' => 'Monto de Comisión',
        'calculation_type' => 'Tipo de Cálculo',
        'calculation_mode' => 'Modalidad de Cálculo',
        'fixed_amount' => 'Monto Fijo',
        'clock_in_at' => 'Hora de Entrada',
        'clock_out_at' => 'Hora de Salida',
        'work_date' => 'Fecha Laboral',
        'entry_type' => 'Tipo de Registro',
        'regular_hours' => 'Horas Regulares',
        'overtime_25_hours' => 'Horas Extras 25%',
        'overtime_50_hours' => 'Horas Extras 50%',
        'overtime_75_hours' => 'Horas Extras 75%',
        'overtime_100_hours' => 'Horas Extras 100%',
        'vacation_hours' => 'Horas de Vacaciones',
        'vacation_approved' => 'Vacación con Goce de Sueldo',
        'is_holiday' => 'Feriado',
        'is_sunday' => 'Domingo',
        'is_late' => 'Llegada Tardía',
        'late_minutes' => 'Minutos de Tardanza',
        'installment_amount' => 'Cuota Quincenal',
        'percentage' => 'Porcentaje',
        'is_recurring' => 'Deducción Recurrente',
        'is_profile_deduction' => 'Deducción de Perfil',
        'start_date' => 'Fecha de Inicio',
        'end_date' => 'Fecha de Fin',
        'deduction_date' => 'Fecha de Deducción',
        'preset_id' => 'Tipo de Deducción',
        'type' => 'Tipo',
        'description' => 'Descripción',
        'comments' => 'Comentarios',
        'due_date' => 'Fecha Límite',
        'completed_at' => 'Fecha de Completado',
        'work_order_type_id' => 'Tipos de Orden de Trabajo',
        'work_order_task_id' => 'Tarea de Orden de Trabajo',
        'bank_name' => 'Banco',
        'bank_account_type' => 'Tipo de Cuenta Bancaria',
        'bank_account_number' => 'Número de Cuenta Bancaria',
        'bank_snapshot' => 'Datos Bancarios Registrados',
        'calculation_breakdown' => 'Desglose de Cálculo',
        'user_commission_rule_applied' => 'Regla de Comisión Aplicada',
        'employee_code' => 'Código de Empleado',
        'receives_payroll' => 'Aplica a Planilla',
        'active' => 'Activo',
        'email' => 'Correo Electrónico',
        'phone' => 'Teléfono',
        'address' => 'Dirección',
        'id_number' => 'Identidad / RTN',
        'user_id' => 'Usuario',
        'specimen_id' => 'Muestra',
        'macroscopy_access' => 'Acceso Macroscopía',
        'microscopy_access' => 'Acceso Microscopía',
        'name' => 'Nombre',
        'notes' => 'Notas',
        'deleted_at' => 'Registro Eliminado',
    ];

    /**
     * Nombres amigables en español para las secciones del informe patológico.
     *
     * @var array<string, string>
     */
    protected const REPORT_SECTION_LABELS = [
        'clinical_details_html' => 'Datos Clínicos',
        'diagnosis_html' => 'Diagnóstico',
        'macroscopy_html' => 'Descripción Macroscópica',
        'microscopy_html' => 'Descripción Microscópica',
        'comments_notes_html' => 'Comentarios y Notas',
        'protocols_html' => 'Protocolos',
        'legend_html' => 'Leyenda',
        'open_text_html' => 'Texto Libre',
        'addendum_html' => 'Addendum',
        'images' => 'Imágenes',
    ];

    /**
     * Traducciones de valores de catálogo / estados técnicos al español médico y administrativo.
     *
     * @var array<string, string>
     */
    protected const ENUM_VALUE_LABELS = [
        'received' => 'Recibida',
        'macroscopic_review' => 'Revisión Macroscópica',
        'processing' => 'En Proceso',
        'microscopic_review' => 'Revisión Microscópica',
        'finalized' => 'Finalizada',
        'delivered' => 'Entregada',
        'cancelled' => 'Cancelada',
        'pending' => 'Pendiente',
        'in_progress' => 'En Proceso',
        'completed' => 'Completada',
        'pending_approval' => 'Pendiente de Aprobación',
        'approved' => 'Aprobada',
        'paid' => 'Pagada',
        'unpaid' => 'No Pagada',
        'active' => 'Activo',
        'paused' => 'Pausado',
        'deleted' => 'Eliminado',
        'fixed' => 'Valor Fijo',
        'percentage' => 'Porcentaje',
        'mixed' => 'Mixto',
        'none' => 'Ninguno',
        'work' => 'Jornada Laboral',
        'vacation' => 'Vacaciones',
        'ihss' => 'IHSS',
        'isr' => 'I.S.R.',
        'rap' => 'RAP',
        'loan' => 'Préstamo',
        'advance' => 'Anticipo',
        'other' => 'Otra',
        'cash' => 'Efectivo',
        'card' => 'Tarjeta',
        'transfer' => 'Transferencia',
        'credit' => 'Crédito',
        'pathologist' => 'Patólogo',
        'collaborator' => 'Colaborador',
    ];

    /**
     * Columnas booleanas cuyo valor 1/0 o true/false debe mostrarse como Sí / No.
     *
     * @var list<string>
     */
    protected const BOOLEAN_COLUMNS = [
        'active',
        'is_paid',
        'is_recurring',
        'is_profile_deduction',
        'is_positive_cytology',
        'auto_finalization_date',
        'auto_received_at',
        'macroscopy_access',
        'microscopy_access',
        'receives_payroll',
        'vacation_approved',
        'is_holiday',
        'is_sunday',
        'is_late',
        'is_group',
        'is_new_cut',
    ];

    /**
     * Etiquetas en español para el campo origin del audit_log.
     *
     * @var array<string, string>
     */
    protected const ORIGIN_LABELS = [
        'system' => 'Sistema',
        'pathologist-assignment' => 'Asignación de Patólogo',
        'pathologist-unassignment' => 'Desasignación de Patólogo',
        'collaborator-assignment' => 'Asignación de Colaborador',
        'collaborator-unassignment' => 'Desasignación de Colaborador',
        'bulk-pathologist-assignment' => 'Asignación Masiva de Patólogo',
        'bulk-pathologist-unassignment' => 'Desasignación Masiva de Patólogo',
        'bulk-collaborator-assignment' => 'Asignación Masiva de Colaborador',
        'bulk-collaborator-unassignment' => 'Desasignación Masiva de Colaborador',
        'specimens-balance-move' => 'Balance de Muestras',
        'specimens-balance-bulk-move' => 'Balance Masivo de Muestras',
        'changes history' => 'Restauración de Historial',
    ];

    /**
     * Columnas con contenido HTML extenso que se resumen en lugar de mostrar HTML crudo.
     *
     * @var list<string>
     */
    protected const HTML_COLUMNS = [
        'macroscopy_html',
        'microscopy_html',
        'diagnosis_html',
        'clinical_details_html',
        'comments_notes_html',
        'protocols_html',
        'legend_html',
        'open_text_html',
        'addendum_html',
    ];

    /**
     * Columnas salariales sensibles sujetas al permiso users.view_salaries.
     *
     * @var list<string>
     */
    protected const SALARY_SENSITIVE_COLUMNS = [
        'monthly_salary',
        'hourly_rate',
        'biweekly_salary',
        'net_pay',
        'gross_pay',
    ];

    public function index(Request $request): Response
    {
        Gate::authorize('reports.user_activity.view');

        $filters = $this->resolveFilters($request);
        $canViewSalaries = Gate::allows('users.view_salaries');

        $users = User::query()
            ->with('role:id,name')
            ->orderBy('name')
            ->get(['id', 'name', 'employee_code', 'role_id', 'active'])
            ->map(fn (User $u) => [
                'id' => $u->id,
                'name' => $u->name,
                'employee_code' => $u->employee_code,
                'role_name' => $u->role?->name,
                'active' => (bool) $u->active,
            ])
            ->values();

        $moduleOptions = [
            ['value' => 'all', 'label' => 'Todos los módulos'],
            ['value' => 'specimens', 'label' => 'Muestras'],
            ['value' => 'reports', 'label' => 'Informes'],
            ['value' => 'billing', 'label' => 'Facturación y Cobros'],
            ['value' => 'customers', 'label' => 'Clientes y Remitentes'],
            ['value' => 'work_orders', 'label' => 'Órdenes de Trabajo'],
            ['value' => 'payroll', 'label' => 'Asistencia y Planilla'],
            ['value' => 'inventory', 'label' => 'Inventario'],
            ['value' => 'users_config', 'label' => 'Usuarios y Configuración'],
        ];

        $reportData = fn () => $this->buildReportPayload($filters, $canViewSalaries);

        return Inertia::render('reports/user-activity/index', [
            'filters' => $filters,
            'users' => $users,
            'moduleOptions' => $moduleOptions,
            'report' => Inertia::defer($reportData),
        ]);
    }

    public function export(Request $request): StreamedResponse
    {
        Gate::authorize('reports.user_activity.view');

        $filters = $this->resolveFilters($request);
        $canViewSalaries = Gate::allows('users.view_salaries');

        $groupedQuery = $this->buildGroupedEventsQuery($filters);
        $rawEvents = DB::query()
            ->fromSub($groupedQuery, 'events')
            ->orderByDesc('event_at')
            ->orderByDesc('first_id')
            ->limit(5000)
            ->get();

        $events = $this->hydrateEvents($rawEvents, $canViewSalaries);

        $spreadsheet = new Spreadsheet;
        $sheet = $spreadsheet->getActiveSheet();
        $sheet->setTitle('Actividad por Usuario');

        $selectedUserName = 'Todos los colaboradores';
        if ($filters['user_id'] !== 'all') {
            $selectedUser = User::find((int) $filters['user_id']);
            if ($selectedUser) {
                $selectedUserName = $selectedUser->employee_code
                    ? "{$selectedUser->name} ({$selectedUser->employee_code})"
                    : $selectedUser->name;
            }
        }

        $sheet->setCellValue('A1', 'PatoLab — Reporte de Actividad por Usuario');
        $sheet->mergeCells('A1:J1');
        $sheet->getStyle('A1')->getFont()->setBold(true)->setSize(14)->getColor()->setRGB('1A3A8A');

        $windowLabel = $filters['daily_time_window']
            ? "Del {$filters['date_from']} al {$filters['date_to']} (Franja diaria {$filters['time_from']} - {$filters['time_to']})"
            : "Del {$filters['date_from']} {$filters['time_from']} al {$filters['date_to']} {$filters['time_to']}";

        $sheet->setCellValue('A2', "Colaborador: {$selectedUserName} | Rango: {$windowLabel} | Total de eventos: {$events->count()}");
        $sheet->mergeCells('A2:J2');
        $sheet->getStyle('A2')->getFont()->setSize(10)->getColor()->setRGB('4B5563');

        $headers = [
            'Fecha',
            'Hora',
            'Colaborador',
            'Código',
            'Acción',
            'Módulo',
            'Entidad',
            'Registro',
            'Resumen de Actividad',
            'Origen',
        ];

        $headerRow = 4;
        foreach ($headers as $idx => $header) {
            $col = chr(65 + $idx);
            $sheet->setCellValue("{$col}{$headerRow}", $header);
        }

        $sheet->getStyle("A{$headerRow}:J{$headerRow}")->applyFromArray([
            'font' => ['bold' => true, 'color' => ['rgb' => 'FFFFFF'], 'size' => 10],
            'fill' => ['fillType' => Fill::FILL_SOLID, 'startColor' => ['rgb' => '1A3A8A']],
            'alignment' => ['horizontal' => Alignment::HORIZONTAL_CENTER, 'vertical' => Alignment::VERTICAL_CENTER],
        ]);
        $sheet->getRowDimension($headerRow)->setRowHeight(22);

        $rowNum = $headerRow + 1;
        foreach ($events as $event) {
            $dt = Carbon::parse($event['event_at']);

            $sheet->setCellValue("A{$rowNum}", $dt->format('d/m/Y'));
            $sheet->setCellValue("B{$rowNum}", $dt->format('h:i:s A'));
            $sheet->setCellValue("C{$rowNum}", $event['user_name']);
            $sheet->setCellValue("D{$rowNum}", $event['employee_code'] ?? '');
            $sheet->setCellValue("E{$rowNum}", $event['action_label']);
            $sheet->setCellValue("F{$rowNum}", $event['module_label']);
            $sheet->setCellValue("G{$rowNum}", $event['entity_label']);
            $sheet->setCellValue("H{$rowNum}", $event['record_reference']);
            $sheet->setCellValue("I{$rowNum}", $event['summary']);
            $sheet->setCellValue("J{$rowNum}", $event['origin_label']);

            $rowNum++;
        }

        if ($rowNum > $headerRow + 1) {
            $lastRow = $rowNum - 1;
            $sheet->getStyle("A{$headerRow}:J{$lastRow}")->applyFromArray([
                'borders' => [
                    'allBorders' => [
                        'borderStyle' => Border::BORDER_THIN,
                        'color' => ['rgb' => 'D1D5DB'],
                    ],
                ],
            ]);
        }

        foreach (['A' => 13, 'B' => 14, 'C' => 26, 'D' => 10, 'E' => 12, 'F' => 22, 'G' => 22, 'H' => 22, 'I' => 48, 'J' => 24] as $col => $width) {
            $sheet->getColumnDimension($col)->setWidth($width);
        }

        $fileName = "actividad_usuarios_{$filters['date_from']}_al_{$filters['date_to']}.xlsx";

        return response()->streamDownload(function () use ($spreadsheet) {
            $writer = new Xlsx($spreadsheet);
            $writer->save('php://output');
        }, $fileName, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ]);
    }

    /**
     * @return array{
     *     user_id: string,
     *     date_from: string,
     *     date_to: string,
     *     time_from: string,
     *     time_to: string,
     *     daily_time_window: bool,
     *     module: string,
     *     action: string,
     *     search: string,
     *     per_page: int,
     * }
     */
    protected function resolveFilters(Request $request): array
    {
        $today = Carbon::today()->toDateString();
        $dateFrom = $this->sanitizeDate($request->get('date_from'), $today);
        $dateTo = $this->sanitizeDate($request->get('date_to'), $dateFrom);

        if ($dateFrom > $dateTo) {
            [$dateFrom, $dateTo] = [$dateTo, $dateFrom];
        }

        $timeFrom = $this->sanitizeTime($request->get('time_from'), '00:00');
        $timeTo = $this->sanitizeTime($request->get('time_to'), '23:59');

        $dailyTimeWindow = filter_var($request->get('daily_time_window', false), FILTER_VALIDATE_BOOLEAN);

        $userId = trim((string) $request->get('user_id', 'all'));
        if ($userId === '' || ($userId !== 'all' && ! ctype_digit($userId))) {
            $userId = 'all';
        }

        $module = trim((string) $request->get('module', 'all'));
        $allowedModules = ['all', 'specimens', 'reports', 'billing', 'customers', 'work_orders', 'payroll', 'inventory', 'users_config'];
        if (! in_array($module, $allowedModules, true)) {
            $module = 'all';
        }

        $action = trim((string) $request->get('action', 'all'));
        if (! in_array($action, ['all', 'create', 'update', 'delete'], true)) {
            $action = 'all';
        }

        $perPage = (int) $request->get('per_page', 25);
        if (! in_array($perPage, [25, 50, 100], true)) {
            $perPage = 25;
        }

        return [
            'user_id' => $userId,
            'date_from' => $dateFrom,
            'date_to' => $dateTo,
            'time_from' => $timeFrom,
            'time_to' => $timeTo,
            'daily_time_window' => $dailyTimeWindow,
            'module' => $module,
            'action' => $action,
            'search' => trim((string) $request->get('search', '')),
            'per_page' => $perPage,
        ];
    }

    protected function sanitizeDate(mixed $value, string $fallback): string
    {
        if (! is_string($value) || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', trim($value))) {
            return $fallback;
        }

        try {
            return Carbon::createFromFormat('Y-m-d', trim($value))->toDateString();
        } catch (\Throwable) {
            return $fallback;
        }
    }

    protected function sanitizeTime(mixed $value, string $fallback): string
    {
        if (! is_string($value) || ! preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', trim($value))) {
            return $fallback;
        }

        return trim($value);
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    protected function buildReportPayload(array $filters, bool $canViewSalaries): array
    {
        $groupedQuery = $this->buildGroupedEventsQuery($filters);

        $stats = DB::query()
            ->fromSub(clone $groupedQuery, 'events')
            ->selectRaw('COUNT(*) as total_events')
            ->selectRaw("SUM(CASE WHEN action = 'create' THEN 1 ELSE 0 END) as creates_count")
            ->selectRaw("SUM(CASE WHEN action = 'update' THEN 1 ELSE 0 END) as updates_count")
            ->selectRaw("SUM(CASE WHEN action = 'delete' THEN 1 ELSE 0 END) as deletes_count")
            ->selectRaw('MIN(event_at) as first_event_at')
            ->selectRaw('MAX(event_at) as last_event_at')
            ->selectRaw('COUNT(DISTINCT user_id) as active_users_count')
            ->first();

        $topTableRow = DB::query()
            ->fromSub(clone $groupedQuery, 'events')
            ->select('table_name', DB::raw('COUNT(*) as cnt'))
            ->groupBy('table_name')
            ->orderByDesc('cnt')
            ->first();

        $topModuleLabel = $topTableRow
            ? (self::TABLE_METADATA[$topTableRow->table_name]['module_label'] ?? $topTableRow->table_name)
            : null;

        /** @var LengthAwarePaginator $paginator */
        $paginator = DB::query()
            ->fromSub($groupedQuery, 'events')
            ->orderByDesc('event_at')
            ->orderByDesc('first_id')
            ->paginate($filters['per_page'])
            ->withQueryString();

        $hydratedItems = $this->hydrateEvents(collect($paginator->items()), $canViewSalaries);
        $paginator->setCollection($hydratedItems);

        $attendanceContext = $this->buildAttendanceContext($filters);

        $firstEventAt = $stats?->first_event_at;
        $lastEventAt = $stats?->last_event_at;
        $activeSpanMinutes = null;
        if ($firstEventAt && $lastEventAt) {
            $activeSpanMinutes = (int) Carbon::parse($firstEventAt)->diffInMinutes(Carbon::parse($lastEventAt));
        }

        return [
            'events' => $paginator,
            'kpis' => [
                'total_events' => (int) ($stats->total_events ?? 0),
                'creates_count' => (int) ($stats->creates_count ?? 0),
                'updates_count' => (int) ($stats->updates_count ?? 0),
                'deletes_count' => (int) ($stats->deletes_count ?? 0),
                'first_event_at' => $firstEventAt,
                'last_event_at' => $lastEventAt,
                'active_span_minutes' => $activeSpanMinutes,
                'active_users_count' => (int) ($stats->active_users_count ?? 0),
                'top_module_label' => $topModuleLabel,
                'total_overtime_hours' => $attendanceContext['total_overtime_hours'],
                'total_regular_hours' => $attendanceContext['total_regular_hours'],
            ],
            'attendance_records' => $attendanceContext['records'],
        ];
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    protected function buildGroupedEventsQuery(array $filters): Builder
    {
        $query = DB::table('audit_log as al')
            ->leftJoin('users as u', 'al.user', '=', 'u.id');

        if ($filters['user_id'] !== 'all') {
            $query->where('al.user', (int) $filters['user_id']);
        }

        $isFullDay = $filters['time_from'] === '00:00' && $filters['time_to'] === '23:59';

        if ($filters['daily_time_window'] && ! $isFullDay) {
            $query->whereBetween('al.created_at', [
                "{$filters['date_from']} 00:00:00",
                "{$filters['date_to']} 23:59:59",
            ]);

            $driver = DB::connection()->getDriverName();
            $timeExpr = $driver === 'sqlite'
                ? "strftime('%H:%M:%S', al.created_at)"
                : 'TIME(al.created_at)';

            $startTime = "{$filters['time_from']}:00";
            $endTime = "{$filters['time_to']}:59";

            if ($filters['time_from'] <= $filters['time_to']) {
                $query->whereRaw("{$timeExpr} >= ? AND {$timeExpr} <= ?", [$startTime, $endTime]);
            } else {
                $query->whereRaw("({$timeExpr} >= ? OR {$timeExpr} <= ?)", [$startTime, $endTime]);
            }
        } else {
            $startAt = "{$filters['date_from']} {$filters['time_from']}:00";
            $endAt = "{$filters['date_to']} {$filters['time_to']}:59";

            if ($startAt > $endAt) {
                [$startAt, $endAt] = [$endAt, $startAt];
            }

            $query->whereBetween('al.created_at', [$startAt, $endAt]);
        }

        if ($filters['action'] !== 'all') {
            $query->where('al.action', $filters['action']);
        }

        if ($filters['module'] !== 'all') {
            $tablesForModule = collect(self::TABLE_METADATA)
                ->filter(fn (array $meta) => $meta['module'] === $filters['module'])
                ->keys()
                ->all();

            if (! empty($tablesForModule)) {
                $query->whereIn('al.table', $tablesForModule);
            }
        }

        if ($filters['search'] !== '') {
            $term = '%'.$filters['search'].'%';
            $query->where(function (Builder $sub) use ($term) {
                $sub->where('u.name', 'like', $term)
                    ->orWhere('u.employee_code', 'like', $term)
                    ->orWhere('al.table', 'like', $term)
                    ->orWhere('al.column', 'like', $term)
                    ->orWhere('al.new_value', 'like', $term)
                    ->orWhere('al.old_value', 'like', $term)
                    ->orWhere('al.origin', 'like', $term)
                    ->orWhere('al.row_id', 'like', $term);
            });
        }

        return $query
            ->select([
                'al.audit_session_code',
                'al.user as user_id',
                'al.action',
                'al.table as table_name',
                'al.row_id',
                'al.origin',
                DB::raw('MIN(al.id) as first_id'),
                DB::raw('MAX(al.created_at) as event_at'),
                DB::raw('COUNT(*) as fields_count'),
            ])
            ->groupBy([
                'al.audit_session_code',
                'al.user',
                'al.action',
                'al.table',
                'al.row_id',
                'al.origin',
            ]);
    }

    /**
     * Hidrata los eventos agrupados de una página con detalles de cambios y referencias legibles en batch.
     *
     * @param  Collection<int, object>  $rawEvents
     * @return Collection<int, array<string, mixed>>
     */
    protected function hydrateEvents(Collection $rawEvents, bool $canViewSalaries): Collection
    {
        if ($rawEvents->isEmpty()) {
            return collect();
        }

        $sessionCodes = $rawEvents->pluck('audit_session_code')->filter()->unique()->values()->all();
        $userIds = $rawEvents->pluck('user_id')->filter()->unique()->values()->all();

        $usersMap = User::query()
            ->with('role:id,name')
            ->whereIn('id', $userIds)
            ->get(['id', 'name', 'employee_code', 'role_id'])
            ->keyBy('id');

        $detailRows = AuditLog::query()
            ->whereIn('audit_session_code', $sessionCodes)
            ->orderBy('id')
            ->get([
                'id',
                'audit_session_code',
                'action',
                'table',
                'row_id',
                'column',
                'old_value',
                'new_value',
                'user',
                'origin',
            ])
            ->groupBy(fn (AuditLog $log) => "{$log->audit_session_code}|{$log->table}|{$log->row_id}|{$log->action}");

        $referenceMaps = $this->resolveEntityReferences($rawEvents);

        return $rawEvents->map(function (object $event) use ($usersMap, $detailRows, $referenceMaps, $canViewSalaries) {
            $groupKey = "{$event->audit_session_code}|{$event->table_name}|{$event->row_id}|{$event->action}";
            /** @var Collection<int, AuditLog> $logs */
            $logs = $detailRows->get($groupKey, collect());

            $meta = self::TABLE_METADATA[$event->table_name] ?? [
                'module' => 'users_config',
                'module_label' => 'Otros',
                'entity_label' => Str::headline($event->table_name),
            ];

            $user = $usersMap->get((int) $event->user_id);

            $changes = $logs->map(function (AuditLog $log) use ($canViewSalaries) {
                $isSensitive = ! $canViewSalaries && in_array($log->column, self::SALARY_SENSITIVE_COLUMNS, true);
                $isHtml = in_array($log->column, self::HTML_COLUMNS, true);

                $formattedOld = $this->formatAuditValue($log->column, $log->old_value, $isSensitive, $isHtml);
                $formattedNew = $this->formatAuditValue($log->column, $log->new_value, $isSensitive, $isHtml);
                $changeDescription = $this->describeFieldChange($log->column, $log->old_value, $log->new_value, $isSensitive, $isHtml);

                return [
                    'column' => $log->column,
                    'column_label' => self::COLUMN_LABELS[$log->column] ?? Str::headline($log->column),
                    'old_value' => $formattedOld,
                    'new_value' => $formattedNew,
                    'change_description' => $changeDescription,
                    'is_html' => $isHtml,
                ];
            })->values()->all();

            $recordRef = $this->lookupEntityReference($event->table_name, (int) $event->row_id, $referenceMaps, $logs);
            $actionLabel = match ($event->action) {
                'create' => 'Creó',
                'update' => 'Actualizó',
                'delete' => 'Eliminó',
                default => ucfirst((string) $event->action),
            };
            $originKey = (string) ($event->origin ?? 'system');
            $originLabel = self::ORIGIN_LABELS[$originKey] ?? Str::headline($originKey);

            return [
                'id' => "{$event->audit_session_code}-{$event->table_name}-{$event->row_id}-{$event->action}",
                'audit_session_code' => $event->audit_session_code,
                'event_at' => $event->event_at,
                'user_id' => (int) $event->user_id,
                'user_name' => $user?->name ?? "Usuario #{$event->user_id}",
                'employee_code' => $user?->employee_code,
                'user_role' => $user?->role?->name,
                'action' => $event->action,
                'action_label' => $actionLabel,
                'table_name' => $event->table_name,
                'row_id' => (int) $event->row_id,
                'module' => $meta['module'],
                'module_label' => $meta['module_label'],
                'entity_label' => $meta['entity_label'],
                'record_reference' => $recordRef,
                'origin' => $originKey,
                'origin_label' => $originLabel,
                'fields_count' => (int) $event->fields_count,
                'summary' => $this->buildHumanSummary($event->action, $meta['entity_label'], $recordRef, $originKey, $changes),
                'changes' => $changes,
            ];
        })->values();
    }

    /**
     * Resuelve códigos/nombres legibles para entidades frecuentes en batch (sin N+1).
     *
     * @param  Collection<int, object>  $rawEvents
     * @return array<string, array<int, string>>
     */
    protected function resolveEntityReferences(Collection $rawEvents): array
    {
        $idsByTable = [];
        foreach ($rawEvents as $event) {
            $idsByTable[$event->table_name][] = (int) $event->row_id;
        }

        $maps = [];

        if (! empty($idsByTable['specimen'])) {
            $maps['specimen'] = Specimen::query()
                ->whereIn('id', array_unique($idsByTable['specimen']))
                ->pluck('sequence_code', 'id')
                ->all();
        }

        if (! empty($idsByTable['specimen_reports'])) {
            $reportIds = array_unique($idsByTable['specimen_reports']);
            $specimensByReport = Specimen::query()
                ->whereIn('report_id', $reportIds)
                ->pluck('sequence_code', 'report_id')
                ->all();

            $reports = SpecimenReport::query()
                ->whereIn('id', $reportIds)
                ->pluck('report_code', 'id')
                ->all();

            foreach ($reportIds as $reportId) {
                $maps['specimen_reports'][$reportId] = ($specimensByReport[$reportId] ?? null)
                    ?: (($reports[$reportId] ?? null) ?: "Informe #{$reportId}");
            }
        }

        if (! empty($idsByTable['invoices'])) {
            $maps['invoices'] = Invoice::query()
                ->whereIn('id', array_unique($idsByTable['invoices']))
                ->get(['id', 'full_invoice_number', 'invoice_number'])
                ->mapWithKeys(fn (Invoice $inv) => [
                    $inv->id => $inv->full_invoice_number ?: ($inv->invoice_number ?: "Factura #{$inv->id}"),
                ])
                ->all();
        }

        if (! empty($idsByTable['customers'])) {
            $maps['customers'] = Customer::query()
                ->whereIn('id', array_unique($idsByTable['customers']))
                ->pluck('name', 'id')
                ->all();
        }

        if (! empty($idsByTable['users'])) {
            $maps['users'] = User::query()
                ->whereIn('id', array_unique($idsByTable['users']))
                ->pluck('name', 'id')
                ->all();
        }

        if (! empty($idsByTable['price_quotes'])) {
            $maps['price_quotes'] = PriceQuote::query()
                ->whereIn('id', array_unique($idsByTable['price_quotes']))
                ->get(['id', 'price_quote_id'])
                ->mapWithKeys(fn (PriceQuote $q) => [
                    $q->id => $q->price_quote_id ?: "Cotización #{$q->id}",
                ])
                ->all();
        }

        if (! empty($idsByTable['work_orders'])) {
            $maps['work_orders'] = WorkOrder::withTrashed()
                ->with('specimen:id,sequence_code')
                ->whereIn('id', array_unique($idsByTable['work_orders']))
                ->get(['id', 'specimen_id'])
                ->mapWithKeys(fn (WorkOrder $wo) => [
                    $wo->id => $wo->specimen?->sequence_code
                        ? "OT #{$wo->id} · {$wo->specimen->sequence_code}"
                        : "OT #{$wo->id}",
                ])
                ->all();
        }

        return $maps;
    }

    /**
     * @param  array<string, array<int, string>>  $referenceMaps
     * @param  Collection<int, AuditLog>  $logs
     */
    protected function lookupEntityReference(string $table, int $rowId, array $referenceMaps, Collection $logs): string
    {
        if (isset($referenceMaps[$table][$rowId]) && $referenceMaps[$table][$rowId] !== '') {
            return (string) $referenceMaps[$table][$rowId];
        }

        $seqLog = $logs->firstWhere('column', 'sequence_code');
        if ($seqLog && ! empty($seqLog->new_value)) {
            return (string) $seqLog->new_value;
        }

        $nameLog = $logs->firstWhere('column', 'name');
        if ($nameLog && ! empty($nameLog->new_value)) {
            return Str::limit((string) $nameLog->new_value, 40);
        }

        return "#{$rowId}";
    }

    protected function formatAuditValue(string $column, ?string $value, bool $isSensitive, bool $isHtml): ?string
    {
        if ($value === null || trim($value) === '') {
            return null;
        }

        if ($isSensitive) {
            return '••••••';
        }

        if ($isHtml) {
            $plain = trim(preg_replace('/\s+/', ' ', strip_tags($value)) ?? '');

            return $plain === '' ? 'Contenido del informe actualizado' : Str::limit($plain, 220);
        }

        if ($column === 'sections_order') {
            return $this->formatSectionsOrderValue($value);
        }

        if ($column === 'headings_toggles') {
            return $this->formatHeadingsTogglesValue($value);
        }

        $trimmed = trim($value);

        // Manejar valores codificados como JSON (fechas entre comillas, arreglos u objetos)
        if ($this->looksLikeJson($trimmed)) {
            $decoded = json_decode($trimmed, true);

            if (json_last_error() === JSON_ERROR_NONE) {
                if (is_string($decoded)) {
                    return $this->formatScalarValue($column, $decoded);
                }

                if (is_bool($decoded)) {
                    return $decoded ? 'Sí' : 'No';
                }

                if ($decoded === null) {
                    return null;
                }

                if (is_array($decoded)) {
                    return $this->formatGenericJsonArray($decoded);
                }

                return (string) $decoded;
            }
        }

        return $this->formatScalarValue($column, $trimmed);
    }

    protected function describeFieldChange(
        string $column,
        ?string $oldRaw,
        ?string $newRaw,
        bool $isSensitive,
        bool $isHtml,
    ): ?string {
        if ($isSensitive) {
            return 'Actualizó información salarial confidencial';
        }

        if ($isHtml) {
            $label = self::COLUMN_LABELS[$column] ?? Str::headline($column);

            return "Editó el contenido de {$label}";
        }

        if ($column === 'sections_order') {
            return $this->describeSectionsOrderChange($oldRaw, $newRaw);
        }

        if ($column === 'headings_toggles') {
            return $this->describeHeadingsTogglesChange($oldRaw, $newRaw);
        }

        return null;
    }

    protected function looksLikeJson(string $value): bool
    {
        if ($value === '') {
            return false;
        }

        $first = $value[0];
        $last = $value[strlen($value) - 1];

        return ($first === '{' && $last === '}')
            || ($first === '[' && $last === ']')
            || ($first === '"' && $last === '"' && strlen($value) >= 2);
    }

    protected function formatScalarValue(string $column, string $value): string
    {
        if (in_array($column, self::BOOLEAN_COLUMNS, true)) {
            $lower = strtolower($value);
            if (in_array($lower, ['1', 'true', 'yes', 'si', 'sí'], true)) {
                return 'Sí';
            }
            if (in_array($lower, ['0', 'false', 'no'], true)) {
                return 'No';
            }
        }

        $formattedDate = $this->tryFormatDateString($value);
        if ($formattedDate !== null) {
            return $formattedDate;
        }

        $lower = strtolower($value);
        if (isset(self::ENUM_VALUE_LABELS[$lower])) {
            return self::ENUM_VALUE_LABELS[$lower];
        }

        return Str::limit($value, 220);
    }

    protected function tryFormatDateString(string $value): ?string
    {
        // ISO 8601 con zona horaria (ej. 2026-11-23T06:00:00.000000Z)
        if (preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/', $value)) {
            try {
                $dt = Carbon::parse($value)->setTimezone(config('app.timezone', 'America/Tegucigalpa'));

                if ($dt->format('H:i:s') === '00:00:00') {
                    return $dt->format('d/m/Y');
                }

                return $dt->format('d/m/Y h:i A');
            } catch (\Throwable) {
                return null;
            }
        }

        // Fecha y hora SQL (ej. 2026-11-23 18:30:00)
        if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $value)) {
            try {
                $dt = Carbon::createFromFormat('Y-m-d H:i:s', $value);

                return $dt->format('H:i:s') === '00:00:00'
                    ? $dt->format('d/m/Y')
                    : $dt->format('d/m/Y h:i A');
            } catch (\Throwable) {
                return null;
            }
        }

        // Fecha pura (ej. 2026-11-23)
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
            try {
                return Carbon::createFromFormat('Y-m-d', $value)->format('d/m/Y');
            } catch (\Throwable) {
                return null;
            }
        }

        return null;
    }

    protected function translateSectionKey(string $key): string
    {
        return self::REPORT_SECTION_LABELS[$key]
            ?? self::COLUMN_LABELS[$key]
            ?? Str::headline(str_replace('_html', '', $key));
    }

    protected function formatSectionsOrderValue(string $raw): string
    {
        $decoded = json_decode($raw, true);
        if (! is_array($decoded)) {
            return Str::limit($raw, 220);
        }

        usort($decoded, fn ($a, $b) => ((int) ($a['order'] ?? 0)) <=> ((int) ($b['order'] ?? 0)));

        $active = [];
        $hidden = [];

        foreach ($decoded as $item) {
            if (! is_array($item) || empty($item['key'])) {
                continue;
            }

            $label = $this->translateSectionKey((string) $item['key']);
            if (! empty($item['active'])) {
                $active[] = (count($active) + 1).'. '.$label;
            } else {
                $hidden[] = $label;
            }
        }

        $parts = [];
        if (! empty($active)) {
            $parts[] = 'Visibles: '.implode(', ', $active);
        }
        if (! empty($hidden)) {
            $parts[] = 'Ocultas: '.implode(', ', $hidden);
        }

        return empty($parts) ? 'Sin secciones configuradas' : implode(' · ', $parts);
    }

    protected function describeSectionsOrderChange(?string $oldRaw, ?string $newRaw): string
    {
        $oldList = $oldRaw ? json_decode($oldRaw, true) : null;
        $newList = $newRaw ? json_decode($newRaw, true) : null;

        if (! is_array($oldList) && is_array($newList)) {
            return 'Configuró el orden de secciones del informe';
        }

        if (! is_array($oldList) || ! is_array($newList)) {
            return 'Actualizó el orden de secciones del informe';
        }

        $oldMap = [];
        foreach ($oldList as $item) {
            if (is_array($item) && isset($item['key'])) {
                $oldMap[(string) $item['key']] = [
                    'order' => (int) ($item['order'] ?? 0),
                    'active' => (bool) ($item['active'] ?? false),
                ];
            }
        }

        $newMap = [];
        foreach ($newList as $item) {
            if (is_array($item) && isset($item['key'])) {
                $newMap[(string) $item['key']] = [
                    'order' => (int) ($item['order'] ?? 0),
                    'active' => (bool) ($item['active'] ?? false),
                ];
            }
        }

        $activated = [];
        $deactivated = [];
        $reordered = false;

        foreach ($newMap as $key => $state) {
            $prev = $oldMap[$key] ?? null;
            $label = $this->translateSectionKey($key);

            if ($prev === null) {
                if ($state['active']) {
                    $activated[] = $label;
                }

                continue;
            }

            if ($prev['active'] !== $state['active']) {
                if ($state['active']) {
                    $activated[] = $label;
                } else {
                    $deactivated[] = $label;
                }
            }

            if ($prev['order'] !== $state['order']) {
                $reordered = true;
            }
        }

        $phrases = [];
        if (! empty($activated)) {
            $phrases[] = 'Activó '.implode(', ', $activated);
        }
        if (! empty($deactivated)) {
            $phrases[] = 'Ocultó '.implode(', ', $deactivated);
        }
        if ($reordered) {
            $phrases[] = 'Cambió el orden de las secciones';
        }

        return empty($phrases)
            ? 'Guardó la configuración de secciones del informe'
            : implode('; ', $phrases);
    }

    protected function formatHeadingsTogglesValue(string $raw): string
    {
        $decoded = json_decode($raw, true);
        if (! is_array($decoded)) {
            return Str::limit($raw, 220);
        }

        $visible = [];
        $hidden = [];

        foreach ($decoded as $key => $isVisible) {
            $label = $this->translateSectionKey((string) $key);
            if ($isVisible) {
                $visible[] = $label;
            } else {
                $hidden[] = $label;
            }
        }

        $parts = [];
        if (! empty($visible)) {
            $parts[] = 'Títulos visibles: '.implode(', ', $visible);
        }
        if (! empty($hidden)) {
            $parts[] = 'Títulos ocultos: '.implode(', ', $hidden);
        }

        return empty($parts) ? 'Sin títulos configurados' : implode(' · ', $parts);
    }

    protected function describeHeadingsTogglesChange(?string $oldRaw, ?string $newRaw): string
    {
        $oldMap = $oldRaw ? json_decode($oldRaw, true) : null;
        $newMap = $newRaw ? json_decode($newRaw, true) : null;

        if (! is_array($oldMap) || ! is_array($newMap)) {
            return 'Configuró los títulos visibles del informe';
        }

        $shown = [];
        $hidden = [];

        foreach ($newMap as $key => $val) {
            $newBool = (bool) $val;
            $oldBool = array_key_exists($key, $oldMap) ? (bool) $oldMap[$key] : null;

            if ($oldBool !== null && $oldBool !== $newBool) {
                $label = $this->translateSectionKey((string) $key);
                if ($newBool) {
                    $shown[] = $label;
                } else {
                    $hidden[] = $label;
                }
            }
        }

        $phrases = [];
        if (! empty($shown)) {
            $phrases[] = 'Mostró título de '.implode(', ', $shown);
        }
        if (! empty($hidden)) {
            $phrases[] = 'Ocultó título de '.implode(', ', $hidden);
        }

        return empty($phrases)
            ? 'Guardó los títulos de secciones del informe'
            : implode('; ', $phrases);
    }

    /**
     * Convierte cualquier arreglo u objeto JSON en texto natural legible en español.
     *
     * @param  array<mixed>  $data
     */
    protected function formatGenericJsonArray(array $data): string
    {
        if (empty($data)) {
            return 'Sin datos';
        }

        if (array_is_list($data)) {
            $items = [];
            foreach ($data as $item) {
                if (is_array($item)) {
                    $items[] = $this->formatGenericJsonArray($item);
                } elseif (is_bool($item)) {
                    $items[] = $item ? 'Sí' : 'No';
                } elseif ($item !== null && $item !== '') {
                    $items[] = $this->formatScalarValue('', (string) $item);
                }
            }

            return empty($items) ? 'Sin datos' : Str::limit(implode(' · ', $items), 300);
        }

        $pairs = [];
        foreach ($data as $key => $val) {
            if ($val === null || $val === '') {
                continue;
            }

            $keyStr = (string) $key;
            $label = self::COLUMN_LABELS[$keyStr]
                ?? self::REPORT_SECTION_LABELS[$keyStr]
                ?? Str::headline($keyStr);

            if (is_bool($val)) {
                $formattedVal = $val ? 'Sí' : 'No';
            } elseif (is_array($val)) {
                $formattedVal = $this->formatGenericJsonArray($val);
            } else {
                $formattedVal = $this->formatScalarValue($keyStr, (string) $val);
            }

            $pairs[] = "{$label}: {$formattedVal}";
        }

        return empty($pairs) ? 'Sin datos' : Str::limit(implode(' · ', $pairs), 300);
    }

    /**
     * @param  list<array{column: string, column_label: string, old_value: ?string, new_value: ?string, change_description: ?string, is_html: bool}>  $changes
     */
    protected function buildHumanSummary(
        string $action,
        string $entityLabel,
        string $recordRef,
        string $origin,
        array $changes,
    ): string {
        if ($action === 'delete') {
            return "Eliminó {$entityLabel} ({$recordRef})";
        }

        if ($action === 'create') {
            $count = count($changes);

            return $count > 0
                ? "Registró {$entityLabel} ({$recordRef}) · {$count} campo(s)"
                : "Registró {$entityLabel} ({$recordRef})";
        }

        if (empty($changes)) {
            return "Actualizó {$entityLabel} ({$recordRef})";
        }

        // Priorizar cambios clínicos/funcionales sobre configuraciones de formato del informe
        $primary = $changes[0];
        foreach ($changes as $candidate) {
            if (! in_array($candidate['column'], ['sections_order', 'headings_toggles'], true)) {
                $primary = $candidate;
                break;
            }
        }

        $extraCount = count($changes) - 1;

        if (! empty($primary['change_description'])) {
            $base = $primary['change_description'];
        } elseif ($primary['is_html']) {
            $base = "Editó {$primary['column_label']}";
        } elseif ($primary['old_value'] !== null && $primary['new_value'] !== null) {
            $base = "{$primary['column_label']}: ".Str::limit($primary['old_value'], 36).' → '.Str::limit($primary['new_value'], 36);
        } elseif ($primary['new_value'] !== null) {
            $base = "{$primary['column_label']}: ".Str::limit($primary['new_value'], 48);
        } else {
            $base = "Actualizó {$primary['column_label']}";
        }

        if ($extraCount > 0) {
            $base .= " (+{$extraCount} más)";
        }

        if ($origin !== 'system' && isset(self::ORIGIN_LABELS[$origin])) {
            $base .= ' · '.self::ORIGIN_LABELS[$origin];
        }

        return $base;
    }

    /**
     * Obtiene contexto de asistencia y horas extras registradas en el mismo rango de fechas.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     total_regular_hours: float,
     *     total_overtime_hours: float,
     *     records: list<array<string, mixed>>,
     * }
     */
    protected function buildAttendanceContext(array $filters): array
    {
        $query = AttendanceRecord::query()
            ->with('user:id,name,employee_code')
            ->whereBetween('work_date', [$filters['date_from'], $filters['date_to']])
            ->where('entry_type', 'work');

        if ($filters['user_id'] !== 'all') {
            $query->where('user_id', (int) $filters['user_id']);
        }

        $totals = (clone $query)
            ->selectRaw('COALESCE(SUM(regular_hours), 0) as regular_sum')
            ->selectRaw('COALESCE(SUM(overtime_25_hours + overtime_50_hours + overtime_75_hours + overtime_100_hours), 0) as overtime_sum')
            ->first();

        $records = $query
            ->orderByDesc('work_date')
            ->orderBy('user_id')
            ->limit(50)
            ->get()
            ->map(function (AttendanceRecord $rec) {
                $ot25 = (float) $rec->overtime_25_hours;
                $ot50 = (float) $rec->overtime_50_hours;
                $ot75 = (float) $rec->overtime_75_hours;
                $ot100 = (float) $rec->overtime_100_hours;

                return [
                    'id' => $rec->id,
                    'user_id' => $rec->user_id,
                    'user_name' => $rec->user?->name ?? "Usuario #{$rec->user_id}",
                    'employee_code' => $rec->user?->employee_code,
                    'work_date' => $rec->work_date?->toDateString(),
                    'clock_in_at' => $rec->clock_in_at?->format('H:i'),
                    'clock_out_at' => $rec->clock_out_at?->format('H:i'),
                    'clock_in_formatted' => $rec->clock_in_at?->format('h:i A'),
                    'clock_out_formatted' => $rec->clock_out_at?->format('h:i A'),
                    'regular_hours' => round((float) $rec->regular_hours, 2),
                    'overtime_total_hours' => round($ot25 + $ot50 + $ot75 + $ot100, 2),
                    'overtime_25_hours' => round($ot25, 2),
                    'overtime_50_hours' => round($ot50, 2),
                    'overtime_75_hours' => round($ot75, 2),
                    'overtime_100_hours' => round($ot100, 2),
                    'is_holiday' => (bool) $rec->is_holiday,
                    'is_sunday' => (bool) $rec->is_sunday,
                    'notes' => $rec->notes,
                ];
            })
            ->values()
            ->all();

        return [
            'total_regular_hours' => round((float) ($totals->regular_sum ?? 0), 2),
            'total_overtime_hours' => round((float) ($totals->overtime_sum ?? 0), 2),
            'records' => $records,
        ];
    }
}
