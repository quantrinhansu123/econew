import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { apiRequest } from "../../lib/api";
import { formatMoney } from "../../lib/formatMoney";
import type { PaymentRequestItem } from "./PaymentRequestsPage";

interface SourceDetails {
  source: string;
  fields: { label: string; value: string }[];
  trips: {
    id: string;
    route: string | null;
    plate: string | null;
    driver: string | null;
    payable?: string;
    paid?: string;
    allocation?: number;
  }[];
  missing: boolean;
  qr_image_url?: string;
  salary_advance_summary?: { month: string; total_amount: number };
}

export default function PaymentRequestSourceDialog({ item, onClose }: { item: PaymentRequestItem; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<SourceDetails>();
  const [error, setError] = useState("");
  const [image, setImage] = useState<number>();
  const attachments = item.attachment_urls || [];

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    const abort = new AbortController();
    void apiRequest<SourceDetails>(`/finance/payment-requests/${item.id}/source`, { signal: abort.signal }).then(
      (details) => { if (!abort.signal.aborted) setSource(details); },
      (failure: unknown) => {
        if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Không tải được chứng từ nguồn.");
      },
    );
    return () => abort.abort();
  }, [item.id]);

  const hasPayables = source?.trips.some((trip) => trip.payable != null);
  const hasAllocations = source?.trips.some((trip) => trip.allocation != null);

  return createPortal(
    <dialog ref={dialog} aria-labelledby="payment-source-title" onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-4xl overflow-auto rounded-2xl border border-border bg-white p-0 shadow-2xl backdrop:bg-slate-950/45">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-white px-5 py-3">
        <h2 id="payment-source-title" className="font-black">Chứng từ nguồn · {item.request_code}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label="Đóng chứng từ nguồn"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary">
          <X size={17} />
        </button>
      </header>
      <div className="space-y-4 p-5 text-sm">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
          <div>
            <p className="font-bold">{item.content}</p>
            <p className="mt-1 text-lg font-black text-primary tabular-nums">{formatMoney(item.amount)}</p>
            {item.note && <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{item.note}</p>}
          </div>
          {source?.salary_advance_summary && <dl className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
            <dt className="text-xs font-semibold">Đã ứng trong tháng {source.salary_advance_summary.month.split('-').reverse().join('/')}</dt>
            <dd className="mt-1 font-black tabular-nums">{formatMoney(source.salary_advance_summary.total_amount)}</dd>
          </dl>}
        </div>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {!source && !error && <p role="status" className="flex items-center gap-2 text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Đang tải chứng từ nguồn…</p>}
        {source && <>
          <dl className="grid gap-3 rounded-xl border border-border bg-slate-50 p-3 sm:grid-cols-2">
            {[{ label: "Nguồn đề nghị", value: source.source }, ...source.fields].map(({ label, value }) => (
              <div key={label}><dt className="text-xs font-semibold text-muted-foreground">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>
            ))}
          </dl>
          {source.missing && <p className="text-amber-700">Một số thông tin từ chứng từ gốc hiện không còn khả dụng.</p>}
          {source.qr_image_url && <div>
            <p className="mb-2 font-bold">QR nhận tiền tạm ứng</p>
            <img src={source.qr_image_url} alt="Mã QR nhận tiền tạm ứng" className="max-h-64 max-w-full rounded border border-border object-contain" />
          </div>}
          {source.trips.length > 0 && <div className="overflow-x-auto rounded-xl border border-border">
            <table aria-label="Chuyến xe liên quan" className="w-full text-left">
              <thead className="bg-slate-50 text-xs text-muted-foreground">
                <tr><th className="p-2">Chuyến</th><th className="p-2">Tuyến</th><th className="p-2">Biển số / tài xế</th>
                  {hasPayables && <><th className="p-2 text-right">Phải trả</th><th className="p-2 text-right">Đã chi</th></>}
                  {hasAllocations && <th className="p-2 text-right">Đề nghị chi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {source.trips.map((trip) => <tr key={trip.id}>
                  <td className="p-2 font-bold">#{trip.id}</td><td className="p-2">{trip.route || "—"}</td>
                  <td className="p-2">{[trip.plate, trip.driver].filter(Boolean).join(" · ") || "—"}</td>
                  {hasPayables && <><td className="p-2 text-right tabular-nums">{formatMoney(trip.payable)}</td>
                    <td className="p-2 text-right tabular-nums">{formatMoney(trip.paid)}</td></>}
                  {hasAllocations && <td className="p-2 text-right tabular-nums">{trip.allocation == null ? "—" : formatMoney(trip.allocation)}</td>}
                </tr>)}
              </tbody>
            </table>
          </div>}
        </>}
        {attachments.length > 0 && <section className="space-y-2">
          <h3 className="font-bold">Ảnh chứng từ</h3>
          <div className="flex flex-wrap gap-2">{attachments.map((url, index) => (
            <button type="button" key={url} aria-label={`Xem ảnh chứng từ ${index + 1}`} aria-pressed={image === index}
              onClick={() => setImage(image === index ? undefined : index)} className="h-14 w-14 overflow-hidden rounded-lg border border-border focus-visible:ring-2 focus-visible:ring-primary aria-pressed:border-primary">
              <img src={url} alt="" className="h-full w-full object-cover" />
            </button>
          ))}</div>
          {image !== undefined && <img src={attachments[image]} alt={`Chứng từ ${image + 1}`} className="mx-auto max-h-[60dvh] max-w-full object-contain" />}
        </section>}
      </div>
    </dialog>,
    document.body,
  );
}
