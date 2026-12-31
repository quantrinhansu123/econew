import ManifestDispatchSheetTable from './ManifestDispatchSheetTable';
import type { DispatchPrintColumnId } from '../../print/dispatchPrintColumns';
import type { DispatchLink } from './manifestDispatchDefaults';
import { manifestPrintCode, manifestPrintTrip } from './manifestDispatchPrintUtils';
import type { LoadPlanningManifest, ManifestDispatchFields } from './types';
import { buildManifestScanUrl, buildQrCodeUrl } from '../../print/dispatchBarcode';

interface Props {
  manifest: LoadPlanningManifest;
  links: DispatchLink[];
  rows: Record<string, ManifestDispatchFields>;
  visibleColumnIds: DispatchPrintColumnId[];
  destinationHub?: { id?: string | number | null; code?: string | null; name?: string | null; phone?: string | null; manager_phone?: string | null } | null;
  destinationHubId?: string | number | null;
}

const hubLabel = (
  hub: { id?: string | number | null; code?: string | null; name?: string | null } | null | undefined,
  id?: string | number | null,
) => {
  const code = String(hub?.code || '').trim();
  const name = String(hub?.name || '').trim();
  if (code && name && code.toLocaleLowerCase('vi') !== name.toLocaleLowerCase('vi')) {
    return `${code} · ${name}`;
  }
  return code || name || (id ? `#${id}` : '—');
};

export default function ManifestDispatchPrintView({ manifest, links, rows, visibleColumnIds, destinationHub: destinationHubOverride, destinationHubId }: Props) {
  const trip = manifestPrintTrip(manifest);
  const note = (manifest.manifest_note ?? manifest.note)?.trim();
  const licensePlate = trip?.manual_license_plate?.trim() || trip?.truck?.bks?.trim() || trip?.truck?.license_plate?.trim() || '—';
  const carrier = trip?.vendor?.name || trip?.vendor?.code || trip?.truck?.vendor?.name || trip?.truck?.nha_xe || trip?.carrier_label?.trim() || trip?.driver_name || '—';
  const manifestCode = manifestPrintCode(manifest);
  const manifestScanUrl = manifest.delivery_run_id
    ? (typeof window !== 'undefined' ? window.location.origin : '') + '/delivery/hcm-runs?run=' + encodeURIComponent(manifest.delivery_run_id)
    : buildManifestScanUrl(manifest.id);
  const manifestQrUrl = buildQrCodeUrl(manifestScanUrl);
  const originHub = hubLabel(manifest.origin_hub, manifest.origin_hub_id);
  const destinationHub = hubLabel(destinationHubOverride ?? manifest.dest_hub, destinationHubId ?? manifest.dest_hub_id);
  const originHubPhone = manifest.origin_hub?.phone || manifest.origin_hub?.manager_phone || '—';
  const destinationHubRecord = destinationHubOverride ?? manifest.dest_hub;
  const destinationHubPhone = destinationHubRecord?.phone || destinationHubRecord?.manager_phone || '—';
  const driverPhone = trip?.driver_phone || trip?.driver?.phone || trip?.truck?.driver?.phone || trip?.truck?.phone || '—';
  const departureDate = trip?.departure_time
    ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(trip.departure_time))
    : '—';
  const printedAt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date());
  const hubExpectedArrival = links.find((link) => link.dispatch_fields?.expected_arrival_at)?.dispatch_fields?.expected_arrival_at;
  const hubExpectedArrivalLabel = hubExpectedArrival
    ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(String(hubExpectedArrival)))
    : '—';

  return (
    <div className="inventory-stock-sheet manifest-dispatch-sheet">
      <header className="manifest-dispatch-print-header" data-run={manifest.delivery_run_id}>
        <h1 className="manifest-dispatch-print-title">BẢNG KÊ PHÁT HÀNG ECO</h1>
        <div className="manifest-dispatch-print-meta-grid" aria-label="Thông tin bảng kê">
          <div className="manifest-dispatch-print-meta-item manifest-dispatch-print-hub-item">
            <span className="manifest-dispatch-print-meta-label">HUB đi</span>
            <span className="manifest-dispatch-print-meta-value">{originHub}</span>
            {(!manifest.delivery_run_id || originHubPhone !== '—') && <span className="manifest-dispatch-print-meta-detail manifest-dispatch-phone">SĐT: {originHubPhone}</span>}
          </div>
          <div className="manifest-dispatch-print-meta-item manifest-dispatch-print-hub-item">
            <span className="manifest-dispatch-print-meta-label">HUB đến</span>
            <span className="manifest-dispatch-print-meta-value">{destinationHub}</span>
            {(!manifest.delivery_run_id || destinationHubPhone !== '—') && <span className="manifest-dispatch-print-meta-detail manifest-dispatch-phone">SĐT: {destinationHubPhone}</span>}
            {(!manifest.delivery_run_id || hubExpectedArrivalLabel !== '—') && <span className="manifest-dispatch-print-meta-detail">Dự kiến đến: {hubExpectedArrivalLabel}</span>}
          </div>
          <div className="manifest-dispatch-print-meta-item manifest-dispatch-print-trip-item">
            <span className="manifest-dispatch-print-meta-label">Biển số xe</span>
            <span className="manifest-dispatch-print-meta-value">{licensePlate}</span>
            <span className="manifest-dispatch-print-meta-detail">NCC / Tài xế: {carrier}</span>
            {(!manifest.delivery_run_id || driverPhone !== '—') && <span className="manifest-dispatch-print-meta-detail manifest-dispatch-phone">SĐT: {driverPhone}</span>}
            <span className="manifest-dispatch-print-meta-detail">Khởi hành: {departureDate}</span>
          </div>
          <div className="manifest-dispatch-print-meta-item manifest-dispatch-print-qr-item">
            <span className="manifest-dispatch-print-meta-label">{links.length.toLocaleString('vi-VN')} dòng hàng · Quét mở bảng kê</span>
            <img src={manifestQrUrl} alt={`Mã quét bảng kê ${manifestCode}`} className="manifest-dispatch-print-qr" />
            <span className="manifest-dispatch-print-meta-detail">{manifestCode}</span>
          </div>
        </div>
        {note && <div className="manifest-dispatch-print-note"><strong>Ghi chú bảng kê: </strong>{note}</div>}
      </header>

      <div className="manifest-dispatch-sheet-scroll">
        <ManifestDispatchSheetTable
          manifest={manifest}
          links={links}
          rows={rows}
          visibleColumnIds={visibleColumnIds}
          readOnly
        />
      </div>

      <p className="manifest-dispatch-print-footer">
        In lúc: {printedAt} · {manifestCode}
      </p>
    </div>
  );
}
