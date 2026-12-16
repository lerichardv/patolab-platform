<?php

use App\Http\Controllers\AiAssistantController;
use App\Http\Controllers\AttendanceClockController;
use App\Http\Controllers\CaiRangeController;
use App\Http\Controllers\CreditController;
use App\Http\Controllers\CustomerController;
use App\Http\Controllers\CustomerPortal\CustomerPortalAuthController;
use App\Http\Controllers\CustomerPortal\CustomerPortalSettingsController;
use App\Http\Controllers\CustomerPortal\CustomerPortalSpecimenController;
use App\Http\Controllers\CustomerSearchController;
use App\Http\Controllers\CuttingCodeController;
use App\Http\Controllers\CuttingFormDataController;
use App\Http\Controllers\CuttingPrefixController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\Editor\CuttingController;
use App\Http\Controllers\Editor\ReportEditorController;
use App\Http\Controllers\HistotechnologistWorkOrderController;
use App\Http\Controllers\InventoryController;
use App\Http\Controllers\InventoryMovementController;
use App\Http\Controllers\InventoryProviderController;
use App\Http\Controllers\InventoryPurchaseOrderController;
use App\Http\Controllers\InvoiceController;
use App\Http\Controllers\InvoiceFormDataController;
use App\Http\Controllers\LaboratoryController;
use App\Http\Controllers\LocationController;
use App\Http\Controllers\MyAssignmentController;
use App\Http\Controllers\MySpecimenTypeTemplateController;
use App\Http\Controllers\MyWorkOrderController;
use App\Http\Controllers\PathologistFormDataController;
use App\Http\Controllers\PayrollAttendanceController;
use App\Http\Controllers\PayrollSettingsController;
use App\Http\Controllers\PayrollSummaryController;
use App\Http\Controllers\PayrollVacationController;
use App\Http\Controllers\PriceQuoteController;
use App\Http\Controllers\PriceQuoteFormDataController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\ReferrerController;
use App\Http\Controllers\ReferrerTypeController;
use App\Http\Controllers\RentalController;
use App\Http\Controllers\Reports\BillingReconciliationReportController;
use App\Http\Controllers\Reports\BillingSummaryReportController;
use App\Http\Controllers\Reports\CreditGroupReportController;
use App\Http\Controllers\Reports\CuttingsReportController;
use App\Http\Controllers\Reports\DeliveryReportController;
use App\Http\Controllers\Reports\KeywordSearchReportController;
use App\Http\Controllers\Reports\UserActivityReportController;
use App\Http\Controllers\ReportVerificationController;
use App\Http\Controllers\RoleController;
use App\Http\Controllers\SequenceController;
use App\Http\Controllers\SettingController;
use App\Http\Controllers\Settings\SpecimenImportController;
use App\Http\Controllers\SpecimenBalanceController;
use App\Http\Controllers\SpecimenCategoryController;
use App\Http\Controllers\SpecimenController;
use App\Http\Controllers\SpecimenFormDataController;
use App\Http\Controllers\SpecimenGroupController;
use App\Http\Controllers\SpecimenSequenceController;
use App\Http\Controllers\SpecimenTypeController;
use App\Http\Controllers\SpecimenTypeExaminationController;
use App\Http\Controllers\SpecimenTypeTemplateController;
use App\Http\Controllers\StickerController;
use App\Http\Controllers\StorageController;
use App\Http\Controllers\UserCommissionController;
use App\Http\Controllers\UserCommissionRuleController;
use App\Http\Controllers\UserController;
use App\Http\Controllers\UserDeductionController;
use App\Http\Controllers\WorkOrderController;
use App\Http\Controllers\WorkOrderDeliveryNoteController;
use App\Http\Controllers\WorkOrderTaskController;
use App\Http\Controllers\WorkOrderTypeController;
use App\Models\Department;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Route;

$useDomainSeparation = app()->isProduction()
    && filled(config('app.portal_domain'))
    && filled(config('app.admin_domain'));

