import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, X } from 'lucide-react';
import DispatchPrintColumnDropdown from '../../../print/DispatchPrintColumnDropdown';
import type { DispatchPrintColumnId } from '../../../print/dispatchPrintColumns';
import { loadVisibleDispatchColumnIds, saveVisibleDispatchColumnIds } from '../../../print/dispatchPrintColumns';
import '../../../print/inventory-stock-list.css';
import ManifestDispatchPrintView from '../../../warehouse/manifests/ManifestDispatchPrintView';
import { buildManifestPrintRows } from '../../../warehouse/manifests/manifestDispatchPrintUtils';
import type { DispatchLink } from '../../../warehouse/manifests/manifestDispatchDefaults';
import type { LoadPlanningManifest } from '../../../warehouse/manifests/types';
import type { LastMileWaybill } from '../types';

interface DispatchGroup {
  key: string;
  manifest: LoadPlanningManifest;
  links: DispatchLink[];
}

type PrintInput = Pick<LastMileWaybill, 'id' | 'waybill_code' | 'current_state'> & Partial<LastMileWaybill>;
interface RunPrintInfo { id: string; code: string; departure: string; note?: string | null }

function expectedArrival(value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
}

function buildGroups(waybills: PrintInput[], runInfo?: RunPrintInfo): DispatchGroup[] {
  const grouped = new Map<string, PrintInput[]>();
  waybills.filter((waybill) => (runInfo || String(waybill.current_state).toUpperCase() === 'OUT_FOR_DELIVERY') && waybill.delivery_assignment_type).forEach((waybill) => {
    const plate = String(waybill.last_mile_license_plate || waybill.last_mile_truck?.bks || waybill.last_mile_truck?.license_plate || '').trim().toUpperCase();
    const assignee = plate
      ? `plate:${plate}`
      : waybill.delivery_assignment_type === 'PARTNER' || waybill.delivery_assignment_type === 'TECHNOLOGY'
        ? `vendor:${waybill.last_mile_vendor_id || waybill.last_mile_vendor?.id || 'unknown'}`
        : `truck:${waybill.last_mile_truck_id || waybill.last_mile_driver_id || 'unknown'}`;
    const key = runInfo?.code || `${waybill.route_code || 'CHUA-TUYEN'}|${assignee}`;
    grouped.set(key, [...(grouped.get(key) || []), waybill]);
  });

  return [...grouped.entries()].map(([key, items], groupIndex) => {
    const first = items[0];
    const routeCode = first.route_code || (runInfo ? 'HCM' : 'CHUA-TUYEN');
    const plate = first.last_mile_license_plate || first.last_mile_truck?.bks || first.last_mile_truck?.license_plate || '';
    const driverName = first.last_mile_driver_name || first.last_mile_driver?.name || first.last_mile_driver?.username || '';
    const vendorName = first.last_mile_vendor?.name || first.last_mile_vendor?.code || '';
    const usesVendor = first.delivery_assignment_type === 'PARTNER' || first.delivery_assignment_type === 'TECHNOLOGY';
    const manifestCode = runInfo?.code || `BKPHAT-${String(first.dest_hub?.code || first.dest_hub_id || 'HUB').toUpperCase()}-${routeCode}-${String(groupIndex + 1).padStart(2, '0')}`;
    const links: DispatchLink[] = items.map((waybill, index) => ({
      waybill_id: waybill.task_id || `${waybill.id}-${index}`,
      loading_position: index + 1,
      loaded_at: waybill.sent_date || waybill.created_at || null,
      dispatch_fields: {
        so_luong: waybill.trip_package_count ?? waybill.package_count,
        qd: waybill.volumetric_weight,
        expected_arrival_at: waybill.expected_arrival_at ?? waybill.trip?.expected_arrival_time,
        du_kien_toi_hcm: expectedArrival(waybill.expected_arrival_at || waybill.trip?.expected_arrival_time),
        loaded_cargo_description: waybill.loaded_cargo_description,
      },
      waybill: {
        ...waybill,
        sent_date: waybill.sent_date || waybill.created_at,
        package_count: waybill.order_total_packages ?? waybill.package_count ?? waybill.trip_package_count,
      },
    }));
    const manifest = {
      id: key,
      manifest_code: manifestCode,
      delivery_run_id: runInfo?.id,
      manifest_note: runInfo?.note,
      origin_hub_id: first.dest_hub_id,
      origin_hub: first.dest_hub,
      dest_hub_id: key,
      dest_hub: { code: routeCode, name: 'Tuyến giao chặng cuối' },
      created_at: runInfo?.departure || new Date().toISOString(),
      trip: {
        id: key,
        departure_time: runInfo?.departure || new Date().toISOString(),
        carrier_label: usesVendor ? vendorName || driverName : driverName,
        driver_name: usesVendor ? vendorName || driverName : driverName,
        driver_phone: usesVendor ? first.last_mile_vendor?.phone : first.last_mile_driver?.phone,
        truck: { bks: plate, license_plate: plate, ten_lai_xe: driverName },
      },
    } as unknown as LoadPlanningManifest;
    return { key, manifest, links };
  });
}

