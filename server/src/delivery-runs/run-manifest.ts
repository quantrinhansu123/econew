import { cargoDescription, takeCargo, type CargoAllocation, type CargoItem } from '../waybills/cargo-items';

export interface RunManifestTask {
  package_count: number;
  order_total_packages: number;
  split_id?: string | null;
  split_cargo: CargoAllocation[] | null;
  bill_cargo: CargoItem[] | null;
  noi_dung?: string | null;
  order_note?: string | null;
  note?: string | null;
  weight: number | null;
  the_tich_m3: number | null;
  volumetric_weight: number | null;
  allocated_cod?: string | number;
  allocated_collect?: string | number;
  delivery_status: string;
}

function content(note?: string | null) {
  return note?.match(/(?:^|\|)\s*content=([^|]*)/i)?.[1].trim();
}

export function runManifestTask(task: RunManifestTask) {
  const { bill_cargo, split_cargo, order_note, ...row } = task;
  const full = Math.max(1, Number(row.order_total_packages) || 1);
  const ratio = Math.min(1, row.package_count / full);
  const bill = bill_cargo?.length ? cargoDescription(bill_cargo)
    : row.noi_dung?.trim() || content(row.note) || content(order_note)
      || (order_note && !/(^|\|)\s*[a-z_]+\s*=/i.test(order_note) ? order_note.trim() : '');
  // Before handover the selected quantity can be smaller than its original split.
  const actual = takeCargo(split_cargo ?? (row.split_id && ratio < 1 ? [] : bill_cargo ?? []), row.package_count);
  const loaded = actual.length ? cargoDescription(actual) : ratio < 1 ? row.package_count + ' kiện' : bill;
  const prorate = (n: number | null, precision = 3) => n == null ? null : Number((n * ratio).toFixed(precision));
  const metric = (field: 'weight' | 'volume_m3', fallback: number | null, precision: number) => {
    if (!actual.length || !bill_cargo?.length || actual.reduce((sum, item) => sum + item.package_count, 0) !== row.package_count)
      return prorate(fallback, precision);
    let total = 0;
    for (const part of actual) {
      const item = bill_cargo.find(i => i.code === part.code);
      if (item?.[field] == null || !item.package_count) return prorate(fallback, precision);
      total += item[field]! * part.package_count / item.package_count;
    }
    return Number(total.toFixed(precision));
  };
  return {
    ...row,
    note: row.note?.split('|').map(part => part.trim()).filter(part =>
      !/^[a-z_0-9]+\s*=/i.test(part) || /^(user_note|dich_vu|giao_hang|content|phuong_xa|quan_huyen)=/i.test(part),
    ).join(' | '),
    ...(row.allocated_collect == null ? {} : {
      allocated_cod: Number(row.allocated_cod), allocated_collect: Number(row.allocated_collect),
    }),
    bill_cargo_description: bill, loaded_cargo_description: loaded,
    weight: metric('weight', row.weight, 3),
    the_tich_m3: metric('volume_m3', row.the_tich_m3, 4),
    volumetric_weight: prorate(row.volumetric_weight),
  };
}