// =========================================================================
// 1. CUSTOMER PORTAL ROUTES
// =========================================================================
$portalRoutes = function () use ($useDomainSeparation): void {
    if ($useDomainSeparation) {
        // On the portal subdomain, redirect root "/" straight to /portal/login
        Route::get('/', fn () => redirect()->route('customer-portal.login'));
    }

    // Customer Portal routes
    Route::prefix('portal')->name('customer-portal.')->group(function () {
        Route::middleware('guest:customer')->group(function () {
            Route::get('login', [CustomerPortalAuthController::class, 'create'])->name('login');
            Route::post('login', [CustomerPortalAuthController::class, 'store'])->name('login.store');
        });

        Route::middleware(['auth:customer', 'customer.active'])->group(function () {
            Route::post('logout', [CustomerPortalAuthController::class, 'destroy'])->name('logout');

            Route::get('/', [CustomerPortalSpecimenController::class, 'index'])->name('dashboard');
            Route::get('specimens', [CustomerPortalSpecimenController::class, 'index'])->name('specimens.index');
            Route::get('specimens/stream', [CustomerPortalSpecimenController::class, 'stream'])->name('specimens.stream');
            Route::get('specimens/{specimen_code}', [CustomerPortalSpecimenController::class, 'show'])->name('specimens.show');
            Route::get('specimens/{specimen_code}/report', [CustomerPortalSpecimenController::class, 'downloadReport'])->name('specimens.report');

            Route::get('settings/profile', [CustomerPortalSettingsController::class, 'editProfile'])->name('settings.profile');
            Route::get('settings/password', [CustomerPortalSettingsController::class, 'editPassword'])->name('settings.password');
            Route::put('settings/password', [CustomerPortalSettingsController::class, 'updatePassword'])->name('settings.password.update');
        });
    });

    if ($useDomainSeparation) {
        // Block any non-/portal/* paths on the portal subdomain
        Route::fallback(fn () => redirect()->route('customer-portal.login'));
    }
};

if ($useDomainSeparation) {
    Route::domain(config('app.portal_domain'))->group($portalRoutes);
} else {
    $portalRoutes();
}

