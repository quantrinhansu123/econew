import type { InventoryTripHistoryItem, WaybillInventoryItem } from './types';
import { resolveOrderStatusGroup, orderStatusGroupConfig } from './orderStatusUtils';
import { resolveVietnamDistrict, resolveVietnamWard } from '../../../lib/vietnamAddressParts';
import { resolveWaybillDisplayNote } from '../../../lib/waybillSpecialGoods';
import {
  resolveDeliveryProcessingStatus,
  resolveDeliveryProcessingText,
} from '../../delivery/last-mile/deliveryProcessingStatus';

const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

/** Format ngày in/Excel/màn hình — tránh lệch ngày do timezone khi chuỗi ISO có giờ UTC. */
export function formatInventoryDate(value?: string | null, options?: { short?: boolean }): string {
  if (!value) return '';
  const raw = String(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const [, year, month, day] = iso;
    return options?.short ? `${day}/${month}` : `${day}/${month}/${year}`;
  }
  const dm = raw.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (dm) {
    const day = dm[1].padStart(2, '0');
    const month = dm[2].padStart(2, '0');
    if (options?.short) return `${day}/${month}`;
    const year = dm[3]
      ? (dm[3].length === 2 ? `20${dm[3]}` : dm[3])
      : String(new Date().getFullYear());
    return `${day}/${month}/${year}`;
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    ...(options?.short ? {} : { year: 'numeric' }),
    timeZone: VN_TIMEZONE,
  }).format(date);
}

const TRIP_STATUS_LABELS: Record<string, string> = {
  PLANNED: 'Đã lên kế hoạch',
  IN_TRANSIT: 'Đang chạy',
  ARRIVED: 'Đã đến HUB',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
};

export function resolveTripStatusLabel(status?: string | null): string {
  const normalized = String(status || '').trim().toUpperCase();
  return TRIP_STATUS_LABELS[normalized] || normalized || 'Chưa khởi hành';
}

export function resolveInventoryTripStatusLabel(trip: InventoryTripHistoryItem): string {
  if (!trip.trip_id && !trip.manifest_id) return 'Phân xe rời';
  return resolveTripStatusLabel(trip.status);
}

const arrivalFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function inventoryTripArrival(trip: InventoryTripHistoryItem) {
  const arrived = trip.status === 'ARRIVED' || trip.status === 'COMPLETED';
  if (!arrived && trip.status !== 'IN_TRANSIT') return '';
  const time = arrived ? trip.arrival_time : trip.expected_arrival_time || trip.arrival_time;
  if (!time || !Number.isFinite(Date.parse(time))) return '';
  return (arrived ? 'Đã đến HUB · ' : 'Dự kiến đến ') + arrivalFormat.format(new Date(time));
}

export function formatInventoryTripHistoryLine(trip: InventoryTripHistoryItem): string {
  const parts = [
    `${Number(trip.package_count || 0).toLocaleString('vi-VN')} kiện`,
    trip.trip_id ? `Chuyến #${trip.trip_id}` : 'Chưa có chuyến',
    trip.license_plate ? `BKS ${trip.license_plate}` : null,
    trip.carrier_label ? 'NCC ' + trip.carrier_label : null,
    trip.departure_time ? formatInventoryDate(trip.departure_time, { short: true }) : null,
    trip.status === 'ARRIVED' && inventoryTripArrival(trip) ? null : resolveInventoryTripStatusLabel(trip),
    inventoryTripArrival(trip),
  ];
  return parts.filter(Boolean).join(' · ');
}

export function resolveInventoryTripHistoryText(waybill: WaybillInventoryItem): string {
  if (waybill.trip_history?.length) {
    return waybill.trip_history.map(formatInventoryTripHistoryLine).join('\n');
  }
  return waybill.trip_label || 'Chưa phân xe';
}

/** Ngày hoàn thành dự kiến = ngày bốc + 3 ngày (theo mẫu bảng kê). */
export function resolveCompletionDate(waybill: WaybillInventoryItem): string {
  const anchor = resolveLoadedAt(waybill);
  if (!anchor) return '';
  const iso = String(anchor).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + 3);
    return formatInventoryDate(
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
      { short: true },
    );
  }
  const dm = String(anchor).match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (dm) {
    const year = dm[3] ? Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]) : new Date().getFullYear();
    const date = new Date(year, Number(dm[2]) - 1, Number(dm[1]));
    date.setDate(date.getDate() + 3);
    return formatInventoryDate(
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
      { short: true },
    );
  }
  const date = new Date(anchor);
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() + 3);
  return formatInventoryDate(date.toISOString(), { short: true });
}

/** Tỷ lệ % chiều rộng cột khi in / xuất Excel danh sách tồn. */
export const INVENTORY_PRINT_COLUMN_WIDTHS: Partial<Record<InventoryColumnId, number>> = {
  stt: 3.5,
  stack_position: 3.5,
  order_code: 7,
  customer_name: 8,
  waybill_code: 8,
  barcode: 12,
  bill_info: 9,
  cong_sg: 8,
  cargo_remaining: 8,
  service_type: 4,
  trip_label: 6,
  loaded_at: 5,
  received_at: 5,
  noi_den: 4,
  order_status: 5.5,
  warehouse_intake: 8,
  billing_unit: 3.5,
  billing_qty_detail: 7.5,
  unit_price: 5.5,
  surcharge: 5,
  vat: 5,
  transit_fee: 5,
  total_amount: 5.5,
  thu_ho_khach: 5.5,
  payment_method: 5.5,
  customer_payment_status: 5.5,
  customer_payment_note: 6,
  user_note: 8,
  route: 5,
  delivery_staff: 6,
  ma_kh: 5,
  receiver_address: 17,
  bill_images: 8,
  receiver_district: 8,
  receiver_ward: 8,
  receiver_phone: 6.5,
  package_count: 4,
  weight: 4.5,
  volumetric_weight: 5.5,
  volume: 4.5,
  cod_amount: 5,
  priority: 4,
  sender_info: 8,
  receiver_info: 8,
  current_hub: 6,
  dest_hub: 6,
  payment_type: 4,
};

