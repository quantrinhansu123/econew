import { formatExpectedArrivalLabel } from '../inventory/stackOntoTruckUtils';
import type { WaybillInventoryItem } from '../inventory/types';
import type { CargoItem } from '../orders/orderFormTypes';

interface ManifestCargoRow {
  code: string;
  available: number;
  count: string;
  selected: boolean;
}

export interface ManifestAddFormRow {
  waybill_id: string;
  waybill_code: string;
  noi_den: string;
  selected: boolean;
  package_count: string;
  max_package_count: number;
  loading_position: string;
  expected_arrival_label: string;
  cargo?: ManifestCargoRow[];
}

export function buildManifestAddFormRows(waybills: WaybillInventoryItem[]): ManifestAddFormRow[] {
  return waybills.map((waybill) => {
    const maxPackages = Math.max(
      1,
      Number(waybill.remaining_packages ?? waybill.package_count ?? waybill.order_total_packages ?? 1),
    );
    const orderDate = waybill.created_at || waybill.received_at;
    return {
      waybill_id: String(waybill.id),
      waybill_code: waybill.waybill_code || waybill.code || `#${waybill.id}`,
      noi_den: waybill.noi_den || waybill.dest_hub?.name || waybill.receiver_info || '—',
      selected: false,
      package_count: '',
      max_package_count: maxPackages,
      loading_position: waybill.loading_position ? String(waybill.loading_position) : '',
      expected_arrival_label: formatExpectedArrivalLabel(orderDate),
      cargo: waybill.remaining_cargo_items?.length
        ? waybill.remaining_cargo_items.map((item) => ({
          code: item.code,
          available: item.package_count,
          count: String(item.package_count),
          selected: false,
        }))
        : undefined,
    };
  });
}

export function setManifestRowSelected(row: ManifestAddFormRow, selected: boolean): ManifestAddFormRow {
  return { ...row, selected, cargo: row.cargo?.map((item) => ({ ...item, selected })) };
}

export function manifestRowPackageCount(row: ManifestAddFormRow): number {
  return row.cargo
    ? row.cargo.reduce((sum, item) => sum + (item.selected ? Number(item.count) || 0 : 0), 0)
    : Number(row.package_count) || 0;
}

export interface ManifestAddSubmitItem {
  waybill_id: string;
  package_count: number;
  loading_position?: number;
  cargo_items?: Pick<CargoItem, 'code' | 'package_count'>[];
}

export function buildManifestAddSubmitItems(rows: ManifestAddFormRow[]): ManifestAddSubmitItem[] {
  return rows
    .filter((row) => row.selected)
    .map((row) => ({
      waybill_id: row.waybill_id,
      package_count: manifestRowPackageCount(row),
      loading_position: row.loading_position.trim() ? Number(row.loading_position) : undefined,
      ...(row.cargo ? {
        cargo_items: row.cargo.filter((item) => item.selected)
          .map((item) => ({ code: item.code, package_count: Number(item.count) })),
      } : {}),
    }));
}
