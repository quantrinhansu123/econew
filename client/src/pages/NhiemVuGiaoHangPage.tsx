import { tripProgress } from './delivery/last-mile/tripProgress';
import { formatMoney } from '../lib/formatMoney';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Building2, Columns3, CreditCard, Download, Edit, History, Loader2, MapPin, PackageOpen, Phone, Printer, RefreshCw, Search, Truck } from 'lucide-react';
import { clsx } from 'clsx';
import { ApiError, apiRequest } from '../lib/api';
import { loadRemainingPages } from '../lib/loadRemainingPages';
import { getStoredAuthUser } from '../lib/authUser';
import UpdateDeliveryStatusDialog from './delivery/last-mile/dialogs/UpdateDeliveryStatusDialog';
import DeliveryPreparationDialog from './delivery/last-mile/dialogs/DeliveryPreparationDialog';
import DeliveryHistoryDialog from './delivery/last-mile/dialogs/DeliveryHistoryDialog';
import DeliveryDispatchManifestDialog from './delivery/last-mile/dialogs/DeliveryDispatchManifestDialog';
import type { DeliveryResources, HubSummary, LastMileWaybill, ListResponse, WaybillHistoryItem } from './delivery/last-mile/types';
import { resolveDeliveryProcessingStatus } from './delivery/last-mile/deliveryProcessingStatus';
import { useDeliveryRoutes } from '../hooks/useDeliveryRoutes';
import { ConfirmDialog, type ConfirmDialogState } from '../components/ui/ConfirmDialog';
import DeliveryDispatchDialog from './delivery/last-mile/dialogs/DeliveryDispatchDialog';
import { isDeliveryPlanningState, withDeliveryDispatch } from './delivery/last-mile/deliveryDispatch';
import type { DeliveryDispatchInput } from './delivery/last-mile/types';
import { mapWaybillsToPrintRows, saveInventoryPrintPayload } from './print/inventoryPrintUtils';
import type { InventoryColumnId } from './warehouse/inventory/inventoryColumns';
import HcmRunCreateForm, { type RunOptions } from './delivery/hcm-runs/HcmRunCreateForm';

const WAREHOUSE = 1;
const DRIVER = 4;
const DISPATCHER = 8;
const MANAGER = 32;
const DIRECTOR = 64;

const canAct = (roleMask: number) => (roleMask & (WAREHOUSE | DRIVER | DISPATCHER | MANAGER | DIRECTOR)) !== 0;
const canPrepareDelivery = (roleMask: number) => (roleMask & (WAREHOUSE | DISPATCHER | MANAGER | DIRECTOR)) !== 0;
const canDispatchDelivery = (roleMask: number) => (roleMask & (DISPATCHER | MANAGER | DIRECTOR)) !== 0;
const canCompleteDelivery = (roleMask: number) => (roleMask & (DRIVER | DISPATCHER | MANAGER | DIRECTOR)) !== 0;
const canConfirmCustomerPickup = (roleMask: number) => (roleMask & (WAREHOUSE | DRIVER | DISPATCHER | MANAGER | DIRECTOR)) !== 0;
const normalizeStatus = (waybill: LastMileWaybill) => String(waybill.current_state || '').toUpperCase();

const normalizeList = <T,>(response: ListResponse<T> | T[]) =>
  Array.isArray(response) ? response : response.items || response.data || response.waybills || [];

type DeliveryColumnId = 'waybill' | 'receiver' | 'sender' | 'phone' | 'address' | 'goods' | 'sentDate' | 'trip' | 'tripProgress' | 'cod' | 'collect' | 'packages' | 'actualWeight' | 'cbm' | 'payment' | 'preparationNote' | 'status' | 'actions';

const DELIVERY_COLUMNS: Array<{ id: DeliveryColumnId; label: string; width: string; required?: boolean }> = [
  { id: 'waybill', label: 'Vận đơn', width: 'minmax(145px,0.85fr)', required: true },
  { id: 'receiver', label: 'Người nhận', width: 'minmax(250px,1.6fr)' },
  { id: 'sender', label: 'Người gửi', width: 'minmax(135px,0.8fr)' },
  { id: 'phone', label: 'SĐT nhận', width: '110px' },
  { id: 'address', label: 'Địa chỉ nhận', width: 'minmax(185px,1.1fr)' },
  { id: 'goods', label: 'Nội dung hàng', width: 'minmax(150px,1fr)' },
  { id: 'sentDate', label: 'Ngày gửi bill', width: '100px' },
  { id: 'trip', label: 'Chuyến / xe', width: 'minmax(210px,1.2fr)' },
  { id: 'tripProgress', label: 'Trạng thái xe', width: '170px' },
  { id: 'packages', label: 'Số kiện', width: '90px' },
  { id: 'actualWeight', label: 'Kg thực tế', width: '100px' },
  { id: 'cbm', label: 'CBM', width: '90px' },
  { id: 'payment', label: 'Thanh toán', width: '90px' },
  { id: 'cod', label: 'COD', width: '115px' },
  { id: 'collect', label: 'Phải thu khi phát', width: '135px' },
  { id: 'preparationNote', label: 'Ghi chú xử lý', width: 'minmax(200px,1.2fr)', required: true },
  { id: 'status', label: 'Trạng thái xử lý', width: 'minmax(220px,1.2fr)', required: true },
  { id: 'actions', label: 'Thao tác', width: 'minmax(190px,auto)', required: true },
];
const DELIVERY_COLUMN_STORAGE_KEY = 'eco_delivery_task_columns_v2';
const defaultDeliveryColumnIds = DELIVERY_COLUMNS.filter((column) => !['sender', 'phone', 'address', 'goods', 'sentDate', 'cod', 'collect'].includes(column.id)).map((column) => column.id);
const printColumnIds: Partial<Record<DeliveryColumnId, InventoryColumnId>> = {
  waybill: 'waybill_code', receiver: 'receiver_info', sender: 'sender_info', phone: 'receiver_phone', address: 'receiver_address',
  goods: 'bill_info', sentDate: 'received_at', trip: 'trip_label', packages: 'package_count', actualWeight: 'weight', cbm: 'volume',
  tripProgress: 'trip_progress', cod: 'cod_amount', collect: 'collect_amount',
  payment: 'payment_type', preparationNote: 'user_note', status: 'delivery_processing',
};
const canPlanHcmTask = (waybill: LastMileWaybill) => Boolean(waybill.task_id && waybill.hcm_run_eligible
  && waybill.delivery_preparation_status === 'READY' && ['IN_TRANSIT', 'AT_DEST_HUB'].includes(normalizeStatus(waybill)));