export function getInventoryPrintColumnWidth(colId: InventoryColumnId, columnCount: number): number {
  const mapped = INVENTORY_PRINT_COLUMN_WIDTHS[colId];
  if (mapped) return mapped;
  return Math.max(3, 100 / Math.max(columnCount, 1));
}

export type InventoryColumnId =
  | 'stt'
  | 'cong_sg'
  | 'cargo_remaining'
  | 'stack_position'
  | 'order_code'
  | 'waybill_code'
  | 'barcode'
  | 'customer_name'
  | 'bill_info'
  | 'service_type'
  | 'trip_label'
  | 'loaded_at'
  | 'received_at'
  | 'noi_den'
  | 'order_status'
  | 'warehouse_intake'
  | 'delivery_processing'
  | 'trip_progress'
  | 'collect_amount'
  | 'billing_unit'
  | 'billing_qty_detail'
  | 'unit_price'
  | 'vat_invoice'
  | 'vat_rate'
  | 'vat'
  | 'surcharge'
  | 'transit_fee'
  | 'total_amount'
  | 'thu_ho_khach'
  | 'payment_method'
  | 'customer_payment_status'
  | 'customer_payment_note'
  | 'user_note'
  | 'route'
  | 'delivery_staff'
  | 'ma_kh'
  | 'receiver_address'
  | 'bill_images'
  | 'receiver_district'
  | 'receiver_ward'
  | 'receiver_phone'
  | 'package_count'
  | 'weight'
  | 'volumetric_weight'
  | 'volume'
  | 'freight'
  | 'sender_info'
  | 'receiver_info'
  | 'current_hub'
  | 'dest_hub'
  | 'payment_type'
  | 'cod_amount'
  | 'cod_collection_status'
  | 'priority'
  | 'actions';

export interface InventoryColumnDef {
  id: InventoryColumnId;
  label: string;
  defaultVisible: boolean;
  managerOnly?: boolean;
  align?: 'left' | 'right' | 'center';
}

export const INVENTORY_COLUMNS: InventoryColumnDef[] = [
  { id: 'stt', label: 'STT', defaultVisible: false },
  { id: 'cong_sg', label: 'Nội dung bill', defaultVisible: true },
  { id: 'cargo_remaining', label: 'Nội dung tồn thực tế', defaultVisible: true },
  { id: 'stack_position', label: 'Vị trí', defaultVisible: true },
  { id: 'order_code', label: 'Mã đơn hàng', defaultVisible: false },
  { id: 'customer_name', label: 'Tên khách', defaultVisible: true },
  { id: 'waybill_code', label: 'Mã bill', defaultVisible: true },
  { id: 'barcode', label: 'Mã vạch', defaultVisible: false },
  { id: 'bill_info', label: 'Bill / Nội dung hàng', defaultVisible: false },
  { id: 'service_type', label: 'Dịch vụ', defaultVisible: false },
  { id: 'trip_label', label: 'Phân xe', defaultVisible: false },
  { id: 'loaded_at', label: 'Ngày bốc', defaultVisible: true },
  { id: 'received_at', label: 'Ngày nhận đơn', defaultVisible: false },
  { id: 'noi_den', label: 'Tỉnh đến', defaultVisible: true },
  { id: 'order_status', label: 'Trạng thái đơn', defaultVisible: false },
  { id: 'warehouse_intake', label: 'Trạng thái nhập kho', defaultVisible: true },
  { id: 'delivery_processing', label: 'Trạng thái xử lý giao', defaultVisible: false },
  { id: 'billing_unit', label: 'ĐVT cước', defaultVisible: false },
  { id: 'billing_qty_detail', label: 'Kg / khối', defaultVisible: false, align: 'right' },
  { id: 'unit_price', label: 'Đơn giá', defaultVisible: false, align: 'right' },
  { id: 'vat_invoice', label: 'Xuất hóa đơn GTGT', defaultVisible: false },
  { id: 'vat_rate', label: 'Thuế suất VAT', defaultVisible: false, managerOnly: true },
  { id: 'vat', label: 'VAT', defaultVisible: false, managerOnly: true, align: 'right' },
  { id: 'surcharge', label: 'Dịch vụ cộng thêm', defaultVisible: false, managerOnly: true, align: 'right' },
  { id: 'transit_fee', label: 'Trung chuyển', defaultVisible: false, align: 'right' },
  { id: 'total_amount', label: 'Thành tiền', defaultVisible: false, managerOnly: true, align: 'right' },
  { id: 'thu_ho_khach', label: 'Thu hộ khách', defaultVisible: false, align: 'right' },
  { id: 'payment_method', label: 'Hình thức TT', defaultVisible: false },
  { id: 'customer_payment_status', label: 'Tình trạng TT', defaultVisible: false },
  { id: 'customer_payment_note', label: 'Ghi chú TT', defaultVisible: true },
  { id: 'user_note', label: 'Ghi chú', defaultVisible: true },
  { id: 'route', label: 'Tuyến', defaultVisible: false },
  { id: 'delivery_staff', label: 'NV phát', defaultVisible: false },
  { id: 'ma_kh', label: 'Mã KH', defaultVisible: false },
  { id: 'receiver_address', label: 'Địa chỉ nhận', defaultVisible: false },
  { id: 'bill_images', label: 'Hình ảnh', defaultVisible: false },
  { id: 'receiver_district', label: 'Quận', defaultVisible: false },
  { id: 'receiver_ward', label: 'Phường', defaultVisible: false },
  { id: 'receiver_phone', label: 'SĐT người nhận', defaultVisible: false },
  { id: 'package_count', label: 'Số kiện', defaultVisible: true, align: 'right' },
  { id: 'weight', label: 'Trọng lượng thực', defaultVisible: true, align: 'right' },
  { id: 'volumetric_weight', label: 'Trọng lượng quy đổi', defaultVisible: true, align: 'right' },
  { id: 'volume', label: 'CBM', defaultVisible: true, align: 'right' },
  { id: 'freight', label: 'Cước phí', defaultVisible: false, managerOnly: true, align: 'right' },
  { id: 'sender_info', label: 'Người gửi', defaultVisible: false },
  { id: 'receiver_info', label: 'Ng nhận', defaultVisible: false },
  { id: 'current_hub', label: 'Hub hiện tại', defaultVisible: false },
  { id: 'dest_hub', label: 'Hub đến', defaultVisible: true },
  { id: 'payment_type', label: 'TT', defaultVisible: false },
  { id: 'cod_amount', label: 'COD', defaultVisible: true, align: 'right' },
  { id: 'cod_collection_status', label: 'Trạng thái thu COD', defaultVisible: true },
  { id: 'priority', label: 'Ưu tiên', defaultVisible: false },
  { id: 'actions', label: 'Thao tác', defaultVisible: true },
];

