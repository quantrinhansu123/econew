import { utils, writeFile } from 'xlsx';
import type { LoadPlanningManifest, ManifestWaybill } from './types';
import { formatDispatchShortDate } from './manifestDispatchDefaults';

type ManifestExcelWaybill = ManifestWaybill & Record<string, unknown>;

const headers = ['Vị trí hàng', 'Ngày gửi', 'Mã Tỉnh', 'Tên CTY', 'DV', 'Nội dung bill', 'Nội dung đi thực tế', 'Nơi Trả', 'Số Lượng', '', '', 'Ghi chú', 'kế hoạch', 'COD', 'Phải thu khi phát', 'Lái xe thu hộ', 'BC thu  hộ', 'Mã Bill', 'Ghi chú'];
const cell = (value: unknown) => (value == null || value === '' ? '' : value);
const first = (waybill: ManifestExcelWaybill, keys: string[]) => keys.map((key) => waybill[key]).find((value) => value != null && value !== '') ?? '';

function normalizeWaybills(manifest: LoadPlanningManifest): ManifestExcelWaybill[] {
  if (manifest.waybills?.length) return manifest.waybills as ManifestExcelWaybill[];
  return (manifest.manifest_waybills ?? []).flatMap((link) => link.waybill ? [{
    ...link.waybill,
    loading_position: link.loading_position ?? link.waybill.loading_position,
    dispatch_fields: { ...link.waybill.dispatch_fields, ...link.dispatch_fields },
  }] : []);
}

export function buildManifestDetailExcelRows(manifest: LoadPlanningManifest) {
  return normalizeWaybills(manifest).map((waybill) => [
    cell(first(waybill, ['vi_tri_hang', 'loading_position', 'position'])),
    cell(formatDispatchShortDate(String(first(waybill, ['sent_date']) || ''))),
    cell(first(waybill, ['ma_tinh', 'noi_den', 'dest_province'])),
    cell(first(waybill, ['ten_cty', 'customer_name', 'receiver_company', 'receiver_info'])),
    cell(first(waybill, ['dv', 'service_type']) || 'TC'),
    cell(first(waybill, ['noi_dung', 'mat_hang', 'goods_name', 'item_name']) || waybill.dispatch_fields?.mat_hang || waybill.waybill_code),
    cell(waybill.dispatch_fields?.loaded_cargo_description || `${waybill.dispatch_fields?.so_luong ?? waybill.package_count ?? '—'} kiện`),
    cell(first(waybill, ['noi_tra', 'dropoff', 'receiver_address'])),
    cell(waybill.dispatch_fields?.so_luong ?? first(waybill, ['so_luong', 'package_count', 'declared_package_count'])),
    cell(first(waybill, ['loai', 'package_type'])),
    cell(first(waybill, ['dia_chi', 'address'])),
    cell(first(waybill, ['ghi_chu_hang', 'split_note', 'note', 'notes'])),
    cell(first(waybill, ['ke_hoach', 'plan_note', 'loading_plan'])),
    cell(waybill.allocated_cod ?? waybill.cod_amount),
    cell(waybill.allocated_collect ?? waybill.collect_amount),
    cell(first(waybill, ['lai_xe_thu_ho', 'driver_collect_amount'])),
    cell(first(waybill, ['bc_thu_ho', 'hub_collect_amount', 'allocated_freight', 'cost_amount', 'freight_amount'])),
    cell(first(waybill, ['ma_bill', 'waybill_code', 'code'])),
    cell(first(waybill, ['ghi_chu', 'manifest_note', 'delivery_note'])),
  ]);
}

export function downloadManifestDetailExcel(manifest: LoadPlanningManifest) {
  const rows = buildManifestDetailExcelRows(manifest);
  if (!rows.length) return false;

  const worksheet = utils.aoa_to_sheet([headers, ...rows]);
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, worksheet, 'Chi tiet bang ke');

  const baseName = manifest.manifest_code || manifest.code || `bang-ke-${manifest.id}`;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  writeFile(workbook, `${baseName}-chi-tiet-${stamp}.xlsx`);
  return true;
}
