import type { HubSummary, PaymentType, WaybillDetail } from './types';
import { emptyOrderForm, normalizeDeliveryMethod } from './orderFormData';
import type { BillListItem, CargoItem, CargoItemForm, NewOrderFormState } from './orderFormTypes';
import { formatAmountInputFromNumber, parseAmountInput } from '../../../lib/formatMoney';
import { canonicalProvinceLabel, extractProvinceFromAddress } from '../../../lib/vietnamProvince';
import { extractVietnamAddressParts } from '../../../lib/vietnamAddressParts';
import { joinWaybillImages, parseWaybillImages } from '../../../lib/waybillImages';
import {
  serializeWaybillSpecialGoods,
  specialGoodsFromWaybillNote,
} from '../../../lib/waybillSpecialGoods';

/** Đọc số thập phân nhập tay với cả dấu chấm hoặc dấu phẩy. */
export function parseDecimalNumber(value: unknown): number {
  const compact = String(value ?? '').trim().replace(/\s/g, '').replace(/[^\d,.\-+]/g, '');
  if (!compact) return 0;

  const negative = compact.startsWith('-');
  const unsigned = compact.replace(/[+-]/g, '');
  const decimalIndex = Math.max(unsigned.lastIndexOf('.'), unsigned.lastIndexOf(','));
  const integerPart = (decimalIndex >= 0 ? unsigned.slice(0, decimalIndex) : unsigned).replace(/[.,]/g, '') || '0';
  const fractionPart = decimalIndex >= 0 ? unsigned.slice(decimalIndex + 1).replace(/[.,]/g, '') : '';
  const parsed = Number(`${negative ? '-' : ''}${integerPart}${fractionPart ? `.${fractionPart}` : ''}`);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cargoFromForm(items: CargoItemForm[]): CargoItem[] {
  return items.map((item) => ({ code: item.code.trim(), package_count: Number(item.packageCount),
    ...(item.weight.trim() ? { weight: parseDecimalNumber(item.weight) } : {}),
    ...(item.volumeM3.trim() ? { volume_m3: parseDecimalNumber(item.volumeM3) } : {}),
  }));
}

export function applyCargoFormTotals(form: NewOrderFormState): NewOrderFormState {
  if (!form.cargoItems?.length) return form;
  const items = cargoFromForm(form.cargoItems);
  return {
    ...form,
    soKien: String(items.reduce((sum, item) => sum + (Number.isInteger(item.package_count) && item.package_count > 0 ? item.package_count : 0), 0)),
    ...(items.every((item) => item.weight != null) ? { klKg: String(Number(items.reduce((sum, item) => sum + item.weight!, 0).toFixed(3))) } : {}),
    ...(items.every((item) => item.volume_m3 != null) ? { m3: String(Number(items.reduce((sum, item) => sum + item.volume_m3!, 0).toFixed(2))) } : {}),
    noiDung: items.filter((item) => item.code).map((item) => `${item.code} · ${item.package_count} kiện`).join('\n'),
  };
}

/** Tiền VN: chỉ lấy chữ số, bỏ dấu chấm ngàn */
export function parseMoneyAmount(value: string): number {
  const digits = String(value).replace(/\D/g, '');
  if (!digits) return 0;
  const num = Number(digits);
  return Number.isFinite(num) ? num : 0;
}

export function formatDisplayNumber(value: unknown, digits = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return num.toLocaleString('vi-VN', { maximumFractionDigits: digits });
}

export function formatDonGia(value: string): string {
  const digits = String(value).replace(/\D/g, '');
  if (!digits) return '';
  const num = Number(digits);
  if (!Number.isFinite(num)) return '';
  return formatDisplayNumber(num, 0);
}

export function calcVolumetricWeight(length: string, width: string, height: string): string {
  const l = parseDecimalNumber(length);
  const w = parseDecimalNumber(width);
  const h = parseDecimalNumber(height);
  if (!l || !w || !h) return '';
  return formatDisplayNumber((l * w * h) / 5000, 3);
}

export function calcM3(length: string, width: string, height: string): string {
  const l = parseDecimalNumber(length);
  const w = parseDecimalNumber(width);
  const h = parseDecimalNumber(height);
  if (!l || !w || !h) return '';
  return formatDisplayNumber((l * w * h) / 1_000_000, 2);
}

export function isWeightBillingUnit(unit: string) {
  const normalized = unit.trim().toLowerCase();
  return normalized === 'cân' || normalized === 'can' || normalized === 'kg';
}

export function isVolumeBillingUnit(unit: string) {
  const normalized = unit.trim().toLowerCase();
  return normalized === 'khối' || normalized === 'khoi' || normalized === 'm3' || normalized === 'm³';
}

export function normalizeBillingUnit(unit?: string | null): string {
  const value = String(unit || '').trim();
  return isWeightBillingUnit(value) ? 'Kg' : value || 'Kg';
}

/** Số lượng tính cước theo ĐVT: Kg | Khối/m3 | Trọn gói | Chuyến | Lô */
export function getBillingQuantity(form: NewOrderFormState): number {
  const unit = normalizeBillingUnit(form.donGiaDonVi).toLowerCase();
  if (isVolumeBillingUnit(unit)) return parseDecimalNumber(form.m3);
  if (unit === 'trọn gói' || unit === 'tron goi' || unit === 'chuyến' || unit === 'chuyen' || unit === 'lô' || unit === 'lo') return 1;
  // Cước theo Kg ưu tiên trọng lượng quy đổi. File Excel cũ chưa có cột này
  // vẫn phải tính được cước từ trọng lượng thực.
  return parseDecimalNumber(form.klQuyDoi) || parseDecimalNumber(form.klKg);
}

/** Cước chính = đơn giá × số lượng (theo ĐVT) */
export function calcCuocChinhAmount(form: NewOrderFormState): number {
  const qty = getBillingQuantity(form);
  const unitPrice = parseMoneyAmount(form.donGia);
  if (!qty || !unitPrice) return 0;
  return Math.round(qty * unitPrice);
}

export function calcOrderPricing(form: NewOrderFormState) {
  const cuocChinhAmount = calcCuocChinhAmount(form);
  const cod = parseMoneyAmount(form.cod);
  const dichVuCongThem = parseMoneyAmount(form.giamGia);
  const subtotal = cuocChinhAmount + dichVuCongThem;
  const vat = form.vatEnabled
    ? form.vatManual ? parseAmountInput(form.vat) : Math.round(subtotal * 0.08)
    : 0;
  const tongCuoc = subtotal + vat;
  const receiverPays = form.phuongThuc.trim() === 'Người nhận thanh toán';
  const thanhToan = tongCuoc + (receiverPays ? cod : 0);

  return {
    cuocChinh: formatDisplayNumber(cuocChinhAmount, 0),
    tongCuoc: formatDisplayNumber(tongCuoc, 0),
    vat: formatAmountInputFromNumber(vat) || '0',
    thanhToan: formatDisplayNumber(thanhToan, 0),
  };
}

const PRICING_TRIGGER_FIELDS: (keyof NewOrderFormState)[] = [
  'donGia',
  'cod',
  'giamGia',
  'klKg',
  'klQuyDoi',
  'm3',
  'donGiaDonVi',
  'phuongThuc',
  'vatEnabled',
  'vat',
];

export function isPricingField(key: keyof NewOrderFormState) {
  return PRICING_TRIGGER_FIELDS.includes(key);
}

export function applyPricingToForm(form: NewOrderFormState): NewOrderFormState {
  const pricing = calcOrderPricing(form);
  return {
    ...form,
    ...pricing,
    thueSuat: form.vatEnabled ? '8%' : '0%',
    donGia: formatDonGia(form.donGia),
    cod: formatDonGia(form.cod),
    giamGia: formatDonGia(form.giamGia),
  };
}

export function hubCodeFromId(hubs: HubSummary[], hubId: string) {
  return hubs.find((h) => String(h.id) === hubId)?.code?.toUpperCase() || '';
}

export function hubIdFromCode(hubs: HubSummary[], code: string) {
  const normalized = code.trim().toUpperCase();
  return String(hubs.find((h) => h.code?.toUpperCase() === normalized)?.id || '');
}

/** Chuẩn hóa SĐT VN: bỏ khoảng trắng, +84 → 0, thiếu số 0 đầu thì bổ sung */
export function normalizeVnPhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 11) digits = `0${digits.slice(2)}`;
  if (digits.length === 9 && /^[35789]/.test(digits)) digits = `0${digits}`;
  return digits;
}

