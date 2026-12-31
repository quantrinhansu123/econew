import type { UserSummary } from './types';
import { formatMoney } from '../../../lib/formatMoney';
import { specialGoodsLabels } from '../../../lib/waybillSpecialGoods';

export interface WaybillHistoryFieldChange {
  old_value: unknown;
  new_value: unknown;
}

export interface WaybillHistoryEntry {
  id: string | number;
  waybill_id: string | number;
  action: string;
  changes: Record<string, WaybillHistoryFieldChange>;
  changed_by_id?: string | number | null;
  changed_by_name?: string | null;
  changed_by?: UserSummary | null;
  created_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  CREATED: 'Tạo vận đơn',
  UPDATED: 'Chỉnh sửa vận đơn',
  COD_FEE_UPDATED: 'Cập nhật COD / cước',
  COD_RECONCILED: 'Xác nhận thu COD vào sổ quỹ',
  COD_RECONCILIATION_REVERSED: 'Hủy xác nhận thu COD',
  PHOTOS_UPDATED: 'Cập nhật ảnh bill',
  WAREHOUSE_RECEIVED: 'Xác nhận đã nhập kho',
  WAREHOUSE_INTAKE_UPDATED: 'Chỉnh sửa thông tin nhập kho',
  LEGACY_UPDATE: 'Đã cập nhật trước khi bật lịch sử',
  DELIVERY_PREPARATION_READY: 'Khách xác nhận sẵn sàng giao',
  DELIVERY_PREPARATION_SCHEDULED: 'Lưu kho và hẹn ngày giao',
  DELIVERY_PREPARATION_HOLD: 'Lưu kho chờ xử lý',
  DELIVERY_SCHEDULE_DUE: 'Đến hạn cần xử lý giao',
  DELIVERY_ROUTE_ASSIGNED: 'Phân tuyến giao',
  DELIVERY_OUT_FOR_DELIVERY: 'Điều phối xe đi giao',
  DELIVERY_DELIVERED: 'Giao hàng thành công',
  HCM_REPORT_RECONCILED: 'Đối chiếu báo phát HCM',
  DELIVERY_FAILED: 'Giao hàng không thành công',
  DELIVERY_PLAN_CREATED: 'Lập kế hoạch điều phối',
  DELIVERY_PLAN_UPDATED: 'Chỉnh sửa kế hoạch điều phối',
  DELIVERY_ASSIGNMENT_UPDATED: 'Chỉnh sửa điều phối giao hàng',
  LAST_MILE_COST_UPDATED: 'Cập nhật chi phí giao chặng cuối',
};