// =========================================================================
// 2. MAIN ADMIN APP ROUTES
// =========================================================================
$adminRoutes = function () use ($useDomainSeparation): void {
    if ($useDomainSeparation) {
        // Forward accidental /portal/* visits on the admin domain to the portal subdomain
        Route::any('/portal/{any?}', function () {
            return redirect()->away('https://'.config('app.portal_domain').request()->getRequestUri());
        })->where('any', '.*');
    }

    Route::get('/', function () {
        return view('welcome');
    })->name('home');

    Route::get('/logout', function (Request $request) {
        Auth::guard('web')->logout();

        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return redirect('/');
    })->name('logout.get');

    Route::get('/v/{report_code}', ReportVerificationController::class)->name('report.verify');

    Route::get('/dev-login', function () {
        Auth::loginUsingId(7);

        return redirect('/specimens/BIO-0010-08-2026/report-editor');
    });

    Route::get('specimen/{specimen_code}', [SpecimenController::class, 'showPublic'])->name('specimens.show-public');
    Route::get('specimen-group/{id}', [SpecimenGroupController::class, 'showPublic'])->name('specimen-groups.show-public');
    Route::get('s/{code}', [StickerController::class, 'redirectShortUrl'])->name('specimens.short-url');
    Route::get('maintenance', fn () => response()->view('errors.503'))->name('maintenance');

    Route::middleware(['auth:web', 'verified'])->group(function () {
        Route::get('dashboard', DashboardController::class)->name('dashboard');
        Route::get('customers/export', [CustomerController::class, 'export'])->name('customers.export');
        Route::get('customers/import', [CustomerController::class, 'importPage'])->name('customers.import-page');
        Route::post('customers/import/parse', [CustomerController::class, 'parseImport'])->name('customers.import-parse');
        Route::post('customers/import/row', [CustomerController::class, 'importRow'])->name('customers.import-row');
        Route::get('customers/search', [CustomerSearchController::class, 'search'])->name('customers.search');
        Route::get('customers/check-email', [CustomerController::class, 'checkEmail'])->name('customers.check-email');
        Route::resource('customers', CustomerController::class);

        Route::get('departments', function () {
            return response()->json(Department::orderBy('name')->get());
        })->name('departments.index');

        Route::get('departments/{department}/municipalities', function (Department $department) {
            return response()->json($department->municipalities()->orderBy('name')->get());
        })->name('departments.municipalities.index');
        Route::resource('users', UserController::class);
        Route::put('user-commission-rules/bulk-update', [UserCommissionRuleController::class, 'bulkUpdate'])->name('user-commission-rules.bulk-update');
        Route::delete('user-commission-rules/bulk-delete', [UserCommissionRuleController::class, 'bulkDestroy'])->name('user-commission-rules.bulk-delete');
        Route::resource('user-commission-rules', UserCommissionRuleController::class);
        Route::get('user-commissions/summary', [UserCommissionController::class, 'summary'])->name('user-commissions.summary');
        Route::post('user-commissions/bulk-approve', [UserCommissionController::class, 'bulkApprove'])->name('user-commissions.bulk-approve');
        Route::resource('user-commissions', UserCommissionController::class)->only(['index', 'update', 'destroy']);
        Route::post('user-commissions/{userCommission}/approve', [UserCommissionController::class, 'approve'])->name('user-commissions.approve');
        Route::resource('roles', RoleController::class);
        Route::get('specimens/load-more', [SpecimenController::class, 'loadMore'])->name('specimens.load-more');
        Route::post('specimens/reserve-code', [SpecimenSequenceController::class, 'reserve'])->name('specimens.reserve-code');
        Route::post('specimens/regenerate-code', [SpecimenSequenceController::class, 'regenerate'])->name('specimens.regenerate-code');
        Route::post('specimens/update-order', [SpecimenController::class, 'updateOrder'])->name('specimens.update-order');
        Route::post('specimens/bulk-action', [SpecimenController::class, 'bulkAction'])->name('specimens.bulk-action');
        Route::post('specimens/{specimen}/change-status', [SpecimenController::class, 'changeStatus'])->name('specimens.change-status');
        Route::post('specimens/{specimen}/advance-status', [SpecimenController::class, 'advanceStatus'])->name('specimens.advance-status');
        Route::post('specimens/{specimen}/assign-user', [SpecimenController::class, 'assignUser'])->name('specimens.assign-user');
        Route::post('specimens/{specimen}/unassign-user', [SpecimenController::class, 'unassignUser'])->name('specimens.unassign-user');
        Route::post('specimens/{specimen}/assign-collaborator', [SpecimenController::class, 'assignCollaborator'])->name('specimens.assign-collaborator');
        Route::post('specimens/{specimen}/unassign-collaborator', [SpecimenController::class, 'unassignCollaborator'])->name('specimens.unassign-collaborator');
        Route::get('specimens/{specimen}/commissions-preview', [SpecimenController::class, 'commissionsPreview'])->name('specimens.commissions-preview');
        Route::post('specimens/{specimen}/approve-commissions-and-finalize', [SpecimenController::class, 'approveCommissionsAndFinalize'])->name('specimens.approve-commissions-and-finalize');
        Route::post('specimens/{specimen}/commissions/approve-all', [SpecimenController::class, 'approveAllCommissions'])->name('specimens.commissions.approve-all');
        Route::get('my-assignments', [MyAssignmentController::class, 'index'])->name('my-assignments.index');
        Route::get('my-assignments/load-more', [MyAssignmentController::class, 'loadMore'])->name('my-assignments.load-more');
        Route::post('specimen-groups', [SpecimenGroupController::class, 'store'])->name('specimen-groups.store');
        Route::post('specimen-groups/{group}/add-specimens', [SpecimenGroupController::class, 'addSpecimens'])->name('specimen-groups.add-specimens');
        Route::get('specimen-groups/search', [SpecimenGroupController::class, 'search'])->name('specimen-groups.search');
        Route::get('specimen-groups/{group}/details', [SpecimenGroupController::class, 'details'])->name('specimen-groups.details');
        Route::get('specimen-groups/{group}/customer-info', [SpecimenGroupController::class, 'customerInfo'])->name('specimen-groups.customer-info');
        Route::put('specimen-groups/{group}/customer', [SpecimenGroupController::class, 'updateCustomer'])->name('specimen-groups.update-customer');
        Route::get('specimen-groups/{group}/merge-data', [SpecimenGroupController::class, 'mergeData'])->name('specimen-groups.merge-data');
        Route::get('specimen-groups/search-merge-candidates', [SpecimenGroupController::class, 'searchMergeCandidates'])->name('specimen-groups.search-merge-candidates');
        Route::post('specimen-groups/{group}/merge', [SpecimenGroupController::class, 'merge'])->name('specimen-groups.merge');

        // Specimen Report Editor routes
        Route::get('specimens/can-finalize', [ReportEditorController::class, 'canFinalize'])->name('specimens.can-finalize');
        Route::get('specimens/templates/available', [ReportEditorController::class, 'getAvailableTemplates'])->name('specimens.templates.available');
        Route::get('specimens/{specimen:sequence_code}/report-editor', [ReportEditorController::class, 'show'])->name('specimens.report-editor');
        Route::post('specimens/{specimen:sequence_code}/report-editor', [ReportEditorController::class, 'store'])->name('specimens.report-editor.store');
        Route::post('specimens/{specimen:sequence_code}/report-editor/save', [ReportEditorController::class, 'save'])->name('specimens.report-editor.save');
        Route::post('specimens/{specimen:sequence_code}/report-editor/update-date', [ReportEditorController::class, 'updateDate'])->name('specimens.report-editor.update-date');
        Route::post('specimens/{specimen:sequence_code}/report-editor/apply-template', [ReportEditorController::class, 'applyTemplate'])->name('specimens.report-editor.apply-template');
        Route::post('specimens/{specimen:sequence_code}/report-editor/transition-state', [ReportEditorController::class, 'transitionState'])->name('specimens.report-editor.transition-state');

        Route::post('specimens/{specimen:sequence_code}/report-editor/generate-temp-pdf', [ReportEditorController::class, 'generateTempPdf'])->name('specimens.report-editor.generate-temp-pdf');
        Route::post('specimens/{specimen:sequence_code}/report-editor/upload-image', [ReportEditorController::class, 'uploadImage'])->name('specimens.report-editor.upload-image');
        Route::post('specimens/{specimen:sequence_code}/report-editor/update-products', [ReportEditorController::class, 'updateProducts'])->name('specimens.report-editor.update-products');
        Route::get('specimens/{specimen:sequence_code}/report-editor/pdf', [ReportEditorController::class, 'downloadPdf'])->name('specimens.report-editor.pdf');

        // Specimen Cutting routes
        Route::put('cuttings/bulk-update', [CuttingController::class, 'bulkUpdate'])->name('cuttings.bulk-update');
        Route::delete('cuttings/bulk-delete', [CuttingController::class, 'bulkDestroy'])->name('cuttings.bulk-delete');
        Route::post('specimens/{specimen:sequence_code}/cuttings', [CuttingController::class, 'store'])->name('cuttings.store');
        Route::put('cuttings/{cutting}', [CuttingController::class, 'update'])->name('cuttings.update');
        Route::put('cuttings/{cutting}/status', [CuttingController::class, 'updateStatus'])->name('cuttings.update-status');
        Route::delete('cuttings/{cutting}', [CuttingController::class, 'destroy'])->name('cuttings.destroy');
        Route::get('cuttings/form-data', CuttingFormDataController::class)->name('cuttings.form-data');
        Route::resource('cutting-codes', CuttingCodeController::class);
        Route::resource('cutting-prefixes', CuttingPrefixController::class);
        Route::post('specimens/{specimen:sequence_code}/generate-report', [SpecimenController::class, 'generateReport'])->name('specimens.generate-report');
        Route::get('specimens/quick-edit-metadata', [SpecimenController::class, 'quickEditMetadata'])->name('specimens.quick-edit-metadata');
        Route::post('specimens/{specimen}/quick-update', [SpecimenController::class, 'quickUpdate'])->name('specimens.quick-update');
        Route::get('specimens/{specimen}/report-email-data', [SpecimenController::class, 'reportEmailData'])->name('specimens.report-email-data');
        Route::post('specimens/{specimen}/send-report', [SpecimenController::class, 'sendReport'])->name('specimens.send-report');
        Route::get('specimens/form-data', SpecimenFormDataController::class)->name('specimens.form-data');
        Route::get('specimens/pathologists/form-data', PathologistFormDataController::class)->name('specimens.pathologists.form-data');
        Route::resource('specimens', SpecimenController::class);
        Route::get('invoices/export', [InvoiceController::class, 'export'])->name('invoices.export');
        Route::get('invoices/{invoice}/audit-history', [InvoiceController::class, 'auditHistory'])->name('invoices.audit-history');
        Route::post('invoices/{invoice}/restore-audit-change', [InvoiceController::class, 'restoreAuditChange'])->name('invoices.restore-audit-change');
        Route::get('invoices/form-data', InvoiceFormDataController::class)->name('invoices.form-data');
        Route::resource('invoices', InvoiceController::class)->only(['index', 'update']);
        Route::post('invoices/{invoice}/extract-specimens', [InvoiceController::class, 'extractSpecimens'])->name('invoices.extract-specimens');
        Route::get('price-quotes/form-data', PriceQuoteFormDataController::class)->name('price-quotes.form-data');
        Route::post('price-quotes/{price_quote}/send-email', [PriceQuoteController::class, 'sendEmail'])->name('price-quotes.send-email');
        Route::resource('price-quotes', PriceQuoteController::class);
        Route::get('reports/credit-group/export', [CreditGroupReportController::class, 'export'])->name('reports.credit-group.export');
        Route::get('reports/credit-group', [CreditGroupReportController::class, 'index'])->name('reports.credit-group.index');
        Route::get('reports/cuttings/export', [CuttingsReportController::class, 'export'])->name('reports.cuttings.export');
        Route::get('reports/cuttings', [CuttingsReportController::class, 'index'])->name('reports.cuttings.index');
        Route::get('reports/billing-summary/export', [BillingSummaryReportController::class, 'export'])->name('reports.billing-summary.export');
        Route::get('reports/billing-summary', [BillingSummaryReportController::class, 'index'])->name('reports.billing-summary.index');
        Route::get('reports/billing-reconciliation/export', [BillingReconciliationReportController::class, 'export'])->name('reports.billing-reconciliation.export');
        Route::get('reports/billing-reconciliation', [BillingReconciliationReportController::class, 'index'])->name('reports.billing-reconciliation.index');
        Route::get('reports/delivery/export', [DeliveryReportController::class, 'export'])->name('reports.delivery.export');
        Route::get('reports/delivery', [DeliveryReportController::class, 'index'])->name('reports.delivery.index');
        Route::get('reports/keywords/stream', [KeywordSearchReportController::class, 'stream'])->name('reports.keywords.stream');
        Route::get('reports/keywords/export', [KeywordSearchReportController::class, 'export'])->name('reports.keywords.export');
        Route::get('reports/keywords/{specimen:sequence_code}/preview-data', [KeywordSearchReportController::class, 'previewData'])->name('reports.keywords.preview-data');
        Route::get('reports/keywords/{specimen:sequence_code}/preview-pdf', [KeywordSearchReportController::class, 'previewPdf'])->name('reports.keywords.preview-pdf');
        Route::get('reports/keywords', [KeywordSearchReportController::class, 'index'])->name('reports.keywords.index');
        Route::get('reports/user-activity/export', [UserActivityReportController::class, 'export'])->name('reports.user-activity.export');
        Route::get('reports/user-activity', [UserActivityReportController::class, 'index'])->name('reports.user-activity.index');
        Route::get('credits/export', [CreditController::class, 'export'])->name('credits.export');
        Route::resource('credits', CreditController::class)->only(['index', 'update']);
        Route::post('credits/{credit}/pay', [CreditController::class, 'pay'])->name('credits.pay');
        Route::post('credits/{credit}/pay-final', [CreditController::class, 'payFinal'])->name('credits.pay-final');
        Route::post('credits/{credit}/mark-as-paid', [CreditController::class, 'markAsPaid'])->name('credits.mark-as-paid');
        Route::post('credits/{credit}/extract-specimens', [CreditController::class, 'extractSpecimens'])->name('credits.extract-specimens');

        Route::get('rentals/options', [RentalController::class, 'options'])->name('rentals.options');
        Route::resource('rentals', RentalController::class)->only(['index', 'store', 'update']);
        Route::post('rentals/{rental}/pay', [RentalController::class, 'pay'])->name('rentals.pay');

        Route::get('specimens-balance', [SpecimenBalanceController::class, 'index'])->name('specimens-balance.index');
        Route::get('specimens-balance/load-more', [SpecimenBalanceController::class, 'loadMore'])->name('specimens-balance.load-more');
        Route::get('specimens-balance/unassigned-list', [SpecimenBalanceController::class, 'unassignedList'])->name('specimens-balance.unassigned-list');
        Route::get('specimens-balance/expired-list', [SpecimenBalanceController::class, 'expiredList'])->name('specimens-balance.expired-list');
        Route::get('specimens-balance/durations-data', [SpecimenBalanceController::class, 'durationsData'])->name('specimens-balance.durations-data');
        Route::post('specimens-balance/{specimen}/reschedule', [SpecimenBalanceController::class, 'reschedule'])->name('specimens-balance.reschedule');
        Route::post('specimens-balance/bulk-reschedule', [SpecimenBalanceController::class, 'bulkReschedule'])->name('specimens-balance.bulk-reschedule');
        Route::post('specimens-balance/durations', [SpecimenBalanceController::class, 'saveDurations'])->name('specimens-balance.durations');
        Route::post('specimen-type-templates/upload-image', [SpecimenTypeTemplateController::class, 'uploadImage'])->name('specimen-type-templates.upload-image');
        Route::resource('specimen-type-templates', SpecimenTypeTemplateController::class);

        Route::post('my-specimen-type-templates/upload-image', [MySpecimenTypeTemplateController::class, 'uploadImage'])->name('my-specimen-type-templates.upload-image');
        Route::post('my-specimen-type-templates/share', [MySpecimenTypeTemplateController::class, 'share'])->name('my-specimen-type-templates.share');
        Route::delete('my-specimen-type-templates/share/{permission}', [MySpecimenTypeTemplateController::class, 'revokeShare'])->name('my-specimen-type-templates.revoke-share');
        Route::post('my-specimen-type-templates/share/bulk-revoke', [MySpecimenTypeTemplateController::class, 'bulkRevokeShare'])->name('my-specimen-type-templates.bulk-revoke-share');
        Route::resource('my-specimen-type-templates', MySpecimenTypeTemplateController::class);
        Route::resource('specimen-categories', SpecimenCategoryController::class);
        Route::get('specimen-types/import', [SpecimenTypeController::class, 'importPage'])->name('specimen-types.import-page');
        Route::post('specimen-types/import/parse', [SpecimenTypeController::class, 'parseImport'])->name('specimen-types.import-parse');
        Route::post('specimen-types/import/row', [SpecimenTypeController::class, 'importRow'])->name('specimen-types.import-row');
        Route::get('specimen-types/{specimen_type}/states', [SpecimenTypeController::class, 'getStates'])->name('specimen-types.get-states');
        Route::put('specimen-types/{specimen_type}/states', [SpecimenTypeController::class, 'updateStates'])->name('specimen-types.update-states');
        Route::resource('specimen-types', SpecimenTypeController::class);
        Route::get('specimen-type-examinations/import', [SpecimenTypeExaminationController::class, 'importPage'])->name('specimen-type-examinations.import-page');
        Route::post('specimen-type-examinations/import/parse', [SpecimenTypeExaminationController::class, 'parseImport'])->name('specimen-type-examinations.import-parse');
        Route::post('specimen-type-examinations/import/row', [SpecimenTypeExaminationController::class, 'importRow'])->name('specimen-type-examinations.import-row');
        Route::resource('specimen-type-examinations', SpecimenTypeExaminationController::class);
        Route::get('work-orders/control', function (Request $request) {
            $query = $request->getQueryString();

            return redirect()->to('/histotechnologist-work-orders'.($query ? '?'.$query : ''));
        })->name('work-orders.control');
        Route::resource('work-orders', WorkOrderTypeController::class)
            ->only(['index', 'store', 'update', 'destroy'])
            ->parameters([
                'work-orders' => 'work_order_type',
            ]);
        Route::resource('work-order-tasks', WorkOrderTaskController::class);
        Route::get('work-order-records/{work_order}', [WorkOrderController::class, 'show'])->name('work-order-records.show');
        Route::post('work-order-records', [WorkOrderController::class, 'store'])->name('work-order-records.store');
        Route::put('work-order-records/{work_order}', [WorkOrderController::class, 'update'])->name('work-order-records.update');
        Route::delete('work-order-records/{work_order}', [WorkOrderController::class, 'destroy'])->name('work-order-records.destroy');
        Route::get('admin-work-orders', [WorkOrderController::class, 'index'])->name('admin-work-orders.index');
        Route::get('my-work-orders', [MyWorkOrderController::class, 'index'])->name('my-work-orders.index');
        Route::put('my-work-orders/{work_order}/status', [MyWorkOrderController::class, 'updateStatus'])->name('my-work-orders.update-status');

        // Work Order Delivery Notes
        Route::get('work-orders/{work_order}/delivery-note', [WorkOrderDeliveryNoteController::class, 'show'])->name('work-orders.delivery-note.show');
        Route::post('work-orders/{work_order}/delivery-note/save', [WorkOrderDeliveryNoteController::class, 'save'])->name('work-orders.delivery-note.save');
        Route::delete('work-orders/{work_order}/delivery-note', [WorkOrderDeliveryNoteController::class, 'destroy'])->name('work-orders.delivery-note.destroy');
        Route::get('work-orders/{work_order}/delivery-note/pdf', [WorkOrderDeliveryNoteController::class, 'downloadPdf'])->name('work-orders.delivery-note.pdf');
        Route::post('work-orders/{work_order}/delivery-note/upload-image', [WorkOrderDeliveryNoteController::class, 'uploadImage'])->name('work-orders.delivery-note.upload-image');

        // Histotechnologist Work Orders Control routes
        Route::get('histotechnologist-work-orders', [HistotechnologistWorkOrderController::class, 'index'])->name('histotechnologist-work-orders.index');
        Route::post('histotechnologist-work-orders/{work_order}/users', [HistotechnologistWorkOrderController::class, 'assignTechnician'])->name('histotechnologist-work-orders.assign');
        Route::delete('histotechnologist-work-orders/{work_order}/users/{user}', [HistotechnologistWorkOrderController::class, 'unassignTechnician'])->name('histotechnologist-work-orders.unassign');
        Route::put('histotechnologist-work-orders/{work_order}/status', [HistotechnologistWorkOrderController::class, 'updateStatus'])->name('histotechnologist-work-orders.update-status');
        Route::get('referrers/{referrer}/specimens', [ReferrerController::class, 'specimens'])->name('referrers.specimens');
        Route::resource('referrers', ReferrerController::class);
        Route::resource('referrer-types', ReferrerTypeController::class);
        Route::resource('locations', LocationController::class);
        Route::resource('cai-ranges', CaiRangeController::class);
        Route::resource('sequences', SequenceController::class);
        Route::resource('storages', StorageController::class);
        Route::resource('products', ProductController::class);
        Route::resource('inventory-providers', InventoryProviderController::class);
        Route::put('inventory-purchase-orders/{inventory_purchase_order}/status', [InventoryPurchaseOrderController::class, 'updateStatus'])->name('inventory-purchase-orders.update-status');
        Route::resource('inventory-purchase-orders', InventoryPurchaseOrderController::class);
        Route::post('inventories/abastecer', [InventoryController::class, 'abastecer'])->name('inventories.abastecer');
        Route::resource('inventories', InventoryController::class);
        Route::get('inventory-movements', [InventoryMovementController::class, 'index'])->name('inventory-movements.index');

        Route::get('settings/system', [SettingController::class, 'index'])->name('settings.system.index');
        Route::put('settings/system', [SettingController::class, 'update'])->name('settings.system.update');
        Route::get('settings/system/specimens-import', [SpecimenImportController::class, 'index'])->name('settings.system.specimens-import.index');
        Route::post('settings/system/specimens-import/upload', [SpecimenImportController::class, 'upload'])->name('settings.system.specimens-import.upload');
        Route::post('settings/system/specimens-import/chunk', [SpecimenImportController::class, 'processChunk'])->name('settings.system.specimens-import.chunk');
        Route::delete('settings/system/specimens-import/{token}', [SpecimenImportController::class, 'cleanup'])->name('settings.system.specimens-import.cleanup');
        Route::post('ai-assistant/chat', [AiAssistantController::class, 'chat'])->name('ai-assistant.chat');

        // Stickers PDF Generation & Data
        Route::get('stickers/data', [StickerController::class, 'getStickersData'])->name('stickers.data');
        Route::post('stickers/specimens', [StickerController::class, 'generateSpecimensPdf'])->name('stickers.specimens');
        Route::post('stickers/cuttings', [StickerController::class, 'generateCuttingsPdf'])->name('stickers.cuttings');

        // Laboratories Management
        Route::resource('laboratories', LaboratoryController::class)->except(['create', 'show', 'edit']);

        // Attendance & Payroll Module
        Route::post('attendance/clock-in', [AttendanceClockController::class, 'clockIn'])->name('attendance.clock-in');
        Route::post('attendance/clock-out', [AttendanceClockController::class, 'clockOut'])->name('attendance.clock-out');

        Route::prefix('payroll')->name('payroll.')->group(function () {
            Route::get('attendance', [PayrollAttendanceController::class, 'index'])->name('attendance.index');
            Route::get('vacations', [PayrollVacationController::class, 'index'])->name('vacations.index');
            Route::post('attendance/clock-by-code', [PayrollAttendanceController::class, 'clockByCode'])->name('attendance.clock-by-code');
            Route::post('attendance/vacations', [PayrollAttendanceController::class, 'storeVacations'])->name('attendance.vacations.store');
            Route::post('attendance', [PayrollAttendanceController::class, 'store'])->name('attendance.store');
            Route::put('attendance/{attendanceRecord}', [PayrollAttendanceController::class, 'update'])->name('attendance.update');
            Route::post('attendance/{attendanceRecord}/resolve-late', [PayrollAttendanceController::class, 'resolveLate'])->name('attendance.resolve-late');
            Route::delete('attendance/{attendanceRecord}', [PayrollAttendanceController::class, 'destroy'])->name('attendance.destroy');

            Route::get('summary', [PayrollSummaryController::class, 'index'])->name('summary.index');
            Route::get('summary/export', [PayrollSummaryController::class, 'export'])->name('summary.export');
            Route::get('summary/pdf', [PayrollSummaryController::class, 'exportPdf'])->name('summary.pdf');
            Route::get('summary/{user}/details', [PayrollSummaryController::class, 'userDetails'])->name('summary.details');
            Route::patch('summary/{user}/pay-mode', [PayrollSummaryController::class, 'updatePayMode'])->name('summary.pay-mode');
            Route::get('summary/{user}/payslip', [PayrollSummaryController::class, 'payslipPdf'])->name('summary.payslip');

            Route::get('loans', [UserDeductionController::class, 'index'])->name('loans.index');
            Route::get('user-deductions/bulk-preview', [UserDeductionController::class, 'bulkPreview'])->name('user-deductions.bulk-preview');
            Route::post('user-deductions/bulk-assign', [UserDeductionController::class, 'bulkAssign'])->name('user-deductions.bulk-assign');
            Route::get('user-deductions/{userDeduction}', [UserDeductionController::class, 'show'])->name('user-deductions.show');
            Route::post('user-deductions', [UserDeductionController::class, 'store'])->name('user-deductions.store');
            Route::put('user-deductions/{userDeduction}', [UserDeductionController::class, 'update'])->name('user-deductions.update');
            Route::delete('user-deductions/{userDeduction}', [UserDeductionController::class, 'destroy'])->name('user-deductions.destroy');

            Route::get('settings', [PayrollSettingsController::class, 'index'])->name('settings.index');
            Route::put('settings/general', [PayrollSettingsController::class, 'updateGeneral'])->name('settings.general.update');
            Route::put('settings/schedules', [PayrollSettingsController::class, 'updateSchedules'])->name('settings.schedules.update');
            Route::post('settings/overtime-rules', [PayrollSettingsController::class, 'storeOvertimeRule'])->name('settings.overtime-rules.store');
            Route::put('settings/overtime-rules/{overtimeRule}', [PayrollSettingsController::class, 'updateOvertimeRule'])->name('settings.overtime-rules.update');
            Route::delete('settings/overtime-rules/{overtimeRule}', [PayrollSettingsController::class, 'destroyOvertimeRule'])->name('settings.overtime-rules.destroy');
            Route::post('settings/holidays', [PayrollSettingsController::class, 'storeHoliday'])->name('settings.holidays.store');
            Route::put('settings/holidays/{payrollHoliday}', [PayrollSettingsController::class, 'updateHoliday'])->name('settings.holidays.update');
            Route::delete('settings/holidays/{payrollHoliday}', [PayrollSettingsController::class, 'destroyHoliday'])->name('settings.holidays.destroy');
            Route::post('settings/deduction-presets', [PayrollSettingsController::class, 'storePreset'])->name('settings.deduction-presets.store');
            Route::put('settings/deduction-presets/{payrollDeductionPreset}', [PayrollSettingsController::class, 'updatePreset'])->name('settings.deduction-presets.update');
            Route::delete('settings/deduction-presets/{payrollDeductionPreset}', [PayrollSettingsController::class, 'destroyPreset'])->name('settings.deduction-presets.destroy');
        });
    });

    // Route::get('/phpinfo', function () {
    //     phpinfo();
    // });

    require __DIR__.'/settings.php';
};

if ($useDomainSeparation) {
    Route::domain(config('app.admin_domain'))->group($adminRoutes);
} else {
    $adminRoutes();
}
