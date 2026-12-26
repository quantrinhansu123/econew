import { describe, expect, it } from 'vitest';
import { utils, write } from 'xlsx';
import type { CustomerRecord } from '../customers/customerFormTypes';
import {
  annotateBulkRows,
  applyServerNextCodesToBulkRows,
  assignBulkWaybillCodes,
  buildBulkCreatePayload,
  buildOrderBulkTemplate,
  bulkRowToOrderForm,
  enrichOrderBulkRowsWithCustomers,
  parseOrderBulkWorkbook,
  validateOrderBulkRow,
} from './orderBulkExcelUtils';
import {
  ORDER_BULK_COLUMNS,
  ORDER_BULK_TEMPLATE_NOTES,
  orderBulkHeaderLabel,
} from './orderBulkImportSchema';

const workbookBuffer = (rows: unknown[][]) => {
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, utils.aoa_to_sheet(rows), 'Don_hang');
  return write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
};

const customer = {
  id: '1',
  code: 'ALPHATIC',
  name: 'Công ty ABC',
  short_name: 'ABC',
  mobile: '0901234567',
  phone_landline: null,
  address: 'Thanh Trì, Hà Nội',
  receiver_hcm: 'Nguyễn Văn A',
  phone_hcm: '0888727897',
  address_hcm: '215 Nguyễn Trãi, Quận 1, TP.HCM',
} as CustomerRecord;