export const INVENTORY_COLUMN_STORAGE_KEY = 'eco_inventory_visible_columns_v11';

/** Các cột hiện mặc định lần đầu; người dùng có thể bỏ chọn và lưu lại. */
export const INVENTORY_DEFAULT_COLUMN_IDS: InventoryColumnId[] = [
  'stack_position',
  'loaded_at',
  'noi_den',
  'customer_name',
  'cong_sg',
  'cargo_remaining',
  'dest_hub',
  'package_count',
  'cod_amount',
  'warehouse_intake',
  'cod_collection_status',
  'waybill_code',
  'user_note',
  'weight',
  'volumetric_weight',
  'volume',
];

/** @deprecated Dùng INVENTORY_DEFAULT_COLUMN_IDS. */
export const INVENTORY_FIXED_COLUMN_IDS = INVENTORY_DEFAULT_COLUMN_IDS;

/** Không dùng trên danh sách đơn — thay bằng Bill + Cộng SG riêng */
export const ALL_ORDERS_DISALLOWED_COLUMN_IDS: InventoryColumnId[] = [
  'route',
  'stack_position',
  'bill_info',
];

/** Cột STT — luôn đứng đầu bảng */
export const ALL_ORDERS_PREFIX_COLUMN_IDS: InventoryColumnId[] = ['stt'];

/** Cột nhóm "Thông tin người gửi" — theo bảng Excel danh sách đơn */
export const ALL_ORDERS_SENDER_COLUMN_IDS: InventoryColumnId[] = [
  'received_at',
  'customer_name',
  'ma_kh',
  'waybill_code',
  'cong_sg',
  'package_count',
  'service_type',
  'noi_den',
  'receiver_address',
  'bill_images',
  'order_status',
  'warehouse_intake',
  'delivery_processing',
  'trip_label',
  'delivery_staff',
  'billing_unit',
  'billing_qty_detail',
  'order_code',
  'loaded_at',
  'receiver_district',
  'receiver_ward',
  'receiver_phone',
  'user_note',
  'sender_info',
  'receiver_info',
  'current_hub',
  'dest_hub',
  'weight',
  'volumetric_weight',
  'volume',
  'priority',
];

/** Cột nhóm thanh toán / cước phí */
export const ALL_ORDERS_FINANCIAL_COLUMN_IDS: InventoryColumnId[] = [
  'unit_price',
  'surcharge',
  'vat',
  'vat_rate',
  'vat_invoice',
  'transit_fee',
  'freight',
  'total_amount',
  'thu_ho_khach',
  'payment_method',
  'payment_type',
  'cod_amount',
  'customer_payment_status',
  'customer_payment_note',
];

export const ALL_ORDERS_SUFFIX_COLUMN_IDS: InventoryColumnId[] = ['actions'];

/** Độ rộng cố định giúp bảng danh sách đơn giữ một dòng gọn như Excel. */
export const ALL_ORDERS_COLUMN_WIDTHS: Partial<Record<InventoryColumnId, number>> = {
  stt: 48,
  received_at: 100,
  customer_name: 135,
  ma_kh: 100,
  waybill_code: 120,
  barcode: 180,
  cong_sg: 160,
  package_count: 90,
  service_type: 120,
  noi_den: 110,
  receiver_address: 250,
  bill_images: 90,
  order_status: 115,
  warehouse_intake: 230,
  delivery_processing: 260,
  trip_label: 340,
  delivery_staff: 150,
  billing_unit: 110,
  billing_qty_detail: 150,
  order_code: 120,
  loaded_at: 105,
  receiver_district: 130,
  receiver_ward: 130,
  receiver_phone: 130,
  user_note: 180,
  sender_info: 180,
  receiver_info: 220,
  current_hub: 140,
  dest_hub: 140,
  weight: 120,
  volumetric_weight: 145,
  volume: 100,
  priority: 110,
  unit_price: 100,
  surcharge: 150,
  vat: 115,
  transit_fee: 120,
  freight: 120,
  total_amount: 120,
  thu_ho_khach: 120,
  payment_method: 145,
  payment_type: 100,
  cod_amount: 120,
  customer_payment_status: 115,
  customer_payment_note: 140,
  actions: 148,
};

