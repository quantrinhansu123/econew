import { describe, expect, it } from 'vitest';
import type { WaybillDetail } from '../warehouse/orders/types';
import { buildWaybillPrintData, formatPhoneForPrint } from './waybillPrintUtils';

const waybill = (overrides: Partial<WaybillDetail> = {}): WaybillDetail => ({
  id: '108964',
  waybill_code: 'ECOHAN108964',
  sender_info: 'A Đào | 0901111222 | Hà Nội',
  sender_phone: '0901111222',
  receiver_info: 'Nguyễn Văn Nhận | 0938938112 | 129 Trần Đại Nghĩa',
  receiver_phone: '0938938112',
  receiver_address: '129 Trần Đại Nghĩa',
  receiver_company_name: 'CÔNG TY NHẬN HÀNG',
  dest_hub: { id: '2', code: 'HCM', name: 'Bưu cục Hồ Chí Minh', province: 'Hồ Chí Minh' },
  origin_hub: { id: '1', code: 'HAN', name: 'Hà Nội' },
  package_count: 1,
  weight: 10,
  ...overrides,
});

describe('buildWaybillPrintData receiver fields', () => {
  it('keeps company, contact name, phone and destination hub code separate', () => {
    const data = buildWaybillPrintData(waybill());

    expect(data.tenCongTyNhan).toBe('CÔNG TY NHẬN HÀNG');
    expect(data.tenLienHeNhan).toBe('Nguyễn Văn Nhận');
    expect(data.sdtNhan).toBe('0938 938 112');
    expect(data.maBcNhan).toBe('HCM');
  });

  it('prints the assigned last-mile employee code and falls back to the entered driver name', () => {
    expect(buildWaybillPrintData(waybill({
      last_mile_driver: { id: '7', username: 'NVPHAT01', name: 'Nguyễn Văn Phát' },
      last_mile_driver_name: 'Tên nhập tay',
    })).maNhanVienPhat).toBe('NVPHAT01');

    expect(buildWaybillPrintData(waybill({
      last_mile_driver: null,
      last_mile_driver_name: 'Tài xế đối tác',
    })).maNhanVienPhat).toBe('Tài xế đối tác');
  });

  it('prints the full name of the employee account that created the bill', () => {
    expect(buildWaybillPrintData(waybill({
      creator: { id: '12', username: 'lenamson', full_name: 'Lê Nam Sơn' },
    })).maNhanVienNhan).toBe('Lê Nam Sơn');

    expect(buildWaybillPrintData(waybill({
      creator: { id: '13', username: 'kho.hcm' },
    })).maNhanVienNhan).toBe('kho.hcm');
  });

  it('adds readable spacing to phone numbers on the printed bill', () => {
    expect(formatPhoneForPrint('0908809863')).toBe('0908 809 863');
    expect(formatPhoneForPrint('0908 809 863')).toBe('0908 809 863');
    expect(formatPhoneForPrint('+84908809863')).toBe('+84 908 809 863');
  });

  it('prints the destination HUB code separately from the final delivery address', () => {
    const data = buildWaybillPrintData(waybill({
      noi_den: 'Khánh Hòa',
      receiver_address: '12 Lê Hồng Phong, Nha Trang, Khánh Hòa',
      note: 'tinh_den=Khánh Hòa | quan_huyen=Nha Trang | phuong_xa=Phước Hải',
    }));

    expect(data.maBcNhan).toBe('HCM');
    expect(data.quanHuyenNhan).toBe('Nha Trang');
    expect(data.phuongXaNhan).toBe('Phước Hải');
    expect(data.tinhNhan).toBe('Khánh Hòa');
  });

  it('extracts the ward from an old address and formats a compact province code', () => {
    const data = buildWaybillPrintData(waybill({
      receiver_address: 'Thửa đất số 1537, Phường Tân Định, Thị Xã Bến Cát, Tỉnh Bình Dương',
      note: 'tinh_den=BINHDUONG',
    }));

    expect(data.phuongXaNhan).toBe('Phường Tân Định');
    expect(data.tinhNhan).toBe('Bình Dương');
  });

  it('does not put the receiver phone into the company-name field for legacy bills', () => {
    const data = buildWaybillPrintData(waybill({ receiver_company_name: null }));

    expect(data.tenCongTyNhan).toBe('');
    expect(data.tenLienHeNhan).toBe('Nguyễn Văn Nhận');
    expect(data.sdtNhan).toBe('0938 938 112');
  });

  it('does not mistake an unprefixed ward for the receiver province', () => {
    const data = buildWaybillPrintData(waybill({
      receiver_address: '165 Thạch Xuân, Thới An',
      noi_den: null,
      note: 'ma_kh=KHACHLE | content=PK008786',
    }));

    expect(data.quanHuyenNhan).toBe('');
    expect(data.tinhNhan).toBe('Hồ Chí Minh');
  });

  it('prints the exact user note and hides technical metadata', () => {
    const userNote = 'Gọi trước | mã=ABC\nGiao cửa sau';
    const data = buildWaybillPrintData(waybill({
      note: [
        'ma_kh=ABC',
        'receiver_company_name=Công ty cũ',
        `user_note=${encodeURIComponent(userNote)}`,
      ].join(' | '),
    }));

    expect(data.ghiChu).toBe(userNote);
    expect(data.ghiChu).not.toContain('receiver_company_name=');
  });

  it('keeps handwritten notes on legacy bills while stripping company metadata', () => {
    const data = buildWaybillPrintData(waybill({
      note: 'receiver_company_name=Công ty cũ | Giao giờ hành chính',
    }));

    expect(data.ghiChu).toBe('Giao giờ hành chính');
  });

  it('prints selected special goods inside the note area', () => {
    const data = buildWaybillPrintData(waybill({
      note: 'special_goods=RETURN_DOCUMENTS,OVERSIZED,LIQUID',
    }));

    expect(data.ghiChu).toBe(
      'Hoàn chứng từ gốc đi kèm, Quá khổ, Chất lỏng',
    );
  });

  it('prints normalized goods content even when legacy note metadata is absent', () => {
    const data = buildWaybillPrintData(waybill({
      noi_dung: 'TZ-10-2; TZ-15-2',
      note: '',
    }));

    expect(data.noiDungHang).toBe('TZ-10-2; TZ-15-2');
    expect(data.moTaHang).toBe('TZ-10-2; TZ-15-2');
  });

  it('prints the selected delivery method and normalizes the old warehouse option', () => {
    expect(buildWaybillPrintData(waybill({ note: 'giao_hang=Tận nơi' })).giaoHang).toBe('Tận nơi');
    expect(buildWaybillPrintData(waybill({ note: 'giao_hang=Lấy tại kho' })).giaoHang).toBe('Nhận tại kho ECO');
  });

  it('prints converted weight and CBM instead of actual loading weight', () => {
    const data = buildWaybillPrintData(waybill({
      weight: 800,
      volumetric_weight: 3.37,
      the_tich_m3: 0.1,
    }));

    expect(data.trongLuongQuyDoi).toBe('3.37');
    expect(data.cbm).toBe('0.10');
    expect(JSON.stringify(data)).not.toContain('800');
  });

  it('prints the selected send date instead of the record creation timestamp', () => {
    const data = buildWaybillPrintData(waybill({
      created_at: '2026-07-26T10:00:00+07:00',
      note: 'ngay_gui=2026-07-22',
    }));

    expect(data.ngayGuiDon).toBe('22/07/2026');
  });

  it('prefers the editable sent_date field on the bill', () => {
    const data = buildWaybillPrintData(waybill({
      created_at: '2026-08-08T10:00:00+07:00',
      sent_date: '2026-07-31',
      note: 'ngay_gui=2026-08-01',
    }));

    expect(data.ngayGuiDon).toBe('31/07/2026');
  });

  it('shows main freight, extra services and their sum when pricing is enabled', () => {
    const data = buildWaybillPrintData(waybill({
      payment_type: 'CC',
      freight_amount: 532_000,
      cod_amount: 500_000,
      note: 'phuong_thuc=Người nhận thanh toán | cuoc_chinh=532000 | phu_phi=25000 | tong_cuoc=532000',
    }), true);

    expect(data.showPricing).toBe(true);
    expect(data.cuocChinh).toBe('532.000 đ');
    expect(data.dichVuCongThem).toBe('25.000 đ');
    expect(data.tongCuoc).toBe('557.000 đ');
    expect(data.tongPhaiThuPhat).toBe('1,057,000');
  });

  it('includes saved VAT exactly once in printed freight and receiver collection', () => {
    const data = buildWaybillPrintData(waybill({
      payment_type: 'CC',
      freight_amount: 601_560,
      cod_amount: 500_000,
      note: 'phuong_thuc=Người nhận thanh toán | cuoc_chinh=532000 | phu_phi=25000 | vat_enabled=1 | vat=44560',
    }), true);

    expect(data.vat).toBe('44.560 đ');
    expect(data.tongCuoc).toBe('601.560 đ');
    expect(data.tongPhaiThuPhat).toBe('1,101,560');
  });

  it('keeps manual VAT when main freight is zero', () => {
    const data = buildWaybillPrintData(waybill({
      freight_amount: 15_000,
      note: 'cuoc_chinh=0 | phu_phi=10000 | vat_enabled=1 | vat_manual=1 | vat=5000',
    }), true);
    expect(data.cuocChinh).toBe('0 đ');
    expect(data.tongCuoc).toBe('15.000 đ');
  });

  it('does not apply VAT just because an invoice is requested', () => {
    const data = buildWaybillPrintData(waybill({
      freight_amount: 532_000,
      note: 'co_vat=1',
    }), true);
    expect(data.vat).toBeUndefined();
    expect(data.tongCuoc).toBe('532.000 đ');
  });

  it('automatically shows freight for receiver-paid bills', () => {
    const data = buildWaybillPrintData(waybill({
      payment_type: 'CC',
      freight_amount: 532_000,
      cod_amount: 500_000,
      note: 'phuong_thuc=Người nhận thanh toán | cuoc_chinh=532000 | phu_phi=25000',
    }));

    expect(data.showPricing).toBe(true);
    expect(data.cuocChinh).toBe('532.000 đ');
    expect(data.dichVuCongThem).toBe('25.000 đ');
    expect(data.tongCuoc).toBe('557.000 đ');
  });

  it('shows zero extra services on receiver-paid legacy bills', () => {
    const data = buildWaybillPrintData(waybill({
      payment_type: 'CC',
      freight_amount: 532_000,
      cod_amount: 500_000,
      note: 'phuong_thuc=Người nhận thanh toán',
    }));

    expect(data.dichVuCongThem).toBe('0 đ');
    expect(data.tongCuoc).toBe('532.000 đ');
  });

  it('does not require the pricing permission for a receiver-paid bill', () => {
    const data = buildWaybillPrintData(waybill({
      payment_type: 'CC',
      freight_amount: 532_000,
      cod_amount: 500_000,
      note: 'phuong_thuc=Người nhận thanh toán | thanh_toan=1032000',
    }));

    expect(data.showPricing).toBe(true);
    expect(data.cuocChinh).toBe('532.000 đ');
    expect(data.tongCuoc).toBe('532.000 đ');
  });

  it('uses note-backed pricing when protected amount columns are absent', () => {
    const data = buildWaybillPrintData(waybill({
      payment_type: 'CC',
      note: 'phuong_thuc=Người nhận thanh toán | cuoc_chinh=532000 | phu_phi=25000',
    }));

    expect(data.cuocChinh).toBe('532.000 đ');
    expect(data.dichVuCongThem).toBe('25.000 đ');
    expect(data.tongCuoc).toBe('557.000 đ');
  });

  it('does not treat a note-backed cash payment as receiver-paid', () => {
    const data = buildWaybillPrintData(waybill({
      payment_type: 'CC',
      freight_amount: 532_000,
      cod_amount: 500_000,
      note: 'phuong_thuc=Tiền mặt | thanh_toan=532000',
    }), false);

    expect(data.showPricing).toBe(false);
    expect(data.cuocChinh).toBe('');
    expect(data.dichVuCongThem).toBe('');
    expect(data.tongCuoc).toBe('');
    expect(data.tongPhaiThuPhat).toBe('500,000');
  });
});

it('uses the reconciled bill amount for collection when legacy note pricing is stale', () => {
  const data = buildWaybillPrintData(waybill({
    cod_amount: 63848000, collect_amount: 65848000, payment_type: 'CC', note: 'cuoc_chinh=4000000',
  }));
  expect(data.thuHo).toBe('63,848,000');
  expect(data.tongPhaiThuPhat).toBe('65,848,000');
});
