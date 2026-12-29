import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, Banknote, Building2, Eye, Filter, Fuel, Loader2, Package, Pencil, Plus, Printer, RotateCcw, Save, Search, Tag, Trash2, Truck as TruckIcon, X } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { clsx } from 'clsx';
import { ApiError, apiRequest } from '../lib/api';
import { formatMoney } from '../lib/formatMoney';
import { FilterPanel } from '../components/ui/FilterPanel';
import { FilterSelect } from '../components/ui/FilterSelect';
import ColumnVisibilityDropdown from '../components/ui/ColumnVisibilityDropdown';
import { ConfirmDialog, type ConfirmDialogState } from '../components/ui/ConfirmDialog';
import type { AuthUserProfile } from './login/types';
import TripStatusActionDialog from './trips/dialogs/TripStatusActionDialog';
import TripManifestDetailDialog from './trips/dialogs/TripManifestDetailDialog';
import TripTruckDetailDialog from './trips/dialogs/TripTruckDetailDialog';
import EditTripScheduleDialog, { type TripScheduleFormState } from './trips/dialogs/EditTripScheduleDialog';
import EditTripTransportDialog from './trips/dialogs/EditTripTransportDialog';
import { canConfirmTripArrival } from './trips/tripKanbanUtils';
import { buildTripScheduleRouteStops, toLocalDateTimeInput } from './trips/tripScheduleUtils';
import AddWaybillsToManifestDialog from './warehouse/manifests/dialogs/AddWaybillsToManifestDialog';
import type { ManifestAddSubmitItem } from './warehouse/manifests/addManifestFormUtils';
import { buildInventoryTripLinesQuery, filterManifestAddableInventoryRows, isIncompleteSplitRow } from './warehouse/inventory/inventoryTripLines';
import type { WaybillInventoryItem } from './warehouse/inventory/types';
import type { AddWaybillsFormState, LoadPlanningManifest } from './warehouse/manifests/types';
import type { FilterOption, HubSummary, ListResponse, ManifestDetail, Trip, TripAction, TruckSummary, WaybillFilters, WaybillSummary } from './trips/types';
import FinanceCashJournalPage from './FinanceCashJournalPage';
import ManifestExpensesSection from './warehouse/manifests/dialogs/ManifestExpensesSection';
import { resolveDispatchDefault, resolveManifestLoadedCargo } from './warehouse/manifests/manifestDispatchDefaults';

const USER_PROFILE_KEY = 'eco_user_profile';
const DRIVER = 4;
const DISPATCHER = 8;
const ACCOUNTANT = 16;
const MANAGER = 32;
const DIRECTOR = 64;

type WaybillColumnId = 'loading_position' | 'waybill_code' | 'package_count' | 'sender_info' | 'receiver_info' | 'bill_cargo_description' | 'loaded_cargo_description' | 'origin_hub_id' | 'dest_hub_id' | 'current_state' | 'payment_type' | 'allocated_cod' | 'allocated_collect' | 'weight' | 'dimensions' | 'volumetric_weight' | 'actions';

type WaybillColumn = { id: WaybillColumnId; label: string; className?: string; required?: boolean };

const waybillHeaders: WaybillColumn[] = [
  { id: 'loading_position', label: 'Vị trí', className: 'w-[82px] text-center' },
  { id: 'waybill_code', label: 'Mã vận đơn', required: true },
  { id: 'package_count', label: 'Số kiện', className: 'w-[84px] text-center' },
  { id: 'sender_info', label: 'Người gửi' },
  { id: 'receiver_info', label: 'Người nhận' },
  { id: 'loaded_cargo_description', label: 'ND hàng thực đi', className: 'min-w-[180px]' },
  { id: 'bill_cargo_description', label: 'ND hàng trên bill', className: 'min-w-[180px]' },
  { id: 'origin_hub_id', label: 'Hub đi' },
  { id: 'dest_hub_id', label: 'Hub đến' },
  { id: 'current_state', label: 'Trạng thái' },
  { id: 'payment_type', label: 'Thanh toán' },
  { id: 'allocated_cod', label: 'COD', className: 'text-right' },
  { id: 'allocated_collect', label: 'Phải thu khi phát', className: 'text-right' },
  { id: 'weight', label: 'Cân nặng' },
  { id: 'dimensions', label: 'Kích thước' },
  { id: 'volumetric_weight', label: 'TL quy đổi' },
  { id: 'actions', label: 'Thao tác', className: 'w-[128px] min-w-[128px]' },
];

const WAYBILL_COLUMN_STORAGE_KEY = 'eco_trip_waybill_visible_columns_v1';
const waybillHeaderById = new Map(waybillHeaders.map((header) => [header.id, header]));
const defaultWaybillColumns = waybillHeaders.filter(({ id }) => !['bill_cargo_description', 'allocated_cod', 'allocated_collect'].includes(id)).map(({ id }) => id);

function loadWaybillColumns(): WaybillColumnId[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(WAYBILL_COLUMN_STORAGE_KEY) ?? 'null');
    if (Array.isArray(saved)) {
      const ids = [...new Set(saved.filter((id): id is WaybillColumnId => waybillHeaderById.has(id)))];
      if (ids.includes('waybill_code')) return ids;
    }
  } catch {
    return defaultWaybillColumns;
  }
  return defaultWaybillColumns;
}

const getAvailableTripActions = (status?: string | null): TripAction[] => {
  switch (String(status || '')) {
    case 'PLANNED':
      return ['start', 'cancel'];
    case 'IN_TRANSIT':
      return ['arrive'];
    case 'ARRIVED':
      return ['complete'];
    default:
      return [];
  }
};

const tripStatusOptions: FilterOption[] = [
  { value: 'PLANNED', label: 'Đang lập kế hoạch' },
  { value: 'IN_TRANSIT', label: 'Xe đã khởi hành' },
  { value: 'ARRIVED', label: 'Xe đã đến' },
  { value: 'COMPLETED', label: 'Hoàn tất' },
  { value: 'CANCELLED', label: 'Đã hủy' },
];