export function isValidVnPhone(raw: string): boolean {
  const phone = normalizeVnPhone(raw);
  if (!phone) return false;
  if (/^0(3|5|7|8|9)\d{8}$/.test(phone)) return true;
  if (/^0(2[0-9]|24|28)\d{7,8}$/.test(phone)) return true;
  return /^0\d{9,10}$/.test(phone);
}

export function validateNewOrderForm(form: NewOrderFormState, _volumetricWeight: number): string {
  void _volumetricWeight;
  if (!form.soBill.trim()) return 'Số bill là bắt buộc.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.ngayDi)) return 'Ngày gửi trên bill là bắt buộc.';
  if (form.dienThoaiKh.trim() && !isValidVnPhone(form.dienThoaiKh)) {
    return 'Điện thoại khách hàng không hợp lệ.';
  }
  if (form.dienThoaiNhan.trim() && !isValidVnPhone(form.dienThoaiNhan)) {
    return 'Số điện thoại người nhận không hợp lệ.';
  }
  if (!form.originHubId) return 'Chọn HUB gửi.';
  if (!form.destHubId) return 'Chọn HUB đến.';
  if (form.originHubId === form.destHubId) return 'HUB gửi và HUB đến không được trùng.';
  const items = form.cargoItems ?? [];
  if (items.some((item) => !item.code.trim() || /[|\r\n]/.test(item.code) || !/^\d+$/.test(item.packageCount) || Number(item.packageCount) < 1)) return 'Mỗi dòng hàng cần có mã / tên và số kiện là số nguyên dương.';
  if (new Set(items.map((item) => item.code.trim().toUpperCase())).size !== items.length) return 'Mỗi mã hàng chỉ xuất hiện một lần trên bill.';
  if (items.some((item) => [item.weight, item.volumeM3].some((value) => value.trim() && !/^\d+(?:[.,]\d+)?$/.test(value.trim())))) return 'Kg và m³ phải là số từ 0 trở lên hoặc để trống.';
  return '';
}