const PRINT_STYLE = `@media print {
  body > *:not(.delivery-dispatch-print-root) { display: none !important; }
  .delivery-dispatch-print-root, .delivery-dispatch-print-panel, .delivery-dispatch-print-body { position: static !important; display: block !important; width: 100% !important; max-width: none !important; height: auto !important; overflow: visible !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; background: white !important; }
  .delivery-dispatch-print-toolbar { display: none !important; }
  .delivery-dispatch-print-group { break-after: page; page-break-after: always; }
  .delivery-dispatch-print-group:last-child { break-after: auto; page-break-after: auto; }
}`;

export default function DeliveryDispatchManifestDialog({ open, waybills, showPricing, onClose, runInfo }: { open: boolean; waybills: PrintInput[]; showPricing: boolean; onClose: () => void; runInfo?: RunPrintInfo }) {
  const [columns, setColumns] = useState<DispatchPrintColumnId[]>(() => loadVisibleDispatchColumnIds(showPricing));
  const groups = useMemo(() => buildGroups(waybills, runInfo), [waybills, runInfo]);
  const [exportError, setExportError] = useState('');
  async function exportRun() {
    const group = groups[0];
    if (!runInfo || !group) return;
    setExportError('');
    try {
      const { downloadManifestPrintExcel } = await import('../../../warehouse/manifests/manifestPrintExcelUtils');
      downloadManifestPrintExcel(group.manifest, [group], buildManifestPrintRows(group.links), columns);
    } catch {
      setExportError('Không xuất được Excel. Vui lòng thử lại.');
    }
  }
  if (!open) return null;
  const updateColumns = (next: DispatchPrintColumnId[]) => { saveVisibleDispatchColumnIds(next); setColumns(next); };
  return createPortal(<div className="delivery-dispatch-print-root fixed inset-0 z-[9999] flex justify-end">
    <style>{PRINT_STYLE}</style><div className="fixed inset-0 bg-black/40 backdrop-blur-sm print:hidden" onClick={onClose}/>
    <div className="delivery-dispatch-print-panel relative flex h-screen w-full max-w-[min(1380px,98vw)] flex-col border-l bg-[#e8eef5] shadow-2xl">
      <div className="delivery-dispatch-print-toolbar flex flex-wrap items-center justify-between gap-2 border-b bg-white px-5 py-4 print:hidden"><div><p className="text-[11px] font-bold uppercase tracking-wider text-primary">Bảng kê đi phát theo xe/NCC</p><h2 className="text-lg font-extrabold">{groups.length} bảng kê · {groups.reduce((sum, group) => sum + group.links.length, 0)} dòng hàng</h2></div><div className="flex gap-2"><DispatchPrintColumnDropdown value={columns} canViewPricing={showPricing} onChange={updateColumns}/>
        {runInfo && <button type="button" disabled={!groups.length} onClick={() => void exportRun()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 px-3 text-sm font-bold text-emerald-800 disabled:opacity-50"><Download size={16}/>Tải Excel</button>}
        <button disabled={!groups.length} onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-bold text-white disabled:opacity-50"><Printer size={16}/>In tất cả</button><button onClick={onClose} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border bg-white"><X size={18}/></button></div></div>
      {exportError && <p role="alert" className="p-2 text-red-700 print:hidden">{exportError}</p>}
      <div className="delivery-dispatch-print-body min-h-0 flex-1 overflow-auto p-4 custom-scrollbar">{!groups.length ? <div className="flex min-h-80 items-center justify-center text-sm font-bold text-muted-foreground">Chưa có đơn đã phân tuyến và phân xe để in.</div> : groups.map((group) => <div key={group.key} className="delivery-dispatch-print-group"><ManifestDispatchPrintView manifest={group.manifest} links={group.links} rows={buildManifestPrintRows(group.links)} visibleColumnIds={columns}/></div>)}</div>
    </div>
  </div>, document.body);
}