/** Năm cột nghiệp vụ luôn hiển thị khi cuộn ngang danh sách đơn. */
export const ALL_ORDERS_STICKY_COLUMN_IDS: InventoryColumnId[] = [
  'received_at',
  'customer_name',
  'ma_kh',
  'waybill_code',
  'cong_sg',
];

export function getAllOrdersActiveStickyColumnIds(columnIds: InventoryColumnId[]): InventoryColumnId[] {
  const dataColumns = columnIds.filter((id) => !ALL_ORDERS_PREFIX_COLUMN_IDS.includes(id));
  const active: InventoryColumnId[] = [];
  for (const id of dataColumns) {
    if (!ALL_ORDERS_STICKY_COLUMN_IDS.includes(id)) break;
    active.push(id);
  }
  return active;
}

export function getAllOrdersStickyLeft(
  columnId: InventoryColumnId,
  columnIds: InventoryColumnId[] = ALL_ORDERS_DEFAULT_COLUMN_IDS,
): number | undefined {
  const activeStickyIds = getAllOrdersActiveStickyColumnIds(columnIds);
  const index = activeStickyIds.indexOf(columnId);
  if (index < 0) return undefined;
  return activeStickyIds
    .slice(0, index)
    .reduce((left, id) => left + (ALL_ORDERS_COLUMN_WIDTHS[id] || 120), ALL_ORDERS_COLUMN_WIDTHS.stt || 0);
}

export const ALL_ORDERS_SELECTABLE_COLUMN_IDS: InventoryColumnId[] = [
  ...ALL_ORDERS_SENDER_COLUMN_IDS,
  ...ALL_ORDERS_FINANCIAL_COLUMN_IDS,
];

export const ALL_ORDERS_DEFAULT_COLUMN_IDS: InventoryColumnId[] = [
  ...ALL_ORDERS_PREFIX_COLUMN_IDS,
  'received_at',
  'customer_name',
  'ma_kh',
  'waybill_code',
  'cong_sg',
  'package_count',
  'service_type',
  'noi_den',
  'receiver_address',
  'bill_images',
  'order_status',
  'warehouse_intake',
  'delivery_processing',
  'trip_label',
  'delivery_staff',
  'billing_unit',
  'billing_qty_detail',
  'unit_price',
  'surcharge',
  'total_amount',
  'thu_ho_khach',
  'payment_method',
  'customer_payment_status',
  'customer_payment_note',
  ...ALL_ORDERS_SUFFIX_COLUMN_IDS,
];

/** @deprecated Danh sách đơn hiện cho phép người dùng tùy chọn cột. */
export const ALL_ORDERS_FIXED_COLUMN_IDS = ALL_ORDERS_DEFAULT_COLUMN_IDS;

export function getAllOrdersFixedColumnIds(): InventoryColumnId[] {
  return [...ALL_ORDERS_DEFAULT_COLUMN_IDS];
}

const ALL_ORDERS_COLUMN_LABELS: Partial<Record<InventoryColumnId, string>> = {
  received_at: 'Ngày gửi',
  customer_name: 'Tên khách',
  ma_kh: 'Mã KH',
  waybill_code: 'Bill',
  barcode: 'Mã vạch',
  cong_sg: 'Nội dung bill',
  trip_label: 'Chuyến / xe',
  delivery_staff: 'NV phát',
  service_type: 'Dịch vụ',
  noi_den: 'Nơi đến',
  receiver_address: 'Địa chỉ nhận',
  bill_images: 'Hình ảnh',
  receiver_district: 'Quận/Huyện',
  receiver_ward: 'Phường/Xã',
  order_status: 'Trạng thái',
  warehouse_intake: 'Trạng thái nhập kho',
  delivery_processing: 'Xử lý giao hàng',
  billing_qty_detail: 'Kg / khối',
  surcharge: 'Dịch vụ cộng thêm',
  stt: 'STT',
  package_count: 'Số kiện',
  billing_unit: 'ĐVT cước',
  unit_price: 'Đơn giá',
  total_amount: 'Thành tiền',
  thu_ho_khach: 'Thu hộ khách',
  payment_method: 'Hình thức thanh toán',
  customer_payment_status: 'Tình trạng TT',
  customer_payment_note: 'Ghi chú TT',
  user_note: 'Ghi chú',
};

export type InventoryColumnView = InventoryColumnDef & {
  headerClass?: string;
};

export function resolveAllOrdersColumnLabel(id: InventoryColumnId): string {
  return ALL_ORDERS_COLUMN_LABELS[id] ?? INVENTORY_COLUMNS.find((col) => col.id === id)?.label ?? id;
}