const paymentOptions: FilterOption[] = [{ value: 'PP', label: 'PP' }, { value: 'CC', label: 'CC' }, { value: 'COD', label: 'COD' }];
const statusConfig: Record<string, string> = { PLANNED: 'bg-amber-50 text-amber-700 border-amber-200', IN_TRANSIT: 'bg-blue-50 text-blue-700 border-blue-200', ARRIVED: 'bg-purple-50 text-purple-700 border-purple-200', COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200', CANCELLED: 'bg-red-50 text-red-700 border-red-200' };
const waybillStatusConfig: Record<string, string> = { RECEIVED: 'bg-slate-50 text-slate-700 border-slate-200', IN_WAREHOUSE: 'bg-blue-50 text-blue-700 border-blue-200', MANIFEST_CLOSED: 'bg-indigo-50 text-indigo-700 border-indigo-200', IN_TRANSIT: 'bg-amber-50 text-amber-700 border-amber-200', AT_DEST_HUB: 'bg-purple-50 text-purple-700 border-purple-200', OUT_FOR_DELIVERY: 'bg-cyan-50 text-cyan-700 border-cyan-200', DELIVERED: 'bg-emerald-50 text-emerald-700 border-emerald-200', RETURNED: 'bg-red-50 text-red-700 border-red-200' };

const getStoredUser = (): AuthUserProfile | null => { const raw = localStorage.getItem(USER_PROFILE_KEY) || sessionStorage.getItem(USER_PROFILE_KEY); if (!raw) return null; try { return JSON.parse(raw) as AuthUserProfile; } catch { return null; } };
const hasAnyRole = (roleMask: number, roles: number[]) => roles.some(role => (roleMask & role) !== 0);
const normalizeId = (value?: string | number | null) => value == null ? '' : String(value);
const normalizeList = <T,>(response: ListResponse<T> | T[], key: 'hubs') => Array.isArray(response) ? response : response[key] || response.data || response.items || [];
const formatDate = (value?: string | null) => value ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : '—';
const formatNumber = (value?: number | string | null, suffix = '') => value == null || value === '' ? '—' : `${new Intl.NumberFormat('vi-VN').format(Number(value))}${suffix}`;
const tripStatusLabel = (status?: string | null) => tripStatusOptions.find(option => option.value === status)?.label || status || '—';
const compareLoadingPosition = (a: WaybillSummary, b: WaybillSummary) => {
  const posA = Number(a.loading_position);
  const posB = Number(b.loading_position);
  const aValid = Number.isFinite(posA) && posA > 0;
  const bValid = Number.isFinite(posB) && posB > 0;
  if (!aValid && !bValid) return String(a.waybill_code || '').localeCompare(String(b.waybill_code || ''), 'vi');
  if (!aValid) return 1;
  if (!bValid) return -1;
  if (posA !== posB) return posA - posB;
  return String(a.waybill_code || '').localeCompare(String(b.waybill_code || ''), 'vi');
};

export default function TripDetailPage({ tripId, onClose }: { tripId?: string; onClose?: () => void } = {}) {
  const { id: routeId } = useParams();
  const id = tripId ?? routeId;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const user = useMemo(getStoredUser, []);
  const roleMask = user?.role_mask ?? 0;
  const canOperateTrip = hasAnyRole(roleMask, [DISPATCHER, DRIVER, MANAGER, DIRECTOR]);
  const canEditTrip = hasAnyRole(roleMask, [DISPATCHER, MANAGER, DIRECTOR]);
  const canUpdateCosts = hasAnyRole(roleMask, [ACCOUNTANT, MANAGER, DIRECTOR]);

  const [trip, setTrip] = useState<Trip | null>(null);
  const [manifest, setManifest] = useState<ManifestDetail | null>(null);
  const [truck, setTruck] = useState<TruckSummary | null>(null);
  const [hubs, setHubs] = useState<HubSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionTrip, setActionTrip] = useState<Trip | null>(null);
  const [action, setAction] = useState<TripAction | null>(null);
  const [actionError, setActionError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [waybillColumnIds, setWaybillColumnIds] = useState(loadWaybillColumns);
  const [detailManifest, setDetailManifest] = useState<ManifestDetail | null>(null);
  const [detailTruck, setDetailTruck] = useState<TruckSummary | null>(null);
  const [scheduleTrip, setScheduleTrip] = useState<Trip | null>(null);
  const [transportTrip, setTransportTrip] = useState<Trip | null>(null);
  const [scheduleForm, setScheduleForm] = useState<TripScheduleFormState>({ departure_time: '', route_stops: [] });
  const [isAddWaybillsOpen, setIsAddWaybillsOpen] = useState(false);
  const [isWaybillLoading, setIsWaybillLoading] = useState(false);
  const [waybillChoices, setWaybillChoices] = useState<WaybillInventoryItem[]>([]);
  const [waybillTotal, setWaybillTotal] = useState(0);
  const [addWaybillsForm, setAddWaybillsForm] = useState<AddWaybillsFormState>({ keyword: '', page: 1, limit: 200 });
  const [addWaybillsError, setAddWaybillsError] = useState('');
  const [isEditingManifest, setIsEditingManifest] = useState(() => searchParams.get('edit') === 'manifest');
  const [positionDrafts, setPositionDrafts] = useState<Record<string, string>>({});
  const [packageDrafts, setPackageDrafts] = useState<Record<string, string>>({});
  const [manifestNoteDraft, setManifestNoteDraft] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);
  const [expenseView, setExpenseView] = useState<'trip' | 'manifest' | null>(null);
  const [filters, setFilters] = useState<WaybillFilters>({ keyword: '', current_state: [], origin_hub_id: [], dest_hub_id: [], payment_type: [], page: 1, limit: 10 });

  const fetchTrip = useCallback((signal?: AbortSignal) => {
    if (!id) return;
    return Promise.all([apiRequest<Trip>(`/trips/${id}`, { signal }), apiRequest<ListResponse<HubSummary> | HubSummary[]>('/hubs/active', { signal }).catch(() => [])]).then(async ([tripPayload, hubsPayload]) => {
      if (signal?.aborted) return;
      const [manifestPayload, truckPayload] = await Promise.all([
        tripPayload.manifest_id ? apiRequest<ManifestDetail>(`/manifests/${tripPayload.manifest_id}`, { signal }).catch(() => null) : Promise.resolve(null),
        tripPayload.truck_id ? apiRequest<TruckSummary>(`/trucks/${tripPayload.truck_id}`, { signal }).catch(() => null) : Promise.resolve(null),
      ]);
      if (signal?.aborted) return;
      setTrip(tripPayload);
      setHubs(normalizeList(hubsPayload, 'hubs'));
      setManifest(manifestPayload);
      setTruck(truckPayload);
      setError('');
    }).catch((fetchError: unknown) => {
      if (signal?.aborted) return;
      setError(fetchError instanceof ApiError ? fetchError.message : 'Không tải được chi tiết chuyến xe.');
    }).finally(() => { if (!signal?.aborted) setIsLoading(false); });
  }, [id]);

  function loadTrip() {
    setIsLoading(true);
    setError('');
    return fetchTrip();
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetchTrip(controller.signal);
    return () => controller.abort();
  }, [fetchTrip]);

  const allManifestWaybills = useMemo(() => {
    const links = manifest?.manifest_waybills?.length
      ? manifest.manifest_waybills
      : (manifest?.waybills ?? []).map(waybill => ({ waybill, loading_position: waybill.loading_position, dispatch_fields: waybill.dispatch_fields }));
    const raw = links.flatMap(link => {
      const { waybill, loading_position, dispatch_fields } = link;
      if (!waybill) return [];
      const packageCount = dispatch_fields?.so_luong ?? waybill.package_count;
      const billCargo = resolveDispatchDefault(link, 'bill_cargo_description');
      const loadedCargo = resolveManifestLoadedCargo(link) ?? waybill.loaded_cargo_description;
      return [{
        ...waybill,
        loading_position,
        order_total_packages: waybill.order_total_packages ?? waybill.package_count,
        package_count: packageCount,
        bill_cargo_description: billCargo,
        loaded_cargo_description: loadedCargo ?? (billCargo || formatNumber(packageCount, ' kiện')),
      }];
    });
    return [...raw].sort(compareLoadingPosition);
  }, [manifest]);

  const availableHeaders = waybillHeaders.filter(header => canUpdateCosts || !['allocated_cod', 'allocated_collect'].includes(header.id));
  const visibleWaybillHeaders = waybillColumnIds.map(id => waybillHeaderById.get(id)!).filter(header => availableHeaders.includes(header));

  function updateWaybillColumns(ids: WaybillColumnId[]) {
    setWaybillColumnIds(ids);
    localStorage.setItem(WAYBILL_COLUMN_STORAGE_KEY, JSON.stringify(ids));
  }

  const waybills = useMemo(() => {
    const keyword = filters.keyword.trim().toLowerCase();
    return allManifestWaybills.filter(waybill => {
      const textMatch = !keyword || [waybill.waybill_code, waybill.sender_info, waybill.receiver_info].some(value => String(value || '').toLowerCase().includes(keyword));
      return textMatch && (!filters.current_state.length || filters.current_state.includes(String(waybill.current_state || ''))) && (!filters.origin_hub_id.length || filters.origin_hub_id.includes(normalizeId(waybill.origin_hub_id))) && (!filters.dest_hub_id.length || filters.dest_hub_id.includes(normalizeId(waybill.dest_hub_id))) && (!filters.payment_type.length || filters.payment_type.includes(String(waybill.payment_type || '')));
    }).sort(compareLoadingPosition);
  }, [allManifestWaybills, filters]);

  const total = waybills.length;
  const activeFilterCount = filters.current_state.length + filters.origin_hub_id.length + filters.dest_hub_id.length + filters.payment_type.length;
  const isFinal = ['COMPLETED', 'CANCELLED'].includes(String(trip?.status || ''));
  const manifestEditActive = isEditingManifest && Boolean(manifest) && canEditTrip && String(trip?.status || '') !== 'CANCELLED';
  const hubOptions = hubs.map(hub => ({ value: normalizeId(hub.id), label: hub.code ? `${hub.code} · ${hub.name || ''}` : hub.name || `Hub #${hub.id}` }));
  const waybillStatusOptions = Array.from(new Set(waybills.map(waybill => String(waybill.current_state || '')).filter(Boolean))).map(value => ({ value, label: value }));
  const filterPanelGroups = [
    { id: 'current_state', title: 'Trạng thái vận đơn', options: waybillStatusOptions, value: filters.current_state, onChange: (value: string[]) => updateFilter('current_state', value) },
    { id: 'origin_hub_id', title: 'Bưu cục đi', options: hubOptions, value: filters.origin_hub_id, onChange: (value: string[]) => updateFilter('origin_hub_id', value) },
    { id: 'dest_hub_id', title: 'Bưu cục đến', options: hubOptions, value: filters.dest_hub_id, onChange: (value: string[]) => updateFilter('dest_hub_id', value) },
    { id: 'payment_type', title: 'Loại thanh toán', options: paymentOptions, value: filters.payment_type, onChange: (value: string[]) => updateFilter('payment_type', value) },
  ];

  function updateFilter<K extends keyof WaybillFilters>(key: K, value: WaybillFilters[K]) { setFilters(prev => ({ ...prev, [key]: value, page: key === 'page' ? Number(value) : 1 })); }
  function clearFilters() { setFilters(prev => ({ ...prev, current_state: [], origin_hub_id: [], dest_hub_id: [], payment_type: [], page: 1 })); }
  function openAction(nextAction: TripAction) { if (!trip || isFinal || !canOperateTrip || (nextAction === 'cancel' && !canEditTrip)) return; setActionTrip(trip); setAction(nextAction); setActionError(''); }
  async function confirmAction() { if (!actionTrip || !action) return; setIsSubmitting(true); setActionError(''); try { await apiRequest<Trip>(`/trips/${actionTrip.id}/${action}`, { method: 'PATCH' }); setActionTrip(null); setAction(null); await loadTrip(); } catch (submitError) { setActionError(submitError instanceof ApiError ? submitError.message : 'Không cập nhật được trạng thái chuyến.'); } finally { setIsSubmitting(false); } }
  function openScheduleEditor() {
    if (!trip || !canEditTrip) return;
    setActionError('');
    const departureTime = toLocalDateTimeInput(trip.departure_time);
    setScheduleForm({
      departure_time: departureTime,
      route_stops: buildTripScheduleRouteStops(trip, departureTime),
    });
    setScheduleTrip(trip);
  }
  async function submitSchedule() {
    if (!scheduleTrip || !scheduleForm.departure_time || !scheduleForm.route_stops.length) return;
    setIsSubmitting(true); setActionError('');
    try {
      await apiRequest<Trip>(`/trips/${scheduleTrip.id}`, {
        method: 'PATCH',
        body: {
          departure_time: new Date(scheduleForm.departure_time).toISOString(),
          route_stops: scheduleForm.route_stops.map((stop) => ({
            hub_id: stop.hub_id,
            expected_arrival_at: new Date(stop.expected_arrival_at).toISOString(),
          })),
        },
      });
      setScheduleTrip(null);
      await loadTrip();
    } catch (submitError) {
      setActionError(submitError instanceof ApiError ? submitError.message : 'Không cập nhật được lịch chuyến.');
    } finally { setIsSubmitting(false); }
  }
  function openAddWaybills() {
    if (!manifest || !canEditTrip || String(trip?.status || '') === 'CANCELLED') return;
    setAddWaybillsForm({ keyword: '', page: 1, limit: 200 });
    setAddWaybillsError('');
    setWaybillChoices([]);
    setIsWaybillLoading(true);
    setWaybillTotal(0);
    setIsAddWaybillsOpen(true);
  }
  function openManifestEditor() {
    if (!trip || !manifest || !canEditTrip || String(trip.status || '') === 'CANCELLED') return;
    setPositionDrafts(Object.fromEntries(allManifestWaybills.map((waybill, index) => [
      String(waybill.id),
      String(waybill.loading_position || index + 1),
    ])));
    setPackageDrafts(Object.fromEntries(allManifestWaybills.map((waybill) => [String(waybill.id), String(waybill.package_count || 1)])));
    setManifestNoteDraft(manifest.note ?? '');
    setActionError('');
    setIsEditingManifest(true);
  }
  function closeManifestEditor() {
    setIsEditingManifest(false);
    setManifestNoteDraft(null);
    setPositionDrafts({});
    setPackageDrafts({});
    if (!onClose && searchParams.get('edit') === 'manifest') navigate(`/trips/${trip?.id || id}`, { replace: true });
  }
  async function saveManifestPositions() {
    if (!trip || !manifest || !manifestEditActive || isSubmitting) return;
    const items = allManifestWaybills.map((waybill, index) => ({
      waybill_id: Number(waybill.id),
      loading_position: Number(positionDrafts[String(waybill.id)] ?? waybill.loading_position ?? index + 1),
      package_count: Number(packageDrafts[String(waybill.id)] ?? waybill.package_count ?? 1),
    }));
    const invalid = items.find((item) => !Number.isInteger(item.loading_position) || item.loading_position < 1);
    if (invalid) {
      setActionError('Vị trí xếp hàng phải là số nguyên từ 1 trở lên.');
      return;
    }
    if (new Set(items.map((item) => item.loading_position)).size !== items.length) {
      setActionError('Mỗi đơn phải có vị trí xếp hàng khác nhau.');
      return;
    }
    if (items.some((item) => !Number.isInteger(item.package_count) || item.package_count < 1)) {
      setActionError('Số kiện thực đi phải là số nguyên từ 1 trở lên.');
      return;
    }
    setIsSubmitting(true); setActionError('');
    try {
      await apiRequest(`/trips/${trip.id}/loading-sequence`, {
        method: 'PATCH',
        body: { items, note: manifestNoteDraft ?? manifest.note ?? '' },
      });
      setIsEditingManifest(false);
      setManifestNoteDraft(null);
      setPositionDrafts({});
      setPackageDrafts({});
      await loadTrip();
      if (!onClose && searchParams.get('edit') === 'manifest') navigate(`/trips/${trip.id}`, { replace: true });
    } catch (submitError) {
      setActionError(submitError instanceof ApiError ? submitError.message : 'Không lưu được bảng kê.');
    } finally { setIsSubmitting(false); }
  }
  useEffect(() => {
    if (!isAddWaybillsOpen || !manifest) return;
    const controller = new AbortController();
    const { signal } = controller;
    const query = buildInventoryTripLinesQuery({
      page: addWaybillsForm.page,
      limit: addWaybillsForm.limit,
      keyword: addWaybillsForm.keyword,
      ma_kh: '',
      statuses: [],
      orderStatusGroups: [],
      noiDenKeyword: '',
      billingUnits: [],
      customerPaymentStatuses: [],
      originHubIds: [],
      destHubIds: [],
      paymentTypes: [],
      priorities: [],
      receivedFrom: '',
      receivedTo: '',
    }, { onlyIncompleteSplit: true, listScope: 'all_inventory' });
    void apiRequest<{
      items?: WaybillInventoryItem[];
      data?: WaybillInventoryItem[];
      waybills?: WaybillInventoryItem[];
      total?: number;
      meta?: { total?: number; total_lines?: number; total_waybills?: number };
    } | WaybillInventoryItem[]>(`/waybills/inventory/trip-lines?${query}`, { signal }).then((response) => {
      if (signal.aborted) return;
      const raw = Array.isArray(response) ? response : response.items || response.data || response.waybills || [];
      const existingIds = new Set(allManifestWaybills.map((waybill) => String(waybill.id ?? '')).filter(Boolean));
      const list = filterManifestAddableInventoryRows(raw.filter(isIncompleteSplitRow), {
        manifestId: String(manifest.id),
        existingWaybillIds: existingIds,
      });
      setAddWaybillsError('');
      setWaybillChoices(list);
      setWaybillTotal(Array.isArray(response) ? list.length : response.meta?.total_waybills ?? response.meta?.total_lines ?? response.meta?.total ?? response.total ?? list.length);
    }).catch((fetchError: unknown) => {
      if (signal.aborted) return;
      setAddWaybillsError(fetchError instanceof ApiError ? fetchError.message : 'Không tải được danh sách đơn tồn.');
      setWaybillChoices([]); setWaybillTotal(0);
    }).finally(() => { if (!signal.aborted) setIsWaybillLoading(false); });
    return () => controller.abort();
  }, [isAddWaybillsOpen, manifest, addWaybillsForm, allManifestWaybills]);

  async function submitAddWaybills(items: ManifestAddSubmitItem[]) {
    if (!manifest || !items.length) return;
    setIsSubmitting(true); setAddWaybillsError('');
    try {
      await apiRequest(`/manifests/${manifest.id}/waybills`, { method: 'POST', body: { items } });
      setIsAddWaybillsOpen(false);
      await loadTrip();
    } catch (submitError) {
      setAddWaybillsError(submitError instanceof ApiError ? submitError.message : 'Không thêm được đơn vào chuyến.');
    } finally { setIsSubmitting(false); }
  }
  function confirmRemoveWaybill(waybill: WaybillSummary) {
    if (!manifest || !waybill.id || !canEditTrip || String(trip?.status || '') === 'CANCELLED') return;
    setConfirmDialog({
      title: 'Bỏ đơn khỏi chuyến',
      message: `Bỏ vận đơn ${waybill.waybill_code || waybill.id} khỏi chuyến này? Phần kiện của chuyến sẽ được trả lại danh sách tồn.`,
      confirmLabel: 'Bỏ khỏi chuyến',
      danger: true,
      onConfirm: async () => {
        setIsSubmitting(true); setActionError('');
        try {
          await apiRequest(`/manifests/${manifest.id}/waybills/${waybill.id}`, { method: 'DELETE' });
          await loadTrip();
        } catch (submitError) {
          setActionError(submitError instanceof ApiError ? submitError.message : 'Không bỏ được đơn khỏi chuyến.');
        } finally { setIsSubmitting(false); }
      },
    });
  }
  function confirmCorrectWaybillStatus(waybill: WaybillSummary) {
    if (!waybill.id || !trip || !canEditTrip || !['DELIVERED', 'RETURNED'].includes(String(waybill.current_state || ''))) return;
    setConfirmDialog({
      title: 'Sửa trạng thái giao hàng',
      message: `Đưa vận đơn ${waybill.waybill_code || waybill.id} về trạng thái Tới HUB đích? Nếu chuyến đã tự hoàn tất, chuyến sẽ được mở lại.`,
      confirmLabel: 'Đưa về Tới HUB đích',
      onConfirm: async () => {
        setIsSubmitting(true); setActionError('');
        try {
          await apiRequest(`/waybills/${waybill.id}/status/correction`, {
            method: 'PATCH',
            body: { status: 'AT_DEST_HUB', trip_id: String(trip.id) },
          });
          await loadTrip();
        } catch (submitError) {
          setActionError(submitError instanceof ApiError ? submitError.message : 'Không sửa được trạng thái giao hàng.');
        } finally { setIsSubmitting(false); }
      },
    });
  }
  function printManifest() {
    const manifestId = trip?.manifest_id;
    if (!manifestId) return;
    confirmLeaveManifest(() => navigate(`/print/manifest/${manifestId}`), 'Bỏ thay đổi và mở bản in');
  }

  function handleBack() {
    confirmLeaveManifest(() => onClose ? onClose() : navigate(-1), 'Bỏ thay đổi và đóng');
  }

  function confirmLeaveManifest(onConfirm: () => void, confirmLabel: string) {
    if (isSubmitting) return;
    const hasDraftChanges = manifestEditActive && ((manifestNoteDraft ?? manifest?.note ?? '') !== (manifest?.note ?? '') || allManifestWaybills.some((waybill, index) => (
      String(positionDrafts[String(waybill.id)] ?? waybill.loading_position ?? index + 1) !== String(waybill.loading_position || index + 1)
      || String(packageDrafts[String(waybill.id)] ?? waybill.package_count ?? 1) !== String(waybill.package_count || 1)
    )));
    if (hasDraftChanges) {
      setConfirmDialog({ title: 'Rời chi tiết chuyến khi chưa lưu?', message: 'Thay đổi vị trí, số kiện hoặc ghi chú BK chưa được lưu. Chọn Hủy để quay lại lưu bảng kê.', confirmLabel, onConfirm });
    } else onConfirm();
  }

  const costManifestId = trip?.manifest_id ?? manifest?.id ?? null;
  const waybillRows = waybills.map((waybill, index) => {
    const waybillId = String(waybill.id);
    return {
      key: waybill.id || waybill.waybill_code || index,
      cells: getWaybillCells(waybill, hubs, {
        isEditingManifest: manifestEditActive,
        positionValue: positionDrafts[waybillId] ?? String(waybill.loading_position || index + 1),
        packageValue: packageDrafts[waybillId] ?? String(waybill.package_count || 1),
        onPositionChange: value => setPositionDrafts(prev => ({ ...prev, [waybillId]: value })),
        onPackageChange: value => setPackageDrafts(prev => ({ ...prev, [waybillId]: value })),
        onRemove: canEditTrip && trip?.status !== 'CANCELLED' ? confirmRemoveWaybill : undefined,
        onCorrectStatus: canEditTrip ? confirmCorrectWaybillStatus : undefined,
      }),
    };
  });

  return (
    <div className="h-full min-h-0 flex flex-col gap-2" onKeyDown={(event) => {
      if (onClose && event.key === 'Escape' && !expenseView && !actionTrip && !scheduleTrip && !transportTrip && !detailManifest && !detailTruck && !isAddWaybillsOpen && !confirmDialog) {
        event.stopPropagation();
        handleBack();
      }
    }}>
      <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden flex-1 min-h-0 flex flex-col">
        <div className="p-3 border-b border-border shrink-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={handleBack} disabled={isSubmitting} aria-label={onClose ? 'Đóng chi tiết chuyến' : 'Quay lại'} className="h-10 w-10 rounded-lg border border-border bg-card text-[13px] font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary flex items-center justify-center gap-2 md:w-auto md:px-3">{onClose ? <X size={15} /> : <ArrowLeft size={15} />}<span className="hidden md:inline">{onClose ? 'Đóng' : 'Quay lại'}</span></button>
            <div className="relative min-w-0 flex-1 md:max-w-[460px]"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><input value={filters.keyword} onChange={event => updateFilter('keyword', event.target.value)} placeholder="Tìm vận đơn trong bảng kê..." className="w-full h-10 rounded-lg border border-border bg-muted/10 pl-9 pr-3 text-[13px] font-medium focus:outline-none focus:ring-2 focus:ring-primary/10" /></div>
            <button title="Mở bộ lọc" onClick={() => setIsFilterPanelOpen(true)} className="relative h-10 w-10 rounded-lg border border-primary/30 bg-blue-50 text-primary hover:bg-blue-100 flex items-center justify-center md:hidden"><Filter size={16} />{activeFilterCount > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-white">{activeFilterCount}</span>}</button>
            {activeFilterCount > 0 && <div className="order-last basis-full md:order-none md:basis-auto"><button onClick={clearFilters} className="h-9 rounded-lg border border-red-200 bg-red-50 px-3 text-[13px] font-bold text-red-500 transition-colors hover:bg-red-100 md:h-10">× Xóa {activeFilterCount} bộ lọc</button></div>}
            <div className="hidden flex-1 md:block" />
            {manifest && <ColumnVisibilityDropdown
              options={availableHeaders}
              value={visibleWaybillHeaders.map(header => header.id)}
              onChange={updateWaybillColumns}
              heading="Cột hiển thị"
              title="Chọn cột hiển thị trên chi tiết chuyến"
              triggerLabel="Cột"
              className="order-1 md:order-none"
            />}
            {canUpdateCosts && <button disabled={!costManifestId} title={costManifestId ? 'Mở chi tiết bảng kê để nhập chi phí' : 'Chuyến chưa có bảng kê'} onClick={() => costManifestId && (onClose ? setExpenseView('manifest') : navigate(`/warehouse/manifests?openManifestId=${encodeURIComponent(String(costManifestId))}`))} className="h-10 rounded-lg bg-primary px-3 text-[13px] font-bold text-white hover:bg-primary/90 disabled:opacity-40"><span className="hidden md:inline">+ Chi phí chuyến</span><Fuel className="md:hidden" size={16} /></button>}
          </div>
          <div className="hidden md:flex flex-wrap items-center gap-2">
            <FilterSelect multiple icon={Tag} placeholder="Trạng thái vận đơn" options={waybillStatusOptions} value={filters.current_state} onValueChange={value => updateFilter('current_state', value)} />
            <FilterSelect multiple icon={Package} placeholder="Bưu cục đi" options={hubOptions} value={filters.origin_hub_id} onValueChange={value => updateFilter('origin_hub_id', value)} />
            <FilterSelect multiple icon={Package} placeholder="Bưu cục đến" options={hubOptions} value={filters.dest_hub_id} onValueChange={value => updateFilter('dest_hub_id', value)} />
            <FilterSelect multiple icon={Tag} placeholder="Loại thanh toán" options={paymentOptions} value={filters.payment_type} onValueChange={value => updateFilter('payment_type', value)} />
          </div>
          {actionError && !scheduleTrip && <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-bold text-red-700"><AlertTriangle size={14} />{actionError}</div>}
          {trip && <TripInfo trip={trip} manifest={manifest} truck={truck} hubs={hubs} canOperateTrip={canOperateTrip} canEditTrip={canEditTrip} isFinal={isFinal} isEditingManifest={manifestEditActive} isSubmitting={isSubmitting} manifestNote={manifestNoteDraft ?? manifest?.note ?? ''} onManifestNoteChange={setManifestNoteDraft} openAction={openAction} openManifest={() => manifest && setDetailManifest(manifest)} openTruck={() => truck && setDetailTruck(truck)} openTransportEditor={() => setTransportTrip(trip)} openScheduleEditor={openScheduleEditor} openAddWaybills={openAddWaybills} openManifestEditor={openManifestEditor} closeManifestEditor={closeManifestEditor} saveManifestPositions={saveManifestPositions} printManifest={printManifest} openExpenses={onClose ? () => setExpenseView('trip') : undefined} />}
        </div>

        {isLoading ? <StateBlock icon={<Loader2 className="animate-spin" size={28} />} title="Đang tải chi tiết chuyến xe" description="Hệ thống đang lấy dữ liệu thật từ API." /> : error ? <StateBlock icon={<AlertTriangle size={28} />} title="Không tải được dữ liệu" description={error} /> : !trip ? <StateBlock icon={<TruckIcon size={28} />} title="Không tìm thấy chuyến xe" description="Kiểm tra lại mã chuyến hoặc quyền truy cập." /> : !waybills.length ? <StateBlock icon={<Package size={28} />} title="Chưa có vận đơn phù hợp" description="Bảng kê chưa có vận đơn hoặc bộ lọc không có kết quả." /> : (
          <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">
            <table className="hidden w-full border-collapse text-left md:table">
              <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] uppercase tracking-wider text-slate-600">
                <tr>
                  {visibleWaybillHeaders.map(header => (
                    <th key={header.id} scope="col" className={clsx('whitespace-nowrap border-r border-border px-4 py-2.5 font-bold last:border-r-0', header.className)}>
                      {header.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {waybillRows.map(({ key, cells }) => (
                  <tr key={key} className="border-b border-border transition-colors hover:bg-muted/10">
                    {visibleWaybillHeaders.map(({ id }) => (
                      <td key={id} className={clsx('border-r border-border px-4 py-3 align-top text-[13px] last:border-r-0', (id === 'loading_position' || id === 'package_count') && 'text-center')}>
                        {cells[id]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="grid gap-3 p-3 md:hidden">
              {waybillRows.map(({ key, cells }) => (
                <WaybillMobileCard key={key} cells={cells} columns={visibleWaybillHeaders} />
              ))}
            </div>
          </div>
        )}

        <div className="shrink-0 border-t border-border bg-card px-4 py-2 text-center text-[12px] font-bold text-muted-foreground">Hiển thị toàn bộ <span className="text-foreground">{total}</span> đơn trong chuyến</div>
      </div>
      <FilterPanel open={isFilterPanelOpen} activeCount={activeFilterCount} groups={filterPanelGroups} onClose={() => setIsFilterPanelOpen(false)} onApply={() => setIsFilterPanelOpen(false)} onClear={clearFilters} />
      <TripStatusActionDialog trip={actionTrip} action={action} isSubmitting={isSubmitting} error={actionError} onClose={() => { setActionTrip(null); setAction(null); }} onConfirm={confirmAction} />
      <TripManifestDetailDialog manifest={detailManifest} onClose={() => setDetailManifest(null)} />
      <TripTruckDetailDialog truck={detailTruck} onClose={() => setDetailTruck(null)} />
      <EditTripScheduleDialog trip={scheduleTrip} formState={scheduleForm} isSubmitting={isSubmitting} error={actionError} onDepartureChange={(value) => setScheduleForm(prev => ({ ...prev, departure_time: value }))} onRouteStopChange={(hubId, value) => setScheduleForm(prev => ({ ...prev, route_stops: prev.route_stops.map(stop => stop.hub_id === hubId ? { ...stop, expected_arrival_at: value } : stop) }))} onClose={() => setScheduleTrip(null)} onSubmit={submitSchedule} />
      {transportTrip && <EditTripTransportDialog trip={transportTrip} currentTruck={truck} onClose={() => setTransportTrip(null)} onSaved={() => { setTransportTrip(null); void loadTrip(); }} />}
      <AddWaybillsToManifestDialog isOpen={isAddWaybillsOpen} isClosing={false} isLoading={isWaybillLoading} isSubmitting={isSubmitting} error={addWaybillsError} originHubLabel={manifest?.origin_hub?.code || manifest?.origin_hub?.name || '—'} manifest={manifest as LoadPlanningManifest | null} waybills={waybillChoices} total={waybillTotal} formState={addWaybillsForm} onChange={patch => { setIsWaybillLoading(true); setAddWaybillsForm(prev => ({ ...prev, ...patch })); }} onClose={() => setIsAddWaybillsOpen(false)} onSubmit={submitAddWaybills} />
      {expenseView && trip && <div className="fixed inset-0 z-[9999] flex flex-col bg-background p-3 sm:p-5">
        <button type="button" onClick={() => { setExpenseView(null); void loadTrip(); }} className="mb-3 inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-lg border border-border bg-white px-3 text-[13px] font-bold hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary"><ArrowLeft size={16} />Quay lại chuyến #{trip.id}</button>
        <div className="min-h-0 flex-1 overflow-auto">
          {expenseView === 'trip'
            ? <FinanceCashJournalPage onBack={() => { setExpenseView(null); void loadTrip(); }} defaultTab="vendor" hideTabs accessMode="vendor" enableVendorBulkDelete tripId={String(trip.id)} pageTitle="Chi phí phát sinh chuyến" pageSubtitle="Ghi nhận dầu và chi phí dọc đường từ phiếu chi NCC." />
            : manifest && <ManifestExpensesSection manifest={{ id: manifest.id!, status: manifest.status, trip: { id: trip.id, status: trip.status, trip_cost: trip.trip_cost, fuel_cost: trip.fuel_cost, other_costs: trip.other_costs } }} canManage={canUpdateCosts} canDelete={hasAnyRole(roleMask, [MANAGER, DIRECTOR])} canCreateVendor={hasAnyRole(roleMask, [MANAGER, DIRECTOR])} />}
        </div>
      </div>}
      <ConfirmDialog dialog={confirmDialog} isSubmitting={isSubmitting} onClose={() => setConfirmDialog(null)} />
    </div>
  );
}

function TripInfo({ trip, manifest, truck, hubs, canOperateTrip, canEditTrip, isFinal, isEditingManifest, isSubmitting, manifestNote, onManifestNoteChange, openAction, openManifest, openTruck, openTransportEditor, openScheduleEditor, openAddWaybills, openManifestEditor, closeManifestEditor, saveManifestPositions, printManifest, openExpenses }: { trip: Trip; manifest: ManifestDetail | null; truck: TruckSummary | null; hubs: HubSummary[]; canOperateTrip: boolean; canEditTrip: boolean; isFinal: boolean; isEditingManifest: boolean; isSubmitting: boolean; manifestNote: string; onManifestNoteChange: (value: string) => void; openAction: (action: TripAction) => void; openManifest: () => void; openTruck: () => void; openTransportEditor: () => void; openScheduleEditor: () => void; openAddWaybills: () => void; openManifestEditor: () => void; closeManifestEditor: () => void; saveManifestPositions: () => void; printManifest: () => void; openExpenses?: () => void }) {
  const navigate = useNavigate();
  return (
    <div className="grid gap-2 rounded-xl border border-border bg-muted/5 p-3 text-[12px] md:grid-cols-4">
      <Info label="Biển kiểm soát" value={<button type="button" onClick={openTruck} className="font-bold text-primary hover:underline"><TruckBadge trip={trip} truck={truck} /></button>} />
      <Info label="Nhà cung cấp (NCC)" value={<span className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2 py-1 text-[13px] font-extrabold text-violet-800"><Building2 size={13} />{trip.vendor?.name || trip.vendor?.code || truck?.vendor?.name || truck?.nha_xe || '—'}</span>} />
      <Info label="Cước xe" value={<span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[13px] font-extrabold tabular-nums text-emerald-800"><Banknote size={13} />{formatMoney(trip.trip_cost, { empty: '0 đ' })}</span>} />
      <Info label="Lái xe / SĐT" value={[trip.driver_name || truck?.ten_lai_xe, trip.driver_phone].filter(Boolean).join(' · ') || '—'} />
      <Info label="Bảng kê" value={<button type="button" onClick={openManifest} className="font-bold text-primary hover:underline"><ManifestBadge trip={trip} manifest={manifest} /></button>} />
      <Info label="Giờ dự kiến đến" value={formatDate(trip.expected_arrival_time || trip.arrival_time)} />
      <Info label="Kho đi" value={<HubBadge hubs={hubs} id={trip.start_hub_id} hub={trip.start_hub} />} />
      <Info label="Tuyến / Kho đến" value={trip.route_label || <HubBadge hubs={hubs} id={trip.end_hub_id} hub={trip.end_hub} />} />
      <Info label="Khởi hành" value={formatDate(trip.departure_time)} />
      <Info label="Chốt cân/khối" value={`${formatNumber(trip.actual_total_weight, ' kg')} / ${formatNumber(trip.actual_total_volume, ' m³')}`} />
      <Info label="Trạng thái" value={<TripStatusBadge status={trip.status} />} />
      {trip.manifest_id && (
        <div className="min-w-0">
          <p id={`manifest-note-label-${trip.id}`} className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Ghi chú BK</p>
          {isEditingManifest ? (
            <textarea
              aria-labelledby={`manifest-note-label-${trip.id}`}
              value={manifestNote}
              onChange={event => onManifestNoteChange(event.target.value)}
              disabled={isSubmitting}
              rows={2}
              placeholder="Nhập ghi chú cho bảng kê..."
              className="mt-1 block w-full resize-y rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[12px] outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-50"
            />
          ) : <p className="mt-1 whitespace-pre-wrap break-words font-bold text-foreground">{manifest?.note || '—'}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 md:col-span-4">
        {canEditTrip && <button type="button" onClick={openTransportEditor} className="h-8 rounded-lg border border-violet-200 bg-violet-50 px-2 text-[11px] font-bold text-violet-800"><Pencil size={13} className="mr-1 inline" />Sửa BKS / NCC / tài xế / cước</button>}
        {canEditTrip && String(trip.status || '') !== 'CANCELLED' && <button type="button" onClick={openScheduleEditor} className="h-8 rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-bold text-primary"><Pencil size={13} className="mr-1 inline" />Sửa ngày chuyến</button>}
        {canEditTrip && trip.manifest_id && String(trip.status || '') !== 'CANCELLED' && <button type="button" onClick={openAddWaybills} className="h-8 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-bold text-emerald-700"><Plus size={13} className="mr-1 inline" />Thêm đơn tồn</button>}
        {getAvailableTripActions(trip.status).filter(action => action !== 'arrive' || canConfirmTripArrival(trip)).map(action => (
          <button key={action} type="button" disabled={!canOperateTrip || (action === 'cancel' && !canEditTrip)} onClick={() => openAction(action)} className={clsx('h-8 rounded-lg border px-2 text-[11px] font-bold disabled:opacity-40', action === 'cancel' ? 'border-red-200 bg-red-50 text-red-600' : 'border-primary/20 bg-blue-50 text-primary')}>
            {action === 'start' ? 'Khởi hành' : action === 'arrive' ? 'Đến hub' : action === 'complete' ? 'Hoàn tất' : 'Hủy'}
          </button>
        ))}
        {trip.manifest_id && <button type="button" onClick={printManifest} className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-slate-800"><Printer size={13} className="mr-1 inline" />In bảng kê</button>}
        {canEditTrip && trip.manifest_id && String(trip.status || '') !== 'CANCELLED' && !isEditingManifest && <button type="button" onClick={openManifestEditor} className="h-8 rounded-lg border border-amber-200 bg-amber-50 px-2 text-[11px] font-bold text-amber-800"><Pencil size={13} className="mr-1 inline" />Sửa bảng kê</button>}
        {isEditingManifest && <button type="button" disabled={isSubmitting} onClick={saveManifestPositions} className="h-8 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-bold text-emerald-700 disabled:opacity-40"><Save size={13} className="mr-1 inline" />Lưu bảng kê</button>}
        {isEditingManifest && <button type="button" disabled={isSubmitting} onClick={closeManifestEditor} className="h-8 rounded-lg border border-border bg-white px-2 text-[11px] font-bold text-muted-foreground disabled:opacity-40"><X size={13} className="mr-1 inline" />Đóng sửa</button>}
        {!isFinal && (trip.status === 'IN_TRANSIT' || trip.status === 'ARRIVED') && <button type="button" onClick={() => openExpenses ? openExpenses() : navigate(`/trips/${trip.id}/expenses`)} className="h-8 rounded-lg border border-orange-200 bg-orange-50 px-2 text-[11px] font-bold text-orange-800">Chi phí phát sinh</button>}
      </div>
    </div>
  );
}

function waybillTotalPackages(waybill: WaybillSummary) {
  return waybill.order_total_packages ?? waybill.package_count;
}

function getWaybillCells(waybill: WaybillSummary, hubs: HubSummary[], edit: {
  isEditingManifest: boolean;
  positionValue: string;
  packageValue: string;
  onPositionChange: (value: string) => void;
  onPackageChange: (value: string) => void;
  onRemove?: (waybill: WaybillSummary) => void;
  onCorrectStatus?: (waybill: WaybillSummary) => void;
}): Record<WaybillColumnId, ReactNode> {
  const billCode = waybill.waybill_code || waybill.id;
  const canCorrect = ['DELIVERED', 'RETURNED'].includes(String(waybill.current_state || ''));
  const packageComparison = (
    <div className="inline-flex items-center justify-center gap-1 whitespace-nowrap font-bold">
      {edit.isEditingManifest ? (
        <input
          type="number"
          min="1"
          step="1"
          aria-label={`Số kiện thực đi ${billCode}`}
          value={edit.packageValue}
          onChange={event => edit.onPackageChange(event.target.value)}
          className="h-8 w-14 rounded-lg border border-violet-300 bg-violet-50 px-1 text-center text-[12px] font-extrabold outline-none focus:border-violet-500"
        />
      ) : <span>{formatNumber(waybill.package_count)}</span>}
      <span className="text-slate-400">/</span>
      <span title="Tổng số kiện của bill">{formatNumber(waybillTotalPackages(waybill))}</span>
    </div>
  );
  return {
    loading_position: edit.isEditingManifest ? <input type="number" min="1" step="1" aria-label={`Vị trí ${billCode}`} value={edit.positionValue} onChange={event => edit.onPositionChange(event.target.value)} className="h-8 w-16 rounded-lg border border-amber-300 bg-amber-50 px-2 text-center text-[12px] font-extrabold outline-none focus:border-amber-500" /> : <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-yellow-200 px-2 text-[12px] font-extrabold text-slate-900">{waybill.loading_position || '—'}</span>,
    waybill_code: <span className="font-extrabold text-primary">{waybill.waybill_code || '—'}</span>,
    package_count: packageComparison,
    sender_info: waybill.sender_info || '—',
    receiver_info: waybill.receiver_info || '—',
    bill_cargo_description: <CargoContent value={waybill.bill_cargo_description} />,
    loaded_cargo_description: <CargoContent value={waybill.loaded_cargo_description} />,
    origin_hub_id: <HubBadge hubs={hubs} id={waybill.origin_hub_id} />,
    dest_hub_id: <HubBadge hubs={hubs} id={waybill.dest_hub_id} />,
    current_state: <WaybillStatusBadge status={waybill.current_state} />,
    allocated_cod: <span className="whitespace-nowrap font-semibold tabular-nums">{formatMoney(waybill.allocated_cod)}</span>,
    allocated_collect: <span className="whitespace-nowrap font-bold tabular-nums">{formatMoney(waybill.allocated_collect)}</span>,
    payment_type: <PaymentBadge value={waybill.payment_type} />,
    weight: formatNumber(waybill.weight, ' kg'),
    dimensions: `${formatNumber(waybill.length)} × ${formatNumber(waybill.width)} × ${formatNumber(waybill.height)}`,
    volumetric_weight: formatNumber(waybill.volumetric_weight, ' kg'),
    actions: <div className="flex gap-1"><IconButton icon={<Eye size={15} />} title="Xem" />{canCorrect && edit.onCorrectStatus && <IconButton icon={<RotateCcw size={15} />} title="Sửa trạng thái giao hàng" onClick={() => edit.onCorrectStatus?.(waybill)} />}{edit.onRemove && <IconButton icon={<Trash2 size={15} />} title="Bỏ khỏi chuyến" onClick={() => edit.onRemove?.(waybill)} danger />}</div>,
  };
}

function CargoContent({ value }: { value?: string | null }) {
  return <span className="inline-block max-w-[260px] whitespace-pre-line [overflow-wrap:anywhere]">{value?.trim() || '—'}</span>;
}

function WaybillMobileCard({ cells, columns }: { cells: Record<WaybillColumnId, ReactNode>; columns: WaybillColumn[] }) {
  const fields = columns.filter(({ id }) => id !== 'waybill_code' && id !== 'current_state' && id !== 'actions');
  return (
    <article className="rounded-2xl border border-border bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Vận đơn</p>
          <h3 className="text-base">{cells.waybill_code}</h3>
        </div>
        {columns.some(({ id }) => id === 'current_state') && cells.current_state}
      </div>
      {fields.length > 0 && <div className="mt-4 grid gap-2 text-[13px]">
        {fields.map(({ id, label }) => (
          <Line key={id} label={id === 'package_count' ? 'Số kiện chuyến / tổng bill' : label} value={cells[id]} />
        ))}
      </div>}
      {columns.some(({ id }) => id === 'actions') && <div className="mt-4">{cells.actions}</div>}
    </article>
  );
}
function Info({ label, value }: { label: string; value: ReactNode }) { return <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p><div className="mt-1 truncate font-bold text-foreground">{value}</div></div>; }
function Line({ label, value }: { label: string; value: ReactNode }) { return <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/5 px-3 py-2"><span className="text-muted-foreground">{label}</span><span className="min-w-0 text-right font-bold text-foreground [overflow-wrap:anywhere]">{value}</span></div>; }
function IconButton({ icon, title, onClick, danger = false }: { icon: ReactNode; title: string; onClick?: () => void; danger?: boolean }) { return <button type="button" title={title} onClick={onClick} className={clsx('rounded-lg border bg-white p-2 hover:bg-muted', danger ? 'border-red-200 text-red-500 hover:text-red-700' : 'border-border text-muted-foreground hover:text-primary')}>{icon}</button>; }
function TripStatusBadge({ status }: { status?: string | null }) { return <span className={clsx('inline-flex rounded-full border px-2.5 py-1 text-[11px] font-extrabold', statusConfig[String(status || '')] || 'border-border bg-muted text-muted-foreground')}>{tripStatusLabel(status)}</span>; }
function WaybillStatusBadge({ status }: { status?: string | null }) { return <span className={clsx('inline-flex rounded-full border px-2.5 py-1 text-[11px] font-extrabold', waybillStatusConfig[String(status || '')] || 'border-border bg-muted text-muted-foreground')}>{status || '—'}</span>; }
function PaymentBadge({ value }: { value?: string | null }) { return <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-extrabold text-amber-700">{value || '—'}</span>; }
function HubBadge({ hubs, id, hub }: { hubs: HubSummary[]; id?: string | number | null; hub?: HubSummary | null }) { const found = hub || hubs.find(item => normalizeId(item.id) === normalizeId(id)); return <span className="inline-flex rounded-lg border border-blue-100 bg-blue-50 px-2 py-1 text-[12px] font-bold text-blue-700">{found?.code || found?.name || `Hub #${normalizeId(id) || '—'}`}</span>; }
function TruckBadge({ trip, truck }: { trip: Trip; truck?: TruckSummary | null }) { return <span className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[14px] font-black tracking-wide text-primary"><TruckIcon size={14} />{trip.manual_license_plate || truck?.bks || truck?.license_plate || trip.truck?.bks || trip.truck?.license_plate || (trip.truck_id ? `Xe #${normalizeId(trip.truck_id)}` : 'Chưa có BKS')}</span>; }
function ManifestBadge({ trip, manifest }: { trip: Trip; manifest?: ManifestDetail | null }) { return <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-100 bg-emerald-50 px-2 py-1 text-[12px] font-bold text-emerald-700"><Package size={13} />{manifest?.manifest_code || trip.manifest?.manifest_code || `Manifest #${normalizeId(trip.manifest_id) || '—'}`}</span>; }
function StateBlock({ icon, title, description }: { icon: ReactNode; title: string; description: string }) { return <div className="flex-1 min-h-[360px] flex flex-col items-center justify-center text-center text-muted-foreground"><div className="mb-3 text-primary">{icon}</div><h3 className="text-[14px] font-bold text-foreground">{title}</h3><p className="mt-1 text-[13px] max-w-md">{description}</p></div>; }
