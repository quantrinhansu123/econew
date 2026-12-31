import UpdateDeliveryStatusDialog, { type StatusTarget } from './delivery/last-mile/dialogs/UpdateDeliveryStatusDialog';
import type { LastMileWaybill } from './delivery/last-mile/types';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Loader2, Pencil, Plus, Printer, RefreshCw, Trash2, Truck, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getStoredAuthUser } from '../lib/authUser';
import { defaultExpenseCategoryNames, loadExpenseCategoryNames } from '../lib/expenseCategories';
import { formatAmountInput, formatAmountInputFromNumber, formatMoney, parseAmountInput } from '../lib/formatMoney';
import DeliveryDispatchManifestDialog from './delivery/last-mile/dialogs/DeliveryDispatchManifestDialog';
import { ConfirmDialog, type ConfirmDialogState } from '../components/ui/ConfirmDialog';
import HcmRunCreateForm, { type RunOptions } from './delivery/hcm-runs/HcmRunCreateForm';
import { formatRunTimestamp, fromHcmDepartureInput, toHcmDepartureInput } from './delivery/hcm-runs/hcmRunDeparture';
import { RowActionsMenu, RowActionsMenuItem } from '../components/ui/RowActionsMenu';

const codLabels = {
  NONE: 'Không phải thu', UNCONFIRMED: 'Chưa xác nhận', PARTIAL: 'Đã xác nhận một phần',
  CONFIRMED: 'Đã xác nhận đủ', MISMATCH: 'Cần đối chiếu',
};
type CodStatus = keyof typeof codLabels;
const codColors: Record<CodStatus, string> = {
  NONE: 'text-slate-500', UNCONFIRMED: 'text-amber-800', PARTIAL: 'text-blue-700',
  CONFIRMED: 'text-emerald-700', MISMATCH: 'text-red-700',
};

interface Run {
  created_at?: string;
  updated_at?: string | null;
  cod_status?: CodStatus;
  driver_due?: number | string;
  cod_confirmed?: number | string;
  cod_allocated?: boolean;
  run_status?: string;
  expense_status?: string;
  freight_status?: string;
  proposals?: string[];
  receivable?: number;
  payable?: number;
  remaining?: number;
  id: string;
  assignment_type: 'INTERNAL' | 'PARTNER';
  license_plate: string;
  driver_name: string;
  driver_id?: string | null;
  vendor_name?: string;
  planned_departure_at: string;
  departed_at?: string;
  loading_started_at?: string;
  delivered_count?: number;
  failed_count?: number;
  bill_count?: number;
  package_count?: number;
  total_amount?: number;
  paid_amount?: number;
  freight?: RunExpense | null;
}

interface RunTask extends Partial<LastMileWaybill> {
  task_key: string;
  waybill_id: string;
  waybill_code: string;
  package_count: number;
  available_packages?: number;
  review_reason?: string | null;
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

interface RunDetails extends Run { manifest_note?: string | null; tasks: RunTask[]; expenses: RunExpense[] }
interface PaymentTarget { run: Run; expense?: RunExpense | null }
interface Page<T> { items: T[]; has_more: boolean }
interface HistoryPage extends Page<Run> {
  total: number;
  total_receivable?: number;
  total_driver_due?: number | string;
  total_cod_confirmed?: number | string;
  total_payable?: number;
  total_remaining?: number;
}
const statusLabels: Record<string,string> = { PLANNED:'Lập kế hoạch', LOADING:'Đang xếp xe', HANDED:'Đã bàn giao' };
const paidLabels: Record<string,string> = { NONE:'Chưa nhập',UNPAID:'Chưa chi',PARTIAL:'Chi một phần',PAID:'Đã chi' };
const filtersBlank = { q:'',run:'',vehicle:'',vendor:'',cod_status:'',from:'',to:'',bill:'',status:'',expense_status:'',freight_status:'',proposal:'' };
interface Option { id: string; label: string }

const inputClass = 'h-9 w-full rounded-lg border border-border bg-white px-2.5 text-sm outline-none focus:border-primary';
const buttonClass = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 text-sm font-bold hover:bg-muted disabled:opacity-50';
const primaryClass = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-bold text-white disabled:opacity-50';
const dateTime = (date: string) => new Date(date).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const requestStatus: Record<string, string> = { PENDING_TREASURY: 'Chờ duyệt chi', PENDING_TREASURY_REVIEW: 'Chờ duyệt chi lại', APPROVED: 'Đã thanh toán', REJECTED: 'Từ chối' };
const proposalOptions = { NONE:'Chưa đề nghị', ...requestStatus };
const proposalLabels = (item:Run) => item.proposals?.map(status=>status==='NONE'?'Chưa đề nghị':requestStatus[status] || status).join(' · ') || '—';
const canEditExpense = (expense: RunExpense) => !expense.journal_entry_id && (!expense.request_code || expense.proposal_status === 'REJECTED');

function useRunData<T>(path: string | null, revision: number): { data?: T; error?: string; loading?: boolean } {
  const [result, setResult] = useState<{ path: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    let current = true;
    void apiRequest<T>(path).then(
      (data) => { if (current) setResult({ path, revision, data }); },
      (error: unknown) => {
        if (current) setResult({ path, revision, error: error instanceof Error ? error.message : 'Không tải được dữ liệu.' });
      },
    );
    return () => { current = false; };
  }, [path, revision]);
  if (!path) return {};
  return result?.path === path && result.revision === revision ? result : { loading: true };
}