export function resolveVisibleColumnViews(
  visibleColumnIds: InventoryColumnId[],
  variant: 'split-pending' | 'all-orders',
  canViewPricing: boolean,
): InventoryColumnView[] {
  const ids = variant === 'all-orders'
    ? normalizeAllOrdersVisibleColumnIds(visibleColumnIds)
    : normalizeInventoryVisibleColumnIds(visibleColumnIds, canViewPricing);
  return ids
    .map((id) => {
      const base = INVENTORY_COLUMNS.find((col) => col.id === id);
      if (!base) return null;
      if (base.managerOnly && !canViewPricing && variant !== 'all-orders') return null;
      if (variant !== 'all-orders') return base;
      const headerClass =
        id === 'total_amount'
          ? 'bg-emerald-100 text-emerald-900'
          : id === 'surcharge'
            ? 'bg-orange-50 text-orange-900'
          : id === 'customer_payment_status'
            ? 'bg-yellow-100 text-yellow-900'
            : undefined;
      return {
        ...base,
        label: resolveAllOrdersColumnLabel(id),
        headerClass,
      };
    })
    .filter((col): col is InventoryColumnView => col != null);
}

export function getAllOrdersDefaultVisibleColumnIds(): InventoryColumnId[] {
  return [...ALL_ORDERS_DEFAULT_COLUMN_IDS];
}

export const ALL_ORDERS_COLUMN_STORAGE_KEY = 'eco_all_orders_visible_columns_v5';
const LEGACY_ALL_ORDERS_COLUMN_STORAGE_KEYS = [
  'eco_all_orders_visible_columns_v4',
  'eco_all_orders_visible_columns_v3',
  'eco_all_orders_visible_columns_v2',
  'eco_all_orders_visible_columns_v1',
];

export function normalizeAllOrdersVisibleColumnIds(ids: InventoryColumnId[]): InventoryColumnId[] {
  const selected = ids.filter((id, index) => (
    ALL_ORDERS_SELECTABLE_COLUMN_IDS.includes(id)
    && ids.indexOf(id) === index
  ));
  if (!selected.includes('waybill_code')) selected.unshift('waybill_code');
  return [
    ...ALL_ORDERS_PREFIX_COLUMN_IDS,
    ...selected,
    ...ALL_ORDERS_SUFFIX_COLUMN_IDS,
  ];
}

