import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Loader2, Pencil, Plus, Printer, RefreshCw, Truck, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getStoredAuthUser } from '../lib/authUser';
import { defaultExpenseCategoryNames, loadExpenseCategoryNames } from '../lib/expenseCategories';
import { formatAmountInput, formatAmountInputFromNumber, formatMoney, parseAmountInput } from '../lib/formatMoney';
import DeliveryDispatchManifestDialog from './delivery/last-mile/dialogs/DeliveryDispatchManifestDialog';
import { ConfirmDialog, type ConfirmDialogState } from '../components/ui/ConfirmDialog';

interface Run {
  id: string;
  assignment_type: 'INTERNAL' | 'PARTNER';
  license_plate: string;
  driver_name: string;
  driver_id?: string | null;
  vendor_name?: string;
  planned_departure_at: string;
  departed_at?: string;
  bill_count?: number;
  package_count?: number;
  total_amount?: number;
  paid_amount?: number;
  freight?: RunExpense | null;
}

interface RunTask {
  task_key: string;
  waybill_id: string;
  waybill_code: string;
  package_count: number;
  available_packages?: number;
  receiver_name?: string;
  receiver_phone?: string;
  receiver_address?: string;
  delivery_status?: string;
  delivery_failure_reason?: string | null;
}

const expenseKinds = { FUEL: 'Nhiên liệu', ROAD: 'Vé đường', VETC: 'VETC', OTHER: 'Chi phí khác', FREIGHT: 'Cước chuyến' };
interface RunExpense {
  id: string;
  kind: keyof typeof expenseKinds;
  amount: number;
  note?: string;
  request_code?: string;
  proposal_status?: string;
  payment_request_id?: string | null;
  journal_entry_id?: string | null;
}

interface RunDetails extends Run { tasks: RunTask[]; expenses: RunExpense[] }
interface PaymentTarget { run: Run; expense?: RunExpense | null }
interface Page<T> { items: T[]; has_more: boolean }
interface Option { id: string; label: string }
interface RunOptions { trucks: Option[]; drivers: Option[]; vendors: Option[] }

const inputClass = 'h-9 w-full rounded-lg border border-border bg-white px-2.5 text-sm outline-none focus:border-primary';
const buttonClass = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 text-sm font-bold hover:bg-muted disabled:opacity-50';
const primaryClass = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-bold text-white disabled:opacity-50';
const dateTime = (date: string) => new Date(date).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const localDateTime = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 16);
const requestStatus: Record<string, string> = { PENDING_TREASURY: 'Chờ duyệt chi', PENDING_TREASURY_REVIEW: 'Chờ duyệt chi lại', APPROVED: 'Đã thanh toán', REJECTED: 'Từ chối' };

function useRunData<T>(path: string | null, revision: number) {
  const [state, setState] = useState<{ data?: T; error?: string; loading?: boolean }>({});
  useEffect(() => {
    if (!path) { setState({}); return; }
    let current = true;
    setState({ loading: true });
    void apiRequest<T>(path).then(
      (data) => { if (current) setState({ data }); },
      (error: unknown) => { if (current) setState({ error: error instanceof Error ? error.message : 'Không tải được dữ liệu.' }); },
    );
    return () => { current = false; };
  }, [path, revision]);
  return state;
}