describe('order bulk Excel template', () => {
  it('marks sent date as required and documents manual dd/mm/yyyy entry', () => {
    const sentDateColumn = ORDER_BULK_COLUMNS.find((column) => column.key === 'ngayDi');

    expect(sentDateColumn).toBeDefined();
    expect(orderBulkHeaderLabel(sentDateColumn!)).toBe('Ngày gửi*');
    expect(ORDER_BULK_TEMPLATE_NOTES.ngayDi).toContain('bắt buộc');
  });

  it('keeps the exact calendar date stored as an Excel serial number', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const data = ORDER_BULK_COLUMNS.map((column) => {
      if (column.key === 'ngayDi') return 46228;
      if (column.key === 'noiDung') return 'Kiểm tra ngày Excel';
      return column.sample ?? '';
    });

    const parsed = parseOrderBulkWorkbook(workbookBuffer([headers, data]));

    expect(parsed).toHaveLength(1);
    expect(parsed[0].values.ngayDi).toBe('2026-07-25');
  });

  it('normalizes a manually typed Vietnamese sent date without using UTC', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const data = ORDER_BULK_COLUMNS.map((column) => {
      if (column.key === 'ngayDi') return '25/07/2026';
      if (column.key === 'noiDung') return 'Kiểm tra ngày nhập tay';
      return column.sample ?? '';
    });

    const parsed = parseOrderBulkWorkbook(workbookBuffer([headers, data]));

    expect(parsed[0].values.ngayDi).toBe('2026-07-25');
  });

  it('marks receiver phone as optional in the Excel template', () => {
    const receiverPhoneColumn = ORDER_BULK_COLUMNS.find(
      (column) => column.key === 'dienThoaiNhan',
    );

    expect(receiverPhoneColumn).toBeDefined();
    expect(orderBulkHeaderLabel(receiverPhoneColumn!)).toBe('ĐT người nhận');
    expect(ORDER_BULK_TEMPLATE_NOTES.dienThoaiNhan).toContain('không bắt buộc');
  });

  it('includes converted weight and uses it for Kg pricing', () => {
    const convertedWeightColumn = ORDER_BULK_COLUMNS.find(
      (column) => column.key === 'klQuyDoi',
    );
    expect(convertedWeightColumn?.label).toBe('Trọng lượng quy đổi (kg)');

    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const valuesByKey: Partial<Record<(typeof ORDER_BULK_COLUMNS)[number]['key'], string>> = {
      bcGui: 'HAN',
      bcDen: 'HCM',
      maKh: 'ALPHATIC',
      nguoiGui: 'Công ty ABC',
      dichVu: 'Tiêu chuẩn 72h',
      giaoHang: 'Văn phòng',
      ngayDi: '31/07/2026',
      donGiaDonVi: 'Kg',
      klKg: '297',
      klQuyDoi: '312',
      phuongThuc: 'Công nợ tháng',
      donGia: '5000',
    };
    const parsed = parseOrderBulkWorkbook(workbookBuffer([
      headers,
      ORDER_BULK_COLUMNS.map((column) => valuesByKey[column.key] ?? ''),
    ]));
    const form = bulkRowToOrderForm(parsed[0].values, [
      { id: '1', code: 'HAN', name: 'Bưu cục Hà Nội' },
      { id: '2', code: 'HCM', name: 'Bưu cục Hồ Chí Minh' },
    ], {});
    const payload = buildBulkCreatePayload(form);

    expect(form.cuocChinh).toBe('1.560.000');
    expect(payload.weight).toBe(297);
    expect(payload.volumetric_weight).toBe(312);
    expect(payload.freight_amount).toBe(1_560_000);
  });

  it('skips only the unchanged built-in sample row', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const sample = ORDER_BULK_COLUMNS.map((column) => column.sample ?? '');
    const editedSample = ORDER_BULK_COLUMNS.map((column) => (
      column.key === 'noiDung' ? 'Đơn thật' : column.sample ?? ''
    ));

    const parsed = parseOrderBulkWorkbook(workbookBuffer([
      headers,
      sample,
      editedSample,
    ]));

    expect(parsed).toHaveLength(1);
    expect(parsed[0].rowNumber).toBe(3);
    expect(parsed[0].values.maKh).toBe('ALPHATIC');
    expect(parsed[0].values.noiDung).toBe('Đơn thật');
  });

  it('skips the sample after blank rows but keeps an identical later real row', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const sample = ORDER_BULK_COLUMNS.map((column) => column.sample ?? '');
    const parsedAfterBlank = parseOrderBulkWorkbook(workbookBuffer([
      headers,
      [],
      sample,
    ]));
    const parsedAfterRealRow = parseOrderBulkWorkbook(workbookBuffer([
      headers,
      sample.map((value, index) => index === 2 ? 'CUSTOMER2' : value),
      sample,
    ]));

    expect(parsedAfterBlank).toHaveLength(0);
    expect(parsedAfterRealRow).toHaveLength(2);
    expect(parsedAfterRealRow[1].values.maKh).toBe('ALPHATIC');
  });

  it('detects the header below the instruction row', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const notes = ORDER_BULK_COLUMNS.map((column) => column.key === 'bcGui' ? 'bắt buộc' : '');
    const valuesByKey: Partial<Record<(typeof ORDER_BULK_COLUMNS)[number]['key'], string>> = {
      bcGui: 'HAN',
      bcDen: 'HCM',
      maKh: 'ALPHATIC',
      huyen: 'HỒ CHÍ MINH',
      klKg: '50',
      dichVu: 'Tiêu chuẩn 72h',
      giaoHang: 'Văn phòng',
      ngayDi: '25/07/2026',
      phuongThuc: 'Công nợ tháng',
    };
    const data = ORDER_BULK_COLUMNS.map((column) => valuesByKey[column.key] ?? '');

    const parsed = parseOrderBulkWorkbook(workbookBuffer([notes, headers, data]));

    expect(parsed).toHaveLength(1);
    expect(parsed[0].rowNumber).toBe(3);
    expect(parsed[0].values).toMatchObject({
      bcGui: 'HAN',
      bcDen: 'HCM',
      maKh: 'ALPHATIC',
      huyen: 'HỒ CHÍ MINH',
      klKg: '50',
    });
  });

  it('fills customer and HCM receiver data before validating', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const valuesByKey: Partial<Record<(typeof ORDER_BULK_COLUMNS)[number]['key'], string>> = {
      bcGui: 'HAN',
      bcDen: 'HCM',
      maKh: 'ALPHATIC',
      huyen: 'HỒ CHÍ MINH',
      klKg: '50',
      dichVu: 'Tiêu chuẩn 72h',
      giaoHang: 'Văn phòng',
      ngayDi: '25/07/2026',
      phuongThuc: 'Công nợ tháng',
    };
    const data = ORDER_BULK_COLUMNS.map((column) => valuesByKey[column.key] ?? '');
    const parsed = parseOrderBulkWorkbook(workbookBuffer([headers, data]));
    const enriched = enrichOrderBulkRowsWithCustomers(parsed, [customer]);
    const annotated = annotateBulkRows(enriched, [
      { id: '1', code: 'HAN', name: 'Bưu cục Hà Nội' },
      { id: '2', code: 'HCM', name: 'Bưu cục Hồ Chí Minh' },
    ]);

    expect(annotated[0].values).toMatchObject({
      dienThoaiKh: '0901234567',
      nguoiGui: 'Công ty ABC',
      diaChiGui: 'Thanh Trì, Hà Nội',
      nguoiNhan: 'Nguyễn Văn A',
      dienThoaiNhan: '0888727897',
      diaChiNhan: '215 Nguyễn Trãi, Quận 1, TP.HCM',
    });
    expect(annotated[0].errors).toEqual([]);
  });

  it('allows all receiver information to be empty and validates a phone only when entered', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const valuesByKey: Partial<Record<(typeof ORDER_BULK_COLUMNS)[number]['key'], string>> = {
      bcGui: 'HAN',
      bcDen: 'DAN',
      maKh: 'CUSTOMER2',
      nguoiGui: 'Người gửi',
      klKg: '1',
      dichVu: 'Tiêu chuẩn 72h',
      giaoHang: 'Văn phòng',
      ngayDi: '25/07/2026',
      phuongThuc: 'Công nợ tháng',
    };
    const makeData = (phone: string) => ORDER_BULK_COLUMNS.map((column) => (
      column.key === 'dienThoaiNhan' ? phone : valuesByKey[column.key] ?? ''
    ));
    const hubs = [
      { id: '1', code: 'HAN', name: 'Bưu cục Hà Nội' },
      { id: '2', code: 'DAN', name: 'Bưu cục Đà Nẵng' },
    ];

    const missingPhone = annotateBulkRows(
      parseOrderBulkWorkbook(workbookBuffer([headers, makeData('')])),
      hubs,
    );
    const invalidPhone = annotateBulkRows(
      parseOrderBulkWorkbook(workbookBuffer([headers, makeData('123')])),
      hubs,
    );
    const validPhone = annotateBulkRows(
      parseOrderBulkWorkbook(workbookBuffer([headers, makeData('0912 345 678')])),
      hubs,
    );

    expect(missingPhone[0].errors).not.toContain('Thiếu SĐT người nhận.');
    expect(missingPhone[0].errors).not.toContain('Thiếu địa chỉ nhận.');
    expect(invalidPhone[0].errors).toContain('SĐT người nhận không hợp lệ.');
    expect(validPhone[0].errors).not.toContain('SĐT người nhận không hợp lệ.');
    expect(validPhone[0].errors).not.toContain('Thiếu người nhận.');
  });

  it('rejects an empty or invalid sent date', () => {
    const values = Object.fromEntries(
      ORDER_BULK_COLUMNS.map((column) => [column.key, column.sample ?? '']),
    ) as Record<(typeof ORDER_BULK_COLUMNS)[number]['key'], string>;
    const hubs = [
      { id: '1', code: 'HAN', name: 'Bưu cục Hà Nội' },
      { id: '2', code: 'HCM', name: 'Bưu cục Hồ Chí Minh' },
    ];

    expect(validateOrderBulkRow({ ...values, ngayDi: '' }, hubs)).toContain('Thiếu ngày gửi.');
    expect(validateOrderBulkRow({ ...values, ngayDi: '31/02/2026' }, hubs)).toContain(
      'Ngày gửi không hợp lệ; nhập theo dd/mm/yyyy.',
    );
  });

  it('replaces locally predicted bill codes with the latest server sequence', () => {
    const headers = ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel);
    const makeData = (receiver: string) => {
      const values: Partial<Record<(typeof ORDER_BULK_COLUMNS)[number]['key'], string>> = {
        bcGui: 'HAN',
        bcDen: 'HCM',
        maKh: 'ALPHATIC',
        nguoiGui: 'A Đào',
        nguoiNhan: receiver,
        dienThoaiNhan: '0888727897',
        diaChiNhan: 'TP.HCM',
        huyen: 'HỒ CHÍ MINH',
        klKg: '50',
        dichVu: 'Tiêu chuẩn 72h',
        giaoHang: 'Văn phòng',
        ngayDi: '25/07/2026',
        phuongThuc: 'Công nợ tháng',
      };
      return ORDER_BULK_COLUMNS.map((column) => values[column.key] ?? '');
    };
    const rows = parseOrderBulkWorkbook(workbookBuffer([
      headers,
      makeData('Hoa'),
      makeData('Thanh'),
    ]));
    const hubs = [
      { id: '1', code: 'HAN', name: 'Bưu cục Hà Nội' },
      { id: '2', code: 'HCM', name: 'Bưu cục Hồ Chí Minh' },
    ];

    assignBulkWaybillCodes(rows, hubs, ['ECOHAN10']);
    expect(rows.map((row) => row.values.soBill)).toEqual(['ECOHAN11', 'ECOHAN12']);
    expect(rows.every((row) => row.autoAssignedWaybillCode)).toBe(true);

    applyServerNextCodesToBulkRows(rows, hubs, new Map([['1', 'ECOHAN108971']]));
    expect(rows.map((row) => row.values.soBill)).toEqual(['ECOHAN108971', 'ECOHAN108972']);
  });
});

