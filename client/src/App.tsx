import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import AuthSessionGuard from './components/AuthSessionGuard';
import MainLayout from './components/layout/MainLayout';
import LoginPage from './pages/LoginPage';
import { moduleRoutes } from './data/moduleData';
import { getStoredAuthUser } from './lib/authUser';

const PlaceholderPage = lazy(() => import('./pages/PlaceholderPage'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const ModulePage = lazy(() => import('./pages/ModulePage'));
const WarehouseManifestsPage = lazy(() => import('./pages/WarehouseManifestsPage'));
const WarehouseManifestDetailPage = lazy(() => import('./pages/WarehouseManifestDetailPage'));
const AdminHubsPage = lazy(() => import('./pages/admin/AdminHubsPage'));
const AdminTrucksPage = lazy(() => import('./pages/admin/AdminTrucksPage'));
const AdminVendorsPage = lazy(() => import('./pages/admin/AdminVendorsPage'));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage'));
const AdminRoutesPage = lazy(() => import('./pages/admin/AdminRoutesPage'));
const AdminBackupPage = lazy(() => import('./pages/admin/AdminBackupPage'));
const AdminBotKnowledgePage = lazy(() => import('./pages/admin/AdminBotKnowledgePage'));
const WarehouseOrderNewPage = lazy(() => import('./pages/WarehouseOrderNewPage'));
const WarehouseOrderReceivePage = lazy(() => import('./pages/WarehouseOrderReceivePage'));
const WarehouseInventoryPage = lazy(() => import('./pages/WarehouseInventoryPage'));
const WarehouseOrderListPage = lazy(() => import('./pages/WarehouseOrderListPage'));
const WarehouseIncomingPage = lazy(() => import('./pages/WarehouseIncomingPage'));
const WarehouseIncomingHcmPage = lazy(() => import('./pages/WarehouseIncomingHcmPage'));
const WarehousePriorityPage = lazy(() => import('./pages/WarehousePriorityPage'));
const WarehouseLoadPlanningPage = lazy(() => import('./pages/WarehouseLoadPlanningPage'));
const WarehouseCustomersPage = lazy(() => import('./pages/WarehouseCustomersPage'));
const DeliveryHandoverPage = lazy(() => import('./pages/DeliveryHandoverPage'));
const DeliveryEnRoutePage = lazy(() => import('./pages/DeliveryEnRoutePage'));
const DeliveryHubDropoffPage = lazy(() => import('./pages/DeliveryHubDropoffPage'));
const DeliveryLastMilePage = lazy(() => import('./pages/DeliveryLastMilePage'));
const HcmDeliveryRunsPage = lazy(() => import('./pages/HcmDeliveryRunsPage'));
const NhiemVuGiaoHangPage = lazy(() => import('./pages/NhiemVuGiaoHangPage'));
const DeliveryCodPage = lazy(() => import('./pages/DeliveryCodPage'));
const DeliveryProofPage = lazy(() => import('./pages/DeliveryProofPage'));
const TripsPage = lazy(() => import('./pages/TripsPage'));
const TripDetailPage = lazy(() => import('./pages/TripDetailPage'));
const TripLoadingSequencePage = lazy(() => import('./pages/TripLoadingSequencePage'));
const ExpectedArrivalsPage = lazy(() => import('./pages/ExpectedArrivalsPage'));
const TripExpensesPage = lazy(() => import('./pages/TripExpensesPage'));
const TripProfitPage = lazy(() => import('./pages/TripProfitPage'));
const TrucksPage = lazy(() => import('./pages/TrucksPage'));
const DriverPerformancePage = lazy(() => import('./pages/DriverPerformancePage'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const SearchWaybillsPage = lazy(() => import('./pages/SearchWaybillsPage'));
const SearchTripsPage = lazy(() => import('./pages/SearchTripsPage'));
const FinanceHubReconciliationPage = lazy(() => import('./pages/FinanceHubReconciliationPage'));
const FinanceApproveInternalPage = lazy(() => import('./pages/FinanceApproveInternalPage'));
const FinanceApproveVendorPage = lazy(() => import('./pages/FinanceApproveVendorPage'));
const FinanceVendorDebtPage = lazy(() => import('./pages/FinanceVendorDebtPage'));
const FinanceVendorTripLedgerPage = lazy(() => import('./pages/FinanceVendorTripLedgerPage'));
const FinanceCashJournalPage = lazy(() => import('./pages/FinanceCashJournalPage'));
const FinanceCashflowDashboardPage = lazy(() => import('./pages/FinanceCashflowDashboardPage'));
const DashboardKpiPage = lazy(() => import('./pages/DashboardKpiPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const HrStaffListPage = lazy(() => import('./pages/hr/HrStaffListPage'));
const HrAttendancePage = lazy(() => import('./pages/hr/HrAttendancePage'));
const AdminAttendanceLocationsPage = lazy(() => import('./pages/hr/AdminAttendanceLocationsPage'));
const FinanceStaffPage = lazy(() => import('./pages/finance/FinanceStaffPage'));
const FinanceAttendancePage = lazy(() => import('./pages/finance/FinanceAttendancePage'));
const FinancePayrollPage = lazy(() => import('./pages/finance/FinancePayrollPage'));
const SalaryAdvancesPage = lazy(() => import('./pages/finance/SalaryAdvancesPage'));
const ExpenseCategoriesPage = lazy(() => import('./pages/finance/ExpenseCategoriesPage'));
const PaymentRequestsPage = lazy(() => import('./pages/finance/PaymentRequestsPage'));
const PrintWaybillPage = lazy(() => import('./pages/print/PrintWaybillPage'));
const PrintWaybillsBulkPage = lazy(() => import('./pages/print/PrintWaybillsBulkPage'));
const PrintInventoryStockPage = lazy(() => import('./pages/print/PrintInventoryStockPage'));
const PrintLoadPlanningPage = lazy(() => import('./pages/print/PrintLoadPlanningPage'));
const PrintManifestPage = lazy(() => import('./pages/print/PrintManifestPage'));
const BusinessCrudPage = lazy(() => import('./pages/business/BusinessCrudPage'));

const pageLoading = <div role="status" className="flex min-h-48 items-center justify-center gap-2 text-[13px] font-medium text-muted-foreground"><Loader2 size={18} className="animate-spin" />Đang tải...</div>;

const businessRouteConfigs = {
  '/fleet/vehicle-costs': 'vehicleCosts',
  '/finance/fund-balances': 'fundBalances',
  '/transport/north-south': 'northSouthShipments',
  '/admin/carriers': 'carrierDirectory',
  '/transport/chanh': 'chanhShipments',
  '/warehouse/warehouses': 'warehouses',
} as const;

function DirectorOnlyRoute({ children }: { children: ReactNode }) {
  const isDirector = ((getStoredAuthUser()?.role_mask ?? 0) & 64) !== 0;
  return isDirector ? children : <Navigate to="/finance" replace />;
}

const ecoRoutes = [
  '/orders/new',
  '/orders/customers',
  '/warehouse/inventory',
  '/warehouse/orders',
  '/warehouse/warehouses',
  '/warehouse/hubs',
  '/warehouse/orders/:id/receive',
  '/warehouse/incoming',
  '/warehouse/incoming_hcm',
  '/warehouse/priority',
  '/warehouse/load-planning',
  '/warehouse/manifests',
  '/warehouse/manifests/:id',
  '/delivery/expected-arrivals',
  '/delivery/handover',
  '/delivery/en-route',
  '/delivery/hub-dropoff',
  '/delivery/last-mile',
  '/delivery/cod',
  '/delivery/proof',
  '/nhiem-vu-giao-hang',
  '/delivery/hcm-runs',
  '/trips/list',
  '/trips/expenses',
  '/trips/profit',
  '/trips/:id',
  '/trips/:id/loading-sequence',
  '/trips/:id/expenses',
  '/trips/:id/profit',
  '/trips/trunk-vehicles',
  '/trucks',
  '/drivers/performance',
  '/search/general',
  '/search/waybills',
  '/search/trips',
  '/finance/cod-reconciliation',
  '/finance/approve/internal',
  '/finance/approve/vendor',
  '/finance/vendor-debt',
  '/finance/vendor-trip-ledger',
  '/finance/hub-reconciliation',
  '/finance/cash-vouchers',
  '/finance/fund-balances',
  '/finance/cash-journal',
  '/finance/cashflow-dashboard',
  '/fleet/vehicles',
  '/fleet/internal-vehicles',
  '/fleet/vehicle-costs',
  '/transport/north-south',
  '/transport/chanh',
  '/customers/directory',
  '/dashboard/kpi',
  '/dashboard/overdue',
  '/reports/revenue',
  '/hr/staff',
  '/hr/attendance',
  '/hr/attendance-admin',
  '/finance/staff',
  '/finance/attendance',
  '/finance/payroll',
  '/finance/salary-advances',
  '/finance/expense-categories',
  '/finance/payment-requests',
  '/admin/users',
  '/admin/hubs',
  '/admin/trucks',
  '/admin/vendors',
  '/admin/routes',
  '/admin/carriers',
  '/admin/backup',
  '/admin/bot-knowledge',
  '/profile',
  '/settings',
];

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/print/waybill/:id"
          element={(
            <Suspense fallback={null}>
              <PrintWaybillPage />
            </Suspense>
          )}
        />
        <Route
          path="/print/waybills"
          element={(
            <Suspense fallback={null}>
              <PrintWaybillsBulkPage />
            </Suspense>
          )}
        />
        <Route
          path="/print/inventory-stock"
          element={(
            <Suspense fallback={null}>
              <PrintInventoryStockPage />
            </Suspense>
          )}
        />
        <Route
          path="/print/load-planning-board"
          element={(
            <Suspense fallback={null}>
              <PrintLoadPlanningPage />
            </Suspense>
          )}
        />
        <Route
          path="/print/manifest/:id"
          element={(
            <Suspense fallback={null}>
              <PrintManifestPage />
            </Suspense>
          )}
        />
        <Route
          element={(
            <AuthSessionGuard>
              <MainLayout />
            </AuthSessionGuard>
          )}
        >
          <Route path="/" element={<Suspense fallback={pageLoading}><Dashboard /></Suspense>} />
          {moduleRoutes.map((path) => (
            <Route key={path} path={path} element={<Suspense fallback={pageLoading}><ModulePage /></Suspense>} />
          ))}
          {ecoRoutes.map((path) => (
            <Route
              key={path}
              path={path}
              element={(
                <Suspense fallback={pageLoading}>
                  {path in businessRouteConfigs ? <BusinessCrudPage configKey={businessRouteConfigs[path as keyof typeof businessRouteConfigs]} /> : path === '/hr/staff' ? <HrStaffListPage /> : path === '/hr/attendance' ? <HrAttendancePage /> : path === '/hr/attendance-admin' ? <AdminAttendanceLocationsPage /> : path === '/finance/staff' ? <FinanceStaffPage /> : path === '/finance/attendance' ? <FinanceAttendancePage /> : path === '/finance/payroll' ? <DirectorOnlyRoute><FinancePayrollPage /></DirectorOnlyRoute> : path === '/finance/salary-advances' ? <SalaryAdvancesPage /> : path === '/finance/expense-categories' ? <ExpenseCategoriesPage /> : path === '/finance/payment-requests' ? <PaymentRequestsPage /> : path === '/admin/users' ? <AdminUsersPage /> : path === '/admin/hubs' || path === '/warehouse/hubs' ? <AdminHubsPage /> : path === '/admin/trucks' || path === '/fleet/internal-vehicles' || path === '/fleet/vehicles' || path === '/trucks' ? <AdminTrucksPage /> : path === '/admin/vendors' ? <AdminVendorsPage /> : path === '/admin/routes' ? <AdminRoutesPage /> : path === '/admin/backup' ? <DirectorOnlyRoute><AdminBackupPage /></DirectorOnlyRoute> : path === '/admin/bot-knowledge' ? <AdminBotKnowledgePage /> : path === '/orders/new' ? <WarehouseOrderNewPage /> : path === '/orders/customers' || path === '/customers/directory' ? <WarehouseCustomersPage /> : path === '/warehouse/orders/:id/receive' ? <WarehouseOrderReceivePage /> : path === '/warehouse/orders' ? <WarehouseOrderListPage /> : path === '/warehouse/inventory' ? <WarehouseInventoryPage /> : path === '/warehouse/incoming' ? <WarehouseIncomingPage /> : path === '/warehouse/incoming_hcm' ? <WarehouseIncomingHcmPage /> : path === '/warehouse/priority' ? <WarehousePriorityPage /> : path === '/warehouse/load-planning' ? <WarehouseLoadPlanningPage /> : path === '/warehouse/manifests' ? <WarehouseManifestsPage /> : path === '/warehouse/manifests/:id' ? <WarehouseManifestDetailPage /> : path === '/delivery/expected-arrivals' ? <ExpectedArrivalsPage /> : path === '/delivery/handover' ? <DeliveryHandoverPage /> : path === '/delivery/en-route' ? <DeliveryEnRoutePage /> : path === '/delivery/hub-dropoff' ? <DeliveryHubDropoffPage /> : path === '/delivery/last-mile' ? <DeliveryLastMilePage /> : path === '/nhiem-vu-giao-hang' ? <NhiemVuGiaoHangPage /> : path === '/delivery/hcm-runs' ? <HcmDeliveryRunsPage /> : path === '/delivery/cod' ? <DeliveryCodPage /> : path === '/delivery/proof' ? <DeliveryProofPage /> : path === '/trips/list' ? <TripsPage /> : path === '/trips/expenses' ? <TripExpensesPage /> : path === '/trips/profit' ? <TripProfitPage /> : path === '/trips/:id' ? <TripDetailPage /> : path === '/trips/:id/loading-sequence' ? <TripLoadingSequencePage /> : path === '/trips/:id/expenses' ? <TripExpensesPage /> : path === '/trips/:id/profit' ? <TripProfitPage /> : path === '/trips/trunk-vehicles' ? <TrucksPage /> : path === '/drivers/performance' ? <DriverPerformancePage /> : path === '/search/general' ? <SearchPage /> : path === '/search/waybills' ? <SearchWaybillsPage /> : path === '/search/trips' ? <SearchTripsPage /> : path === '/finance/cod-reconciliation' || path === '/finance/hub-reconciliation' ? <FinanceHubReconciliationPage /> : path === '/finance/approve/internal' ? <FinanceApproveInternalPage /> : path === '/finance/approve/vendor' ? <FinanceApproveVendorPage /> : path === '/finance/vendor-debt' ? <FinanceVendorDebtPage /> : path === '/finance/vendor-trip-ledger' ? <FinanceVendorTripLedgerPage /> : path === '/finance/cash-journal' || path === '/finance/cash-vouchers' ? <FinanceCashJournalPage /> : path === '/finance/cashflow-dashboard' ? <FinanceCashflowDashboardPage /> : path === '/dashboard/kpi' ? <DashboardKpiPage /> : path === '/settings' ? <SettingsPage /> : <PlaceholderPage /> }
                </Suspense>
              )}
            />
          ))}
          <Route path="/warehouse/orders/new" element={<Navigate to="/orders/new" replace />} />
          <Route path="/warehouse/customers" element={<Navigate to="/orders/customers" replace />} />
          <Route path="/warehouse/expected-arrivals" element={<Navigate to="/delivery/expected-arrivals" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;



