const loadDeliveryColumnIds = (): DeliveryColumnId[] => {
  if (typeof window === 'undefined') return defaultDeliveryColumnIds;
  try {
    const current = localStorage.getItem(DELIVERY_COLUMN_STORAGE_KEY);
    const stored = current || localStorage.getItem('eco_delivery_task_columns_v1');
    if (!stored) return defaultDeliveryColumnIds;
    const parsed = JSON.parse(stored) as DeliveryColumnId[];
    const allowed = new Set(DELIVERY_COLUMNS.map((column) => column.id));
    const selected = parsed.filter((id) => allowed.has(id));
    if (!current && !selected.includes('tripProgress')) selected.push('tripProgress');
    for (const column of DELIVERY_COLUMNS) if (column.required && !selected.includes(column.id)) selected.push(column.id);
    return selected.length ? DELIVERY_COLUMNS.filter((column) => selected.includes(column.id)).map((column) => column.id) : defaultDeliveryColumnIds;
  } catch {
    return defaultDeliveryColumnIds;
  }
};

export default function NhiemVuGiaoHangPage() {
  const navigate = useNavigate();
  const user = useMemo(() => getStoredAuthUser(), []);
  const roleMask = user?.role_mask ?? 0;
  const allowed = canAct(roleMask);
  const isManager = (roleMask & (MANAGER | DIRECTOR)) !== 0;
  const canSelectHcm = canDispatchDelivery(roleMask);

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('AT_DEST_HUB,OUT_FOR_DELIVERY');
  const [destHubId, setDestHubId] = useState(() => isManager ? '' : String(user?.hub_id || ''));
  const [originHubId, setOriginHubId] = useState('');
  const [paymentType, setPaymentType] = useState('');
  const [preparationFilter, setPreparationFilter] = useState('');
  const [tripFilter, setTripFilter] = useState('');
  const [hubs, setHubs] = useState<HubSummary[]>([]);
  const [waybills, setWaybills] = useState<LastMileWaybill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusWaybill, setStatusWaybill] = useState<LastMileWaybill | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [resources, setResources] = useState<DeliveryResources>({ drivers: [], trucks: [], vendors: [] });
  const [preparationWaybill, setPreparationWaybill] = useState<LastMileWaybill | null>(null);
  const [historyWaybill, setHistoryWaybill] = useState<LastMileWaybill | null>(null);
  const [historyItems, setHistoryItems] = useState<WaybillHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const historyRequest = useRef(0);
  const tasksAbort = useRef<AbortController | null>(null);
  const tasksLoadTimer = useRef<number | undefined>(undefined);
  const refreshTasks = useRef<(() => Promise<void>) | null>(null);
  const dispatchSaving = useRef(false);
  const [dispatchWaybill, setDispatchWaybill] = useState<LastMileWaybill | null>(null);
  const [resourcesHubId, setResourcesHubId] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [savedColumnIds, setVisibleColumnIds] = useState<DeliveryColumnId[]>(loadDeliveryColumnIds);
  const canViewCollections = Boolean(roleMask & (16 | MANAGER | DIRECTOR));
  const availableColumns = DELIVERY_COLUMNS.filter(({ id }) => canViewCollections || (id !== 'cod' && id !== 'collect'));
  const visibleColumnIds = savedColumnIds.filter(id => availableColumns.some(column => column.id === id));
  const [selectedHcmTasks, setSelectedHcmTasks] = useState<Record<string, string>>({});
  const [hcmOptions, setHcmOptions] = useState<RunOptions | null>(null);
  const [hcmLoading, setHcmLoading] = useState(false);
  const selectedTaskHubId = String(statusWaybill?.dest_hub_id || dispatchWaybill?.dest_hub_id || destHubId || (!isManager ? user?.hub_id : '') || '');
  const resourcesLoading = resourcesHubId !== selectedTaskHubId;
  const { routes, isLoading: routesLoading } = useDeliveryRoutes(true, selectedTaskHubId);
  const visibleColumns = DELIVERY_COLUMNS.filter((column) => visibleColumnIds.includes(column.id));
  const deliveryGridStyle = { '--delivery-grid': [...(canSelectHcm ? ['26px'] : []), ...visibleColumns.map((column) => column.width)].join(' ') } as CSSProperties;

  const toggleColumn = (column: typeof DELIVERY_COLUMNS[number]) => {
    if (column.required) return;
    setVisibleColumnIds((current) => {
      const next = current.includes(column.id) ? current.filter((id) => id !== column.id) : [...current, column.id];
      const ordered = DELIVERY_COLUMNS.filter((item) => next.includes(item.id)).map((item) => item.id);
      localStorage.setItem(DELIVERY_COLUMN_STORAGE_KEY, JSON.stringify(ordered));
      return ordered;
    });
  };

  const tripFilterOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const waybill of waybills) {
      if (!waybill.trip_id) continue;
      const id = String(waybill.trip_id);
      const details = [waybill.license_plate, waybill.trip_nha_xe]
        .map((value) => String(value || '').trim())
        .filter(Boolean);
      if (!details.length && waybill.trip_label) details.push(waybill.trip_label);
      options.set(id, [`Chuyến #${id}`, ...details].join(' · '));
    }
    return [...options.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((left, right) => {
        const leftId = Number(left.value);
        const rightId = Number(right.value);
        return Number.isFinite(leftId) && Number.isFinite(rightId)
          ? rightId - leftId
          : right.value.localeCompare(left.value, 'vi');
      });
  }, [waybills]);
  const displayedWaybills = useMemo(() => waybills.filter((waybill) => {
    const preparation = waybill.delivery_preparation_status || 'PENDING_CONFIRMATION';
    const processingFilter = preparation === 'READY'
      ? waybill.delivery_assignment_type === 'CUSTOMER_PICKUP' ? 'READY_PICKUP' : 'READY_DISPATCH'
      : preparation;
    if (preparationFilter && processingFilter !== preparationFilter) return false;
    return !tripFilter || String(waybill.trip_id || '') === tripFilter;
  }), [preparationFilter, tripFilter, waybills]);
  const visibleHcmTasks = displayedWaybills.filter(canPlanHcmTask);
  const allHcmSelected = visibleHcmTasks.length > 0 && visibleHcmTasks.every((waybill) => selectedHcmTasks[waybill.task_id!]);
  const hcmSelectionCount = Object.keys(selectedHcmTasks).length;

  function selectHcmTasks(waybills: LastMileWaybill[], checked: boolean) {
    setSelectedHcmTasks((current) => {
      const next = { ...current };
      for (const waybill of waybills) {
        if (!waybill.task_id) continue;
        if (checked) next[waybill.task_id] = waybill.waybill_code;
        else delete next[waybill.task_id];
      }
      return next;
    });
  }

  async function openHcmPlan() {
    setHcmLoading(true);
    setActionError('');
    try {
      setHcmOptions(await apiRequest<RunOptions>('/delivery-runs/options'));
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : 'Không tải được danh sách xe HCM.');
    } finally { setHcmLoading(false); }
  }

  async function createHcmPlan(body: Record<string, unknown>) {
    setHcmLoading(true);
    setActionError('');
    try {
      const run = await apiRequest<{ id: string }>('/delivery-runs', { method: 'POST', body: { ...body, task_keys: Object.keys(selectedHcmTasks) } });
      navigate(`/delivery/hcm-runs?run=${encodeURIComponent(run.id)}`);
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : 'Không tạo được kế hoạch chuyến HCM.');
    } finally { setHcmLoading(false); }
  }
  const dispatchManifestCount = useMemo(() => new Set(displayedWaybills
    .filter((waybill) => normalizeStatus(waybill) === 'OUT_FOR_DELIVERY' && waybill.delivery_assignment_type)
    .map((waybill) => `${waybill.route_code || ''}|${String(waybill.last_mile_license_plate || waybill.last_mile_truck?.bks || waybill.last_mile_truck?.license_plate || waybill.last_mile_vendor_id || waybill.last_mile_driver_id || '').trim().toUpperCase()}`)).size, [displayedWaybills]);

  function filteredListPayload() {
    const columns = visibleColumns.flatMap((column) => {
      const id = printColumnIds[column.id];
      return id ? [{ id, label: column.label }] : [];
    });
    const payload = mapWaybillsToPrintRows(displayedWaybills.map((waybill) => ({ ...waybill,
      received_at: waybill.sent_date, weight: waybill.actual_weight ?? waybill.weight,
    })), false, columns.map(({ id }) => id), Object.fromEntries(columns.map(({ id, label }) => [id, label])));
    displayedWaybills.forEach((waybill, index) => {
      const status = resolveDeliveryProcessingStatus(waybill);
      const vehicle = tripProgress(waybill);
      payload.rows[index].trip_progress = [vehicle.title, vehicle.detail].filter(Boolean).join(' · ');
      if (visibleColumnIds.includes('cod')) payload.rows[index].cod_amount = formatMoney(waybill.allocated_cod ?? waybill.cod_amount);
      if (visibleColumnIds.includes('collect')) payload.rows[index].collect_amount = formatMoney(waybill.allocated_collect ?? waybill.collect_amount);
      payload.rows[index].delivery_processing = [status.title, status.detail].filter(Boolean).join(' · ');
      payload.rows[index].user_note = status.note ?? '';
    });
    return { ...payload, source: 'delivery-tasks' as const, title: 'Danh sách nhiệm vụ giao hàng',
      filterSummary: [`${displayedWaybills.length} dòng theo bộ lọc`, keyword.trim()].filter(Boolean).join(' · ') };
  }

  function printFilteredList() {
    const tab = window.open('about:blank', '_blank');
    try {
      saveInventoryPrintPayload(filteredListPayload());
      if (tab) tab.location.replace('/print/inventory-stock');
      else window.location.assign('/print/inventory-stock');
    } catch {
      tab?.close();
      setActionError('Không chuẩn bị được danh sách in.');
    }
  }

  async function exportFilteredList() {
    setExporting(true);
    setActionError('');
    try {
      const { columns, rows } = filteredListPayload();
      const { utils, writeFile } = await import('xlsx');
      const workbook = utils.book_new();
      const sheet = utils.aoa_to_sheet([columns.map(({ label }) => label), ...rows.map((row, index) => columns.map(({ id }) => {
        const bill = displayedWaybills[index];
        if (id === 'cod_amount') return Number(bill.allocated_cod ?? bill.cod_amount ?? 0);
        if (id === 'collect_amount') return Number(bill.allocated_collect ?? bill.collect_amount ?? 0);
        return row[id];
      }))]);
      columns.forEach(({ id }, column) => {
        if (id !== 'cod_amount' && id !== 'collect_amount') return;
        rows.forEach((_, index) => { sheet[utils.encode_cell({ r: index + 1, c: column })].z = '#,##0'; });
      });
      utils.book_append_sheet(workbook, sheet, 'Nhiệm vụ giao hàng');
      writeFile(workbook, 'nhiem-vu-giao-hang.xlsx', { compression: true });
    } catch {
      setActionError('Không xuất được Excel.');
    } finally { setExporting(false); }
  }

  const loadTasks = useCallback(async () => {
    window.clearTimeout(tasksLoadTimer.current);
    tasksAbort.current?.abort();
    const controller = new AbortController();
    tasksAbort.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: '1', limit: '100', status: statusFilter });
      if (keyword.trim()) params.set('keyword', keyword.trim());
      if (destHubId) params.set('dest_hub_id', destHubId);
      if (originHubId) params.set('origin_hub_id', originHubId);
      if (paymentType) params.set('payment_type', paymentType);
      const requestPage = (page: number) => {
        const pageParams = new URLSearchParams(params);
        pageParams.set('page', String(page));
        return apiRequest<ListResponse<LastMileWaybill> | LastMileWaybill[]>(
          `/waybills/delivery-tasks?${pageParams.toString()}`, { signal },
        );
      };
      const firstResponse = await requestPage(1);
      let items = normalizeList(firstResponse);
      if (!Array.isArray(firstResponse)) {
        const total = firstResponse.meta?.total ?? firstResponse.total ?? items.length;
        const totalPages = firstResponse.meta?.total_pages ?? Math.max(1, Math.ceil(total / 100));
        const remaining = await loadRemainingPages(totalPages, async (page) => normalizeList(await requestPage(page)), signal);
        items = [...items, ...remaining];
      }
      if (signal.aborted) return;
      if (!canPrepareDelivery(roleMask) && user?.id) {
        const uid = String(user.id);
        items = items.filter(
          (w) =>
            !w.last_mile_driver_id ||
            String(w.last_mile_driver_id) === uid ||
            normalizeStatus(w) === 'AT_DEST_HUB',
        );
      }
      setWaybills(items);
    } catch (err) {
      if (!signal.aborted) {
        setError(err instanceof ApiError ? err.message : 'Không tải được nhiệm vụ giao hàng.');
        setWaybills([]);
      }
    } finally {
      if (tasksAbort.current === controller) {
        tasksAbort.current = null;
        controller.abort();
        setLoading(false);
      }
    }
  }, [destHubId, keyword, originHubId, paymentType, roleMask, statusFilter, user?.id]);

  useLayoutEffect(() => {
    refreshTasks.current = loadTasks;
    tasksLoadTimer.current = window.setTimeout(() => { void loadTasks(); }, 250);
    return () => {
      window.clearTimeout(tasksLoadTimer.current);
      tasksAbort.current?.abort();
      tasksAbort.current = null;
      refreshTasks.current = null;
    };
  }, [loadTasks]);

  useEffect(() => {
    void apiRequest<ListResponse<HubSummary> | HubSummary[]>('/hubs/active')
      .then((response) => setHubs(normalizeList(response)))
      .catch(() => setHubs([]));
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams();
    if (selectedTaskHubId) params.set('hub_id', selectedTaskHubId);
    void apiRequest<DeliveryResources>(`/waybills/delivery-resources?${params.toString()}`, { signal: abort.signal })
      .then(value => { if (!abort.signal.aborted) { setResources(value); setResourcesHubId(selectedTaskHubId); } })
      .catch(() => { if (!abort.signal.aborted) { setResources({ drivers: [], trucks: [], vendors: [] }); setResourcesHubId(selectedTaskHubId); } });
    return () => abort.abort();
  }, [selectedTaskHubId]);

  const persistUpdateStatus = async (
    status: 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'RETURNED',
    deliveryPhotoUrl?: string,
    assignment?: { assignment_type: 'INTERNAL' | 'PARTNER' | 'TECHNOLOGY'; driver_id?: string; truck_id?: string; vendor_id?: string; route_code?: string; driver_name?: string; license_plate?: string; delivery_cost?: number },
    failureReason?: string,
  ) => {
    if (!statusWaybill) return;
    setIsSubmitting(true);
    setActionError('');
    try {
      const body: { status: string; delivery_photo_url?: string; trip_id?: string; split_id?: string; failure_reason?: string; delivery_dispatch_version?: number } = { status };
      if (status === 'OUT_FOR_DELIVERY') body.delivery_dispatch_version = statusWaybill.delivery_dispatch?.version ?? 0;
      if (deliveryPhotoUrl) body.delivery_photo_url = deliveryPhotoUrl;
      if (statusWaybill.trip_id) body.trip_id = String(statusWaybill.trip_id);
      if (statusWaybill.split_id) body.split_id = String(statusWaybill.split_id);
      Object.assign(body, assignment || {});
      if (failureReason) body.failure_reason = failureReason;
      await apiRequest(`/waybills/${statusWaybill.id}/status`, { method: 'PATCH', body });
      setStatusWaybill(null);
      await refreshTasks.current?.();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Không cập nhật được trạng thái.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmUpdateStatus: typeof persistUpdateStatus = async (...args) => {
    if (args[0] !== 'OUT_FOR_DELIVERY') return persistUpdateStatus(...args);
    setConfirmDialog({ title: 'Xác nhận bàn giao đi giao',
      message: `Bàn giao ${statusWaybill?.waybill_code || 'vận đơn'} và chuyển sang Đang giao? Kế hoạch chỉ được thực hiện sau bước này.`,
      confirmLabel: 'Xác nhận bàn giao', onConfirm: async () => { await persistUpdateStatus(...args); } });
  };

  const saveDispatch = async (input: DeliveryDispatchInput) => {
    if (!dispatchWaybill || isSubmitting || dispatchSaving.current) return;
    dispatchSaving.current = true;
    setIsSubmitting(true); setActionError('');
    try {
      await apiRequest(`/waybills/${dispatchWaybill.id}/delivery-dispatch`, { method: 'PATCH', body: {
        ...input, trip_id: dispatchWaybill.trip_id ? String(dispatchWaybill.trip_id) : undefined,
        split_id: dispatchWaybill.split_id ? String(dispatchWaybill.split_id) : undefined,
      } });
      setDispatchWaybill(null);
      await refreshTasks.current?.();
    } catch (err) { setActionError(err instanceof Error ? err.message : 'Không lưu được điều phối.'); }
    finally { dispatchSaving.current = false; setIsSubmitting(false); }
  };

  const confirmPreparation = async (status: 'READY' | 'SCHEDULED' | 'HOLD', scheduledAt?: string, reason?: string, note?: string, readyMode?: 'DISPATCH' | 'CUSTOMER_PICKUP') => {
    if (!preparationWaybill) return;
    setIsSubmitting(true); setActionError('');
    try {
      await apiRequest(`/waybills/${preparationWaybill.id}/delivery-preparation`, { method: 'PATCH', body: { status, scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : undefined, reason, note, ready_mode: readyMode } });
      setPreparationWaybill(null); await refreshTasks.current?.();
    } catch (err) { setActionError(err instanceof ApiError ? err.message : 'Không lưu được xử lý.'); }
    finally { setIsSubmitting(false); }
  };

  const openHistory = async (waybill: LastMileWaybill) => {
    const request = ++historyRequest.current;
    setHistoryWaybill(waybill); setHistoryItems([]); setHistoryLoading(true); setHistoryError('');
    try { const items = await apiRequest<WaybillHistoryItem[]>(`/waybills/${waybill.id}/history`); if (historyRequest.current === request) setHistoryItems(items); }
    catch { if (historyRequest.current === request) setHistoryError('Không tải được lịch sử. Đóng và mở lại để thử lại.'); }
    finally { if (historyRequest.current === request) setHistoryLoading(false); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <style>{'@media (min-width: 1280px) { .delivery-task-grid { grid-template-columns: var(--delivery-grid); } }'}</style>
      <div className="rounded-2xl border border-border bg-white p-4 shadow-sm">
        <h1 className="text-lg font-extrabold text-foreground">Nhiệm vụ giao hàng · Gọi hẹn và điều phối</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Gọi hẹn và lập kế hoạch khi xe đang chạy. Khi hàng tới HUB, xác nhận bàn giao; mọi lần sửa điều phối đều có lịch sử.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <div className="relative min-w-[260px] flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void loadTasks()}
              placeholder="Tìm mã bill, mã KH, SĐT, tên, địa chỉ, nội dung hàng..."
              className="h-10 w-full rounded-lg border border-border pl-9 pr-3 text-[13px] outline-none focus:ring-2 focus:ring-primary/15"
            />
          </div>
          {canPrepareDelivery(roleMask) && (isManager || user?.hubs?.some((hub) => hub.code?.toUpperCase() === 'HCM') || hubs.some((hub) => hub.code?.toUpperCase() === 'HCM'
            && [user?.hub_id, ...(user?.hub_ids || [])].some((id) => String(id) === String(hub.id)))) && (
            <Link to="/delivery/hcm-runs" className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[13px] font-bold text-primary"><Truck size={15} /> Chuyến giao HCM</Link>
          )}
          <FilterSelect icon={<Truck size={15} />} value={statusFilter} onChange={setStatusFilter} label="Trạng thái">
            <option value="AT_DEST_HUB,OUT_FOR_DELIVERY">Tất cả đơn cần giao</option>
            <option value="IN_TRANSIT">Xe đang chạy · lập kế hoạch</option>
            <option value="AT_DEST_HUB">Chờ phân giao</option>
            <option value="OUT_FOR_DELIVERY">Đang giao</option>
            <option value="DELIVERED">Đã giao</option>
            <option value="DELIVERED,RETURNED">Đã hoàn tất · sửa điều phối / lịch sử</option>
            <option value="IN_TRANSIT,AT_DEST_HUB,OUT_FOR_DELIVERY,DELIVERED,RETURNED">Tất cả các bước</option>
          </FilterSelect>
          <FilterSelect icon={<Building2 size={15} />} value={destHubId} onChange={setDestHubId} label="HUB đến">
            <option value="">Tất cả HUB đến</option>
            {hubs.map((hub) => <option key={String(hub.id)} value={String(hub.id)}>{[hub.code, hub.name].filter(Boolean).join(' · ')}</option>)}
          </FilterSelect>
          <FilterSelect icon={<Building2 size={15} />} value={originHubId} onChange={setOriginHubId} label="HUB đi">
            <option value="">Tất cả HUB đi</option>
            {hubs.map((hub) => <option key={String(hub.id)} value={String(hub.id)}>{[hub.code, hub.name].filter(Boolean).join(' · ')}</option>)}
          </FilterSelect>
          <FilterSelect icon={<CreditCard size={15} />} value={paymentType} onChange={setPaymentType} label="Thanh toán">
            <option value="">Tất cả thanh toán</option>
            <option value="PP">PP</option><option value="CC">CC</option><option value="COD">COD</option>
          </FilterSelect>
          <FilterSelect icon={<PackageOpen size={15} />} value={preparationFilter} onChange={setPreparationFilter} label="Xử lý giao">
            <option value="">Tất cả xử lý</option>
            <option value="PENDING_CONFIRMATION">Chờ gọi xác nhận</option>
            <option value="READY_PICKUP">Sẵn sàng giao · khách tới lấy</option>
            <option value="READY_DISPATCH">Sẵn sàng giao · điều phối xe</option>
            <option value="SCHEDULED">Lưu kho hẹn ngày</option>
            <option value="NEEDS_ACTION">Cần xử lý</option>
            <option value="HOLD">Lưu kho chờ xử lý</option>
          </FilterSelect>
          <FilterSelect icon={<Truck size={15} />} value={tripFilter} onChange={setTripFilter} label="Chuyến xe">
            <option value="">Tất cả chuyến / xe</option>
            {tripFilterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </FilterSelect>
          <div className="relative">
            <button type="button" onClick={() => setColumnMenuOpen((open) => !open)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-white px-3 text-[12px] font-extrabold text-foreground hover:bg-muted"><Columns3 size={15}/>Cột</button>
            {columnMenuOpen && <div className="absolute right-0 top-11 z-30 w-56 rounded-xl border border-border bg-white p-2 shadow-xl">
              <p className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">Cột hiển thị</p>
              {availableColumns.map((column) => <label key={column.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] font-bold text-foreground hover:bg-muted/60">
                <input type="checkbox" checked={visibleColumnIds.includes(column.id)} disabled={column.required} onChange={() => toggleColumn(column)} className="h-4 w-4 rounded border-border text-primary" />
                {column.label}
              </label>)}
            </div>}
          </div>
          <button type="button" disabled={!dispatchManifestCount} onClick={() => setPrintOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[12px] font-extrabold text-white disabled:opacity-50"><Printer size={15}/>In bảng kê phát ({dispatchManifestCount})</button>
          <button type="button" onClick={printFilteredList} disabled={loading || !displayedWaybills.length} className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[12px] font-extrabold text-primary disabled:opacity-50"><Printer size={15} /> In danh sách đơn</button>
          <button type="button" onClick={() => void exportFilteredList()} disabled={loading || exporting || !displayedWaybills.length} className="inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-[12px] font-extrabold text-emerald-700 disabled:opacity-50"><Download size={15} /> {exporting ? 'Đang xuất…' : 'Tải Excel'}</button>
          <button type="button" title="Làm mới" onClick={() => void loadTasks()} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-white text-muted-foreground hover:text-primary"><RefreshCw size={16} /></button>
        </div>
        {hcmSelectionCount > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" disabled={hcmLoading || hcmSelectionCount > 100} onClick={() => void openHcmPlan()} className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-bold text-white disabled:opacity-50">
              <Truck size={15} /> Lập kế hoạch chuyến HCM ({hcmSelectionCount})
            </button>
            <button type="button" disabled={hcmLoading} onClick={() => { setSelectedHcmTasks({}); setHcmOptions(null); }} className="h-9 rounded-lg border border-border px-3 text-sm font-semibold">Bỏ chọn</button>
            {hcmSelectionCount > 100 && <span role="status" className="text-sm text-amber-700">Chọn tối đa 100 dòng mỗi lần.</span>}
          </div>
        )}
        {hcmOptions && hcmSelectionCount > 0 && <section aria-label="Lập kế hoạch chuyến HCM" className="mt-3 space-y-2 rounded-xl border border-border bg-muted/10 p-3">
          <button type="button" disabled={hcmLoading} className="text-xs font-bold text-muted-foreground underline" onClick={() => setHcmOptions(null)}>Đóng form tạo chuyến</button>
          <HcmRunCreateForm options={hcmOptions} busy={hcmLoading || hcmSelectionCount > 100} selectedCount={hcmSelectionCount} onSubmit={(body) => void createHcmPlan(body)} />
        </section>}
        {actionError && !statusWaybill && !preparationWaybill && !dispatchWaybill && <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{actionError}</p>}
        {!allowed && (
          <p className="mt-2 text-[12px] font-bold text-amber-700">
            Tài khoản cần quyền Tài xế / Điều phối / Quản lý để thao tác giao hàng.
          </p>
        )}
      </div>

      {loading ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-[13px] font-bold text-muted-foreground">
          <Loader2 className="animate-spin text-primary" size={20} />
          Đang tải nhiệm vụ...
        </div>
      ) : error ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-[13px] font-bold text-red-700">
          <div role="alert" className="flex items-center gap-2">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0" />
            {error}
          </div>
          <button type="button" onClick={() => void loadTasks()} className="rounded-lg border border-red-200 bg-white px-3 py-2 hover:bg-red-100">
            Tải lại nhiệm vụ
          </button>
        </div>
      ) : !displayedWaybills.length ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-white p-8 text-center">
          <PackageOpen className="text-muted-foreground" size={32} />
          <p className="mt-3 text-[14px] font-extrabold text-foreground">
            {tripFilter ? 'Không có đơn thuộc chuyến đã chọn' : 'Chưa có nhiệm vụ giao hàng'}
          </p>
          <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
            {tripFilter
              ? 'Bỏ bộ lọc chuyến xe hoặc thay đổi các điều kiện lọc phía trên để xem lại danh sách.'
              : statusFilter === 'IN_TRANSIT'
                ? 'Không có chuyến xe đang chạy phù hợp. Thử đổi HUB đi, HUB đến hoặc tải lại danh sách.'
                : 'Không có đơn ở trạng thái Tới hub đích hoặc Chặng cuối. Kiểm tra bàn giao tài xế tại bưu cục đích.'}
          </p>
          {tripFilter && (
            <button type="button" onClick={() => setTripFilter('')} className="mt-3 h-9 rounded-lg border border-border bg-white px-3 text-[12px] font-extrabold text-foreground hover:bg-muted">
              Bỏ lọc chuyến xe
            </button>
          )}
        </div>
      ) : (
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto rounded-xl border border-border bg-white shadow-sm">
          <div style={deliveryGridStyle} className="delivery-task-grid sticky top-0 z-10 hidden gap-3 border-b border-border bg-slate-50 px-3 py-2 text-[10px] font-black uppercase tracking-wide text-muted-foreground xl:grid">
            {canSelectHcm && <input type="checkbox" className="h-4 w-4 accent-primary" aria-label="Chọn tất cả đơn xếp xe HCM đang hiển thị" checked={allHcmSelected} disabled={!visibleHcmTasks.length} onChange={(event) => selectHcmTasks(visibleHcmTasks, event.target.checked)} />}
            {visibleColumns.map((column) => (
              <div key={column.id} className={column.id === 'actions' ? 'text-right' : ''}>
                <span>{column.label}</span>
              </div>
            ))}
          </div>
          {displayedWaybills.map((waybill) => {
            const status = normalizeStatus(waybill);
            const preparation = waybill.delivery_preparation_status || 'PENDING_CONFIRMATION';
            const isCustomerPickup = waybill.delivery_assignment_type === 'CUSTOMER_PICKUP';
            const canStart = canDispatchDelivery(roleMask) && status === 'AT_DEST_HUB' && preparation === 'READY' && !isCustomerPickup;
            const needsHcmRun = (waybill.dest_hub?.code || hubs.find((hub) => String(hub.id) === String(waybill.dest_hub_id))?.code)?.toUpperCase() === 'HCM';
            const canPrepare = canPrepareDelivery(roleMask) && ['IN_TRANSIT', 'AT_DEST_HUB'].includes(status);
            const canDeliver = (canCompleteDelivery(roleMask) && status === 'OUT_FOR_DELIVERY')
              || (canConfirmCustomerPickup(roleMask) && status === 'AT_DEST_HUB' && preparation === 'READY' && isCustomerPickup);
            const canEditDispatch = canDispatchDelivery(roleMask) && !isCustomerPickup
              && ['IN_TRANSIT', 'AT_DEST_HUB', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'].includes(status);
            const planning = isDeliveryPlanningState(status);
            const processing = resolveDeliveryProcessingStatus(waybill);
            const vehicle = tripProgress(waybill);
            const processingToneClass = {
              slate: 'text-slate-700',
              blue: 'text-blue-700',
              violet: 'text-violet-700',
              amber: 'text-amber-700',
              emerald: 'text-emerald-700',
              red: 'text-red-700',
            }[processing.tone];

            return (
              <article
                key={waybill.task_id || waybill.split_id || waybill.id}
                style={deliveryGridStyle}
                className="delivery-task-grid grid gap-2 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-slate-50/70 xl:items-center xl:gap-3"
              >
                {canSelectHcm && <div className={canPlanHcmTask(waybill) ? '' : 'hidden xl:block'}>
                  {canPlanHcmTask(waybill) && waybill.task_id && <input type="checkbox" className="h-4 w-4 accent-primary" aria-label={`Chọn xếp xe HCM cho ${waybill.waybill_code}${waybill.split_id ? ` · phần kiện #${waybill.split_id}` : ''}`}
                    checked={Boolean(selectedHcmTasks[waybill.task_id])} onChange={(event) => selectHcmTasks([waybill], event.target.checked)} />}
                </div>}
                {visibleColumnIds.includes('waybill') && (
                <div className="min-w-0">
                    <p className="truncate text-[13px] font-extrabold text-primary" title={waybill.waybill_code}>{waybill.waybill_code}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                    <span
                      className={clsx(
                        'inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-black',
                        status === 'OUT_FOR_DELIVERY'
                          ? 'border-orange-200 bg-orange-50 text-orange-800'
                          : status === 'IN_TRANSIT'
                            ? 'border-blue-200 bg-blue-50 text-blue-800'
                            : 'border-violet-200 bg-violet-50 text-violet-800',
                      )}
                    >
                      {status === 'OUT_FOR_DELIVERY' ? 'Đang giao' : status === 'IN_TRANSIT' ? 'Xe đang chạy' : status === 'DELIVERED' ? 'Đã giao' : status === 'RETURNED' ? 'Giao thất bại' : 'Tới hub đích'}
                    </span>
                    {waybill.trip_package_count != null && waybill.order_total_packages != null && (
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        {waybill.trip_package_count}/{waybill.order_total_packages} kiện
                      </span>
                    )}
                    </div>
                </div>
                )}
                {visibleColumnIds.includes('receiver') && (
                <div className="min-w-0 text-[12px]">
                  <p className="truncate font-bold text-foreground" title={waybill.receiver_info}>{waybill.receiver_info || '—'}</p>
                  {!visibleColumnIds.includes('goods') && (waybill.noi_dung || waybill.mat_hang) && (
                    <p className="mt-1 flex min-w-0 items-center gap-1 font-bold text-slate-700" title={waybill.noi_dung || waybill.mat_hang || undefined}>
                      <PackageOpen size={12} className="shrink-0 text-primary" />
                      <span className="truncate">Hàng: {waybill.noi_dung || waybill.mat_hang}</span>
                    </p>
                  )}
                  {!visibleColumnIds.includes('address') && waybill.receiver_address && (
                    <p className="mt-1 flex min-w-0 items-center gap-1 text-muted-foreground" title={waybill.receiver_address}>
                      <MapPin size={12} className="shrink-0" />
                      <span className="truncate">{waybill.receiver_address}</span>
                    </p>
                  )}
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                    {!visibleColumnIds.includes('phone') && waybill.receiver_phone && <span className="inline-flex items-center gap-1"><Phone size={11} />{waybill.receiver_phone}</span>}
                    {!visibleColumnIds.includes('sender') && <span className="truncate">Gửi: {waybill.sender_name || waybill.sender_info || '—'}</span>}
                  </p>
                </div>
                )}
                {visibleColumnIds.includes('sender') && <div className="text-xs">{waybill.sender_name || waybill.sender_info || '—'}</div>}
                {visibleColumnIds.includes('phone') && <div className="text-xs">{waybill.receiver_phone || '—'}</div>}
                {visibleColumnIds.includes('address') && <div className="break-words text-xs">{waybill.receiver_address || '—'}</div>}
                {visibleColumnIds.includes('goods') && <div className="whitespace-pre-line break-words text-xs">{waybill.noi_dung || waybill.mat_hang || '—'}</div>}
                {visibleColumnIds.includes('sentDate') && <div className="text-xs">{waybill.sent_date?.slice(0, 10).split('-').reverse().join('/') || '—'}</div>}
                {visibleColumnIds.includes('trip') && (
                <div className="min-w-0 text-[11px]">
                  <p className="truncate font-extrabold text-slate-700" title={waybill.trip_label || undefined}>
                    {[waybill.origin_hub?.code || waybill.origin_hub_id, waybill.dest_hub?.code || waybill.dest_hub_id].filter(Boolean).join(' → ')}
                    {waybill.trip_id ? ` · Chuyến #${waybill.trip_id}` : ''}
                  </p>
                  <p className="mt-1 truncate font-bold text-muted-foreground" title={waybill.trip_label || undefined}>
                    {waybill.trip_label || (waybill.trip_id ? `${waybill.license_plate ? `Xe ${waybill.license_plate}` : 'Chưa có xe'}` : 'Nhập trực tiếp tại HUB')}
                  </p>
                  {waybill.trip?.departure_time && <p className="mt-1 font-bold text-blue-700">Khởi hành {new Date(waybill.trip.departure_time).toLocaleString('vi-VN')}</p>}
                </div>
                )}
                {visibleColumnIds.includes('tripProgress') && <div className="text-[11px]">
                  <span className="mr-1 text-muted-foreground xl:hidden">Trạng thái xe:</span>
                  <strong className={vehicle.title === 'Đã đến HUB' ? 'text-emerald-700' : 'text-blue-700'}>{vehicle.title}</strong>
                  {vehicle.detail && <p className="mt-1 font-semibold text-slate-600">{vehicle.detail}</p>}
                </div>}
                {visibleColumnIds.includes('packages') && <div className="text-[11px] font-extrabold"><span className="mr-1 text-muted-foreground xl:hidden">Số kiện:</span>{waybill.trip_package_count ?? waybill.package_count ?? '—'}{waybill.trip_package_count && waybill.order_total_packages && waybill.trip_package_count < waybill.order_total_packages ? '/' + waybill.order_total_packages : ''}</div>}
                {visibleColumnIds.includes('actualWeight') && <div className="text-[11px] font-extrabold"><span className="mr-1 text-muted-foreground xl:hidden">Kg thực tế:</span>{Number(waybill.actual_weight ?? waybill.weight ?? 0).toLocaleString('vi-VN')} kg</div>}
                {visibleColumnIds.includes('cbm') && <div className="text-[11px] font-extrabold"><span className="mr-1 text-muted-foreground xl:hidden">CBM:</span>{Number(waybill.the_tich_m3 ?? 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}</div>}
                {visibleColumnIds.includes('payment') && <div className="text-[11px] font-bold text-muted-foreground"><span className="mr-1 xl:hidden">Thanh toán:</span>{waybill.payment_type || '—'}</div>}
                {visibleColumnIds.includes('cod') && <div className="text-[11px] font-bold tabular-nums"><span className="mr-1 text-muted-foreground xl:hidden">COD:</span>{formatMoney(waybill.allocated_cod ?? waybill.cod_amount)}</div>}
                {visibleColumnIds.includes('collect') && <div className="text-[11px] font-bold tabular-nums"><span className="mr-1 text-muted-foreground xl:hidden">Phải thu khi phát:</span>{formatMoney(waybill.allocated_collect ?? waybill.collect_amount)}</div>}
                {visibleColumnIds.includes('preparationNote') && (
                <div className="min-w-0 text-[11px]">
                  <span className="mr-1 font-bold text-muted-foreground xl:hidden">Ghi chú xử lý:</span>
                  <span className={clsx('font-bold', processing.note ? 'text-amber-800' : 'text-muted-foreground')} title={processing.note || undefined}>
                    {processing.note || '—'}
                  </span>
                </div>
                )}
                {visibleColumnIds.includes('status') && (
                <div className="min-w-0 text-[11px]">
                  <p className={clsx('font-extrabold', processingToneClass)} title={[processing.title, processing.detail].filter(Boolean).join(' · ')}>{processing.title}</p>
                  {processing.detail && <p className="mt-1 whitespace-pre-line font-bold text-muted-foreground" title={processing.detail}>{processing.detail}</p>}
                  {waybill.last_delivery_failure_reason && <p className="mt-1 truncate font-bold text-red-700" title={waybill.last_delivery_failure_reason}>Thất bại: {waybill.last_delivery_failure_reason}</p>}
                </div>
                )}
                {visibleColumnIds.includes('actions') && (
                <div className="flex flex-wrap items-center gap-1.5 xl:justify-end">
                  {canEditDispatch && <button type="button" onClick={() => { setActionError(''); setDispatchWaybill(waybill); }} className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 text-[11px] font-extrabold text-primary hover:bg-primary/10">
                    {waybill.delivery_dispatch || !planning ? <Edit size={13} /> : <Truck size={13} />}
                    {planning ? waybill.delivery_dispatch ? 'Sửa kế hoạch' : 'Lập kế hoạch' : 'Sửa điều phối'}
                  </button>}
                  {canPrepare && (
                    <button type="button" onClick={() => { setActionError(''); setPreparationWaybill(waybill); }} className="inline-flex h-8 items-center justify-center rounded-lg border px-2.5 text-[11px] font-extrabold text-foreground hover:bg-muted">
                      {status === 'IN_TRANSIT'
                        ? preparation === 'PENDING_CONFIRMATION' ? 'Gọi hẹn trước' : 'Sửa gọi hẹn'
                        : preparation === 'PENDING_CONFIRMATION' ? 'Xác nhận / xử lý' : 'Sửa xử lý'}
                    </button>
                  )}
                  {canStart && !needsHcmRun && (
                    <button
                      type="button"
                      onClick={() => setStatusWaybill(withDeliveryDispatch(waybill))}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-primary bg-primary/10 px-2.5 text-[11px] font-extrabold text-primary hover:bg-primary/15"
                    >
                      <Truck size={13} />
                      Bàn giao
                    </button>
                  )}
                  <button type="button" title="Xem lịch sử" onClick={() => void openHistory(waybill)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground hover:text-primary"><History size={14}/></button>
                  {canDeliver && (
                    <button
                      type="button"
                      onClick={() => setStatusWaybill(waybill)}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 text-[11px] font-extrabold text-white shadow-sm hover:bg-emerald-700"
                    >
                      <Truck size={13} />
                      {isCustomerPickup && status === 'AT_DEST_HUB' ? 'Xác nhận lấy hàng' : 'Giao hàng'}
                    </button>
                  )}
                  {allowed && !canPrepare && !canStart && !canDeliver && !canEditDispatch && (
                    <span className="text-[11px] font-bold text-muted-foreground">Chỉ xem</span>
                  )}
                </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <UpdateDeliveryStatusDialog
        waybill={statusWaybill}
        isSubmitting={isSubmitting}
        error={actionError}
        resources={resources}
        routes={routes}
        routesLoading={routesLoading}
        currentUserId={user?.id}
        onClose={() => {
          setStatusWaybill(null);
          setActionError('');
        }}
        onConfirm={confirmUpdateStatus}
      />
      {preparationWaybill && <DeliveryPreparationDialog key={String(preparationWaybill.task_id || preparationWaybill.id)} waybill={preparationWaybill} busy={isSubmitting} error={actionError} onClose={() => { setPreparationWaybill(null); setActionError(''); }} onConfirm={confirmPreparation}/>}
      {dispatchWaybill && <DeliveryDispatchDialog key={dispatchWaybill.task_id || String(dispatchWaybill.id)} waybill={dispatchWaybill} resources={resources} routes={routes} loading={resourcesLoading || routesLoading} busy={isSubmitting} error={actionError} onClose={() => { if (!isSubmitting) { setDispatchWaybill(null); setActionError(''); } }} onSave={input => { void saveDispatch(input); }} />}
      <DeliveryHistoryDialog waybill={historyWaybill} items={historyItems} loading={historyLoading} error={historyError} onClose={() => { historyRequest.current++; setHistoryWaybill(null); }}/>
      <DeliveryDispatchManifestDialog open={printOpen} waybills={displayedWaybills} showPricing={isManager} onClose={() => setPrintOpen(false)}/>
      <ConfirmDialog dialog={confirmDialog} isSubmitting={isSubmitting} onClose={() => setConfirmDialog(null)} />
    </div>
  );
}

function FilterSelect({ icon, value, onChange, label, children }: { icon: ReactNode; value: string; onChange: (value: string) => void; label: string; children: ReactNode }) {
  return (
    <label className="relative inline-flex h-10 min-w-[150px] items-center gap-2 rounded-lg border border-border bg-white pl-3 text-muted-foreground">
      {icon}
      <span className="sr-only">{label}</span>
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className="h-full min-w-0 flex-1 appearance-none bg-transparent pr-7 text-[12px] font-bold text-foreground outline-none">
        {children}
      </select>
    </label>
  );
}