export function loadAllOrdersVisibleColumnIds(): InventoryColumnId[] {
  if (typeof window === 'undefined') return getAllOrdersDefaultVisibleColumnIds();
  const raw = localStorage.getItem(ALL_ORDERS_COLUMN_STORAGE_KEY);
  if (!raw) {
    const legacyRaw = LEGACY_ALL_ORDERS_COLUMN_STORAGE_KEYS
      .map((key) => localStorage.getItem(key))
      .find(Boolean);
    if (!legacyRaw) return getAllOrdersDefaultVisibleColumnIds();
    try {
      const parsed = JSON.parse(legacyRaw) as InventoryColumnId[];
      const migrated = normalizeAllOrdersVisibleColumnIds([
        ...parsed,
        'customer_payment_note',
        'delivery_staff',
        'warehouse_intake',
        'delivery_processing',
      ]);
      localStorage.setItem(ALL_ORDERS_COLUMN_STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    } catch {
      return getAllOrdersDefaultVisibleColumnIds();
    }
  }
  try {
    return normalizeAllOrdersVisibleColumnIds(JSON.parse(raw) as InventoryColumnId[]);
  } catch {
    return getAllOrdersDefaultVisibleColumnIds();
  }
}

export function saveAllOrdersVisibleColumnIds(ids: InventoryColumnId[]) {
  localStorage.setItem(ALL_ORDERS_COLUMN_STORAGE_KEY, JSON.stringify(normalizeAllOrdersVisibleColumnIds(ids)));
}

export function getDefaultVisibleColumnIds(canViewPricing: boolean): InventoryColumnId[] {
  return normalizeInventoryVisibleColumnIds(INVENTORY_DEFAULT_COLUMN_IDS, canViewPricing);
}

export function normalizeInventoryVisibleColumnIds(
  ids: InventoryColumnId[],
  canViewPricing: boolean,
): InventoryColumnId[] {
  const allowed = new Set(
    INVENTORY_COLUMNS
      .filter((column) => !column.managerOnly || canViewPricing)
      .map((column) => column.id),
  );
  const selected = ids.filter((id, index) => (
    id !== 'actions'
    && id !== 'stt'
    && id !== 'received_at'
    && allowed.has(id)
    && ids.indexOf(id) === index
  ));

  return [...selected, 'actions'];
}

export function loadVisibleColumnIds(canViewPricing: boolean): InventoryColumnId[] {
  if (typeof window === 'undefined') return getDefaultVisibleColumnIds(canViewPricing);
  const saved = localStorage.getItem(INVENTORY_COLUMN_STORAGE_KEY);
  const raw = saved ?? localStorage.getItem('eco_inventory_visible_columns_v10');
  if (!raw) return getDefaultVisibleColumnIds(canViewPricing);
  try {
    const parsed = JSON.parse(raw) as InventoryColumnId[];
    if (!saved && !parsed.includes('cargo_remaining')) {
      const billColumn = parsed.indexOf('cong_sg');
      parsed.splice(billColumn >= 0 ? billColumn + 1 : parsed.length, 0, 'cargo_remaining');
    }
    return normalizeInventoryVisibleColumnIds(parsed, canViewPricing);
  } catch {
    return getDefaultVisibleColumnIds(canViewPricing);
  }
}

export function saveVisibleColumnIds(ids: InventoryColumnId[]) {
  localStorage.setItem(INVENTORY_COLUMN_STORAGE_KEY, JSON.stringify(ids));
}

/** Cột in A4 — cùng thứ tự & bộ cột như bảng màn hình, trừ cột thao tác. */
export function resolvePrintColumnIds(visibleColumnIds: InventoryColumnId[]): InventoryColumnId[] {
  const printable = new Set(
    INVENTORY_COLUMNS
      .filter((col) => col.id !== 'actions')
      .map((col) => col.id),
  );
  // Extra print fields used by the delivery task list only.
  printable.add('trip_progress');
  printable.add('collect_amount');
  const selected = visibleColumnIds.filter(
    (id, index) => printable.has(id) && visibleColumnIds.indexOf(id) === index,
  );
  return selected;
}

const parseNote = (note: string | null | undefined, key: string) => {
  const m = (note || '').match(new RegExp(`(?:^|\\|)\\s*${key}=([^|]*)`));
  return m?.[1]?.trim() || '';
};

/**
 * Trường note đang lưu chung ghi chú người dùng và metadata nội bộ dạng key=value.
 * Ưu tiên metadata user_note của đơn mới; đơn cũ vẫn dùng phần văn bản tự do.
 */
export function resolveUserNote(waybill: Pick<WaybillInventoryItem, 'note' | 'notes'>): string {
  return resolveWaybillDisplayNote(waybill.note || waybill.notes || '');
}

export function resolveMaKh(waybill: WaybillInventoryItem): string {
  return (waybill as { ma_kh?: string }).ma_kh?.trim() || parseNote(waybill.note || waybill.notes, 'ma_kh') || '—';
}

export function resolveCongSg(waybill: WaybillInventoryItem): string {
  const note = waybill.note || waybill.notes || '';
  return (
    waybill.bill_cargo_description?.trim()
    || waybill.noi_dung?.trim()
    || parseNote(note, 'content')
    || waybill.mat_hang?.trim()
    || waybill.order?.noi_dung?.trim()
    || '—'
  );
}

export function resolveRemainingCargo(waybill: WaybillInventoryItem): string {
  if (waybill.remaining_cargo_description) return waybill.remaining_cargo_description;
  const remaining = Number(waybill.remaining_packages);
  return remaining > 0 ? `${remaining} kiện` : '—';
}

export function resolvePackageCountSl(waybill: WaybillInventoryItem): string {
  const count = Number(waybill.package_count ?? waybill.declared_package_count ?? waybill.order_total_packages ?? 0);
  return Number.isFinite(count) && count > 0 ? String(count) : '—';
}

export function resolveCustomerName(waybill: WaybillInventoryItem): string {
  const senderInfo = String(waybill.sender_info || '').trim();
  if (!senderInfo) return '—';
  return senderInfo.split('|')[0]?.trim() || senderInfo;
}

export function resolveServiceType(waybill: WaybillInventoryItem): string {
  return parseNote(waybill.note || waybill.notes, 'dich_vu') || 'Tiêu chuẩn';
}

export function resolveBillingUnit(waybill: WaybillInventoryItem): string {
  const unit = parseNote(waybill.note || waybill.notes, 'billing_unit').trim();
  return /^(cân|can|kg)$/i.test(unit) ? 'Kg' : unit || 'Kg';
}

export function resolveUnitPrice(waybill: WaybillInventoryItem): number {
  const note = waybill.note || waybill.notes || '';
  const fromNote = Number(String(parseNote(note, 'unit_price')).replace(/\D/g, ''));
  if (Number.isFinite(fromNote) && fromNote > 0) return fromNote;
  return 0;
}

export function resolveTransitFee(waybill: WaybillInventoryItem): number {
  const fromNote = Number(String(parseNote(waybill.note || waybill.notes, 'trung_chuyen')).replace(/[^\d.-]/g, ''));
  return Number.isFinite(fromNote) && fromNote > 0 ? fromNote : 0;
}

export function resolvePaymentMethod(waybill: WaybillInventoryItem): string {
  const method = parseNote(waybill.note || waybill.notes, 'phuong_thuc');
  if (method) return method;
  const pt = String(waybill.payment_type || '').toUpperCase();
  if (pt === 'COD') return 'COD';
  if (pt === 'CC') return 'Tiền mặt';
  return 'Công nợ';
}

export function resolveNoiDen(waybill: WaybillInventoryItem): string {
  return (
    waybill.noi_den?.trim()
    || waybill.customer_destination_province?.trim()
    || parseNote(waybill.note || waybill.notes, 'tinh_den')
    || parseNote(waybill.note || waybill.notes, 'huyen')
    || waybill.dest_hub?.code?.trim().toUpperCase()
    || ''
  );
}

export function resolveReceiverAddress(waybill: WaybillInventoryItem): string {
  if (waybill.receiver_address?.trim()) return waybill.receiver_address.trim();
  const info = waybill.receiver_info || '';
  if (!info.trim()) return '';
  if (info.includes('|')) {
    const parts = info.split('|').map((part) => part.trim());
    return parts[2] || parts[parts.length - 1] || '';
  }
  return info.trim();
}

export function resolveReceiverDistrict(waybill: WaybillInventoryItem): string {
  const address = resolveReceiverAddress(waybill);
  const explicit =
    waybill.receiver_district?.trim()
    || waybill.order?.receiver_district?.trim()
    || parseNote(waybill.note || waybill.notes, 'quan_huyen')
    || parseNote(waybill.order?.note, 'quan_huyen');
  return resolveVietnamDistrict(explicit, address);
}

export function resolveReceiverWard(waybill: WaybillInventoryItem): string {
  const address = resolveReceiverAddress(waybill);
  const explicit =
    waybill.receiver_ward?.trim()
    || waybill.order?.receiver_ward?.trim()
    || parseNote(waybill.note || waybill.notes, 'phuong_xa')
    || parseNote(waybill.order?.note, 'phuong_xa');
  return resolveVietnamWard(explicit, address);
}

export function resolveVatInvoice(waybill: WaybillInventoryItem): string {
  return parseNote(waybill.note || waybill.notes, 'co_vat') === '1' ? 'Có' : 'Không';
}

export function resolveVatRate(waybill: WaybillInventoryItem): string {
  const note = waybill.note || waybill.notes;
  return parseNote(note, 'vat_enabled') === '0' ? '0%' : parseNote(note, 'thue_suat') || (resolveVat(waybill) > 0 ? '8%' : '0%');
}

export function resolveVat(waybill: WaybillInventoryItem): number {
  const note = waybill.note || waybill.notes || '';
  if (parseNote(note, 'vat_enabled') === '0') return 0;
  return Number(parseNote(note, 'vat').replace(/\D/g, '')) || 0;
}

export function isWaybillVatEnabled(waybill: WaybillInventoryItem): boolean {
  const flag = parseNote(waybill.note || waybill.notes, 'vat_enabled');
  return flag === '1' || (!flag && resolveVat(waybill) > 0);
}

export function resolveSurcharge(waybill: WaybillInventoryItem): number {
  const note = waybill.note || waybill.notes || '';
  if (note.includes('phu_phi=')) {
    const fromPhuPhi = Number(String(parseNote(note, 'phu_phi')).replace(/\D/g, ''));
    return Number.isFinite(fromPhuPhi) ? fromPhuPhi : 0;
  }
  const fromGiamGia = Number(String(parseNote(note, 'giamGia')).replace(/\D/g, ''));
  if (Number.isFinite(fromGiamGia) && fromGiamGia > 0) return fromGiamGia;
  return 0;
}

export function resolveTotalAmount(waybill: WaybillInventoryItem): number {
  const note = waybill.note || waybill.notes || '';
  if (note.includes('thanh_toan=')) {
    const fromBill = Number(String(parseNote(note, 'thanh_toan')).replace(/\D/g, ''));
    if (Number.isFinite(fromBill)) return fromBill;
  }
  return resolveFreight(waybill);
}

export function resolveBillingQtyDetail(waybill: WaybillInventoryItem): string {
  const kg = resolveWeightKg(waybill);
  const volKg = resolveVolumetricWeightKg(waybill);
  const m3 = resolveVolumeM3(waybill);
  const unit = resolveBillingUnit(waybill);
  const parts: string[] = [];
  if (kg > 0) parts.push(`TT ${kg.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} kg`);
  if (volKg > 0) parts.push(`QĐ ${volKg.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} kg`);
  if (m3 > 0) parts.push(`${m3.toFixed(2)} CBM`);
  if (!parts.length) return '—';
  return unit ? `${parts.join(' · ')} (${unit})` : parts.join(' · ');
}

export function resolveOrderStatusBadge(waybill: WaybillInventoryItem) {
  const status = String(waybill.current_state || waybill.status || '').toUpperCase();
  const delivered = waybill.delivered_packages ?? 0;
  const total = Number(waybill.order_total_packages ?? waybill.package_count);
  if (delivered > 0 && delivered < total && !['CANCELLED', 'DELIVERED'].includes(status)) {
    return { label: 'Phát một phần · ' + delivered + '/' + total, className: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
  if (status === 'RECEIVED') {
    return { label: 'Đơn cần lấy', className: 'bg-blue-50 text-blue-800 border-blue-200' };
  }
  if (status === 'IN_WAREHOUSE') {
    return { label: 'Đã nhập kho', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  }
  return orderStatusGroupConfig[resolveOrderStatusGroup(waybill)];
}

export function resolveWarehouseIntakePresentation(waybill: WaybillInventoryItem): {
  title: string;
  detail: string;
  note: string;
  tone: 'blue' | 'emerald' | 'slate';
  canConfirm: boolean;
} {
  const status = String(waybill.current_state || waybill.status || '').toUpperCase();
  if (status === 'RECEIVED') {
    return { title: 'Đơn cần lấy', detail: '', note: '', tone: 'blue', canConfirm: true };
  }
  if (status === 'CANCELLED') {
    return { title: 'Đã hủy', detail: '', note: '', tone: 'slate', canConfirm: false };
  }

  const method = waybill.warehouse_intake_method;
  const methodLabel = method === 'INTERNAL'
    ? 'Xe nội bộ'
    : method === 'VENDOR'
      ? 'Xe NCC'
      : method === 'CUSTOMER_DROPOFF'
        ? 'Khách mang đến'
        : '';
  const detail = [
    methodLabel,
    method === 'VENDOR' ? waybill.warehouse_intake_vendor_name?.trim() : '',
    waybill.warehouse_intake_license_plate?.trim() ? `BKS ${waybill.warehouse_intake_license_plate.trim()}` : '',
    waybill.warehouse_intake_driver_name?.trim() ? `lái xe ${waybill.warehouse_intake_driver_name.trim()}` : '',
  ].filter(Boolean).join(' - ') || waybill.xe_lay?.trim() || '';

  return {
    title: 'Đã nhập kho',
    detail,
    note: waybill.warehouse_intake_note?.trim() || '',
    tone: 'emerald',
    canConfirm: false,
  };
}

export function resolveRoute(waybill: WaybillInventoryItem): string {
  const route = waybill.route_code?.trim() || waybill.delivery_route?.trim();
  return route || '—';
}

export function resolveDeliveryStaff(waybill: WaybillInventoryItem): string {
  const employeeCode = waybill.last_mile_driver?.username?.trim() || '';
  const employeeName = (
    waybill.last_mile_driver?.name
    || waybill.last_mile_driver?.full_name
    || waybill.last_mile_driver_name
    || ''
  ).trim();
  if (employeeCode && employeeName && employeeCode.toLocaleLowerCase('vi-VN') !== employeeName.toLocaleLowerCase('vi-VN')) {
    return `${employeeCode} · ${employeeName}`;
  }
  if (employeeCode || employeeName) return employeeCode || employeeName;

  const partner = waybill.last_mile_vendor;
  return partner?.code?.trim() || partner?.name?.trim() || '—';
}

export function resolveDeliveryProcessingPresentation(waybill: WaybillInventoryItem) {
  return resolveDeliveryProcessingStatus(waybill);
}

export function resolveDeliveryProcessingSummary(waybill: WaybillInventoryItem): string {
  return resolveDeliveryProcessingText(waybill);
}

export function resolveWeightKg(waybill: WaybillInventoryItem): number {
  const n = Number(waybill.actual_weight ?? waybill.weight ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function resolveVolumetricWeightKg(waybill: WaybillInventoryItem): number {
  const direct = Number(waybill.volumetric_weight ?? 0);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const note = waybill.note || waybill.notes || '';
  const fromNote = Number(parseNote(note, 'volumetric_weight'));
  return Number.isFinite(fromNote) ? fromNote : 0;
}

export function resolveVolumeM3(waybill: WaybillInventoryItem): number {
  const direct = Number((waybill as { the_tich_m3?: number | string }).the_tich_m3 ?? 0);
  if (direct > 0) return direct;
  const note = waybill.note || waybill.notes || '';
  const noteM3 = Number(parseNote(note, 'the_tich_m3'));
  if (noteM3 > 0) return noteM3;
  const fromNote = Number(parseNote(note, 'volumetric_weight'));
  if (fromNote > 0 && fromNote < 500) return fromNote / 500;
  const vol = Number(waybill.volumetric_weight ?? 0);
  if (vol > 0 && vol < 500) return vol / 500;
  return 0;
}

export function resolveFreight(waybill: WaybillInventoryItem): number {
  const cost = Number(waybill.cost_amount ?? 0);
  const freight = Number(waybill.freight_amount ?? 0);
  return cost || freight || 0;
}

export interface InventoryGrandTotals {
  package_count: number;
  weight_kg: number;
  volumetric_weight_kg: number;
  volume_m3: number;
  total_amount: number;
  freight: number;
}

export function resolveReceiverPhone(waybill: WaybillInventoryItem): string {
  const phone = waybill.receiver_phone?.trim();
  if (phone) return phone;
  const info = waybill.receiver_info || '';
  if (info.includes('|')) {
    const parts = info.split('|').map((p) => p.trim());
    return parts[1] || '—';
  }
  return '—';
}

export function resolveLoadedAt(waybill: WaybillInventoryItem): string | null {
  const loaded = (waybill as { loaded_at?: string | null }).loaded_at;
  // "Ngày bốc" trên danh sách tồn là ngày người dùng sửa được trên bill.
  // Giữ fallback cho vận đơn cũ chưa có sent_date.
  return waybill.sent_date || parseNote(waybill.note || waybill.notes, 'ngay_gui')
    || loaded || waybill.received_at || waybill.created_at || null;
}

/** Số ngày lưu kho tính từ ngày bốc/nhận — dùng highlight cảnh báo */
export function getStorageAgeDays(waybill: WaybillInventoryItem): number {
  const anchor = resolveLoadedAt(waybill);
  if (!anchor) return 0;
  const ms = Date.now() - new Date(anchor).getTime();
  return Math.max(0, Math.floor(ms / (24 * 60 * 60 * 1000)));
}

export function getStorageAgeRowClass(waybill: WaybillInventoryItem): string {
  const days = getStorageAgeDays(waybill);
  if (days >= 3) return 'bg-red-50 hover:bg-red-100/80';
  if (days >= 1) return 'bg-amber-50 hover:bg-amber-100/80';
  return 'hover:bg-muted/10';
}

export function computeGrandTotals(waybills: WaybillInventoryItem[], includeFreight: boolean): InventoryGrandTotals {
  return waybills.reduce(
    (acc, w) => {
      const packages = Math.max(
        1,
        Number(w.trip_package_count ?? w.package_count ?? w.declared_package_count ?? 0),
      );
      // inventory/trip-lines already allocates these metrics to trip_package_count.
      return {
        package_count: acc.package_count + packages,
        weight_kg: acc.weight_kg + resolveWeightKg(w),
        volumetric_weight_kg: acc.volumetric_weight_kg + resolveVolumetricWeightKg(w),
        volume_m3: acc.volume_m3 + resolveVolumeM3(w),
        total_amount: acc.total_amount + (includeFreight ? resolveTotalAmount(w) : 0),
        freight: acc.freight + (includeFreight ? (Number(w.allocated_freight ?? resolveFreight(w)) || 0) : 0),
      };
    },
    { package_count: 0, weight_kg: 0, volumetric_weight_kg: 0, volume_m3: 0, total_amount: 0, freight: 0 },
  );
}

/** Thu chi chỉ áp dụng khi thanh toán COD hoặc Tiền mặt (CC) */
export function canCollectCashPayment(paymentType: WaybillInventoryItem['payment_type']): boolean {
  const pt = String(paymentType || '').toUpperCase();
  return pt === 'COD' || pt === 'CC';
}
