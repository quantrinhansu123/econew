import { useMemo, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { ExternalLink, FileText, PackageCheck, Plus, Trash2 } from 'lucide-react';
import { calcOrderPricing, parseDecimalNumber } from '../orderFormUtils';
import {
  DICH_VU_OPTIONS,
  DON_GIA_DON_VI_OPTIONS,
  GIAO_HANG_OPTIONS,
  PHUONG_THUC_OPTIONS,
} from '../orderFormData';
import type { BillListItem, NewOrderFormState } from '../orderFormTypes';
import type { CustomerRecord } from '../../customers/customerFormTypes';
import { VIETNAM_PROVINCES_63 } from '../../../../lib/vietnamProvince';
import { WAYBILL_SPECIAL_GOODS_OPTIONS } from '../../../../lib/waybillSpecialGoods';
import { formatAmountInput } from '../../../../lib/formatMoney';
import { CompactField, CompactInput, CompactSelect, CompactTextarea, FormSection } from './CompactField';
import BillListSidebar from './BillListSidebar';
import CustomerMaKhCombobox from './CustomerMaKhCombobox';
import ReceiverPhoneCombobox from './ReceiverPhoneCombobox';
import WaybillImagePicker from './WaybillImagePicker';
import WaybillDimensionFilePicker from './WaybillDimensionFilePicker';
import DeliveryDistanceEstimate from './DeliveryDistanceEstimate';
import { buildDeliveryAddress } from '../deliveryDistance';

interface Props {
  embedded?: boolean;
  form: NewOrderFormState;
  setField: <K extends keyof NewOrderFormState>(key: K, value: NewOrderFormState[K]) => void;
  onCustomerSelect: (patch: Partial<NewOrderFormState>, customer: CustomerRecord) => void;
  customerPriceList: { url: string; name: string } | null;
  onDestinationChange: (destHubId: string, hubCode: string) => void;
  onCreateHub: () => void;
  canCreateHub: boolean;
  bills: BillListItem[];
  selectedBillId: string | null;
  onSelectBill: (bill: BillListItem) => void;
  checkedBillIds: string[];
  onCheckedBillIdsChange: (billIds: string[]) => void;
  hubOptions: { value: string; label: string }[];
  onSave: () => void;
  onNew: () => void;
  onPreviewRegular: () => void;
  onPrintRegular: () => void;
  printableBillId: string | null;
  canViewPricing: boolean;
  showPricingOnPrint: boolean;
  onShowPricingOnPrintChange: (value: boolean) => void;
  billFilterDate: string;
  onBillFilterDateChange: (value: string) => void;
  isBillListLoading: boolean;
  hasMoreBills: boolean;
  onLoadMoreBills: () => void;
  onBulkPrintBills: (billIds: string[], hideMeasurements: boolean) => void;
  onPrintBill: (bill: BillListItem) => void;
  canManage: boolean;
  isSubmitting: boolean;
  error?: string;
}

export default function NewOrderWorkbench({
  embedded = false,
  form,
  setField,
  onCustomerSelect,
  customerPriceList,
  onDestinationChange,
  onCreateHub,
  canCreateHub,
  bills,
  selectedBillId,
  onSelectBill,
  checkedBillIds,
  onCheckedBillIdsChange,
  hubOptions,
  onSave,
  onNew,
  onPreviewRegular,
  onPrintRegular,
  printableBillId,
  canViewPricing,
  showPricingOnPrint,
  onShowPricingOnPrintChange,
  billFilterDate,
  onBillFilterDateChange,
  isBillListLoading,
  hasMoreBills,
  onLoadMoreBills,
  onBulkPrintBills,
  onPrintBill,
  canManage,
  isSubmitting,
  error,
}: Props) {
  const [isImageUploading, setIsImageUploading] = useState(false);
  const [isDimensionFileUploading, setIsDimensionFileUploading] = useState(false);
  const pricing = useMemo(
    () => calcOrderPricing(form),
    [form],
  );
  const isBusy = isSubmitting || isImageUploading || isDimensionFileUploading;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#e8eef5]">
      <div className="custom-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <div className="flex flex-none flex-col overflow-visible p-2.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <div className="mb-2 rounded-lg border border-slate-300 bg-gradient-to-b from-slate-100 to-slate-200 px-4 py-1.5 text-center text-[14px] font-black text-slate-800 shadow-sm">
            Thông tin đơn hàng
          </div>

          {error && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[14px] font-bold text-red-600">
              {error}
            </div>
          )}

          <FormSection title="Thông tin đơn hàng">
            <div className="space-y-2.5">
              <div className="grid grid-cols-12 items-end gap-x-2.5 gap-y-2">
                <CompactField label="HUB gửi" className="col-span-12 sm:col-span-4">
                  <CompactSelect value={form.originHubId} onChange={(e) => setField('originHubId', e.target.value)}>
                    <option value="">Chọn HUB gửi</option>
                    {hubOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </CompactSelect>
                </CompactField>
                <CompactField label="HUB đến (nơi tập kết)" className="col-span-12 sm:col-span-8">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
                    <CompactSelect
                      value={form.destHubId}
                      onChange={(e) => {
                        const hub = hubOptions.find((o) => o.value === e.target.value);
                        const code = hub?.label.split(' · ')[0] || '';
                        onDestinationChange(e.target.value, code);
                      }}
                    >
                      <option value="">Chọn HUB đến</option>
                      {hubOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </CompactSelect>
                    {canCreateHub && (
                      <button
                        type="button"
                        onClick={onCreateHub}
                        className="h-8 rounded-md border border-primary/30 bg-primary/5 px-2 text-[11px] font-extrabold text-primary hover:bg-primary/10"
                      >
                        + Tạo HUB
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] font-medium leading-tight text-slate-500">
                    Nơi tập kết hàng trước khi phân xe giao chặng cuối.
                  </p>
                </CompactField>
              </div>

              <GroupTitle>Khách hàng</GroupTitle>
              <div className="grid gap-2 xl:grid-cols-2">
                <section className="rounded-lg border border-blue-200/80 bg-blue-50/30 p-2.5">
                  <p className="mb-2 text-[11px] font-black uppercase tracking-wide text-primary">Thông tin người gửi <span className="normal-case font-semibold text-slate-400">(không bắt buộc)</span></p>
                  <div className="grid grid-cols-12 items-end gap-x-2 gap-y-1.5">
                    <CompactField label="Mã KH" className="col-span-12">
                      <CustomerMaKhCombobox value={form.maKh} onValueChange={(code) => setField('maKh', code)} onCustomerSelect={onCustomerSelect} disabled={isSubmitting} />
                      {customerPriceList && (
                        <button type="button" title={customerPriceList.name} onClick={() => window.open(customerPriceList.url, '_blank', 'noopener,noreferrer')} className="mt-1 inline-flex max-w-full items-center gap-1 text-[10px] font-extrabold text-primary hover:underline">
                          <FileText size={11} className="shrink-0" /><span className="truncate">Bảng giá</span><ExternalLink size={10} className="shrink-0" />
                        </button>
                      )}
                    </CompactField>
                    <CompactField label="Điện thoại" className="col-span-6">
                      <CompactInput value={form.dienThoaiKh} onChange={(e) => setField('dienThoaiKh', e.target.value)} />
                    </CompactField>
                    <CompactField label="Người gửi" className="col-span-6">
                      <CompactInput value={form.nguoiGui} onChange={(e) => setField('nguoiGui', e.target.value)} />
                    </CompactField>
                    <CompactField label="Địa chỉ gửi" className="col-span-12">
                      <CompactInput value={form.diaChiGui} onChange={(e) => setField('diaChiGui', e.target.value)} />
                    </CompactField>
                  </div>
                </section>

                <section className="rounded-lg border border-violet-200/80 bg-violet-50/25 p-2.5">
                  <p className="mb-2 text-[11px] font-black uppercase tracking-wide text-violet-700">Thông tin người nhận <span className="normal-case font-semibold text-slate-400">(không bắt buộc)</span></p>
                  <div className="grid grid-cols-12 items-end gap-x-2 gap-y-1.5">
                    <CompactField label="Tên công ty nhận" className="col-span-12">
                      <CompactInput value={form.tenCongTyNhan} onChange={(e) => setField('tenCongTyNhan', e.target.value)} />
                    </CompactField>
                    <CompactField label="Địa chỉ nhận" className="col-span-12">
                      <CompactInput value={form.diaChiNhan} onChange={(e) => setField('diaChiNhan', e.target.value)} />
                    </CompactField>
                    <CompactField label="Tỉnh/Thành" className="col-span-12 sm:col-span-4">
                      <CompactSelect value={form.huyen} onChange={(e) => setField('huyen', e.target.value)}>
                        <option value="">Chọn Tỉnh/Thành</option>
                        {VIETNAM_PROVINCES_63.map((province) => <option key={province} value={province}>{province}</option>)}
                      </CompactSelect>
                    </CompactField>
                    <CompactField label="Quận/Huyện" className="col-span-6 sm:col-span-4">
                      <CompactInput value={form.quanHuyen} onChange={(e) => setField('quanHuyen', e.target.value)} />
                    </CompactField>
                    <CompactField label="Phường/Xã" className="col-span-6 sm:col-span-4">
                      <CompactInput value={form.phuongXa} onChange={(e) => setField('phuongXa', e.target.value)} />
                    </CompactField>
                    <CompactField label="SĐT" className="col-span-5">
                      <ReceiverPhoneCombobox value={form.dienThoaiNhan} disabled={isSubmitting} onValueChange={(value) => setField('dienThoaiNhan', value)} onSelect={(contact) => setField('diaChiNhan', contact.receiver_address)} />
                    </CompactField>
                    <CompactField label="Tên liên hệ" className="col-span-7">
                      <CompactInput value={form.nguoiNhan} onChange={(e) => setField('nguoiNhan', e.target.value)} />
                    </CompactField>
                  </div>
                  {canManage && (
                    <DeliveryDistanceEstimate
                      hubId={form.destHubId}
                      address={buildDeliveryAddress(form)}
                      hasStreetAddress={form.diaChiNhan.trim().length >= 5}
                      billKey={selectedBillId || form.soBill}
                      disabled={isBusy}
                    />
                  )}
                </section>
              </div>

              <GroupTitle>Hàng hóa</GroupTitle>
              <div className="grid grid-cols-12 items-end gap-x-2.5 gap-y-2">
                <CompactField label="Số kiện" className="col-span-4 sm:col-span-2 xl:col-span-2">
                  <CompactInput value={form.soKien} readOnly={Boolean(form.cargoItems?.length)} onChange={(e) => setField('soKien', e.target.value)} />
                </CompactField>
                <CompactField label="Số bill" className="col-span-8 sm:col-span-4 xl:col-span-2">
                  <CompactInput
                    value={form.soBill}
                    readOnly
                    title="Mã bill được hệ thống cấp tự động"
                    className="cursor-not-allowed bg-slate-100 font-bold text-primary"
                  />
                </CompactField>
                <CompactField label="Dịch vụ" className="col-span-12 sm:col-span-4 xl:col-span-2">
                  <CompactSelect value={form.dichVu} onChange={(e) => setField('dichVu', e.target.value)}>
                    {DICH_VU_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </CompactSelect>
                </CompactField>
                <CompactField label="Giao hàng" className="col-span-6 sm:col-span-4 xl:col-span-3">
                  <CompactSelect value={form.giaoHang} onChange={(e) => setField('giaoHang', e.target.value)}>
                    {GIAO_HANG_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </CompactSelect>
                </CompactField>
                <CompactField label="Ngày gửi trên bill" className="col-span-6 sm:col-span-4 xl:col-span-3">
                  <CompactInput type="date" value={form.ngayDi} onChange={(e) => setField('ngayDi', e.target.value)} title="Được phép chọn ngày quá khứ; ngày lập phiếu vẫn được lưu riêng trong hệ thống" />
                </CompactField>

                <CompactField label="Tính cước theo" className="col-span-6 sm:col-span-3 xl:col-span-2">
                  <CompactSelect value={form.donGiaDonVi} onChange={(e) => setField('donGiaDonVi', e.target.value)}>
                    {DON_GIA_DON_VI_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </CompactSelect>
                </CompactField>
                <CompactField
                  label="Trọng lượng thực"
                  className="col-span-6 sm:col-span-3 xl:col-span-2"
                >
                  <CompactInput
                    value={form.klKg}
                    readOnly={Boolean(form.cargoItems?.length && form.cargoItems.every((item) => item.weight.trim()))}
                    onChange={(e) => setField('klKg', e.target.value)}
                    placeholder="Nhập kg"
                    inputMode="decimal"
                  />
                </CompactField>
                <CompactField
                  label="CBM"
                  className="col-span-6 sm:col-span-3 xl:col-span-2"
                >
                  <CompactInput
                    value={form.m3}
                    readOnly={Boolean(form.cargoItems?.length && form.cargoItems.every((item) => item.volumeM3.trim()))}
                    onChange={(e) => setField('m3', e.target.value)}
                    onBlur={() => {
                      const val = parseDecimalNumber(form.m3);
                      if (val > 0) {
                        setField('m3', String(Number(val.toFixed(2))));
                      }
                    }}
                    placeholder="VD: 4.6 hoặc 4,6"
                    inputMode="decimal"
                  />
                </CompactField>
                <CompactField
                  label="Trọng lượng quy đổi"
                  className="col-span-6 sm:col-span-3 xl:col-span-2"
                >
                  <CompactInput
                    value={form.klQuyDoi}
                    onChange={(e) => setField('klQuyDoi', e.target.value)}
                    placeholder="Nhập kg quy đổi"
                    inputMode="decimal"
                  />
                </CompactField>
                <WaybillDimensionFilePicker
                  url={form.dimensionFileUrl}
                  name={form.dimensionFileName}
                  waybillCode={form.soBill}
                  packageCount={form.soKien}
                  disabled={!canManage || isBusy}
                  onUploadingChange={setIsDimensionFileUploading}
                  onChange={(url, name) => { setField('dimensionFileUrl', url); setField('dimensionFileName', name); }}
                  onTotalsChange={({ packageCount: count, volumeM3, convertedWeightKg }) => {
                    setField('soKien', String(count)); setField('m3', String(Number(volumeM3.toFixed(2)))); setField('klQuyDoi', String(convertedWeightKg));
                  }}
                />
                <div className="col-span-12 space-y-2 rounded-lg border border-border p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">Nội dung hàng</span>
                    <button type="button" disabled={!canManage || isBusy || (form.cargoItems?.length ?? 0) >= 300}
                      onClick={() => setField('cargoItems', [...(form.cargoItems ?? []), { code: '', packageCount: '1', weight: '', volumeM3: '' }])}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-bold text-primary disabled:opacity-50"><Plus size={14} /> Thêm dòng hàng</button>
                  </div>
                  {form.cargoItems?.length ? form.cargoItems.map((item, index) => (
                    <div key={index} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                      {(['code', 'packageCount', 'weight', 'volumeM3'] as const).map((field) => (
                        <CompactField key={field} label={{ code: 'Mã / tên hàng', packageCount: 'Số kiện', weight: 'Kg', volumeM3: 'm³' }[field]}>
                          <CompactInput value={item[field]} maxLength={field === 'code' ? 120 : undefined}
                            inputMode={field === 'code' ? 'text' : field === 'packageCount' ? 'numeric' : 'decimal'}
                            aria-label={`${{ code: 'Mã hàng', packageCount: 'Số kiện', weight: 'Kg', volumeM3: 'm³' }[field]} dòng ${index + 1}`}
                            onChange={(event) => setField('cargoItems', (form.cargoItems ?? []).map((line, position) => position === index ? { ...line, [field]: event.target.value } : line))} />
                        </CompactField>
                      ))}
                      <button type="button" disabled={!canManage || isBusy} aria-label={`Bỏ dòng hàng ${index + 1}`}
                        onClick={() => setField('cargoItems', (form.cargoItems ?? []).filter((_, position) => position !== index))}
                        className="rounded-lg border border-border p-2 text-red-600 disabled:opacity-50"><Trash2 size={15} /></button>
                    </div>
                  )) :
                  <CompactTextarea
                    value={form.noiDung}
                    onChange={(e) => setField('noiDung', e.target.value)}
                    onKeyDown={(event) => {
                      if (!event.altKey || event.key !== 'Enter') return;
                      event.preventDefault();
                      const field = event.currentTarget;
                      const start = field.selectionStart;
                      const end = field.selectionEnd;
                      setField('noiDung', `${form.noiDung.slice(0, start)}\n${form.noiDung.slice(end)}`);
                      requestAnimationFrame(() => {
                        field.selectionStart = start + 1;
                        field.selectionEnd = start + 1;
                      });
                    }}
                    title="Alt + Enter để xuống dòng giữa các mã"
                  />}
                </div>
                <CompactField label="Ghi chú" className="col-span-12 sm:col-span-6 xl:col-span-6">
                  <CompactTextarea value={form.ghiChu} onChange={(e) => setField('ghiChu', e.target.value)} />
                </CompactField>
                <WaybillImagePicker
                  className="col-span-12 xl:col-span-6"
                  value={form.billImages}
                  onChange={(urls) => setField('billImages', urls)}
                  onUploadingChange={setIsImageUploading}
                  disabled={!canManage || isBusy}
                />
                <div className="col-span-12 self-stretch rounded-lg border border-emerald-200 bg-emerald-50/40 px-3 py-2.5 xl:col-span-6">
                  <div className="mb-2 flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-wide text-emerald-800">
                    <PackageCheck size={16} />
                    Tính chất hàng hóa đặc biệt
                  </div>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
                    {WAYBILL_SPECIAL_GOODS_OPTIONS.map((option) => {
                      const checked = form.specialGoods.includes(option.value);
                      return (
                        <label key={option.value} className="flex min-h-6 cursor-pointer items-center gap-2 text-[12px] font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setField(
                              'specialGoods',
                              checked
                                ? form.specialGoods.filter((value) => value !== option.value)
                                : [...form.specialGoods, option.value],
                            )}
                            className="h-4 w-4 rounded border-emerald-400 text-emerald-600 accent-emerald-600"
                          />
                          <span>{option.label}</span>
                        </label>
                      );
                    })}
                    <label className="flex min-h-6 cursor-pointer items-center gap-2 text-[12px] font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        name="vatInvoice"
                        checked={form.coVat}
                        onChange={(event) => setField('coVat', event.target.checked)}
                        className="h-4 w-4 rounded border-emerald-400 text-emerald-600 accent-emerald-600"
                      />
                      <span>Xuất hóa đơn GTGT</span>
                    </label>
                  </div>
                </div>
              </div>

              <GroupTitle>Thanh toán</GroupTitle>
              <div className="grid grid-cols-2 items-end gap-x-2.5 gap-y-2 sm:grid-cols-3 xl:grid-cols-7">
                <CompactField label="Phương thức" className="col-span-2 sm:col-span-1">
                  <CompactSelect value={form.phuongThuc} onChange={(e) => setField('phuongThuc', e.target.value)}>
                    {PHUONG_THUC_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </CompactSelect>
                </CompactField>
                <CompactField label="Đơn giá">
                  <CompactInput
                    value={form.donGia}
                    onChange={(e) => setField('donGia', e.target.value)}
                    placeholder="0"
                    inputMode="numeric"
                    className="text-right tabular-nums"
                  />
                </CompactField>
                <CompactField label="COD">
                  <CompactInput
                    value={form.cod}
                    onChange={(e) => setField('cod', e.target.value)}
                    placeholder="0"
                    inputMode="numeric"
                    className="text-right tabular-nums"
                  />
                </CompactField>
                <CompactField label="Tổng cước">
                  <CompactInput
                    value={pricing.tongCuoc}
                    readOnly
                    className="bg-slate-50 text-right font-bold tabular-nums"
                    title="Cước vận chuyển + Dịch vụ cộng thêm + VAT (nếu có)"
                  />
                </CompactField>
                <CompactField label="Dịch vụ cộng thêm">
                  <CompactInput
                    value={form.giamGia}
                    onChange={(e) => setField('giamGia', e.target.value)}
                    placeholder="0"
                    inputMode="numeric"
                    className="text-right tabular-nums"
                  />
                </CompactField>
                <div className="flex min-w-0 flex-col gap-1">
                  <label className="flex min-h-[15px] cursor-pointer items-center gap-1.5 text-[11px] font-extrabold text-slate-700">
                    <input
                      type="checkbox"
                      name="vatEnabled"
                      checked={form.vatEnabled}
                      onChange={(event) => setField('vatEnabled', event.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-primary"
                    />
                    VAT 8%
                  </label>
                  <CompactInput
                    type="text"
                    inputMode="numeric"
                    aria-label="Tiền VAT"
                    value={pricing.vat}
                    onChange={(event) => setField('vat', formatAmountInput(event.target.value) || '0')}
                    disabled={!form.vatEnabled}
                    className="text-right tabular-nums disabled:bg-slate-50 disabled:text-slate-400"
                    title="VAT mặc định 8% của cước và dịch vụ cộng thêm; có thể sửa số tiền"
                  />
                </div>
                <CompactField label="Thanh toán" className="col-span-2 sm:col-span-1">
                  <CompactInput
                    value={pricing.thanhToan}
                    readOnly
                    className="bg-slate-50 text-right font-bold tabular-nums"
                    title={
                      form.phuongThuc === 'Người nhận thanh toán'
                        ? 'COD + Tổng cước'
                        : 'Tổng cước'
                    }
                  />
                </CompactField>
              </div>
            </div>
          </FormSection>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 border-t border-slate-300 pt-3">
            <ActionButton
              label={isImageUploading ? 'Đang tải ảnh' : embedded || selectedBillId ? 'Lưu thay đổi' : 'Nhập'}
              onClick={onSave}
              disabled={!canManage || isBusy}
              primary
            />
            {!embedded && <ActionButton label="Mới" onClick={onNew} disabled={isBusy} />}
            <ActionButton label="Xem bản in A4" onClick={onPreviewRegular} disabled={!printableBillId} />
            <ActionButton label="In A4 thường" onClick={onPrintRegular} disabled={!printableBillId} primary />
            {canViewPricing && (
              <label className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-[12px] font-extrabold text-slate-700 shadow-sm transition-colors hover:border-slate-400 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={showPricingOnPrint}
                  onChange={(event) => onShowPricingOnPrintChange(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                />
                Hiện cước khi in
              </label>
            )}
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-[12px] font-extrabold text-slate-700 shadow-sm transition-colors hover:border-slate-400 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={form.hideMeasurementsOnPrint}
                onChange={(event) => setField('hideMeasurementsOnPrint', event.target.checked)}
                disabled={isBusy}
                className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
              />
              Ẩn CBM và kg
            </label>
          </div>
        </div>

        {!embedded && (
          <BillListSidebar
            bills={bills}
            selectedId={selectedBillId}
            onSelect={onSelectBill}
            checkedBillIds={checkedBillIds}
            onCheckedBillIdsChange={onCheckedBillIdsChange}
            disabled={isBusy}
            filterDate={billFilterDate}
            onFilterDateChange={onBillFilterDateChange}
            isLoading={isBillListLoading}
            canLoadMore={hasMoreBills}
            onLoadMore={onLoadMoreBills}
            onBulkPrint={onBulkPrintBills}
            onPrintBill={onPrintBill}
          />
        )}
      </div>
    </div>
  );
}

function GroupTitle({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 pt-0.5 first:pt-0">
      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-primary">{children}</span>
      <span className="h-px flex-1 bg-slate-200" />
    </div>
  );
}

function ActionButton({
  label,
  onClick,
  disabled,
  primary,
  danger,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'h-9 min-w-[86px] rounded-lg border px-4 text-[13px] font-black shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        primary && 'border-primary bg-primary text-white hover:bg-primary/90',
        danger && 'border-red-300 bg-red-50 text-red-600 hover:bg-red-100',
        !primary && !danger && 'border-slate-300 bg-white text-slate-800 hover:border-slate-400 hover:bg-slate-50',
      )}
    >
      {label}
    </button>
  );
}