export default function HcmDeliveryRunsPage() {
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const runId = params.get('run') || '';
  const role = Number(getStoredAuthUser()?.role_mask ?? 0);
  const manage = Boolean(role & (8 | 32 | 64));
  const director = Boolean(role & 64);
  const load = manage || Boolean(role & (1 | 2));
  const finance = Boolean(role & (16 | 32 | 64));
  const viewCosts = finance || Boolean(role & 128);
  const [revision, setRevision] = useState(0);
  const [showReady,setShowReady] = useState(() => load && !!params.get('q') && !runId);
  const [draft,setDraft] = useState(filtersBlank);
  const [filters,setFilters] = useState(filtersBlank);
  const [exporting,setExporting] = useState(false);
  const viewRevenue = Boolean(role & (32 | 64));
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
  const [editingExpense, setEditingExpense] = useState<string | null>(null);
  const readySection = useRef<HTMLElement>(null);
  const createSection = useRef<HTMLElement>(null);
  const [report, setReport] = useState<StatusTarget | null>(null);
  const [printing, setPrinting] = useState(false);
  const [noteEdit, setNoteEdit] = useState<{ runId: string; value: string } | null>(null);
  const noteDraft = noteEdit?.runId === runId ? noteEdit.value : null;
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<ConfirmDialogState | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<PaymentTarget | null>(null);
  const [categories, setCategories] = useState(defaultExpenseCategoryNames);

  const query = new URLSearchParams(Object.entries(filters).filter(([,value])=>value.trim())).toString();
  const historyPath = (page:number) => `/delivery-runs?page=${page}${query ? '&'+query : ''}`;
  const history = useRunData<HistoryPage>(showReady ? null : historyPath(runPage), revision);
  function applyFilters(next:typeof filters) {
    setRunPage(1);
    setDraft(next);
    setFilters(next);
  }
  function field(key:keyof typeof filters, label:string, choices?:Record<string,string>) {
    const props = { className:inputClass, 'aria-label':label, value:draft[key] };
    return choices ? <select {...props} onChange={e=>applyFilters({...draft,[key]:e.target.value})}>
      <option value="">Tất cả</option>
      {Object.entries(choices).map(([value,text])=><option key={value} value={value}>{text}</option>)}
    </select> : <input {...props} type={key==='from'||key==='to'?'date':'search'} placeholder={label}
      onChange={e=>setDraft({...draft,[key]:e.target.value})} />;
  }
  async function exportHistory() {
    setExporting(true);
    setActionError('');
    try {
      const rows:Run[]=[];
      for(let page=1; ;page++) {
        const result=await apiRequest<HistoryPage>(historyPath(page));
        rows.push(...result.items);
        if(!result.has_more)break;
        if(!result.items.length || rows.length>result.total) throw new Error('Danh sách đã thay đổi, hãy tải lại.');
      }
      if(!rows.length) throw new Error('Không có chuyến để xuất.');
      if(new Set(rows.map(r=>r.id)).size!==rows.length) throw new Error('Danh sách đã thay đổi, hãy tải lại.');
      const XLSX=await import('xlsx');
      const sheet=XLSX.utils.json_to_sheet(rows.map(item=>({
        'Chuyến':'HCM #'+item.id, 'Biển số':item.license_plate,'Tài xế':item.driver_name,
        'Thời gian tạo':formatRunTimestamp(item.created_at), 'Cập nhật lần cuối':formatRunTimestamp(item.updated_at),
        'NCC':item.assignment_type==='INTERNAL'?'Nội bộ':item.vendor_name,'Khởi hành dự kiến':dateTime(item.planned_departure_at),
        'Đơn':item.bill_count,'Kiện':item.package_count,'Trạng thái':statusLabels[item.run_status || ''],
        ...(finance ? {
          'Lái xe phải thu': Number(item.driver_due ?? 0),
          'Xác nhận COD': item.cod_status ? codLabels[item.cod_status] : '',
          'Đã xác nhận thu': Number(item.cod_confirmed ?? 0),
          'Chưa xác nhận thu': Math.max(0, Number(item.driver_due ?? 0) - Number(item.cod_confirmed ?? 0)),
          'Phân bổ theo kiện': item.cod_allocated ? 'Có' : 'Không',
        } : {}),
        ...(viewRevenue?{'Phải thu cước':Number(item.receivable ?? 0)}:{}),
        ...(viewCosts?{'Chi phí':Number(item.total_amount ?? 0),'Đã chi phí':Number(item.paid_amount ?? 0),
          'Thanh toán chi phí':paidLabels[item.expense_status || ''],'Cước chuyến':Number(item.freight?.amount??0),
          'Thanh toán cước':paidLabels[item.freight_status || ''],'Đề nghị':proposalLabels(item),
          'Phải trả':Number(item.payable ?? 0),'Còn phải trả':Number(item.remaining ?? 0)}:{}),
      })));
      const range = XLSX.utils.decode_range(sheet['!ref']!);
      sheet['!autofilter'] = { ref: sheet['!ref']! };
      sheet['!cols'] = Array.from({ length: range.e.c + 1 }, (_, c) => {
        const header = sheet[XLSX.utils.encode_cell({ r: 0, c })];
        header.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '17457B' } } };
        const label = String(header.v);
        return { wch: Math.max(label.length + 6, ['Tài xế', 'NCC', 'Xác nhận COD', 'Đề nghị', 'Thời gian tạo', 'Cập nhật lần cuối'].includes(label) ? 28 : 18) };
      });
      sheet['!rows'] = [{ hpt: 24 }];
      for (const [address, cell] of Object.entries(sheet)) {
        if (address.startsWith('!') || cell.t !== 'n') continue;
        const column = XLSX.utils.decode_cell(address).c;
        if (column > 9) cell.z = '#,##0" đ"';
      }
      const book=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book,sheet,'Chuyến giao HCM');
      XLSX.writeFile(book,'chuyen-giao-hcm.xlsx');
    } catch(e) {setActionError(e instanceof Error?e.message:'Không xuất được Excel.');}
    finally {setExporting(false);}
  }
  const open = useRunData<Pick<Run, 'id' | 'license_plate' | 'driver_name'>[]>(load ? '/delivery-runs/open' : null, revision);
  const selected = useRunData<RunDetails>(runId ? `/delivery-runs/${encodeURIComponent(runId)}` : null, revision);
  const ready = useRunData<Page<RunTask>>(load && showReady ? `/delivery-runs/ready?page=${readyPage}&q=${encodeURIComponent(submittedSearch)}&status=${readyStatus}` : null, revision);
  const options = useRunData<RunOptions>(creating || (manage && editingRun) ? '/delivery-runs/options' : null, 0);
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
    setShowReady(false);
    setNoteEdit(null);
    setPrinting(false);
    setLoadedSelection([]);
    setLoadedCounts({});
    setTargetRun(id);
    setEditingRun(null);
    setEditingExpense(null);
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
      const task = tasks.find((item) => item.task_key === task_key);
      if (task?.review_reason) throw new Error(`${task.waybill_code} cần đối chiếu. ${task.review_reason}.`);
      if (!(task_key in counts)) return [];
      const package_count = Number(counts[task_key]);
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
        setShowReady(false);
        if (runId !== id) selectRun(id);
      }
    },
    release ? 'Đã gỡ hàng khỏi chuyến.' : 'Đã xếp hàng lên chuyến.',
  );
  const canEditQuantities = Boolean(load && run && !run.departed_at);
  const canChangeTasks = Boolean(run && (canEditQuantities || manage));
  const releasableKeys = run?.tasks.filter((task) => !run.departed_at || task.delivery_status === 'OUT_FOR_DELIVERY').map((task) => task.task_key) ?? [];
  const selectedReleases = loadedSelection.filter((key) => releasableKeys.includes(key));
  const toggle = (keys: string[], id: string) => keys.includes(id) ? keys.filter((key) => key !== id) : [...keys, id];
  const readyItems = ready.data?.items ?? [];
  const selectableReady = readyItems.filter(task => !task.review_reason);
  const reviewBills = [...new Set(run?.tasks.filter(task => task.review_reason).map(task => task.waybill_code))];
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
    setShowReady(true);
    requestAnimationFrame(()=>readySection.current?.querySelector('input')?.focus({ preventScroll:true }));
  }

  function releaseTasks(keys: string[]) {
    if (!run?.departed_at) { updateTasks(true, keys); return; }
    setConfirm({
      title: 'Nhả đơn khỏi chuyến đã bàn giao',
      message: `Nhả ${keys.length} dòng khỏi bảng kê và trả hàng về danh sách chờ xếp xe.`,
      confirmLabel: 'Nhả đơn', onConfirm: () => { setConfirm(null); updateTasks(true, keys); },
    });
  }

  function deleteRun(item: Run) {
    setConfirm({ title: `Xóa chuyến HCM #${item.id}`, message: 'Toàn bộ đơn sẽ được nhả khỏi chuyến. Các đơn đã báo phát giữ nguyên kết quả giao hàng.',
      confirmLabel: 'Xóa chuyến', danger: true, onConfirm: () => mutate(async () => {
        await apiRequest(`/delivery-runs/${item.id}`, { method: 'DELETE' });
        if (runId === item.id) selectRun('');
        setRunPage(1);
      }, 'Đã xóa chuyến và nhả toàn bộ đơn.') });
  }

  return <div className="space-y-3 p-1">
    <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-white p-4">
      <div><h1 className="text-lg font-black">Chuyến giao HCM</h1><Link to="/nhiem-vu-giao-hang" className="text-sm font-semibold text-primary">Nhiệm vụ giao hàng</Link></div>
      <div className="flex gap-2">
        {load && creating && !showReady && <button className={buttonClass} onClick={showReadyTasks}>Chọn thêm đơn</button>}
        <button className={buttonClass} onClick={() => setRevision((current) => current + 1)} aria-label="Tải lại"><RefreshCw size={15} /></button>
        {manage && <button className={primaryClass} disabled={busy} onClick={() => setCreating((open) => !open)}>{creating ? <X size={15} /> : <Plus size={15} />} {creating ? 'Đóng form' : 'Tạo chuyến'}</button>}
      </div>
    </header>
    {load && <nav aria-label="Điều phối HCM" className="flex gap-2 border-b border-border bg-white px-3">
      {['Chuyến giao HCM','Đơn xếp xe'].map((label,i)=><button key={label} type="button"
        aria-pressed={showReady===!!i} className={`border-b-2 px-3 py-3 text-sm font-bold ${showReady===!!i?'border-primary text-primary':'border-transparent text-muted-foreground'}`}
        onClick={()=>setShowReady(!!i)}>{label}{i===1 && readySelection.length ? ' ('+readySelection.length+')' : ''}</button>)}
    </nav>}
    {actionError && !paymentTarget && <p role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle size={16} />{actionError}</p>}
    {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {creating && <section ref={createSection} className="rounded-2xl border bg-white p-4">
      <LoadingNote state={options} />
      {options.data && <HcmRunCreateForm options={options.data} busy={busy || readySelection.length > 100} selectedCount={readySelection.length} onSubmit={(body) => void mutate(async () => {
        const quantities = quantitiesFor(readySelection, readyCounts, readyItems);
        const created = await apiRequest<{ id: string }>('/delivery-runs', { method: 'POST', body: { ...body, task_keys: readySelection, quantities } });
        setSelectedTasks({});
        setReadyCounts({});
        setCreating(false);
        applyFilters(filtersBlank);
        selectRun(created.id, true);
      }, 'Đã tạo chuyến giao HCM.')} />}
    </section>}
    {!showReady && <form className="overflow-hidden rounded-2xl border border-border bg-white"
      onKeyDown={e=>{ if(e.key==='Enter' && e.target instanceof HTMLInputElement){e.preventDefault(); applyFilters(draft);} }}
      onSubmit={e=>{e.preventDefault();applyFilters(draft);}}>
      <div className="flex flex-wrap items-end gap-2 border-b border-border p-3 text-xs font-semibold">
        <label className="min-w-48 flex-1">Tìm chuyến{field('q','Mã bill, chuyến, biển số, tài xế')}</label>
        <label>Từ ngày{field('from','Từ ngày khởi hành')}</label>
        <label>Đến ngày{field('to','Đến ngày khởi hành')}</label>
        <button type="submit" className={primaryClass}>Lọc</button>
        <button type="button" className={buttonClass} onClick={()=>applyFilters(filtersBlank)}>Xóa lọc</button>
        <button type="button" className={buttonClass} disabled={exporting || !history.data?.items.length}
          onClick={()=>void exportHistory()}>{exporting?'Đang xuất…':'Xuất Excel'}</button>
      </div>
      {history.data && <div className="flex flex-wrap gap-x-6 gap-y-2 bg-muted/30 px-4 py-3 text-sm tabular-nums">
        <strong>{history.data.total} chuyến</strong>
        {finance && history.data.total_driver_due != null && <>
          <span title="Tiền thu hộ và cước người nhận trả. Bill đi nhiều xe được chia theo số kiện đã xếp.">Lái xe phải thu <strong>{formatMoney(history.data.total_driver_due)}</strong></span>
          <span>Đã xác nhận COD <strong className="text-emerald-700">{formatMoney(history.data.total_cod_confirmed ?? 0)}</strong></span>
        </>}
        {viewRevenue && <span title="Cước vận đơn phân bổ theo số kiện từng chuyến, không cộng tiền thu hộ COD.">Phải thu cước <strong className="text-emerald-700">{formatMoney(history.data.total_receivable??0)}</strong></span>}
        {viewCosts && <><span title="Cước chuyến và các chi phí phát sinh, gồm cả khoản đã thanh toán.">Phải trả <strong>{formatMoney(history.data.total_payable??0)}</strong></span>
          <span>Còn phải trả <strong className="text-amber-800">{formatMoney(history.data.total_remaining??0)}</strong></span></>}
      </div>}
      <LoadingNote state={history} />
      {history.data && <><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>{['Chuyến', 'Xe / tài xế','Thời gian tạo','Cập nhật lần cuối','NCC', ...(finance ? ['Lái xe phải thu', 'Xác nhận COD'] : []), 'Giờ dự kiến', 'Đơn · kiện', 'Trạng thái', ...(viewRevenue ? ['Phải thu cước'] : []), ...(viewCosts ? ['Chi phí · đã chi', 'Cước chuyến', 'Thanh toán cước','Đề nghị thanh toán'] : []), ...(director ? ['Thao tác'] : [])].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr>
        <tr className="[&>th]:min-w-32 [&>th]:px-2 [&>th]:pb-2">
          <th>{field('run','Mã chuyến')}</th><th className="!min-w-48">{field('vehicle','Biển số, tài xế')}</th>
          <th/><th/>
          <th>{field('vendor','Tên NCC')}</th>
          {finance && <><th/><th className="!min-w-52">{field('cod_status','Trạng thái xác nhận COD',codLabels)}</th></>}
          <th/>
          <th>{field('bill','Mã bill')}</th><th>{field('status','Trạng thái chuyến',statusLabels)}</th>
          {viewRevenue && <th/>}
          {viewCosts && <><th>{field('expense_status','Thanh toán chi phí',paidLabels)}</th><th/>
            <th>{field('freight_status','Thanh toán cước',{NONE:'Chưa nhập',UNPAID:'Chưa chi',PAID:'Đã chi'})}</th>
            <th>{field('proposal','Đề nghị thanh toán',proposalOptions)}</th></>}
          {director && <th/>}
        </tr></thead>
        <tbody className="divide-y">{history.data.items.map((item) => <tr key={item.id} className={runId === item.id ? 'bg-primary/5' : undefined}>
          <td className="px-3 py-2"><button type="button" onClick={() => selectRun(item.id)} className="font-black text-primary underline">HCM #{item.id}</button></td>
          <td className="px-3 py-2 font-semibold">{item.license_plate} · {item.driver_name}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatRunTimestamp(item.created_at)}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatRunTimestamp(item.updated_at)}</td>
          <td className="px-3 py-2"><span>{item.assignment_type === 'INTERNAL' ? 'Nội bộ' : item.vendor_name || 'Đối tác'}</span></td>
          {finance && <>
            <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums">
              {item.driver_due == null ? '—' : formatMoney(item.driver_due)}
              {item.cod_allocated && <span className="block text-xs font-normal text-muted-foreground" title="Chia tiền từng bill theo số kiện đã xếp của từng xe. Kế toán xác nhận theo cả bill.">Phân bổ theo kiện</span>}
            </td>
            <td className="whitespace-nowrap px-3 py-2">
              {item.cod_status ? <>
                <span className={`text-xs font-bold ${codColors[item.cod_status]}`}>{codLabels[item.cod_status]}</span>
                {item.cod_status !== 'NONE' && <span className="block text-xs tabular-nums">
                  {formatMoney(item.cod_confirmed ?? 0)} / {formatMoney(item.driver_due ?? 0)}
                </span>}
              </> : '—'}
            </td>
          </>}
          <td className="px-3 py-2">{dateTime(item.planned_departure_at)}</td><td className="px-3 py-2">{item.bill_count} · {item.package_count}</td>
          <td className="px-3 py-2">{item.departed_at ? 'Đã bàn giao' : item.loading_started_at ? 'Đang xếp xe' : 'Lập kế hoạch'}
            {item.departed_at && <span className="block text-xs text-muted-foreground">Thành công {item.delivered_count ?? 0} · Không thành công {item.failed_count ?? 0}</span>}
          </td>
          {viewRevenue && <td className="px-3 py-2 tabular-nums whitespace-nowrap">{formatMoney(item.receivable??0)}</td>}
          {viewCosts && <>
            <td className="px-3 py-2 tabular-nums whitespace-nowrap">{formatMoney(item.total_amount ?? 0)} · {formatMoney(item.paid_amount ?? 0)}</td>
            <td className="px-3 py-2 tabular-nums whitespace-nowrap">{item.freight ? formatMoney(item.freight.amount) : '—'}</td>
            <td className="px-3 py-2">
              {item.freight ? <ExpensePaymentStatus expense={item.freight} onPropose={finance ? () => openPayment({ run: item, expense: item.freight }) : undefined} busy={busy} />
                : item.assignment_type === 'PARTNER' && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Chưa nhập cước</span>
                  {finance && <button type="button" className={buttonClass} disabled={busy} onClick={() => openPayment({ run: item })}>Nhập cước và đề nghị</button>}
                </div>}
            </td>
            <td className="px-3 py-2">{proposalLabels(item)}</td>
          </>}
          {director && <td className="px-3 py-2"><button type="button" className={`${buttonClass} text-red-700`} aria-label={`Xóa chuyến HCM #${item.id}`}
            title="Xóa chuyến" disabled={busy} onClick={() => deleteRun(item)}><Trash2 size={15} /></button></td>}
        </tr>)}</tbody>
      </table></div>
      {!history.data.items.length && <p className="p-4 text-sm text-muted-foreground">Chưa có chuyến giao HCM.</p>}
      <Pager page={runPage} more={history.data.has_more} change={setRunPage} /></>}
    </form>}
    {!showReady && runId && <section className="space-y-3 rounded-2xl border border-border bg-white p-4">
      <LoadingNote state={selected} />
      {run && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-black">HCM #{run.id} · {run.license_plate} · {run.driver_name} · {run.tasks.reduce((sum, task) => sum + task.package_count, 0)} kiện</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-2 text-xs leading-5 tabular-nums text-muted-foreground">
              <div>Thời gian tạo <strong className="text-foreground">{formatRunTimestamp(run.created_at)}</strong></div>
              <div>Cập nhật lần cuối <strong className="text-foreground">{formatRunTimestamp(run.updated_at)}</strong></div>
            </div>
            {manage && <button type="button" className={buttonClass} disabled={busy || noteDraft !== null} onClick={() => setNoteEdit({ runId, value: run.manifest_note ?? '' })}>
              <Pencil size={15} /> Ghi chú bảng kê
            </button>}
            {(manage || (finance && run.assignment_type === 'PARTNER')) && <button className={buttonClass} disabled={busy} onClick={() => setEditingRun(editingRun ? null : run)}><Pencil size={15} /> Sửa chuyến</button>}
            {canChangeTasks && selectedReleases.length > 0 && <button className={buttonClass} disabled={busy} onClick={() => releaseTasks(selectedReleases)}>Nhả {selectedReleases.length} dòng</button>}
            {canChangeTasks && <button className={buttonClass} onClick={() => { setTargetRun(run.id); showReadyTasks(); }}><Plus size={15} /> Thêm đơn vào chuyến</button>}
            <button className={buttonClass} disabled={busy || !run.tasks.length || unsavedCounts.length > 0 || noteDraft !== null || selected.loading} onClick={() => setPrinting(true)}><Printer size={15} /> In bảng kê</button>
            {manage && !run.departed_at && <button className={primaryClass} disabled={busy || !run.tasks.length || reviewBills.length > 0 || unsavedCounts.length > 0 || run.tasks.some((task) => ['IN_TRANSIT', 'DEPARTED'].includes(task.delivery_status ?? ''))} onClick={() => setConfirm({
              title: 'Bàn giao chuyến xe', message: `Bàn giao ${run.tasks.length} dòng hàng cho ${run.driver_name}?`,
              confirmLabel: 'Bàn giao', onConfirm: () => { setConfirm(null); return mutate(() => apiRequest(`/delivery-runs/${run.id}/handover`, { method: 'PATCH' }), 'Đã bàn giao chuyến.'); },
            })}><Truck size={15} /> Bàn giao</button>}
          </div>
        </div>
        {reviewBills.length > 0 && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Cần đối chiếu hoặc nhả các dòng bị cảnh báo trước khi bàn giao chuyến. Bill {reviewBills.join(', ')}.
        </p>}
        {manage && noteDraft !== null ? <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          void mutate(async () => {
            const path = `/delivery-runs/${run.id}`;
            const note = noteDraft.trim();
            await apiRequest(path, { method: 'PATCH', body: { manifest_note: note } });
            const saved = await apiRequest<RunDetails>(path, { cache: 'no-store' });
            if (String(saved.id) !== String(run.id) || (saved.manifest_note ?? '') !== note) {
              throw new Error('Chưa xác nhận được ghi chú đã lưu. Hãy kiểm tra lại chuyến trước khi in.');
            }
            setNoteEdit(current => current?.runId === runId ? null : current);
          }, 'Đã lưu ghi chú bảng kê.');
        }}>
          <label className="flex-1 text-xs font-bold">Ghi chú in trên bảng kê
            <textarea autoFocus maxLength={500} rows={2} value={noteDraft} disabled={busy}
              onChange={(event) => setNoteEdit({ runId, value: event.target.value })} placeholder="Nhập hướng dẫn cho chuyến này…"
              className="mt-1 block w-full min-w-56 rounded-lg border border-border px-3 py-2 text-sm font-normal focus:ring-2 focus:ring-primary/30" />
          </label>
          {actionError && <span role="alert" className="text-sm text-red-700">{actionError}</span>}
          <button className={primaryClass} type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu ghi chú'}</button>
          <button className={buttonClass} type="button" disabled={busy} onClick={() => setNoteEdit(null)}>Hủy</button>
        </form> : run.manifest_note && <p className="whitespace-pre-wrap break-words rounded-lg bg-amber-50 px-3 py-2 text-sm"><strong>Ghi chú bảng kê: </strong>{run.manifest_note}</p>}
        {editingRun?.id === run.id && <EditRunForm run={editingRun} drivers={options.data?.drivers ?? []} canEditDriver={manage}
          canEditFreight={finance && (run.assignment_type === 'PARTNER' || run.expenses.some(({ kind }) => kind === 'FREIGHT'))} busy={busy}
          onCancel={() => setEditingRun(null)} onSave={(body) => void mutate(async () => {
            await apiRequest(`/delivery-runs/${run.id}`, { method: 'PATCH', body });
            setEditingRun(null);
          }, 'Đã lưu thông tin chuyến.')} />}
        <TaskTable tasks={run.tasks}
          onReport={run.departed_at && (manage || Boolean(role & 4)) ? task => {
            setActionError('');
            setReport({ ...task, id: task.waybill_id, current_state: 'OUT_FOR_DELIVERY',
              delivery_assignment_type: run.assignment_type, trip_package_count: task.package_count,
              delivery_photo_url: null, delivery_runs: [{run_id: String(run.id), package_count: task.package_count, status: 'OUT_FOR_DELIVERY'}] });
          } : undefined} selected={selectedReleases} onToggle={canChangeTasks ? (key) => setLoadedSelection(toggle(loadedSelection, key)) : undefined}
          onAll={canChangeTasks ? () => setLoadedSelection(selectedReleases.length === releasableKeys.length ? [] : releasableKeys) : undefined}
          onAction={canChangeTasks ? (key) => releaseTasks([key]) : undefined} actionLabel="Nhả đơn" busy={busy}
          canActOnTask={(task) => releasableKeys.includes(task.task_key)}
          quantities={loadedCounts} onQuantity={canEditQuantities ? (key, value) => setLoadedCounts((current) => ({ ...current, [key]: value })) : undefined}
          onSaveQuantity={canEditQuantities ? saveLoadedQuantity : undefined} />
        {canEditQuantities && unsavedCounts.length > 0 && <p role="status" className="text-sm text-amber-700">Lưu số kiện đã sửa trước khi bàn giao.</p>}
        {!run.tasks.length && <p className="text-sm text-muted-foreground">Chuyến chưa có hàng.</p>}
        {(viewCosts || manage) && <div className="space-y-3 border-t pt-3">
          {run.expenses.filter(({ kind }) => kind === 'FREIGHT').map((expense) => <div key={expense.id} className="flex flex-wrap items-center gap-3 border-b py-2 text-sm">
            <span className="font-bold">{expenseKinds[expense.kind]}</span><span>{formatMoney(expense.amount)}</span><span>{expense.note}</span>
            <ExpensePaymentStatus expense={expense} onPropose={finance ? () => openPayment({ run, expense }) : undefined} busy={busy} />
          </div>)}
          <h3 className="text-sm font-black">Chi phí phát sinh</h3>
          {run.expenses.filter(({ kind }) => kind !== 'FREIGHT').map((expense) => <div key={expense.id} className="border-b py-2 text-sm">
            {editingExpense === expense.id ? <ExpenseForm expense={expense} busy={busy} onCancel={() => setEditingExpense(null)} onSubmit={(body) => mutate(async () => {
              await apiRequest(`/delivery-runs/${run.id}/expenses/${expense.id}`, { method: 'PATCH', body });
              setEditingExpense(null);
            }, 'Đã sửa chi phí phát sinh.')} /> : <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold">{expenseKinds[expense.kind]}</span><span>{formatMoney(expense.amount)}</span><span>{expense.note}</span>
              <ExpensePaymentStatus expense={expense} onPropose={finance ? () => openPayment({ run, expense }) : undefined} busy={busy} />
              {(manage || finance) && canEditExpense(expense) && <RowActionsMenu label={`Sửa hoặc bỏ ${expenseKinds[expense.kind]}`}>
                <RowActionsMenuItem icon={<Pencil size={14} />} label="Sửa chi phí" tone="primary" disabled={busy} onClick={() => setEditingExpense(expense.id)} />
                <RowActionsMenuItem icon={<Trash2 size={14} />} label="Bỏ chi phí" tone="danger" disabled={busy} onClick={() => setConfirm({
                  title: 'Bỏ chi phí phát sinh', message: `Bỏ khoản ${expenseKinds[expense.kind]} ${formatMoney(expense.amount)} khỏi chuyến?`,
                  confirmLabel: 'Bỏ chi phí', danger: true, onConfirm: () => mutate(() => apiRequest(`/delivery-runs/${run.id}/expenses/${expense.id}`, { method: 'DELETE' }), 'Đã bỏ chi phí phát sinh.'),
                })} />
              </RowActionsMenu>}
            </div>}
          </div>)}
          {(manage || finance) && <ExpenseForm key={`${run.id}-${revision}`} busy={busy} onSubmit={(body) => mutate(() => apiRequest(`/delivery-runs/${run.id}/expenses`, { method: 'POST', body }), 'Đã ghi chi phí chuyến.')} />}
        </div>}
      </>}
    </section>}
    {load && showReady && <section ref={readySection} className="space-y-3 rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto font-black">Đơn xếp xe</h2>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setSubmittedSearch(search); setReadyPage(1); }}>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Mã bill, người nhận, SĐT" aria-label="Tìm vận đơn chờ xếp xe" className={inputClass} /><button className={buttonClass}>Tìm</button>
        </form>
        <select className={`${inputClass} w-auto`} aria-label="Trạng thái đơn xếp xe" value={readyStatus} onChange={(event) => { setReadyStatus(event.target.value); setReadyPage(1); }}>
          <option value="">Tất cả đơn xếp xe</option>
          <option value="AT_DEST_HUB">Chờ xếp xe</option>
          <option value="REVIEW">Cần đối chiếu</option>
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
        canActOnTask={task => !task.review_reason}
        onToggle={(key) => updateReadySelection(selectableReady.filter((task) => task.task_key === key), !selectedTasks[key])}
        onAll={() => updateReadySelection(selectableReady, !selectableReady.every((task) => selectedTasks[task.task_key]))}
        onAction={addRunId && !creating ? (key) => updateTasks(false, [key]) : undefined} actionLabel="Thêm" busy={busy}
        quantities={readyCounts} onQuantity={(key, value) => setReadyCounts((current) => ({ ...current, [key]: value }))} />
      {!readyItems.length && <p className="text-sm text-muted-foreground">Chưa có vận đơn phù hợp.</p>}
      <Pager page={readyPage} more={ready.data.has_more} change={setReadyPage} /></>}
    </section>}
    {report && <UpdateDeliveryStatusDialog waybill={report} isSubmitting={busy} error={actionError}
      onClose={() => { if (!busy) { setReport(null); setActionError(''); } }}
      onConfirm={(status, photos, _assignment, failureReason) => {
        if (status === 'OUT_FOR_DELIVERY' || busy) return;
        void mutate(async () => {
          await apiRequest('/waybills/' + report.id + '/status', { method: 'PATCH', body: {
            status, delivery_run_id: report.delivery_runs?.[0]?.run_id,
            split_id: report.split_id ? String(report.split_id) : undefined,
            trip_id: report.trip_id ? String(report.trip_id) : undefined,
            delivery_photo_url: photos, failure_reason: failureReason,
          } });
          setReport(null);
          setLoadedSelection([]);
        }, 'Đã ghi nhận kết quả giao hàng.');
      }} />}
    {run && printing && <DeliveryDispatchManifestDialog open showPricing={false} onClose={() => setPrinting(false)} runInfo={{ id: run.id, note: run.manifest_note, code: `BKPHAT-HCM-${run.id}`, departure: run.departed_at || run.planned_departure_at }} waybills={run.tasks.map((task) => ({
      ...task, id: task.waybill_id, task_id: task.task_key, trip_package_count: task.package_count,
      delivery_runs: [{ run_id: String(run.id), license_plate: run.license_plate, driver_name: run.driver_name,
        package_count: task.package_count, status: task.delivery_status || 'LOADED' }],
      current_state: task.delivery_status === 'ARRIVED' ? 'AT_DEST_HUB' : task.delivery_status || 'AT_DEST_HUB',
      last_delivery_failure_reason: task.delivery_failure_reason, receiver_info: task.receiver_info || task.receiver_name,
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
  return <div className="flex items-center justify-end gap-2 px-3 py-2 text-sm"><button type="button" className={buttonClass} disabled={page === 1} onClick={() => change(page - 1)}>Trang trước</button><span>Trang {page}</span><button type="button" className={buttonClass} disabled={!more} onClick={() => change(page + 1)}>Trang sau</button></div>;
}

function TaskTable({ tasks, onReport, selected, onToggle, onAll, onAction, actionLabel, busy, quantities, onQuantity, onSaveQuantity, canActOnTask }: {
  tasks: RunTask[]; selected: string[]; onToggle?: (key: string) => void; onAll?: () => void; onAction?: (key: string) => void; actionLabel: string; busy: boolean;
  quantities: Record<string, string>; onQuantity?: (key: string, value: string) => void; onSaveQuantity?: (key: string) => void;
  onReport?: (task: RunTask) => void;
  canActOnTask?: (task: RunTask) => boolean;
}) {
  if (!tasks.length) return null;
  const showCollection = tasks.some((task) => task.allocated_collect != null);
  const selectable = canActOnTask ? tasks.filter(canActOnTask) : tasks;
  return <div className="overflow-x-auto"><table className="w-full min-w-[580px] text-left text-sm">
    <thead className="bg-muted/40 text-xs text-muted-foreground"><tr>
      {onToggle && <th className="px-3 py-2"><input type="checkbox" aria-label="Chọn tất cả trên trang" checked={selectable.length > 0 && selectable.every((task) => selected.includes(task.task_key))} onChange={onAll} disabled={busy || !selectable.length} /></th>}
      <th className="px-3 py-2">Mã bill</th><th className="px-3 py-2">Người nhận</th><th className="px-3 py-2">Địa chỉ</th><th className="px-3 py-2">Kiện thực xếp</th>
      {showCollection && <><th className="px-3 py-2 text-right">COD</th><th className="px-3 py-2 text-right">Phải thu khi phát</th></>}
      <th className="px-3 py-2">Trạng thái giao</th>{(onAction || onReport) && <th className="px-3 py-2">Thao tác</th>}
    </tr></thead>
    <tbody className="divide-y">{tasks.map((task) => <tr key={task.task_key}>
      {onToggle && <td className="px-3 py-2"><input aria-label={`Chọn ${task.waybill_code} (${task.task_key})`} type="checkbox" checked={selected.includes(task.task_key)} disabled={busy || canActOnTask?.(task) === false} onChange={() => onToggle(task.task_key)} /></td>}
      <td className="px-3 py-2 font-bold">{task.waybill_code}{task.task_key.startsWith('split:') && <span className="block text-xs font-normal text-muted-foreground">Phần kiện #{task.task_key.slice(6)}</span>}
      </td>
      <td className="px-3 py-2">{[task.receiver_name, task.receiver_phone].filter(Boolean).join(' · ')}</td><td className="px-3 py-2">{task.receiver_address}</td>
      <td className="px-3 py-2">
        {onQuantity && !task.review_reason && (onSaveQuantity || selected.includes(task.task_key)) ? <div className="flex flex-wrap items-center gap-2">
          <input type="number" min={1} max={task.available_packages ?? task.package_count} step={1} disabled={busy}
            aria-label={`Số kiện thực xếp ${task.waybill_code} (${task.task_key})`}
            className="h-9 w-20 rounded-lg border border-primary/30 bg-primary/5 px-2 text-right font-bold tabular-nums"
            value={quantities[task.task_key] ?? task.package_count} onChange={(event) => onQuantity(task.task_key, event.target.value)} />
          <span className="text-xs text-muted-foreground">/ {task.available_packages ?? task.package_count}</span>
          {onSaveQuantity && quantities[task.task_key] != null && Number(quantities[task.task_key]) !== task.package_count &&
            <button type="button" className={buttonClass} disabled={busy} onClick={() => onSaveQuantity(task.task_key)}>Lưu số kiện</button>}
        </div> : task.package_count}
        {task.order_total_packages && task.order_total_packages > task.package_count
          ? <div className="text-xs text-muted-foreground">{task.package_count}/{task.order_total_packages} kiện của bill</div> : null}
      </td>
      {showCollection && <>
        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(task.allocated_cod)}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums">{formatMoney(task.allocated_collect)}</td>
      </>}
      <td className="px-3 py-2"><TaskDeliveryStatus task={task} /></td>
      {(onAction || onReport) && <td className="px-3 py-2"><div className="flex flex-wrap gap-2">
        {onReport && task.delivery_status === 'OUT_FOR_DELIVERY' && <button type="button" disabled={busy} className={primaryClass} onClick={() => onReport(task)}>Giao hàng</button>}
        {onAction && canActOnTask?.(task) !== false && <button className={buttonClass} disabled={busy} onClick={() => onAction(task.task_key)}>{actionLabel}</button>}</div></td>}
    </tr>)}</tbody>
  </table></div>;
}

function TaskDeliveryStatus({ task }: { task: RunTask }) {
  if (task.review_reason) return <div className="min-w-40 max-w-72 text-amber-800">
    <strong>Cần đối chiếu</strong>
    <p className="text-xs">{task.review_reason}</p>
  </div>;
  if (task.delivery_status === 'IN_TRANSIT' || task.delivery_status === 'DEPARTED') return <span>Xe đường trục đang chạy</span>;
  if (task.delivery_status === 'DELIVERED') return <span className="font-semibold text-emerald-700">Giao thành công</span>;
  if (task.delivery_status === 'RETURNED') return <div className="min-w-36 max-w-72 text-red-700">
    <span className="font-semibold">Giao không thành công</span>
    <p className="break-words text-xs">{task.delivery_failure_reason || 'Chưa có lý do ghi nhận'}</p>
  </div>;
  if (task.task_key.startsWith('split:') && task.split_id === null) {
    return <span className="font-semibold text-amber-800">Cần đối chiếu phần hàng</span>;
  }
  if (task.delivery_status === 'HANDED_OVER') return <span>Đã bàn giao</span>;
  if (task.delivery_status === 'OUT_FOR_DELIVERY') return <span className="font-semibold text-amber-700">Đang giao</span>;
  if (task.delivery_status === 'ARRIVED' || task.delivery_status === 'AT_DEST_HUB') return <span>Chờ giao</span>;
  return <span className="text-muted-foreground">—</span>;
}

function EditRunForm({ run, drivers, canEditDriver, canEditFreight, busy, onCancel, onSave }: {
  run: RunDetails; drivers: Option[]; canEditDriver: boolean; canEditFreight: boolean; busy: boolean; onCancel: () => void;
  onSave: (body: { driver_name?: string; driver_id?: string | null; freight?: number; planned_departure_at?: string }) => void;
}) {
  const freightExpense = run.expenses.find((expense) => expense.kind === 'FREIGHT');
  const freightLocked = Boolean(freightExpense && !canEditExpense(freightExpense));
  const initialFreight = formatAmountInputFromNumber(freightExpense?.amount ?? 0);
  const [name, setName] = useState(run.driver_name);
  const [driverId, setDriverId] = useState(run.driver_id || '');
  const [freight, setFreight] = useState(initialFreight);
  const initialDeparture = toHcmDepartureInput(new Date(run.planned_departure_at));
  const [departure, setDeparture] = useState(initialDeparture);
  const departureChanged = canEditDriver && departure !== initialDeparture;
  const driverChanged = canEditDriver && (name.trim() !== run.driver_name || driverId !== (run.driver_id || ''));
  const freightChanged = canEditFreight && !freightLocked && freight !== initialFreight
    && parseAmountInput(freight) !== Number(freightExpense?.amount ?? 0);
  return <form className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-muted/20 p-3" onSubmit={(event) => {
    event.preventDefault();
    onSave({
      ...(driverChanged ? { driver_name: name.trim(), driver_id: driverId || null } : {}),
      ...(freightChanged ? { freight: parseAmountInput(freight) } : {}),
      ...(departureChanged ? { planned_departure_at: fromHcmDepartureInput(departure) } : {}),
    });
  }}>
    {canEditDriver && <label className="min-w-0 max-w-full text-xs font-bold">Ngày giờ đi dự kiến
      <input className={inputClass} type="datetime-local" value={departure} required disabled={busy}
        onChange={(event) => setDeparture(event.target.value)} />
    </label>}
    {canEditDriver && run.assignment_type === 'INTERNAL' && <label className="text-xs font-bold">Tài xế nội bộ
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
    {canEditDriver && <label className="text-xs font-bold">Tên tài xế<input className={inputClass} value={name} required maxLength={255} disabled={busy} onChange={(event) => setName(event.target.value)} /></label>}
    {canEditFreight && <label className="text-xs font-bold">Cước chuyến (đ)
      <input className={inputClass} value={freight} inputMode="numeric" placeholder="0" disabled={busy || freightLocked}
        onChange={(event) => setFreight(formatAmountInput(event.target.value))} />
      {freightLocked && <span className="block text-muted-foreground">Đã có đề nghị chi hoặc đã ghi sổ</span>}
    </label>}
    <button type="submit" className={primaryClass}
      disabled={busy || (canEditDriver && (!name.trim() || !departure)) || (!driverChanged && !freightChanged && !departureChanged)}>Lưu chuyến</button>
    <button type="button" className={buttonClass} onClick={onCancel} disabled={busy}>Hủy</button>
  </form>;
}

function ExpenseForm({ expense, busy, onCancel, onSubmit }: { expense?: RunExpense; busy: boolean; onCancel?: () => void; onSubmit: (body: Record<string, unknown>) => Promise<void> }) {
  const [amount, setAmount] = useState(() => expense ? formatAmountInputFromNumber(expense.amount) : '');
  return <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    void onSubmit({ kind: form.get('kind'), amount: parseAmountInput(amount), note: form.get('note') });
  }}>
    <label className="text-xs font-bold">Loại chi phí<select name="kind" className={inputClass} defaultValue={expense?.kind}>{Object.entries(expenseKinds).filter(([key]) => key !== 'FREIGHT').map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
    <label className="text-xs font-bold">Số tiền (đ)<input className={inputClass} required inputMode="numeric" value={amount} onChange={(event) => setAmount(formatAmountInput(event.target.value))} /></label>
    <label className="text-xs font-bold">Ghi chú<input className={inputClass} name="note" maxLength={1000} defaultValue={expense?.note} /></label>
    <button className={buttonClass} disabled={busy || !parseAmountInput(amount)}>{expense ? 'Lưu chi phí' : 'Thêm chi phí'}</button>
    {onCancel && <button type="button" className={buttonClass} onClick={onCancel} disabled={busy}>Hủy</button>}
  </form>;
}
