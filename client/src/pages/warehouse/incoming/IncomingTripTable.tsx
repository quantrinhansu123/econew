import { clsx } from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { IncomingTrip } from './types';
import { IncomingTripRowActions } from './IncomingTripRowActions';
import { formatMoney } from '../../../lib/formatMoney';
import InlineMoneyInput from '../../../components/ui/InlineMoneyInput';
import InlineTextInput from '../../../components/ui/InlineTextInput';
import {
  isIncomingTripTableOverflowing,
  shouldShowIncomingHorizontalRail,
} from './incomingTripTableScroll';
import {
  formatTripDepartureDate,
  getManifestCode,
  getPlateLabel,
  getRouteLabel,
  getTripExpenseTotal,
  getTripPayableAmount,
  getTripPaidAmount,
  getTripRevenueAmount,
  getTripWaitingPaymentDays,
  getVendorCode,
  getVendorName,
  getVendorPaymentStatusLabel,
  getVendorPaymentStatusTone,
  getVehicleType,
  getTripStatusLabel,
  getTripStatusTone,
} from './incomingTripUtils';

const HEADERS = [
  'STT',
  'Ngày khởi hành',
  'Tuyến',
  'Mã bảng kê',
  'NCC & loại xe',
  'Trạng thái chuyến',
  'BKS',
  '# Chuyến',
  'Tổng cước các đơn',
  'Chi phí sau khởi hành',
  'Cước chuyến đường trục',
  'Số ngày chờ TT',
  'Ghi chú TT',
  'Trạng thái thanh toán',
  'Thao tác',
] as const;

const columnValues = {
  'Ngày khởi hành': (trip: IncomingTrip) => formatTripDepartureDate(trip).full,
  'Tuyến': getRouteLabel,
  'Mã bảng kê': getManifestCode,
  'NCC & loại xe': (trip: IncomingTrip) => [getVendorCode(trip), getVendorName(trip), getVehicleType(trip)].join(' '),
  'Trạng thái chuyến': getTripStatusLabel,
  'BKS': getPlateLabel,
  '# Chuyến': (trip: IncomingTrip) => `#${trip.id}`,
  'Tổng cước các đơn': (trip: IncomingTrip) => formatMoney(getTripRevenueAmount(trip)),
  'Chi phí sau khởi hành': (trip: IncomingTrip) => formatMoney(getTripExpenseTotal(trip)),
  'Cước chuyến đường trục': (trip: IncomingTrip) => formatMoney(getTripPayableAmount(trip)),
  'Số ngày chờ TT': (trip: IncomingTrip) => String(getTripWaitingPaymentDays(trip) ?? '—'),
  'Ghi chú TT': (trip: IncomingTrip) => trip.vendor_payment_note ?? '',
  'Trạng thái thanh toán': getVendorPaymentStatusLabel,
};

type FilterableColumn = keyof typeof columnValues;
export type IncomingTripColumnFilters = Partial<Record<FilterableColumn, string>>;

const normalizeColumnValue = (value: string) => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');

export function filterIncomingTripColumns(trips: IncomingTrip[], filters: IncomingTripColumnFilters) {
  const active = (Object.keys(filters) as FilterableColumn[]).map((column) => ({ column, value: normalizeColumnValue(filters[column]?.trim() ?? '') })).filter(({ value }) => value);
  return active.length ? trips.filter((trip) => active.every(({ column, value }) => normalizeColumnValue(columnValues[column](trip)).includes(value))) : trips;
}

const detailLineClass = 'mt-0.5 text-[11px] font-semibold text-muted-foreground';