function parseContactInfo(info?: string | null) {
  const parts = (info || '').split('|').map((part) => part.trim());
  return {
    name: parts[0] || '',
    phone: parts[1] || '',
    address: parts[2] || '',
  };
}

const NOTE_METADATA_KEYS = new Set([
  'ma_kh',
  'receiver_company_name',
  'user_note',
  'special_goods',
  'content',
  'loai_bp',
  'dich_vu',
  'phuong_thuc',
  'billing_unit',
  'unit_price',
  'gio',
  'giao_hang',
  'ngay_gui',
  'nvgn',
  'dich_vu_gia_tang',
  'so_khoang',
  'buu_ta_lay',
  'buu_ta_phat',
  'dvdb',
  'cuoc_chinh',
  'tong_cuoc',
  'thue_suat',
  'vat',
  'vat_enabled',
  'vat_manual',
  'co_vat',
  'trang_thai',
  'dimensions_cm',
  'volumetric_weight',
  'the_tich_m3',
  'phu_phi',
  'thanh_toan',
  'tinh_den',
  'huyen',
  'quan_huyen',
  'phuong_xa',
]);

function stripNoteMetadata(note: string) {
  return note
    .split('|')
    .map((part) => part.trim())
    .filter((part) => {
      const key = part.split('=')[0]?.trim();
      return !NOTE_METADATA_KEYS.has(key);
    })
    .join(' | ');
}

function userNoteFromStoredNote(note: string) {
  const encodedUserNote = parseNoteField(note, 'user_note');
  if (!encodedUserNote) return stripNoteMetadata(note);
  try {
    return decodeURIComponent(encodedUserNote);
  } catch {
    return encodedUserNote;
  }
}

const hubCodeLabel = (hub?: HubSummary | null, fallbackId?: string | number | null) =>
  hub?.code?.trim().toUpperCase() || (fallbackId ? `#${fallbackId}` : '');

const collectOnDeliveryAmount = (waybill: WaybillDetail) => {
  const cod = Number(waybill.cod_amount ?? 0) || 0;
  const cc = Number(waybill.cc_amount ?? 0) || 0;
  if (cc || cod) return cc + cod;
  return waybill.payment_type === 'CC' ? Number(waybill.freight_amount ?? waybill.cost_amount ?? 0) || 0 : cod;
};

