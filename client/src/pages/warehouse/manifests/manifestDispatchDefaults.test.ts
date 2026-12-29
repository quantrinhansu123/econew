import { describe, expect, it } from 'vitest';
import { getDispatchCellValue, type DispatchLink } from './manifestDispatchDefaults';

const link = (waybill: DispatchLink['waybill']): DispatchLink => ({
  waybill_id: waybill?.id,
  waybill,
});

describe('manifest dispatch bill-backed columns', () => {
  it('separates loaded cargo from the original bill and ignores stale saved fields', () => {
    const row = {
      ...link({ id: 10, noi_dung: 'A · 5 kiện\nB · 3 kiện' }),
      dispatch_fields: { loaded_cargo_description: 'A · 2 kiện' },
    };
    const saved = { '10': { mat_hang: 'A · 5 kiện\nB · 3 kiện', bill_cargo_description: 'A · 2 kiện' } };
    expect(getDispatchCellValue(saved, row, '10', 'mat_hang')).toBe('A · 2 kiện');
    expect(getDispatchCellValue(saved, row, '10', 'bill_cargo_description')).toBe('A · 5 kiện\nB · 3 kiện');
    expect(getDispatchCellValue(saved, { ...row, dispatch_fields: { loaded_cargo_description: '' } }, '10', 'mat_hang')).toBe('—');
  });

  it('uses only the actual quantity for a legacy partial load without cargo allocations', () => {
    const row = link({ id: 10, noi_dung: 'Hàng mẫu', package_count: 8 });
    const saved = { '10': { mat_hang: 'Hàng mẫu', so_luong: '2' } };

    expect(getDispatchCellValue(saved, row, '10', 'mat_hang')).toBe('2 kiện');
    expect(getDispatchCellValue(saved, row, '10', 'bill_cargo_description')).toBe('Hàng mẫu');
  });
  it('uses the bill sent date instead of a stale saved loading date', () => {
    const row = link({
      id: 10,
      sent_date: '2026-08-21',
    });
    const saved = { '10': { ngay_boc: '18/08' } };

    expect(getDispatchCellValue(saved, row, '10', 'ngay_boc')).toBe('21/08');
  });

  it('maps service and delivery method from the bill instead of stale dispatch cells', () => {
    const row = link({
      id: 1,
      note: 'dich_vu=Nhanh 48h|giao_hang=Nhận tại kho ECO',
    });
    const saved = { '1': { dv: 'TC', noi_tra: 'Tận nơi' } };

    expect(getDispatchCellValue(saved, row, '1', 'dv')).toBe('N48');
    expect(getDispatchCellValue(saved, row, '1', 'noi_tra')).toBe('Nhận tại kho ECO');
  });

  it('follows delivery task status and completion date', () => {
    const row = link({
      id: 2,
      current_state: 'DELIVERED',
      delivery_assignment_type: 'CUSTOMER_PICKUP',
      delivery_time: '2026-08-18T08:00:00+07:00',
    });
    const saved = { '2': { trang_thai_giao: 'Trạng thái cũ', ngay_hoan_thanh: '01/01' } };

    expect(getDispatchCellValue(saved, row, '2', 'trang_thai_giao')).toContain('Phát thành công');
    expect(getDispatchCellValue(saved, row, '2', 'ngay_hoan_thanh')).toBe('18/08');
  });
});

it('takes COD and payment due from the allocation including zero, never from stale manual fields', () => {
  const saved = { '12': { cod: '1000', collect_amount: '9000' } };
  const row = link({ id: 12, cod_amount: '63848000', collect_amount: 65848000, allocated_cod: 0, allocated_collect: 2000000 });
  expect(getDispatchCellValue(saved, row, '12', 'cod')).toBe('0');
  expect(getDispatchCellValue(saved, row, '12', 'collect_amount')).toBe('2000000');
  expect(getDispatchCellValue(saved, link({ id: 12 }), '12', 'collect_amount')).toBe('');
});