describe('bulk bill cargo', () => {
  const hubs = [{ id: '1', code: 'HAN', name: 'Hà Nội' }, { id: '2', code: 'HCM', name: 'TP.HCM' }];
  const parse = (noiDung: string) => {
    const fields: Record<string, string> = {
      bcGui: 'HAN', bcDen: 'HCM', maKh: 'A', nguoiGui: 'A', dichVu: '72h', giaoHang: 'Tận nơi',
      ngayDi: '26/12/2026', donGiaDonVi: 'Kg', donGia: '5000', phuongThuc: 'Công nợ tháng', noiDung,
    };
    const parsed = parseOrderBulkWorkbook(workbookBuffer([
      ORDER_BULK_COLUMNS.map(orderBulkHeaderLabel), ORDER_BULK_COLUMNS.map(c => fields[c.key] ?? ''),
    ]));
    expect(parsed).toHaveLength(1);
    return parsed[0].values;
  };
  it('imports the example as one priced bill with three separate items', () => {
    const workbook = buildOrderBulkTemplate();
    expect(workbook.Sheets.Don_hang.Z2.v).toBe('Nội dung');
    expect(parseOrderBulkWorkbook(write(workbook, { type: 'array', bookType: 'xlsx' }))).toHaveLength(0);
    const values = parse(workbook.Sheets.Vi_du_noi_dung.A2.v);
    expect(validateOrderBulkRow(values, hubs)).toEqual([]);
    const form = bulkRowToOrderForm(values, hubs, {});
    const payload = buildBulkCreatePayload(form);
    expect(payload).toMatchObject({
      package_count: 6, weight: 300, the_tich_m3: 1.5, freight_amount: 1_500_000,
      cargo_items: [
        { code: 'Áo', package_count: 2, weight: 100, volume_m3: 0.5 },
        { code: 'Quần', package_count: 3, weight: 150, volume_m3: 0.8 },
        { code: 'Túi', package_count: 1, weight: 50, volume_m3: 0.2 },
      ],
    });
    expect(payload.noi_dung).toContain('Quần · 3 kiện');
  });
  it('supports omitted measures, decimal commas and legacy text', () => {
    const v = parse('Đồ mẫu cũ');
    v.klKg = '25';
    v.soKien = '2';
    const payload = buildBulkCreatePayload(bulkRowToOrderForm(v, hubs, {}));
    expect(payload.cargo_items).toBeUndefined();
    expect(payload.noi_dung).toBe('Đồ mẫu cũ');
    expect(payload.package_count).toBe(2);
    v.noiDung = 'A\r\nB';
    expect(validateOrderBulkRow(v, hubs)).toEqual([]);
    expect(bulkRowToOrderForm(v, hubs, {}).cargoItems).toHaveLength(2);
    const v2 = parse('X | 1 | | 0,4\nY | 2 | | 1.01');
    expect(validateOrderBulkRow(v2, hubs)).toEqual([]);
    expect(bulkRowToOrderForm(v2, hubs, {}).m3).toBe('1.41');
  });
  it.each([
    ['A | 1 | 2\na | 2 | 3', 'trùng mã'],
    ['A | 0 | 1', 'nguyên dương'],
    ['A | 2.5 | 1', 'nguyên dương'],
    ['A | 1 | -2', 'không hợp lệ'],
    ['A | 1 | 2 | 3 | 4', 'thừa cột'],
    ['A | 1 | 10\nB | 2', 'tất cả mặt hàng'],
    ['|1|1', 'cần mã'],
  ])('rejects invalid input %s before creating a bill', (content, problem) => {
    const v = parse(content);
    expect(validateOrderBulkRow(v, hubs).join(' ')).toContain(problem);
    expect(() => bulkRowToOrderForm(v, hubs, {})).toThrow(problem);
  });
  it('flags conflicting manual totals and bounds item count', () => {
    const v = parse('H1 | 3 | 5 | 0,5');
    expect(validateOrderBulkRow({ ...v, soKien: '1', klKg: '4', m3: '2' }, hubs)).toHaveLength(3);
    v.noiDung = Array.from({length:301}, (_, i) => 'H' + i + '|1|1').join('\n');
    expect(validateOrderBulkRow(v, hubs).join(' ')).toContain('300');
  });
});