export function IncomingTripTable({
  trips,
  emptyText,
  showOriginColumn: _showOriginColumn = true,
  canDelete = false,
  canPay = false,
  canEditCost = false,
  canEditPaymentNote = false,
  onView,
  onOpenTrip,
  onEdit,
  onDelete,
  onPayment,
  onTripCostSave,
  onPaymentNoteSave,
  columnFilters,
  onColumnFilterChange,
}: {
  trips: IncomingTrip[];
  emptyText: string;
  showOriginColumn?: boolean;
  canDelete?: boolean;
  canPay?: boolean;
  canEditCost?: boolean;
  canEditPaymentNote?: boolean;
  onView?: (trip: IncomingTrip) => void;
  onOpenTrip?: (trip: IncomingTrip) => void;
  onEdit?: (trip: IncomingTrip) => void;
  onDelete?: (trip: IncomingTrip) => void;
  onPayment?: (trip: IncomingTrip) => void;
  onTripCostSave?: (trip: IncomingTrip, amount: number) => Promise<void>;
  onPaymentNoteSave?: (trip: IncomingTrip, note: string) => Promise<void>;
  columnFilters?: IncomingTripColumnFilters;
  onColumnFilterChange?: (column: FilterableColumn, value: string) => void;
}) {
  void _showOriginColumn;
  const showActions = Boolean(onView && onEdit && onDelete && onPayment);
  const visibleHeaders = showActions ? HEADERS : HEADERS.filter((header) => header !== 'Thao tác');
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const horizontalRailRef = useRef<HTMLDivElement | null>(null);
  const [tableScrollWidth, setTableScrollWidth] = useState(0);
  const [tableViewportWidth, setTableViewportWidth] = useState(0);
  const [isTableOverflowing, setIsTableOverflowing] = useState(false);
  const [railBounds, setRailBounds] = useState<{ left: number; width: number } | null>(null);

  useEffect(() => {
    const scrollContainer = tableScrollRef.current;
    if (!scrollContainer) return undefined;

    let animationFrame = 0;
    let observedElements: Element[] = [];
    let resizeObserver: ResizeObserver | null = null;
    const measure = () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        const viewportWidth = scrollContainer.clientWidth;
        const scrollWidth = scrollContainer.scrollWidth;
        const isOverflowing = isIncomingTripTableOverflowing(scrollWidth, viewportWidth);
        const rect = scrollContainer.getBoundingClientRect();
        const left = Math.max(0, Math.round(rect.left));
        const right = Math.min(window.innerWidth, Math.round(rect.right));
        const width = Math.max(0, right - left);

        setTableScrollWidth((previous) => (previous === scrollWidth ? previous : scrollWidth));
        setTableViewportWidth((previous) => (previous === viewportWidth ? previous : viewportWidth));
        setIsTableOverflowing((previous) => (previous === isOverflowing ? previous : isOverflowing));
        setRailBounds((previous) => {
          if (!isOverflowing || width <= 0) return null;
          if (previous && previous.left === left && previous.width === width) return previous;
          return { left, width };
        });
      });
    };
    resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    const observeContent = () => {
      if (!resizeObserver) return;
      const nextElements = [
        scrollContainer,
        ...Array.from(scrollContainer.children),
        ...Array.from(scrollContainer.querySelectorAll('table')),
      ];
      for (const element of observedElements) {
        if (!nextElements.includes(element)) resizeObserver.unobserve(element);
      }
      for (const element of nextElements) {
        if (!observedElements.includes(element)) resizeObserver.observe(element);
      }
      observedElements = nextElements;
      measure();
    };
    const mutationObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
      observeContent();
      measure();
    });

    observeContent();
    mutationObserver?.observe(scrollContainer, { childList: true, subtree: true });
    window.addEventListener('resize', measure);

    return () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [showActions, trips.length, visibleHeaders.length]);

  useEffect(() => {
    const scrollContainer = tableScrollRef.current;
    const horizontalRail = horizontalRailRef.current;
    if (!scrollContainer || !horizontalRail || !isTableOverflowing || tableScrollWidth <= tableViewportWidth + 1) return undefined;

    const syncFromTable = () => {
      if (Math.abs(horizontalRail.scrollLeft - scrollContainer.scrollLeft) > 1) {
        horizontalRail.scrollLeft = scrollContainer.scrollLeft;
      }
    };
    const syncFromRail = () => {
      if (Math.abs(scrollContainer.scrollLeft - horizontalRail.scrollLeft) > 1) {
        scrollContainer.scrollLeft = horizontalRail.scrollLeft;
      }
    };

    scrollContainer.addEventListener('scroll', syncFromTable, { passive: true });
    horizontalRail.addEventListener('scroll', syncFromRail, { passive: true });
    syncFromTable();

    return () => {
      scrollContainer.removeEventListener('scroll', syncFromTable);
      horizontalRail.removeEventListener('scroll', syncFromRail);
    };
  }, [isTableOverflowing, tableScrollWidth, tableViewportWidth]);

  const showHorizontalRail = Boolean(
    railBounds
    && shouldShowIncomingHorizontalRail(tableScrollWidth, tableViewportWidth, railBounds.width),
  );
  const horizontalRail = showHorizontalRail && railBounds ? (
    <div
      ref={horizontalRailRef}
      className="incoming-horizontal-rail fixed bottom-3 z-[1000] hidden h-5 overflow-x-auto overflow-y-hidden rounded-md border-2 border-slate-400 bg-slate-200 shadow-lg md:block"
      style={{ left: railBounds.left, width: railBounds.width }}
      aria-label="Cuộn ngang danh sách chuyến xe"
      data-testid="incoming-horizontal-rail"
    >
      <div style={{ width: tableScrollWidth, height: 1 }} />
    </div>
  ) : null;

  return (
    <section className="flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-xl border border-border bg-white">
      <div ref={tableScrollRef} className="min-h-0 flex-1 overflow-auto custom-scrollbar md:pb-5">
        {trips.length === 0 && !Object.values(columnFilters ?? {}).some(Boolean) ? (
          <div className="flex min-h-[220px] items-center justify-center px-4 py-8 text-center text-[12px] font-medium text-muted-foreground">
            {emptyText}
          </div>
        ) : (
          <>
            <table className="hidden w-full min-w-[1840px] border-collapse text-left md:table">
            <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
              <tr className="border-b border-border">
                {visibleHeaders.map((header) => (
                  <th
                    key={header}
                    className={clsx(
                      'whitespace-nowrap border-r border-border/60 px-3 py-3 align-middle last:border-r-0',
                      header === 'STT' && 'w-[56px] text-center',
                      header === '# Chuyến' && 'min-w-[90px] text-center',
                      ['Tổng cước các đơn', 'Chi phí sau khởi hành', 'Cước chuyến đường trục'].includes(header) && 'min-w-[160px] text-right',
                      header === 'Số ngày chờ TT' && 'min-w-[112px] text-center',
                      header === 'Ghi chú TT' && 'min-w-[190px]',
                      header === 'Trạng thái thanh toán' && 'min-w-[150px] text-center',
                      header === 'Thao tác' && 'w-[76px] text-center',
                    )}
                  >
                    {header}
                  </th>
                ))}
              </tr>
              {onColumnFilterChange && <tr className="border-b border-border bg-white">
                {visibleHeaders.map((header) => <th key={header} className="px-2 pb-2 pt-1">
                  {header !== 'STT' && header !== 'Thao tác' && <input type="search" aria-label={`Lọc ${header}`} placeholder="Lọc…"
                    value={columnFilters?.[header] ?? ''} onChange={(event) => onColumnFilterChange(header, event.target.value)}
                    className="h-8 w-full min-w-20 rounded-md border border-border px-2 text-xs font-medium normal-case text-foreground" />}
                </th>)}
              </tr>}
            </thead>
            <tbody className="divide-y divide-border text-[12px]">
              {!trips.length && <tr><td colSpan={visibleHeaders.length} className="p-6 text-center">{emptyText}</td></tr>}
              {trips.map((trip, index) => {
                const departure = formatTripDepartureDate(trip);
                const vendorCode = getVendorCode(trip);
                const vendorName = getVendorName(trip);
                const waitingDays = getTripWaitingPaymentDays(trip);
                return (
                  <tr key={trip.id} className="hover:bg-muted/20">
                    <td className="px-3 py-2.5 text-center font-extrabold tabular-nums text-foreground">{index + 1}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="font-extrabold tabular-nums text-primary">{departure.day}</div>
                      <div className={detailLineClass}>{departure.time || '—'}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-bold text-foreground">{getRouteLabel(trip)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-extrabold text-foreground">{getManifestCode(trip)}</td>
                    <td className="max-w-[200px] px-3 py-2.5">
                      <div className="truncate font-extrabold text-primary" title={vendorCode || vendorName}>{vendorCode || vendorName}</div>
                      <div className={`${detailLineClass} truncate`} title={[vendorName, getVehicleType(trip)].filter((value) => value && value !== '—').join(' · ')}>
                        {[vendorName, getVehicleType(trip)].filter((value) => value && value !== '—' && value !== vendorCode).join(' · ') || '—'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5"><span className={clsx('inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold', getTripStatusTone(trip))}>{getTripStatusLabel(trip)}</span></td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-extrabold text-foreground">{getPlateLabel(trip)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-center">
                      <button type="button" onClick={() => (onOpenTrip ?? onView)?.(trip)} className="font-extrabold text-primary hover:underline">
                        #{trip.id}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-extrabold tabular-nums text-foreground">
                      {formatMoney(getTripRevenueAmount(trip))}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-extrabold tabular-nums text-amber-700">
                      {formatMoney(getTripExpenseTotal(trip))}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-extrabold tabular-nums text-foreground">
                      <InlineMoneyInput
                        value={getTripPayableAmount(trip)}
                        editable={Boolean(canEditCost && onTripCostSave)}
                        label={`Cước chuyến đường trục #${trip.id}`}
                        onSave={(amount) => onTripCostSave?.(trip, amount) ?? Promise.resolve()}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-center font-extrabold tabular-nums text-foreground">
                      {waitingDays == null ? '—' : `${waitingDays} ngày`}
                    </td>
                    <td className="px-2 py-2.5">
                      <InlineTextInput
                        value={trip.vendor_payment_note}
                        editable={Boolean(canEditPaymentNote && onPaymentNoteSave)}
                        label={`Ghi chú thanh toán chuyến #${trip.id}`}
                        placeholder="Nhập ghi chú TT..."
                        onSave={(note) => onPaymentNoteSave?.(trip, note) ?? Promise.resolve()}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-center">
                      <span className={clsx('inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold leading-tight whitespace-nowrap', getVendorPaymentStatusTone(trip))}>
                        {getVendorPaymentStatusLabel(trip)}
                      </span>
                    </td>
                    {showActions && (
                      <td className="px-2 py-2.5">
                        <IncomingTripRowActions
                          trip={trip}
                          canDelete={canDelete}
                          canPay={canPay}
                          onView={onView!}
                          onEdit={onEdit!}
                          onDelete={onDelete!}
                          onPayment={onPayment!}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            </table>
            <div className="grid gap-3 p-2 md:hidden">
              {trips.map((trip, index) => (
                <IncomingTripMobileCard
                  key={trip.id}
                  trip={trip}
                  index={index}
                  canEditPaymentNote={canEditPaymentNote}
                  onPaymentNoteSave={onPaymentNoteSave}
                  onView={onView}
                  onOpenTrip={onOpenTrip}
                  onPayment={onPayment}
                />
              ))}
            </div>
          </>
        )}
      </div>
      {typeof document !== 'undefined' && horizontalRail ? createPortal(horizontalRail, document.body) : null}
    </section>
  );
}

function IncomingTripMobileCard({
  trip,
  index,
  canEditPaymentNote,
  onPaymentNoteSave,
  onView,
  onOpenTrip,
  onPayment,
}: {
  trip: IncomingTrip;
  index: number;
  canEditPaymentNote: boolean;
  onPaymentNoteSave?: (trip: IncomingTrip, note: string) => Promise<void>;
  onView?: (trip: IncomingTrip) => void;
  onOpenTrip?: (trip: IncomingTrip) => void;
  onPayment?: (trip: IncomingTrip) => void;
}) {
  return (
    <article className="rounded-xl border border-border bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={() => (onOpenTrip ?? onView)?.(trip)} className="text-left text-[13px] font-extrabold text-primary hover:underline">
            #{trip.id} · {getManifestCode(trip)}
          </button>
          <p className="mt-0.5 truncate text-[11px] font-semibold text-muted-foreground">{getRouteLabel(trip)} · {getPlateLabel(trip)}</p>
        </div>
        <span className={clsx('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold', getVendorPaymentStatusTone(trip))}>
          {getVendorPaymentStatusLabel(trip)}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-lg bg-muted/20 px-2.5 py-2"><p className="font-bold uppercase text-muted-foreground">NCC</p><p className="mt-0.5 truncate font-extrabold">{getVendorName(trip)}</p></div>
        <div className="rounded-lg bg-muted/20 px-2.5 py-2"><p className="font-bold uppercase text-muted-foreground">Cước phải trả</p><p className="mt-0.5 font-extrabold tabular-nums">{formatMoney(getTripPayableAmount(trip))}</p></div>
        <div className="rounded-lg bg-muted/20 px-2.5 py-2"><p className="font-bold uppercase text-muted-foreground">Đã trả / còn</p><p className="mt-0.5 font-extrabold tabular-nums">{formatMoney(getTripPaidAmount(trip))} / {formatMoney(Math.max(0, getTripPayableAmount(trip) - getTripPaidAmount(trip)))}</p></div>
        <div className="rounded-lg bg-muted/20 px-2.5 py-2"><p className="font-bold uppercase text-muted-foreground">Ngày chờ TT</p><p className="mt-0.5 font-extrabold">{getTripWaitingPaymentDays(trip) == null ? '—' : `${getTripWaitingPaymentDays(trip)} ngày`}</p></div>
      </div>
      <div className="mt-2">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Ghi chú TT</p>
        <InlineTextInput
          value={trip.vendor_payment_note}
          editable={Boolean(canEditPaymentNote && onPaymentNoteSave)}
          label={`Ghi chú thanh toán chuyến #${trip.id}`}
          placeholder="Nhập ghi chú TT..."
          onSave={(note) => onPaymentNoteSave?.(trip, note) ?? Promise.resolve()}
        />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2">
        <span className="text-[10px] font-semibold text-muted-foreground">STT {index + 1}</span>
        {onPayment && <button type="button" onClick={() => onPayment(trip)} className="h-8 rounded-lg bg-emerald-600 px-3 text-[11px] font-extrabold text-white">Thanh toán</button>}
      </div>
    </article>
  );
}

export function IncomingStateBlock({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex flex-1 min-h-[240px] items-center justify-center p-6">
      <div className="text-center">
        <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted/20 text-primary">
          {icon}
        </div>
        <h2 className="text-[14px] font-extrabold text-foreground">{title}</h2>
      </div>
    </div>
  );
}
