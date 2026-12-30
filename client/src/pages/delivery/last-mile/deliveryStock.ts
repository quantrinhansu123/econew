import type { LastMileWaybill } from './types';

export const deliveryStates = [
  { value: 'IN_TRANSIT', label: 'Xe đang chạy · sắp đến HUB' },
  { value: 'AT_DEST_HUB', label: 'Tại HUB · chờ giao' },
  { value: 'OUT_FOR_DELIVERY', label: 'Đang giao chặng cuối' },
  { value: 'RETURNED', label: 'Giao không thành công · chờ xử lý' },
  { value: 'DELIVERED', label: 'Đã giao · lịch sử' },
];

export const stockStates = deliveryStates.filter(item => item.value !== 'DELIVERED').map(item => item.value);

export const processingOptions = [
  { value: 'PENDING_CONFIRMATION', label: 'Chờ gọi xác nhận' },
  { value: 'READY_PICKUP', label: 'Sẵn sàng · chờ khách lấy' },
  { value: 'READY_DISPATCH', label: 'Sẵn sàng · chờ xếp xe' },
  { value: 'LOADED', label: 'Đã xếp xe · chờ bàn giao' },
  { value: 'OUT_FOR_DELIVERY', label: 'Đang giao chặng cuối' },
  { value: 'SCHEDULED', label: 'Lưu kho hẹn ngày' },
  { value: 'NEEDS_ACTION', label: 'Đến hẹn · cần xử lý' },
  { value: 'HOLD', label: 'Lưu kho chờ xử lý' },
  { value: 'RETURNED', label: 'Giao thất bại · quay về kho' },
  { value: 'DELIVERED', label: 'Phát thành công' },
];

export function processingGroup(item: LastMileWaybill) {
  const state = item.current_state || '';
  if (['DELIVERED', 'RETURNED', 'OUT_FOR_DELIVERY'].includes(state)) return state;
  if (item.delivery_runs?.some(run => run.status === 'LOADED')) return 'LOADED';
  if (item.delivery_preparation_status === 'READY') return item.delivery_assignment_type === 'CUSTOMER_PICKUP'
    ? 'READY_PICKUP' : 'READY_DISPATCH';
  return item.delivery_preparation_status || 'PENDING_CONFIRMATION';
}

export function stockSummary(rows: LastMileWaybill[]) {
  const bills = new Set<string>();
  let packages = 0, kg = 0, volume = 0;
  for (const row of rows) {
    bills.add(String(row.id));
    packages += Number(row.trip_package_count ?? row.package_count ?? 0);
    kg += Number(row.actual_weight ?? row.weight ?? 0);
    volume += Number(row.the_tich_m3 ?? 0);
  }
  return { bills: bills.size, packages, kg, volume };
}
