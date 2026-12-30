import { describe, expect, it } from 'vitest';
import { read, write, type CellObject } from 'xlsx';
import {
  buildManifestPrintRows,
  groupManifestPrintLinksByDestination,
  normalizeManifestPrintLinks,
} from './manifestDispatchPrintUtils';
import { buildManifestPrintExcelWorkbook } from './manifestPrintExcelUtils';
import type { LoadPlanningManifest } from './types';

describe('manifest print Excel workbook', () => {
  it('exports separate original bill and loaded cargo columns when selected', () => {
    const manifest: LoadPlanningManifest = {
      id: 69,
      manifest_waybills: [{
        waybill_id: 10,
        dispatch_fields: { so_luong: '2', loaded_cargo_description: 'A · 2 kiện' },
        waybill: { id: 10, package_count: 8, noi_dung: 'A · 5 kiện\nB · 3 kiện' },
      }],
    };
    const links = normalizeManifestPrintLinks(manifest);
    const workbook = buildManifestPrintExcelWorkbook(
      manifest,
      groupManifestPrintLinksByDestination(manifest, links),
      buildManifestPrintRows(links),
      ['viTriHang', 'billGoods', 'matHang'],
    );

    const sheet = workbook?.Sheets['Bang ke phat hang'];
    expect(sheet?.B4.v).toBe('ND hàng trên bill');
    expect(sheet?.C4.v).toBe('ND hàng thực đi');
    expect(sheet?.B5.v).toBe('A · 5 kiện\nB · 3 kiện');
    expect(sheet?.C5.v).toBe('A · 2 kiện');
  });

  it('matches the printable section layout and keeps COD as a formatted number', () => {
    const manifest: LoadPlanningManifest = {
      id: 69,
      manifest_code: 'BK-260817-3709',
      origin_hub_id: 1,
      origin_hub: { id: 1, code: 'HAN', name: 'Bưu cục Hà Nội', phone: '0966 692 422' },
      dest_hub_id: 2,
      dest_hub: { id: 2, code: 'HCM', name: 'Bưu cục Hồ Chí Minh', phone: '0964 462 922' },
      trip: {
        id: 79,
        status: 'IN_TRANSIT',
        manual_license_plate: '29E-093.07',
        driver_name: 'Nguyễn Văn A',
        driver_phone: '0909000000',
      },
      manifest_waybills: [{
        waybill_id: 10,
        loading_position: 1,
        dispatch_fields: { ten_cty: 'A Nam bài tập', cod: '10072500', ma_bill: 'ECOHAN109279' },
        waybill: {
          id: 10,
          waybill_code: 'ECOHAN109279',
          package_count: 36,
          cod_amount: 10072500,
          dest_hub_id: 2,
          dest_hub: { id: 2, code: 'HCM', name: 'Bưu cục Hồ Chí Minh' },
        },
      }],
    };
    const links = normalizeManifestPrintLinks(manifest);
    const groups = groupManifestPrintLinksByDestination(manifest, links);
    const rows = buildManifestPrintRows(links);

    const workbook = buildManifestPrintExcelWorkbook(
      manifest,
      groups,
      rows,
      ['viTriHang', 'tenCtv', 'tangHaThuKhach', 'maBill'],
    );

    expect(workbook).not.toBeNull();
    const worksheet = workbook!.Sheets['Bang ke phat hang'];
    expect(worksheet.A1.v).toBe('BẢNG KÊ PHÁT HÀNG ECO');
    expect(worksheet.C4.v).toBe('COD');
    expect(worksheet.C5.v).toBe(10072500);
    expect((worksheet.C5 as CellObject).s?.numFmt).toBe('#,##0');
    expect(worksheet.C6.v).toBe(10072500);
    expect(worksheet['!merges']).toContainEqual({ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } });
    expect(worksheet['!merges']).toContainEqual({ s: { r: 6, c: 0 }, e: { r: 6, c: 3 } });
    expect(worksheet['!rows']?.map((row) => row.hpt)).toEqual([28, 60, 60, 34, 38, 24, 26]);
    expect((worksheet.A1 as CellObject).s?.font).toMatchObject({ name: 'Times New Roman', sz: 16, bold: true });
    expect((worksheet.A2 as CellObject).s?.font).toMatchObject({ name: 'Times New Roman', sz: 10 });
    expect((worksheet.A4 as CellObject).s?.font).toMatchObject({ name: 'Arial', sz: 9, bold: true });
    expect(worksheet['!margins']).toEqual({ left: 0.2, right: 0.2, top: 0.3, bottom: 0.3, header: 0.1, footer: 0.1 });
    expect(worksheet['!pageSetup']).toMatchObject({ orientation: 'landscape', fitToWidth: 1, fitToHeight: 0, paperSize: 9 });

    const exported = write(workbook!, { type: 'buffer', bookType: 'xlsx' });
    expect(exported.byteLength).toBeGreaterThan(1_000);
    const reopened = read(exported, { type: 'buffer' });
    expect(reopened.Sheets['Bang ke phat hang'].A1.v).toBe('BẢNG KÊ PHÁT HÀNG ECO');
    expect(reopened.Sheets['Bang ke phat hang'].A2.v).toContain('Bưu cục Hà Nội');
  });
});

it.each([{ manifest_note: 'Liên hệ trước khi phát' }, { note: 'Liên hệ trước khi phát' }])(
  'prints dispatch instructions, actual COD and collection amounts for %o', (notes) => {
  const manifest: LoadPlanningManifest = {
    id: '333', ...notes, manifest_waybills: [{
      waybill_id: 12, dispatch_fields: { cod: '999', collect_amount: 42 },
      waybill: { id: 12, waybill_code: 'ECOHAN112467', allocated_cod: 63848000, allocated_collect: 65848000 },
    }],
  };
  const links = normalizeManifestPrintLinks(manifest);
  const workbook = buildManifestPrintExcelWorkbook(manifest, groupManifestPrintLinksByDestination(manifest, links),
    buildManifestPrintRows(links), ['viTriHang', 'maBill', 'tangHaThuKhach', 'phaiThuKhiPhat']);
  const sheet = read(write(workbook!, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' }).Sheets['Bang ke phat hang'];
  expect(sheet.A2.v).toContain('Liên hệ trước khi phát');
  expect(sheet.D5.v).toBe('Phải thu khi phát');
  expect(sheet.C6.v).toBe(63848000);
  expect(sheet.D6.v).toBe(65848000);
  expect(sheet.C7.v).toBe(63848000);
  expect(sheet.D7.v).toBe(65848000);
});
