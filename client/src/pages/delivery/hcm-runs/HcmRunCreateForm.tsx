import { useState, type FormEvent } from 'react';
import { formatAmountInput, parseAmountInput } from '../../../lib/formatMoney';
import { fromHcmDepartureInput, toHcmDepartureInput } from './hcmRunDeparture';

interface Option { id: string; label: string }
export interface RunOptions { trucks: Option[]; drivers: Option[]; vendors: Option[] }

const inputClass = 'h-9 w-full rounded-lg border border-border bg-white px-2.5 text-sm outline-none focus:border-primary';
const primaryClass = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-bold text-white disabled:opacity-50';

export default function HcmRunCreateForm({ options, busy, selectedCount, onSubmit }: { options: RunOptions; busy: boolean; selectedCount: number; onSubmit: (data: Record<string, unknown>) => void }) {
  const [kind, setKind] = useState('INTERNAL');
  const [freight, setFreight] = useState('');
  const [truck, setTruck] = useState('');
  const [driver, setDriver] = useState('');
  const internal = kind === 'INTERNAL';
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    onSubmit({ assignment_type: kind, truck_id: internal && truck ? truck : undefined,
      driver_id: internal && driver ? driver : undefined, vendor_id: internal ? undefined : values.get('vendor'),
      driver_name: values.get('driver_name') || undefined, license_plate: values.get('license_plate') || undefined,
      planned_departure_at: fromHcmDepartureInput(String(values.get('departure'))), freight: internal ? undefined : parseAmountInput(freight) });
  }
  return <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
    <label className="text-xs font-bold">Loại xe<select className={inputClass} value={kind} onChange={(event) => setKind(event.target.value)}><option value="INTERNAL">Nội bộ</option><option value="PARTNER">Đối tác</option></select></label>
    {internal ? <><label className="text-xs font-bold">Xe nội bộ<select className={inputClass} value={truck} onChange={(event) => setTruck(event.target.value)}><option value="">Nhập biển số</option>{options.trucks.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      <label className="text-xs font-bold">Tài xế nội bộ<select className={inputClass} value={driver} onChange={(event) => setDriver(event.target.value)}><option value="">Nhập tên tài xế</option>{options.drivers.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label></>
      : <label className="text-xs font-bold">Nhà cung cấp<select className={inputClass} name="vendor" required><option value="">Chọn đối tác</option>{options.vendors.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>}
    {(!internal || !truck) && <label className="text-xs font-bold">Biển số<input className={inputClass} required name="license_plate" maxLength={32} /></label>}
    {(!internal || !driver) && <label className="text-xs font-bold">Tài xế<input className={inputClass} required name="driver_name" maxLength={255} /></label>}
    <label className="text-xs font-bold">Giờ đi dự kiến<input className={inputClass} type="datetime-local" name="departure" defaultValue={toHcmDepartureInput(new Date())} required /></label>
    {!internal && <label className="text-xs font-bold">Cước đối tác (đ)<input className={inputClass} value={freight} onChange={(event) => setFreight(formatAmountInput(event.target.value))} inputMode="numeric" /></label>}
    <button className={primaryClass} disabled={busy}>Tạo chuyến{selectedCount > 0 ? ` · ${selectedCount} dòng` : ''}</button>
  </form>;
}
