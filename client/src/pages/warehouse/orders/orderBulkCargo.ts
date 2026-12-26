import type { CargoItemForm } from './orderFormTypes';
import { applyCargoFormTotals, parseDecimalNumber } from './orderFormUtils';
import { emptyOrderForm } from './orderFormData';

interface CargoColumns {
  noiDung: string;
  soKien: string;
  klKg: string;
  m3: string;
}

const maxPackages = 2_147_483_647;
const decimal = /^\d+(?:[.,]\d+)?$/;

// One Excel row is always one bill. A free-text cell from the original template
// remains free text. Only the list syntax creates structured cargo items.
export function parseBulkCargo(values: CargoColumns) {
  const lines = values.noiDung.trim().split(/\r\n?|\n/);
  const errors: string[] = [];
  const items: CargoItemForm[] = [];
  if (lines.length === 1 && !lines[0].includes('|')) return { items, errors, values };
  const seen = new Set<string>();
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    if (items.length >= 300) {
      errors.push('Mỗi bill nhập tối đa 300 dòng hàng.');
      break;
    }
    const parts = line.split('|').map(s => s.trim());
    const [code, packageCount = '1', weight = '', volumeM3 = ''] = parts;
    const label = 'Mặt hàng dòng ' + (index + 1);
    if (parts.length > 4) errors.push(label + ' thừa cột. Dùng mã | kiện | kg | m³.');
    if (!code || code.length > 120) errors.push(label + ' cần mã hoặc tên dài từ 1 đến 120 ký tự.');
    const key = code.toUpperCase();
    if (seen.has(key)) errors.push(label + ' trùng mã hoặc tên hàng.');
    seen.add(key);
    if (!/^\d+$/.test(packageCount) || Number(packageCount) < 1 || Number(packageCount) > maxPackages)
      errors.push(label + ' cần số kiện nguyên dương.');
    for (const [name, value] of [['kg', weight], ['m³', volumeM3]]) {
      if (value && (!decimal.test(value) || !Number.isFinite(Number(value.replace(',', '.')))))
        errors.push(label + ' có ' + name + ' không hợp lệ.');
    }
    items.push({ code, packageCount, weight, volumeM3 });
  }
  if (errors.length || !items.length) return { items, errors, values };
  const totals = applyCargoFormTotals({ ...emptyOrderForm(), ...values, cargoItems: items });
  if (Number(totals.soKien) > maxPackages) errors.push('Tổng số kiện vượt giới hạn.');
  if (values.soKien && Number(values.soKien) !== Number(totals.soKien))
    errors.push('Số kiện trên bill khác tổng ' + totals.soKien + ' kiện trong cột Nội dung.');
  for (const [field, column, unit] of [['weight', 'klKg', 'kg'], ['volumeM3', 'm3', 'm³']] as const) {
    const measured = items.filter(item => item[field] !== '');
    if (measured.length && measured.length !== items.length)
      errors.push('Điền ' + unit + ' cho tất cả mặt hàng hoặc để trống cả cột trong ô Nội dung.');
    else if (measured.length && values[column] && parseDecimalNumber(values[column]) !== Number(totals[column]))
      errors.push('Tổng ' + unit + ' trên bill khác tổng ' + totals[column] + ' trong cột Nội dung.');
  }
  return { items, errors, values: { soKien: totals.soKien, klKg: totals.klKg, m3: totals.m3, noiDung: totals.noiDung } };
}