const formatBillDate = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
};

const formatDateInput = (value?: string | null) => {
  if (!value) return '';
  const raw = String(value).trim();
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const parseDimensions = (waybill: WaybillDetail, note: string) => {
  const stored = [waybill.length, waybill.width, waybill.height].map((value) => Number(value ?? 0));
  if (stored.some((value) => value > 0)) return stored;
  const fromNote = parseNoteField(note, 'dimensions_cm')
    .split('x')
    .map((value) => Number(value.trim()));
  return fromNote.length === 3 && fromNote.every(Number.isFinite) ? fromNote : [0, 0, 0];
};

function waybillToOrderFormBase(waybill: WaybillDetail, hubs: HubSummary[]): NewOrderFormState {
  const destId = waybill.dest_hub_id ? String(waybill.dest_hub_id) : '';
  const originId = waybill.origin_hub_id ? String(waybill.origin_hub_id) : '';
  const destCode = waybill.dest_hub?.code?.toUpperCase() || hubCodeFromId(hubs, destId);
  const sender = parseContactInfo(waybill.sender_info);
  const receiver = parseContactInfo(waybill.receiver_info);
  const billingUnit = resolveBillingUnit(waybill);
  const unitPrice = resolveUnitPrice(waybill, billingUnit);
  const note = waybill.note || waybill.notes || '';
  const [length, width, height] = parseDimensions(waybill, note);
  const receiverAddress = waybill.receiver_address?.trim() || receiver.address || '';
  const addressParts = extractVietnamAddressParts(receiverAddress);
  const rawVolumeM3 = Number(
    (waybill as { the_tich_m3?: number }).the_tich_m3
    ?? parseNoteField(note, 'the_tich_m3')
    ?? 0,
  );
  const volumeM3 = Number.isFinite(rawVolumeM3) && rawVolumeM3 > 0
    ? Number(rawVolumeM3.toFixed(2))
    : 0;

  return {
    ...emptyOrderForm(),
    maKh: waybill.ma_kh?.trim() || parseNoteField(note, 'ma_kh'),
    nguoiGui: waybill.sender_name?.trim() || sender.name || waybill.sender_info || '',
    diaChiGui: waybill.sender_address?.trim() || sender.address || '',
    dienThoaiKh: waybill.sender_phone?.trim() || sender.phone || '',
    dienThoaiNhan: waybill.receiver_phone?.trim() || receiver.phone || '',
    tenCongTyNhan:
      waybill.receiver_company_name?.trim()
      || parseNoteField(note, 'receiver_company_name'),
    nguoiNhan: waybill.receiver_name?.trim() || receiver.name || '',
    diaChiNhan: receiverAddress,
    noiDen: destCode || 'HCM',
    originHubId: originId,
    destHubId: destId,
    huyen: canonicalProvinceLabel(
      (waybill as { noi_den?: string }).noi_den?.trim()
      || parseNoteField(note, 'tinh_den')
      || parseNoteField(note, 'huyen')
      || waybill.dest_hub?.province?.trim()
      || waybill.dest_hub?.name
      || '',
    ),
    quanHuyen:
      (waybill as { receiver_district?: string }).receiver_district?.trim()
      || parseNoteField(note, 'quan_huyen')
      || addressParts.district,
    phuongXa:
      (waybill as { receiver_ward?: string }).receiver_ward?.trim()
      || parseNoteField(note, 'phuong_xa')
      || addressParts.ward,
    soBill: waybill.waybill_code || waybill.code || '',
    loaiBp: parseNoteField(note, 'loai_bp') || 'CPN',
    dichVu: parseNoteField(note, 'dich_vu') || 'Tiêu chuẩn 72h',
    gio: parseNoteField(note, 'gio') || '16h',
    giaoHang: normalizeDeliveryMethod(parseNoteField(note, 'giao_hang')),
    klKg: String(waybill.weight ?? ''),
    soKien: String(waybill.package_count ?? 1),
    klQuyDoi: String(waybill.volumetric_weight ?? waybill.weight ?? ''),
    dimensionFileUrl: waybill.dimension_file_url?.trim() || '',
    dimensionFileName: waybill.dimension_file_name?.trim() || '',
    m3: volumeM3 > 0 ? String(volumeM3) : '',
    chieuDai: String(length || 0),
    chieuRong: String(width || 0),
    chieuCao: String(height || 0),
    donGia: unitPrice ? formatDonGia(String(unitPrice)) : '',
    donGiaDonVi: billingUnit,
    dichVuGiaTang: parseNoteField(note, 'dich_vu_gia_tang') || 'Tiêu chuẩn',
    soKhoang: parseNoteField(note, 'so_khoang'),
    nvgn: parseNoteField(note, 'nvgn') || 'ADMIN',
    dvdb: formatDisplayNumber((waybill as { dvdb?: number }).dvdb, 0) || '0',
    cod: formatDonGia(String(waybill.cod_amount ?? '0')),
    giamGia: formatDonGia(String(parseNoteField(note, 'phu_phi') || parseNoteField(note, 'giamGia') || '0')),
    phuongThuc: phuongThucFromWaybill(waybill),
    noiDung: waybill.noi_dung || parseNoteField(note, 'content'),
    cargoItems: waybill.cargo_items?.length ? waybill.cargo_items.map((item) => ({
      code: item.code, packageCount: String(item.package_count), weight: String(item.weight ?? ''), volumeM3: String(item.volume_m3 ?? ''),
    })) : undefined,
    ghiChu: userNoteFromStoredNote(note),
    specialGoods: specialGoodsFromWaybillNote(note),
    billImages: parseWaybillImages(waybill.delivery_photo_url),
    xeLay: String((waybill as { xe_lay?: string }).xe_lay ?? ''),
    buuTaLay: parseNoteField(note, 'buu_ta_lay'),
    xePhat: String((waybill as { xe_phat?: string }).xe_phat ?? ''),
    buuTaPhat: parseNoteField(note, 'buu_ta_phat'),
    ngayDi:
      formatDateInput(waybill.sent_date)
      ||
      formatDateInput(parseNoteField(note, 'ngay_gui'))
      || formatDateInput(waybill.created_at || waybill.received_at),
    thueSuat: parseNoteField(note, 'thue_suat') || '0%',
    vat: formatDonGia(parseNoteField(note, 'vat')) || '0',
    vatEnabled: parseNoteField(note, 'vat_enabled') === '1'
      || (!parseNoteField(note, 'vat_enabled') && parseAmountInput(parseNoteField(note, 'vat')) > 0),
    vatManual: parseNoteField(note, 'vat_manual') === '1'
      || (!parseNoteField(note, 'vat_enabled') && parseAmountInput(parseNoteField(note, 'vat')) > 0),
    coVat: parseNoteField(note, 'co_vat') === '1',
    hideMeasurementsOnPrint: parseNoteField(note, 'hide_kg_cbm') === '1',
    trangThai: String(waybill.current_state || waybill.status || 'RECEIVED'),
  };
}

export function waybillToOrderForm(waybill: WaybillDetail, hubs: HubSummary[]): NewOrderFormState {
  const base = waybillToOrderFormBase(waybill, hubs);
  return applyPricingToForm(base);
}

export function waybillToBillItem(waybill: WaybillDetail): BillListItem {
  const note = waybill.note || waybill.notes || '';
  const sender = parseContactInfo(waybill.sender_info);
  return {
    id: String(waybill.id),
    date: formatBillDate(waybill.sent_date || parseNoteField(note, 'ngay_gui') || waybill.created_at || waybill.received_at),
    createdAt: waybill.created_at || waybill.received_at || null,
    waybill_code: waybill.waybill_code || waybill.code || `#${waybill.id}`,
    package_count: Number(waybill.package_count) || 1,
    destination: hubCodeLabel(waybill.dest_hub, waybill.dest_hub_id),
    destinationProvince: canonicalProvinceLabel(
      waybill.noi_den?.trim()
      || parseNoteField(note, 'tinh_den')
      || parseNoteField(note, 'huyen')
      || '',
    ),
    senderName: waybill.sender_name?.trim() || sender.name || waybill.sender_info || '',
    customerCode: waybill.ma_kh?.trim() || parseNoteField(note, 'ma_kh'),
    collectOnDelivery: collectOnDeliveryAmount(waybill),
  };
}

export function paymentTypeFromForm(form: NewOrderFormState): PaymentType {
  if (form.phuongThuc === 'Người nhận thanh toán') return 'CC';
  if (form.phuongThuc === 'COD') return 'COD';
  if (form.phuongThuc === 'Tiền mặt') return 'CC';
  return 'PP';
}

/** Nhãn in phiếu — Hình thức thanh toán */
export function phuongThucToPrintLabel(phuongThuc?: string, paymentType?: string | null): string {
  const method = (phuongThuc || '').trim();
  if (method === 'Tiền mặt') return 'TIỀN MẶT';
  if (method === 'COD') return 'COD';
  if (method === 'Chuyển khoản') return 'CHUYỂN KHOẢN';
  if (method) return method.toUpperCase();

  const t = String(paymentType || '').toUpperCase();
  if (t === 'COD') return 'COD';
  if (t === 'CC') return 'NGƯỜI NHẬN THANH TOÁN';
  if (t === 'PP') return 'CÔNG NỢ';
  return '';
}

function parseNoteField(note: string, key: string) {
  const match = note.match(new RegExp(`(?:^|\\|)\\s*${key}=([^|]*)`));
  return match?.[1]?.trim() || '';
}

function phuongThucFromWaybill(waybill: WaybillDetail): string {
  const note = waybill.note || waybill.notes || '';
  const fromNote = parseNoteField(note, 'phuong_thuc');
  if (fromNote) return fromNote;
  if (waybill.payment_type === 'COD') return 'COD';
  if (waybill.payment_type === 'CC') return 'Tiền mặt';
  return 'Công nợ tháng';
}

function resolveBillingUnit(waybill: WaybillDetail): string {
  const note = waybill.note || waybill.notes || '';
  return normalizeBillingUnit(
    (waybill as { don_gia_don_vi?: string }).don_gia_don_vi || parseNoteField(note, 'billing_unit'),
  );
}

function resolveUnitPrice(waybill: WaybillDetail, billingUnit: string): number {
  const note = waybill.note || waybill.notes || '';
  const notedUnitPrice = parseNoteField(note, 'unit_price');
  if (notedUnitPrice !== '') return parseMoneyAmount(notedUnitPrice);
  const storedUnitPrice =
    Number((waybill as { don_gia?: number }).don_gia);
  if (storedUnitPrice) return storedUnitPrice;

  const totalFreight = Number(waybill.freight_amount ?? waybill.cost_amount ?? 0);
  if (!Number.isFinite(totalFreight) || totalFreight <= 0) return 0;

  const unit = billingUnit.trim().toLowerCase();
  const volumetricWeight = Number(waybill.volumetric_weight ?? 0);
  const volumeM3 = Number((waybill as { the_tich_m3?: number }).the_tich_m3 ?? 0);
  const quantity = isVolumeBillingUnit(unit)
    ? volumeM3
    : unit === 'trọn gói' || unit === 'tron goi' || unit === 'chuyến' || unit === 'chuyen' || unit === 'lô' || unit === 'lo'
      ? 1
      : volumetricWeight;

  if (!quantity) return 0;
  return Math.round(totalFreight / quantity);
}

export function buildCreatePayload(form: NewOrderFormState, volumetricWeight: number) {
  form = applyCargoFormTotals(form);
  const paymentType = paymentTypeFromForm(form);
  const freight = calcCuocChinhAmount(form);
  const cod = parseMoneyAmount(form.cod);
  const surcharge = parseMoneyAmount(form.giamGia);
  const pricing = calcOrderPricing(form);
  const vat = parseAmountInput(pricing.vat);
  const receiverPays = form.phuongThuc.trim() === 'Người nhận thanh toán';
  const totalFreight = freight + surcharge + vat;
  const thanhToan = totalFreight + (receiverPays ? cod : 0);
  const weight = parseDecimalNumber(form.klKg);
  const rawVolumeM3 = parseDecimalNumber(form.m3);
  const volumeM3 = rawVolumeM3 > 0 ? Number(rawVolumeM3.toFixed(2)) : 0;
  const length = Math.max(0, parseDecimalNumber(form.chieuDai));
  const width = Math.max(0, parseDecimalNumber(form.chieuRong));
  const height = Math.max(0, parseDecimalNumber(form.chieuCao));
  const receiverProvince = form.huyen.trim() || extractProvinceFromAddress(form.diaChiNhan.trim());

  return {
    waybill_code: form.soBill.trim().toUpperCase(),
    sender_name: form.nguoiGui.trim(),
    sender_phone: normalizeVnPhone(form.dienThoaiKh.trim()),
    sender_address: form.diaChiGui.trim(),
    receiver_name: form.nguoiNhan.trim(),
    receiver_company_name: form.tenCongTyNhan.trim() || undefined,
    receiver_phone: normalizeVnPhone(form.dienThoaiNhan.trim()),
    receiver_address: form.diaChiNhan.trim(),
    noi_den: receiverProvince || undefined,
    origin_hub_id: form.originHubId,
    dest_hub_id: form.destHubId,
    // Không gộp trọng lượng thực với trọng lượng quy đổi: đây là hai số liệu độc lập.
    weight,
    length,
    width,
    height,
    volumetric_weight: volumetricWeight,
    dimension_file_url: form.dimensionFileUrl || undefined,
    dimension_file_name: form.dimensionFileName || undefined,
    the_tich_m3: volumeM3,
    package_count: Math.max(1, parseInt(form.soKien, 10) || 1),
    freight_amount: totalFreight,
    cod_amount: cod,
    // CC chỉ lưu phần cước; COD có cột riêng. Tổng phải thu = CC + COD.
    cc_amount: paymentType === 'CC' ? totalFreight : 0,
    xe_lay: form.xeLay.trim() || undefined,
    xe_phat: form.xePhat.trim() || undefined,
    sent_date: form.ngayDi || undefined,
    delivery_photo_url: joinWaybillImages(form.billImages) || undefined,
    noi_dung: form.noiDung.trim() || undefined,
    cargo_items: form.cargoItems ? cargoFromForm(form.cargoItems) : undefined,
    note: [
      form.maKh && `ma_kh=${form.maKh}`,
      form.noiDung && `content=${form.noiDung}`,
      form.loaiBp && `loai_bp=${form.loaiBp}`,
      form.dichVu && `dich_vu=${form.dichVu}`,
      form.phuongThuc && `phuong_thuc=${form.phuongThuc}`,
      form.donGiaDonVi && `billing_unit=${form.donGiaDonVi}`,
      `unit_price=${parseMoneyAmount(form.donGia)}`,
      form.gio && `gio=${form.gio}`,
      form.giaoHang && `giao_hang=${form.giaoHang}`,
      form.ngayDi && `ngay_gui=${form.ngayDi}`,
      form.nvgn && `nvgn=${form.nvgn}`,
      form.dichVuGiaTang && `dich_vu_gia_tang=${form.dichVuGiaTang}`,
      form.soKhoang && `so_khoang=${form.soKhoang}`,
      form.buuTaLay && `buu_ta_lay=${form.buuTaLay}`,
      form.buuTaPhat && `buu_ta_phat=${form.buuTaPhat}`,
      form.dvdb && `dvdb=${parseMoneyAmount(form.dvdb)}`,
      `cuoc_chinh=${freight}`,
      `tong_cuoc=${totalFreight}`,
      `thue_suat=${form.vatEnabled ? '8%' : '0%'}`,
      `vat=${vat}`,
      `vat_enabled=${form.vatEnabled ? 1 : 0}`,
      `vat_manual=${form.vatEnabled && form.vatManual ? 1 : 0}`,
      `co_vat=${form.coVat ? 1 : 0}`,
      form.hideMeasurementsOnPrint && 'hide_kg_cbm=1',
      form.trangThai && `trang_thai=${form.trangThai}`,
      `phu_phi=${surcharge}`,
      `thanh_toan=${thanhToan}`,
      receiverProvince && `tinh_den=${receiverProvince}`,
      form.huyen.trim() && `huyen=${form.huyen.trim()}`,
      form.quanHuyen.trim() && `quan_huyen=${form.quanHuyen.trim()}`,
      form.phuongXa.trim() && `phuong_xa=${form.phuongXa.trim()}`,
      `dimensions_cm=${length}x${width}x${height}`,
      `volumetric_weight=${volumetricWeight}`,
      `the_tich_m3=${volumeM3}`,
      form.ghiChu && `user_note=${encodeURIComponent(form.ghiChu)}`,
      form.specialGoods.length > 0 && `special_goods=${serializeWaybillSpecialGoods(form.specialGoods)}`,
    ]
      .filter(Boolean)
      .join(' | '),
  };
}
