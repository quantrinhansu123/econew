export type OrderWorkbenchTab = 'khach-hang' | 'hang-hoa' | 'thanh-toan';

export interface CargoItem {
  code: string;
  package_count: number;
  weight?: number;
  volume_m3?: number;
}

export interface CargoItemForm {
  code: string;
  packageCount: string;
  weight: string;
  volumeM3: string;
}

export interface BillListItem {
  id: string;
  date: string;
  createdAt?: string | null;
  waybill_code: string;
  package_count: number;
  destination: string;
  destinationProvince: string;
  senderName: string;
  customerCode: string;
  collectOnDelivery: number;
}

export interface NewOrderFormState {
  maKh: string;
  dienThoaiKh: string;
  nguoiGui: string;
  diaChiGui: string;
  dienThoaiNhan: string;
  noiDen: string;
  originHubId: string;
  destHubId: string;
  huyen: string;
  quanHuyen: string;
  phuongXa: string;
  tenCongTyNhan: string;
  nguoiNhan: string;
  diaChiNhan: string;
  soBill: string;
  loaiBp: string;
  dichVu: string;
  gio: string;
  giaoHang: string;
  klKg: string;
  soKien: string;
  nvgn: string;
  chieuDai: string;
  chieuRong: string;
  chieuCao: string;
  klQuyDoi: string;
  dimensionFileUrl: string;
  dimensionFileName: string;
  m3: string;
  donGia: string;
  donGiaDonVi: string;
  dichVuGiaTang: string;
  soKhoang: string;
  noiDung: string;
  cargoItems?: CargoItemForm[];
  ghiChu: string;
  specialGoods: string[];
  billImages: string[];
  xeLay: string;
  buuTaLay: string;
  xePhat: string;
  buuTaPhat: string;
  dvdb: string;
  cuocChinh: string;
  ngayDi: string;
  phuongThuc: string;
  thueSuat: string;
  vat: string;
  vatEnabled: boolean;
  vatManual: boolean;
  cod: string;
  tongCuoc: string;
  giamGia: string;
  thanhToan: string;
  coVat: boolean;
  hideMeasurementsOnPrint: boolean;
  trangThai: string;
}