export default function HcmDeliveryRunsPage() {
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const runId = params.get('run') || '';
  const role = Number(getStoredAuthUser()?.role_mask ?? 0);
  const manage = Boolean(role & (8 | 32 | 64));
  const load = manage || Boolean(role & (1 | 2));
  const finance = Boolean(role & (16 | 32 | 64));
  const viewCosts = finance || Boolean(role & 128);
  const [revision, setRevision] = useState(0);
  const [runPage, setRunPage] = useState(1);
  const [readyPage, setReadyPage] = useState(1);
  const [search, setSearch] = useState(params.get('q') || '');
  const [submittedSearch, setSubmittedSearch] = useState(search);
  const [selectedTasks, setSelectedTasks] = useState<Record<string, string>>(() => state?.selectedHcmTasks ?? {});
  const readySelection = Object.keys(selectedTasks);
  const [readyStatus, setReadyStatus] = useState('');
  const [targetRun, setTargetRun] = useState('');
  const [readyCounts, setReadyCounts] = useState<Record<string, string>>({});
  const [loadedCounts, setLoadedCounts] = useState<Record<string, string>>({});
  const [loadedSelection, setLoadedSelection] = useState<string[]>([]);
  const [creating, setCreating] = useState(() => manage && readySelection.length > 0);
  const [editingRun, setEditingRun] = useState<RunDetails | null>(null);
  const readySection = useRef<HTMLElement>(null);
  const createSection = useRef<HTMLElement>(null);
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<ConfirmDialogState | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<PaymentTarget | null>(null);
  const [categories, setCategories] = useState(defaultExpenseCategoryNames);

  const history = useRunData<Page<Run>>(`/delivery-runs?page=${runPage}`, revision);
  const open = useRunData<Pick<Run, 'id' | 'license_plate' | 'driver_name'>[]>(load ? '/delivery-runs/open' : null, revision);
  const selected = useRunData<RunDetails>(runId ? `/delivery-runs/${encodeURIComponent(runId)}` : null, revision);
  const ready = useRunData<Page<RunTask>>(load ? `/delivery-runs/ready?page=${readyPage}&q=${encodeURIComponent(submittedSearch)}&status=${readyStatus}` : null, revision);
  const options = useRunData<RunOptions>(creating || editingRun ? '/delivery-runs/options' : null, 0);
  const run = selected.data?.id === runId ? selected.data : undefined;
  const openRuns = open.data || [];
  const addableRuns = [...(manage && run?.departed_at ? [run] : []), ...openRuns.filter((item) => !(run?.departed_at && item.id === run.id))];
  const addRunId = addableRuns.find((item) => item.id === targetRun)?.id
    || addableRuns.find((item) => item.id === runId)?.id || (addableRuns.length === 1 ? addableRuns[0].id : '');
  useEffect(() => {
    if (!finance) return;
    let current = true;
    void loadExpenseCategoryNames().then((values) => { if (current) setCategories(values); }).catch(() => undefined);
    return () => { current = false; };
  }, [finance]);

  function selectRun(id: string, replace = false) {
    setLoadedSelection([]);
    setLoadedCounts({});
    setTargetRun(id);
    setEditingRun(null);
    setPaymentTarget(null);
    setActionError('');
    setParams(id ? { run: id } : {}, { replace });
  }

  function openPayment(target: PaymentTarget) {
    setActionError('');
    setPaymentTarget(target);
  }

  async function mutate(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await action();
      setNotice(message);
      setRevision((current) => current + 1);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Không lưu được thay đổi.');
    } finally {
      setBusy(false);
    }
  }

  function quantitiesFor(keys: string[], counts: Record<string, string>, tasks: RunTask[]) {
    return keys.flatMap((task_key) => {
      if (!(task_key in counts)) return [];
      const package_count = Number(counts[task_key]);
      const task = tasks.find((item) => item.task_key === task_key);
      const max = task?.available_packages ?? task?.package_count;
      if (!Number.isInteger(package_count) || package_count < 1 || (max != null && package_count > max)) {
        throw new Error(`Số kiện thực xếp của ${task?.waybill_code ?? selectedTasks[task_key] ?? task_key} phải từ 1${max == null ? '' : ` đến ${max}`}.`);
      }
      return [{ task_key, package_count }];
    });
  }

  const updateTasks = (release: boolean, taskKeys: string[]) => void mutate(
    async () => {
      const id = release ? runId : addRunId;
      const quantities = release ? undefined : quantitiesFor(taskKeys, readyCounts, readyItems);
      await apiRequest(`/delivery-runs/${id}/tasks${release ? '/release' : ''}`, { method: release ? 'PATCH' : 'POST', body: { task_keys: taskKeys, quantities } });
      if (release) {
        setLoadedSelection((current) => current.filter((key) => !taskKeys.includes(key)));
        setLoadedCounts((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !taskKeys.includes(key))));
      } else {
        updateReadySelection(taskKeys.map((task_key) => ({ task_key, waybill_code: '' })), false);
        setReadyCounts((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !taskKeys.includes(key))));
        setCreating(false);
        if (runId !== id) selectRun(id);
      }
    },
    release ? 'Đã gỡ hàng khỏi chuyến.' : 'Đã xếp hàng lên chuyến.',
  );
  const canEditQuantities = Boolean(load && run && !run.departed_at);
  const canChangeTasks = Boolean(run && (canEditQuantities || manage));
  const releasableKeys = run?.tasks.filter((task) => !run.departed_at || ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'].includes(task.delivery_status ?? '')).map((task) => task.task_key) ?? [];
  const selectedReleases = loadedSelection.filter((key) => releasableKeys.includes(key));
  const toggle = (keys: string[], id: string) => keys.includes(id) ? keys.filter((key) => key !== id) : [...keys, id];
  const readyItems = ready.data?.items ?? [];
  const unsavedCounts = run?.tasks.filter((task) => task.task_key in loadedCounts && Number(loadedCounts[task.task_key]) !== task.package_count) || [];

  function saveLoadedQuantity(key: string) {
    if (!run) return;
    void mutate(async () => {
      const quantities = quantitiesFor([key], loadedCounts, run.tasks);
      await apiRequest(`/delivery-runs/${run.id}/tasks`, { method: 'POST', body: { task_keys: [key], quantities } });
      setLoadedCounts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }, 'Đã lưu số kiện thực xếp.');
  }

  function updateReadySelection(tasks: Pick<RunTask, 'task_key' | 'waybill_code'>[], checked: boolean) {
    setSelectedTasks((current) => {
      const next = { ...current };
      for (const { task_key, waybill_code } of tasks) {
        if (checked) next[task_key] = waybill_code;
        else delete next[task_key];
      }
      return next;
    });
  }

  function showReadyTasks() {
    readySection.current?.scrollIntoView({ block: 'start' });
    readySection.current?.querySelector('input')?.focus({ preventScroll: true });
  }

  function releaseTasks(keys: string[]) {
    if (!run?.departed_at) { updateTasks(true, keys); return; }
    setConfirm({
      title: 'Nhả đơn khỏi chuyến đã bàn giao',
      message: `Nhả ${keys.length} dòng khỏi bảng kê. Hàng đang giao sẽ về danh sách chờ xếp xe. Kết quả đã báo phát vẫn được giữ.`,
      confirmLabel: 'Nhả đơn', onConfirm: () => { setConfirm(null); updateTasks(true, keys); },
    });
  }

  return <div className="space-y-3 p-1">
    <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-white p-4">
      <div><h1 className="text-lg font-black">Chuyến giao HCM</h1><Link to="/nhiem-vu-giao-hang" className="text-sm font-semibold text-primary">Nhiệm vụ giao hàng</Link></div>
      <div className="flex gap-2">
        {load && <button className={buttonClass} onClick={showReadyTasks}>Chọn thêm đơn</button>}
        <button className={buttonClass} onClick={() => setRevision((current) => current + 1)} aria-label="Tải lại"><RefreshCw size={15} /></button>
        {manage && <button className={primaryClass} disabled={busy} onClick={() => setCreating((open) => !open)}>{creating ? <X size={15} /> : <Plus size={15} />} {creating ? 'Đóng form' : 'Tạo chuyến'}</button>}
      </div>
    </header>
    {actionError && !paymentTarget && <p role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle size={16} />{actionError}</p>}
    {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {creating && <section ref={createSection} className="rounded-2xl border bg-white p-4">
      <LoadingNote state={options} />
      {options.data && <CreateRunForm options={options.data} busy={busy || readySelection.length > 100} selectedCount={readySelection.length} onSubmit={(body) => void mutate(async () => {
        const quantities = quantitiesFor(readySelection, readyCounts, readyItems);
        const created = await apiRequest<{ id: string }>('/delivery-runs', { method: 'POST', body: { ...body, task_keys: readySelection, quantities } });
        setSelectedTasks({});
        setReadyCounts({});
        setCreating(false);
        setRunPage(1);
        selectRun(created.id, true);
      }, 'Đã tạo chuyến giao HCM.')} />}
    </section>}
    <section className="overflow-hidden rounded-2xl border border-border bg-white">
      <h2 className="border-b px-4 py-3 text-sm font-black">Tất cả chuyến xe HCM</h2>
      <LoadingNote state={history} />
      {history.data && <><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>{['Chuyến', 'Xe / tài xế', 'Giờ dự kiến', 'Đơn · kiện', 'Trạng thái', ...(viewCosts ? ['Chi phí · đã chi', 'Cước chuyến', 'Thanh toán cước'] : [])].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead>
        <tbody className="divide-y">{history.data.items.map((item) => <tr key={item.id} className={runId === item.id ? 'bg-primary/5' : undefined}>
          <td className="px-3 py-2"><button onClick={() => selectRun(item.id)} className="font-black text-primary underline">HCM #{item.id}</button></td>
          <td className="px-3 py-2 font-semibold">{item.license_plate} · {item.driver_name}<span className="block text-xs font-normal text-muted-foreground">{item.assignment_type === 'INTERNAL' ? 'Nội bộ' : item.vendor_name || 'Đối tác'}</span></td>
          <td className="px-3 py-2">{dateTime(item.planned_departure_at)}</td><td className="px-3 py-2">{item.bill_count} · {item.package_count}</td>
          <td className="px-3 py-2">{item.departed_at ? 'Đã bàn giao' : 'Đang xếp xe'}</td>
          {viewCosts && <>
            <td className="px-3 py-2 tabular-nums whitespace-nowrap">{formatMoney(item.total_amount ?? 0)} · {formatMoney(item.paid_amount ?? 0)}</td>
            <td className="px-3 py-2 tabular-nums whitespace-nowrap">{item.freight ? formatMoney(item.freight.amount) : '—'}</td>
            <td className="px-3 py-2">
              {item.freight ? <ExpensePaymentStatus expense={item.freight} onPropose={finance ? () => openPayment({ run: item, expense: item.freight }) : undefined} busy={busy} />
                : item.assignment_type === 'PARTNER' && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Chưa nhập cước</span>
                  {finance && <button type="button" className={buttonClass} disabled={busy} onClick={() => openPayment({ run: item })}>Nhập cước và đề nghị</button>}
                </div>}
            </td>
          </>}
        </tr>)}</tbody>
      </table></div>
      {!history.data.items.length && <p className="p-4 text-sm text-muted-foreground">Chưa có chuyến giao HCM.</p>}
      <Pager page={runPage} more={history.data.has_more} change={setRunPage} /></>}
    </section>
    {runId && <section className="space-y-3 rounded-2xl border border-border bg-white p-4">
      <LoadingNote state={selected} />
      {run && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-black">HCM #{run.id} · {run.license_plate} · {run.driver_name} · {run.tasks.reduce((sum, task) => sum + task.package_count, 0)} kiện</h2>
          <div className="flex flex-wrap gap-2">
            {manage && <button className={buttonClass} disabled={busy} onClick={() => setEditingRun(editingRun ? null : run)}><Pencil size={15} /> Sửa chuyến</button>}
            {canChangeTasks && selectedReleases.length > 0 && <button className={buttonClass} disabled={busy} onClick={() => releaseTasks(selectedReleases)}>Nhả {selectedReleases.length} dòng</button>}
            {canChangeTasks && <button className={buttonClass} onClick={() => { setTargetRun(run.id); showReadyTasks(); }}><Plus size={15} /> Thêm đơn vào chuyến</button>}
            <button className={buttonClass} disabled={!run.tasks.length} onClick={() => setPrinting(true)}><Printer size={15} /> In bảng kê</button>
            {manage && !run.departed_at && <button className={primaryClass} disabled={busy || !run.tasks.length || unsavedCounts.length > 0} onClick={() => setConfirm({
              title: 'Bàn giao chuyến xe', message: `Bàn giao ${run.tasks.length} dòng hàng cho ${run.driver_name}?`,
              confirmLabel: 'Bàn giao', onConfirm: () => { setConfirm(null); return mutate(() => apiRequest(`/delivery-runs/${run.id}/handover`, { method: 'PATCH' }), 'Đã bàn giao chuyến.'); },
            })}><Truck size={15} /> Bàn giao</button>}
          </div>
        </div>
        {editingRun?.id === run.id && <EditRunForm run={editingRun} drivers={options.data?.drivers ?? []} canEditFreight={viewCosts} busy={busy}
          onCancel={() => setEditingRun(null)} onSave={(body) => void mutate(async () => {
            await apiRequest(`/delivery-runs/${run.id}`, { method: 'PATCH', body });
            setEditingRun(null);
          }, 'Đã lưu thông tin chuyến.')} />}
        <TaskTable tasks={run.tasks} selected={selectedReleases} onToggle={canChangeTasks ? (key) => setLoadedSelection(toggle(loadedSelection, key)) : undefined}
          onAll={canChangeTasks ? () => setLoadedSelection(selectedReleases.length === releasableKeys.length ? [] : releasableKeys) : undefined}
          onAction={canChangeTasks ? (key) => releaseTasks([key]) : undefined} actionLabel="Nhả đơn" busy={busy}
          canActOnTask={(task) => releasableKeys.includes(task.task_key)}
          quantities={loadedCounts} onQuantity={canEditQuantities ? (key, value) => setLoadedCounts((current) => ({ ...current, [key]: value })) : undefined}
          onSaveQuantity={canEditQuantities ? saveLoadedQuantity : undefined} />
        {canEditQuantities && unsavedCounts.length > 0 && <p role="status" className="text-sm text-amber-700">Lưu số kiện đã sửa trước khi bàn giao.</p>}
        {!run.tasks.length && <p className="text-sm text-muted-foreground">Chuyến chưa có hàng.</p>}
        {(viewCosts || manage) && <div className="space-y-3 border-t pt-3">
          <h3 className="text-sm font-black">Chi phí chuyến</h3>
          {run.expenses.map((expense) => <div key={expense.id} className="flex flex-wrap items-center gap-3 border-b py-2 text-sm">
            <span className="font-bold">{expenseKinds[expense.kind]}</span><span>{formatMoney(expense.amount)}</span><span>{expense.note}</span>
            <ExpensePaymentStatus expense={expense} onPropose={finance ? () => openPayment({ run, expense }) : undefined} busy={busy} />
          </div>)}
          {(manage || finance) && <ExpenseForm busy={busy} onSubmit={(body) => mutate(() => apiRequest(`/delivery-runs/${run.id}/expenses`, { method: 'POST', body }), 'Đã ghi chi phí chuyến.')} />}
        </div>}
      </>}
    </section>}
    {load && <section ref={readySection} className="space-y-3 rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto font-black">Đơn xếp xe</h2>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setSubmittedSearch(search); setReadyPage(1); }}>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Mã bill, người nhận, SĐT" aria-label="Tìm vận đơn chờ xếp xe" className={inputClass} /><button className={buttonClass}>Tìm</button>
        </form>
        <select className={`${inputClass} w-auto`} aria-label="Trạng thái đơn xếp xe" value={readyStatus} onChange={(event) => { setReadyStatus(event.target.value); setReadyPage(1); }}>
          <option value="">Tất cả đơn xếp xe</option>
          <option value="AT_DEST_HUB">Chờ xếp xe</option>
          <option value="DELIVERED">Đã giao · bổ sung chuyến</option>
        </select>
      </div>
      {readySelection.length > 0 && <div className="space-y-2 rounded-lg bg-primary/5 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <strong>Đã chọn {readySelection.length} dòng</strong>
          <button type="button" disabled={busy} onClick={() => { setSelectedTasks({}); setReadyCounts({}); }} className="font-bold text-primary underline disabled:opacity-50">Bỏ chọn tất cả</button>
          {readySelection.length > 100 && <span role="status" className="text-amber-700">Chọn tối đa 100 dòng mỗi lần.</span>}
        </div>
        <ul className="flex max-h-32 flex-wrap gap-1.5 overflow-auto">
          {readySelection.map((key) => <li key={key}><button type="button" disabled={busy} className="inline-flex items-center gap-1 rounded border border-border bg-white px-2 py-1 text-xs"
            aria-label={`Bỏ chọn ${selectedTasks[key]} (${key})`} onClick={() => updateReadySelection([{ task_key: key, waybill_code: selectedTasks[key] }], false)}>
            {selectedTasks[key]}{key.startsWith('split:') ? ` · phần #${key.slice(6)}` : ''}<X size={13} />
          </button></li>)}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          {addableRuns.length > 0 && <>
            <select aria-label="Chuyến HCM để thêm đơn" className={`${inputClass} w-auto max-w-full`} value={addRunId} disabled={busy} onChange={(event) => setTargetRun(event.target.value)}>
              <option value="">Chọn chuyến để thêm đơn</option>
              {addableRuns.map((item) => <option key={item.id} value={item.id}>HCM #{item.id} · {item.license_plate} · {item.driver_name}{run?.id === item.id && run.departed_at ? ' · Đã bàn giao' : ''}</option>)}
            </select>
            <button type="button" className={primaryClass} disabled={busy || !addRunId || readySelection.length > 100}
              onClick={() => updateTasks(false, readySelection)}><Plus size={15} /> Thêm vào chuyến ({readySelection.length})</button>
          </>}
          {run?.departed_at && addRunId === run.id && <span className="text-xs text-muted-foreground">Đơn đang chờ giao sẽ được bàn giao ngay khi thêm.</span>}
          {manage && <button type="button" className={buttonClass} disabled={busy} onClick={() => {
            setCreating(true);
            requestAnimationFrame(() => createSection.current?.scrollIntoView({ block: 'start' }));
          }}>Về form tạo chuyến</button>}
          <LoadingNote state={open} />
          {open.data?.length === 0 && !addableRuns.length && <span className="text-xs text-muted-foreground">Chưa có chuyến đang xếp xe.</span>}
        </div>
      </div>}
      <LoadingNote state={ready} />
      {ready.data && <><TaskTable tasks={readyItems} selected={readySelection}
        onToggle={(key) => updateReadySelection(readyItems.filter((task) => task.task_key === key), !selectedTasks[key])}
        onAll={() => updateReadySelection(readyItems, !readyItems.every((task) => selectedTasks[task.task_key]))}
        onAction={addRunId && !creating ? (key) => updateTasks(false, [key]) : undefined} actionLabel="Thêm" busy={busy}
        quantities={readyCounts} onQuantity={(key, value) => setReadyCounts((current) => ({ ...current, [key]: value }))} />
      {!readyItems.length && <p className="text-sm text-muted-foreground">Chưa có vận đơn phù hợp.</p>}
      <Pager page={readyPage} more={ready.data.has_more} change={setReadyPage} /></>}
    </section>}
    {run && printing && <DeliveryDispatchManifestDialog open showPricing={false} onClose={() => setPrinting(false)} runInfo={{ code: `BKPHAT-HCM-${run.id}`, departure: run.departed_at || run.planned_departure_at }} waybills={run.tasks.map((task) => ({
      id: task.waybill_id, task_id: task.task_key, waybill_code: task.waybill_code, current_state: task.delivery_status || 'AT_DEST_HUB',
      package_count: task.package_count, receiver_info: task.receiver_name, receiver_phone: task.receiver_phone, receiver_address: task.receiver_address,
      delivery_assignment_type: run.assignment_type, last_mile_driver_name: run.driver_name, last_mile_license_plate: run.license_plate, dest_hub: { id: 'HCM', code: 'HCM' },
    }))} />}
    <ConfirmDialog dialog={confirm} onClose={() => setConfirm(null)} />
    {paymentTarget && <RunPaymentProposalDialog target={paymentTarget} categories={categories} busy={busy} error={actionError}
      onClose={() => { setActionError(''); setPaymentTarget(null); }} onSubmit={(body) => void mutate(async () => {
        const { run: item, expense } = paymentTarget;
        const path = !expense || expense.kind === 'FREIGHT' ? 'freight' : `expenses/${expense.id}`;
        await apiRequest(`/delivery-runs/${item.id}/${path}/proposal`, { method: 'POST', body });
        setPaymentTarget(null);
      }, 'Đã gửi đề nghị. Chờ Thủ quỹ duyệt chi.')} />}
  </div>;
}

function ExpensePaymentStatus({ expense, onPropose, busy }: { expense: RunExpense; onPropose?: () => void; busy: boolean }) {
  const status = expense.journal_entry_id ? 'Đã thanh toán' : requestStatus[expense.proposal_status || ''] || (expense.request_code ? 'Chờ duyệt chi' : 'Chưa thanh toán');
  return <div className="flex flex-wrap items-center gap-2">
    <span className={`text-xs font-semibold ${status === 'Đã thanh toán' ? 'text-emerald-700' : status === 'Từ chối' ? 'text-red-700' : 'text-muted-foreground'}`}>{status}</span>
    {expense.request_code && <Link className="text-xs font-bold text-primary underline" to={`/finance/payment-requests?q=${encodeURIComponent(expense.request_code)}`}>{expense.request_code}</Link>}
    {!expense.request_code && !expense.journal_entry_id && onPropose && <button type="button" className={buttonClass} disabled={busy} onClick={onPropose}>Đề nghị thanh toán</button>}
  </div>;
}

function RunPaymentProposalDialog({ target, categories, busy, error, onClose, onSubmit }: {
  target: PaymentTarget;
  categories: string[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (body: { amount?: number; cost_category: FormDataEntryValue | null; note: FormDataEntryValue | null }) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState('');
  const { run, expense } = target;
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return createPortal(<dialog ref={dialog} aria-labelledby="hcm-payment-proposal-title" onClose={onClose}
    onCancel={(event) => { if (busy) event.preventDefault(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-border bg-white shadow-2xl backdrop:bg-slate-950/45">
    <form className="space-y-3 p-5" onSubmit={(event) => {
      event.preventDefault();
      if (busy) return;
      const values = new FormData(event.currentTarget);
      onSubmit({ amount: expense ? undefined : parseAmountInput(amount), cost_category: values.get('category'), note: values.get('note') });
    }}>
      <h2 id="hcm-payment-proposal-title" className="font-black">Đề nghị thanh toán · HCM #{run.id}</h2>
      <p className="text-sm">{expenseKinds[expense?.kind ?? 'FREIGHT']}{expense ? ` · ${formatMoney(expense.amount)}` : ''}{run.vendor_name ? ` · ${run.vendor_name}` : ''}</p>
      {!expense && <label className="block text-xs font-bold">Cước chuyến (đ)<input className={inputClass} required inputMode="numeric" value={amount} onChange={(event) => setAmount(formatAmountInput(event.target.value))} /></label>}
      <label className="block text-xs font-bold">Mục hạch toán<select name="category" required className={inputClass}>
        <option value="">Chọn mục hạch toán</option>{categories.map((category) => <option key={category}>{category}</option>)}
      </select></label>
      <label className="block text-xs font-bold">Ghi chú<input className={inputClass} name="note" maxLength={1000} /></label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass} disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button>
        <button type="submit" className={primaryClass} disabled={busy || (!expense && !parseAmountInput(amount))}>{busy ? 'Đang gửi…' : 'Gửi đề nghị'}</button>
      </div>
    </form>
  </dialog>, document.body);
}

function LoadingNote({ state }: { state: { error?: string; loading?: boolean } }) {
  if (state.error) return <p role="alert" className="p-3 text-sm text-red-700">{state.error}</p>;
  return state.loading ? <p role="status" className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2 className="animate-spin" size={15} /> Đang tải…</p> : null;
}

function Pager({ page, more, change }: { page: number; more: boolean; change: (page: number) => void }) {
  return <div className="flex items-center justify-end gap-2 px-3 py-2 text-sm"><button className={buttonClass} disabled={page === 1} onClick={() => change(page - 1)}>Trang trước</button><span>Trang {page}</span><button className={buttonClass} disabled={!more} onClick={() => change(page + 1)}>Trang sau</button></div>;
}

function TaskTable({ tasks, selected, onToggle, onAll, onAction, actionLabel, busy, quantities, onQuantity, onSaveQuantity, canActOnTask }: {
  tasks: RunTask[]; selected: string[]; onToggle?: (key: string) => void; onAll?: () => void; onAction?: (key: string) => void; actionLabel: string; busy: boolean;
  quantities: Record<string, string>; onQuantity?: (key: string, value: string) => void; onSaveQuantity?: (key: string) => void;
  canActOnTask?: (task: RunTask) => boolean;
}) {
  if (!tasks.length) return null;
  const selectable = canActOnTask ? tasks.filter(canActOnTask) : tasks;
  return <div className="overflow-x-auto"><table className="w-full min-w-[580px] text-left text-sm">
    <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>
      {onToggle && <th className="px-3 py-2"><input type="checkbox" aria-label="Chọn tất cả trên trang" checked={selectable.length > 0 && selectable.every((task) => selected.includes(task.task_key))} onChange={onAll} disabled={busy || !selectable.length} /></th>}
      <th className="px-3 py-2">Mã bill</th><th className="px-3 py-2">Người nhận</th><th className="px-3 py-2">Địa chỉ</th><th className="px-3 py-2">Kiện thực xếp</th><th className="px-3 py-2">Trạng thái giao</th>{onAction && <th className="px-3 py-2">Thao tác</th>}
    </tr></thead>
    <tbody className="divide-y">{tasks.map((task) => <tr key={task.task_key}>
      {onToggle && <td className="px-3 py-2"><input aria-label={`Chọn ${task.waybill_code} (${task.task_key})`} type="checkbox" checked={selected.includes(task.task_key)} disabled={busy || canActOnTask?.(task) === false} onChange={() => onToggle(task.task_key)} /></td>}
      <td className="px-3 py-2 font-bold">{task.waybill_code}{task.task_key.startsWith('split:') && <span className="block text-xs font-normal text-muted-foreground">Phần kiện #{task.task_key.slice(6)}</span>}
      </td>
      <td className="px-3 py-2">{[task.receiver_name, task.receiver_phone].filter(Boolean).join(' · ')}</td><td className="px-3 py-2">{task.receiver_address}</td>
      <td className="px-3 py-2">
        {onQuantity && (onSaveQuantity || selected.includes(task.task_key)) ? <div className="flex flex-wrap items-center gap-2">
          <input type="number" min={1} max={task.available_packages ?? task.package_count} step={1} disabled={busy}
            aria-label={`Số kiện thực xếp ${task.waybill_code} (${task.task_key})`}
            className="h-9 w-20 rounded-lg border border-primary/30 bg-primary/5 px-2 text-right font-bold tabular-nums"
            value={quantities[task.task_key] ?? task.package_count} onChange={(event) => onQuantity(task.task_key, event.target.value)} />
          <span className="text-xs text-muted-foreground">/ {task.available_packages ?? task.package_count}</span>
          {onSaveQuantity && quantities[task.task_key] != null && Number(quantities[task.task_key]) !== task.package_count &&
            <button type="button" className={buttonClass} disabled={busy} onClick={() => onSaveQuantity(task.task_key)}>Lưu số kiện</button>}
        </div> : task.package_count}
      </td>
      <td className="px-3 py-2"><TaskDeliveryStatus task={task} /></td>
      {onAction && <td className="px-3 py-2">{canActOnTask?.(task) !== false && <button className={buttonClass} disabled={busy} onClick={() => onAction(task.task_key)}>{actionLabel}</button>}</td>}
    </tr>)}</tbody>
  </table></div>;
}

function TaskDeliveryStatus({ task }: { task: RunTask }) {
  if (task.delivery_status === 'DELIVERED') return <span className="font-semibold text-emerald-700">Giao thành công</span>;
  if (task.delivery_status === 'RETURNED') return <div className="min-w-36 max-w-72 text-red-700">
    <span className="font-semibold">Giao không thành công</span>
    <p className="break-words text-xs">{task.delivery_failure_reason || 'Chưa có lý do ghi nhận'}</p>
  </div>;
  if (task.delivery_status === 'OUT_FOR_DELIVERY') return <span className="font-semibold text-amber-700">Đang giao</span>;
  if (task.delivery_status === 'ARRIVED' || task.delivery_status === 'AT_DEST_HUB') return <span>Chờ giao</span>;
  return <span className="text-muted-foreground">—</span>;
}

function EditRunForm({ run, drivers, canEditFreight, busy, onCancel, onSave }: {
  run: RunDetails; drivers: Option[]; canEditFreight: boolean; busy: boolean; onCancel: () => void;
  onSave: (body: { driver_name?: string; driver_id?: string | null; freight?: number }) => void;
}) {
  const freightExpense = run.expenses.find((expense) => expense.kind === 'FREIGHT');
  const freightLocked = Boolean(freightExpense?.payment_request_id || freightExpense?.journal_entry_id || freightExpense?.request_code);
  const initialFreight = formatAmountInputFromNumber(freightExpense?.amount ?? 0);
  const [name, setName] = useState(run.driver_name);
  const [driverId, setDriverId] = useState(run.driver_id || '');
  const [freight, setFreight] = useState(initialFreight);
  const driverChanged = name.trim() !== run.driver_name || driverId !== (run.driver_id || '');
  const freightChanged = canEditFreight && !freightLocked && freight !== initialFreight
    && parseAmountInput(freight) !== Number(freightExpense?.amount ?? 0);
  return <form className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-muted/20 p-3" onSubmit={(event) => {
    event.preventDefault();
    onSave({ ...(driverChanged ? { driver_name: name.trim(), driver_id: driverId || null } : {}), ...(freightChanged ? { freight: parseAmountInput(freight) } : {}) });
  }}>
    {run.assignment_type === 'INTERNAL' && <label className="text-xs font-bold">Tài xế nội bộ
      <select className={inputClass} value={driverId} onChange={(event) => {
        setDriverId(event.target.value);
        const driver = drivers.find((item) => item.id === event.target.value);
        if (driver) setName(driver.label);
      }} disabled={busy}>
        <option value="">Nhập tên tài xế</option>
        {driverId && !drivers.some((driver) => driver.id === driverId) && <option value={driverId}>{run.driver_name}</option>}
        {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.label}</option>)}
      </select>
    </label>}
    <label className="text-xs font-bold">Tên tài xế<input className={inputClass} value={name} required maxLength={255} disabled={busy} onChange={(event) => setName(event.target.value)} /></label>
    {canEditFreight && <label className="text-xs font-bold">Cước chuyến (đ)
      <input className={inputClass} value={freight} inputMode="numeric" placeholder="0" disabled={busy || freightLocked}
        onChange={(event) => setFreight(formatAmountInput(event.target.value))} />
      {freightLocked && <span className="block text-muted-foreground">Đã có đề nghị chi hoặc đã ghi sổ</span>}
    </label>}
    <button className={primaryClass} disabled={busy || !name.trim() || (!driverChanged && !freightChanged)}>Lưu chuyến</button>
    <button type="button" className={buttonClass} onClick={onCancel} disabled={busy}>Hủy</button>
  </form>;
}

function CreateRunForm({ options, busy, selectedCount, onSubmit }: { options: RunOptions; busy: boolean; selectedCount: number; onSubmit: (data: Record<string, unknown>) => void }) {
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
      planned_departure_at: `${values.get('departure')}:00+07:00`, freight: internal ? undefined : parseAmountInput(freight) });
  }
  return <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
    <label className="text-xs font-bold">Loại xe<select className={inputClass} value={kind} onChange={(event) => setKind(event.target.value)}><option value="INTERNAL">Nội bộ</option><option value="PARTNER">Đối tác</option></select></label>
    {internal ? <><label className="text-xs font-bold">Xe nội bộ<select className={inputClass} value={truck} onChange={(event) => setTruck(event.target.value)}><option value="">Nhập biển số</option>{options.trucks.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
      <label className="text-xs font-bold">Tài xế nội bộ<select className={inputClass} value={driver} onChange={(event) => setDriver(event.target.value)}><option value="">Nhập tên tài xế</option>{options.drivers.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label></>
      : <label className="text-xs font-bold">Nhà cung cấp<select className={inputClass} name="vendor" required><option value="">Chọn đối tác</option>{options.vendors.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>}
    {(!internal || !truck) && <label className="text-xs font-bold">Biển số<input className={inputClass} required name="license_plate" maxLength={32} /></label>}
    {(!internal || !driver) && <label className="text-xs font-bold">Tài xế<input className={inputClass} required name="driver_name" maxLength={255} /></label>}
    <label className="text-xs font-bold">Giờ đi dự kiến<input className={inputClass} type="datetime-local" name="departure" defaultValue={localDateTime()} required /></label>
    {!internal && <label className="text-xs font-bold">Cước đối tác (đ)<input className={inputClass} value={freight} onChange={(event) => setFreight(formatAmountInput(event.target.value))} inputMode="numeric" /></label>}
    <button className={primaryClass} disabled={busy}>Tạo chuyến{selectedCount > 0 ? ` · ${selectedCount} dòng` : ''}</button>
  </form>;
}

function ExpenseForm({ busy, onSubmit }: { busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<void> }) {
  const [amount, setAmount] = useState('');
  return <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    void onSubmit({ kind: form.get('kind'), amount: parseAmountInput(amount), note: form.get('note') });
  }}>
    <label className="text-xs font-bold">Loại chi phí<select name="kind" className={inputClass}>{Object.entries(expenseKinds).filter(([key]) => key !== 'FREIGHT').map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
    <label className="text-xs font-bold">Số tiền (đ)<input className={inputClass} required inputMode="numeric" value={amount} onChange={(event) => setAmount(formatAmountInput(event.target.value))} /></label>
    <label className="text-xs font-bold">Ghi chú<input className={inputClass} name="note" maxLength={1000} /></label>
    <button className={buttonClass} disabled={busy || !parseAmountInput(amount)}>Thêm chi phí</button>
  </form>;
}