const FIELD_LABELS: Record<string, string> = {
  waybill_code: 'Số bill',
  ma_kh: 'Mã khách hàng',
  sender_name: 'Người gửi',
  sender_phone: 'Điện thoại KH',
  sender_address: 'Địa chỉ gửi',
  receiver_company_name: 'Tên công ty nhận',
  receiver_name: 'Người nhận',
  receiver_phone: 'ĐT người nhận',
  receiver_address: 'Địa chỉ nhận',
  noi_den: 'Tỉnh/Thành nhận',
  quan_huyen: 'Quận/Huyện nhận',
  phuong_xa: 'Phường/Xã nhận',
  origin_hub_id: 'HUB gửi',
  dest_hub_id: 'HUB đến',
  package_count: 'Số kiện',
  weight: 'Số cân',
  length: 'Dài',
  width: 'Rộng',
  height: 'Cao',
  volumetric_weight: 'Khối lượng quy đổi',
  the_tich_m3: 'Số khối',
  cod_amount: 'COD',
  freight_amount: 'Tổng cước',
  cc_amount: 'Cước người nhận trả',
  cod_reconciled_at: 'Thời gian xác nhận COD',
  cod_collected_amount: 'Số tiền COD đã thu',
  cod_fund_id: 'Sổ quỹ nhận tiền',
  cod_reconciliation_note: 'Nội dung xác nhận COD',
  noi_dung: 'Nội dung hàng',
  ghi_chu: 'Ghi chú',
  tinh_chat_hang_hoa: 'Tính chất hàng hóa đặc biệt',
  dich_vu: 'Dịch vụ',
  giao_hang: 'Giao hàng',
  ngay_gui: 'Ngày gửi',
  phuong_thuc: 'Phương thức',
  so_anh: 'Số ảnh bill',
  current_state: 'Trạng thái vận đơn',
  warehouse_intake_method: 'Hình thức nhập kho',
  warehouse_intake_truck_id: 'Xe lấy hàng',
  warehouse_intake_vendor_id: 'NCC lấy hàng',
  warehouse_intake_driver_id: 'Tài xế lấy hàng',
  warehouse_intake_license_plate: 'BKS xe lấy',
  warehouse_intake_driver_name: 'Tên tài xế lấy',
  warehouse_intake_vendor_name: 'Tên NCC lấy',
  warehouse_intake_note: 'Ghi chú nhập kho',
  route_code: 'Tuyến giao',
  delivery_assignment_type: 'Hình thức giao',
  last_mile_driver_id: 'Tài xế giao',
  last_mile_truck_id: 'Xe giao',
  last_mile_vendor_id: 'NCC giao',
  xe_phat: 'Xe/NCC phát',
  delivery_preparation_status: 'Trạng thái xử lý trước giao',
  delivery_scheduled_at: 'Ngày hẹn giao',
  delivery_hold_reason: 'Lý do lưu kho',
  delivery_preparation_note: 'Ghi chú xử lý giao',
  delivery_confirmed_at: 'Thời gian xác nhận',
  last_delivery_failure_reason: 'Lý do giao không thành công',
  sent_date: 'Ngày gửi trên bill',
  split_status: 'Trạng thái phần hàng',
  report_logs: 'Nhật ký báo phát',
  split_packages: 'Số kiện của lần xử lý',
  delivery_run_id: 'Chuyến giao HCM',
  split_ids: 'Mã phần hàng',
  trip_id: 'Chuyến nguồn',
  split_id: 'Dòng hàng trong chuyến',
  dispatch_kind: 'Giai đoạn điều phối',
  dispatch_assignment_type: 'Hình thức điều phối',
  dispatch_route_code: 'Tuyến điều phối',
  dispatch_driver_id: 'Mã tài xế điều phối',
  dispatch_driver_name: 'Tài xế điều phối',
  dispatch_truck_id: 'Mã xe điều phối',
  dispatch_license_plate: 'Biển kiểm soát điều phối',
  dispatch_vendor_id: 'Mã đối tác giao',
  dispatch_vendor_name: 'Đối tác giao',
  dispatch_delivery_cost: 'Chi phí giao dự kiến / thực tế',
  dispatch_scheduled_at: 'Ngày giờ giao dự kiến',
  dispatch_note: 'Ghi chú điều phối',
  last_mile_driver_name: 'Tài xế giao',
  last_mile_license_plate: 'Biển kiểm soát giao',
  last_mile_cost_amount: 'Chi phí giao chặng cuối',
};

const MONEY_FIELDS = new Set(['cod_amount', 'freight_amount', 'cc_amount', 'cod_collected_amount', 'dispatch_delivery_cost', 'last_mile_cost_amount']);
const CENTIMETER_FIELDS = new Set(['length', 'width', 'height']);

export const waybillHistoryActionLabel = (action: string) => ACTION_LABELS[action] || action;

export const waybillHistoryFieldLabel = (field: string) => FIELD_LABELS[field] || field;

export function formatWaybillHistoryValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'dispatch_kind') return value === 'PLAN' ? 'Kế hoạch' : value === 'ASSIGNMENT' ? 'Đã bàn giao' : String(value);
  if (field === 'delivery_assignment_type' || field === 'dispatch_assignment_type') {
    return ({
      INTERNAL: 'Xe nội bộ',
      PARTNER: 'Xe đối tác',
      TECHNOLOGY: 'Xe công nghệ',
      CUSTOMER_PICKUP: 'Khách tới HUB lấy',
    } as Record<string, string>)[String(value)] || String(value);
  }
  if (field === 'warehouse_intake_method') {
    return ({
      INTERNAL: 'Xe nội bộ',
      VENDOR: 'Xe nhà cung cấp',
      CUSTOMER_DROPOFF: 'Khách mang đến',
    } as Record<string, string>)[String(value)] || String(value);
  }
  if (field === 'tinh_chat_hang_hoa') return specialGoodsLabels(value).join(', ') || '—';
  if (MONEY_FIELDS.has(field)) return formatMoney(value as number | string);
  if (['cod_reconciled_at', 'dispatch_scheduled_at'].includes(field)) return new Date(String(value)).toLocaleString('vi-VN');
  if (field === 'weight' || field === 'volumetric_weight') return `${value} kg`;
  if (field === 'the_tich_m3') return `${value} m³`;
  if (CENTIMETER_FIELDS.has(field)) return `${value} cm`;
  if (field === 'origin_hub_id' || field === 'dest_hub_id' || field === 'cod_fund_id') return `#${value}`;
  return String(value);
}
