import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { ApiError, apiRequest } from "../../lib/api";
import { getStoredAuthUser } from "../../lib/authUser";
import {
  defaultExpenseCategoryNames,
  loadExpenseCategoryNames,
} from "../../lib/expenseCategories";
import {
  formatAmountInput,
  formatMoney,
  parseAmountInput,
} from "../../lib/formatMoney";
import {
  ReceiptImageLinks,
  ReceiptImagePicker,
} from "../../components/finance/ReceiptImagePicker";
import DraggableScrollTableContainer from "../../components/ui/DraggableScrollTableContainer";
import { ProofImageButton } from "../../components/ImagePreviewModal";
import { SearchableSelect } from "../../components/ui/SearchableSelect";
import PaymentRequestSourceDialog from "./PaymentRequestSourceDialog";

export interface PaymentRequestItem {
  id: string;
  request_code: string;
  request_date: string;
  department_name?: string | null;
  requester_id?: string | null;
  requester_name: string;
  beneficiary_name?: string | null;
  amount: number;
  content: string;
  note?: string | null;
  cost_category?: string | null;
  fund_id?: string | null;
  fund_code?: string | null;
  fund_name?: string | null;
  hub_id?: string | null;
  hub_code?: string | null;
  hub_name?: string | null;
  vendor_id?: string | null;
  vendor_code?: string | null;
  vendor_name?: string | null;
  attachment_urls?: string[] | null;
  source_type?: string | null;
  source_ref?: string | null;
  can_approve?: boolean;
  amount_locked?: boolean;
  status: "PENDING_TREASURY" | "PENDING_TREASURY_REVIEW" | "APPROVED" | "REJECTED";
  accountant_approved_name?: string | null;
  accountant_approved_at?: string | null;
  director_approved_name?: string | null;
  director_approved_at?: string | null;
  rejected_by_name?: string | null;
  rejected_reason?: string | null;
  cash_journal_entry_id?: string | null;
  created_at?: string;
}

interface CashFundOption {
  id: string | number;
  code?: string | null;
  name?: string | null;
  is_active?: boolean;
  hub_id?: string | null;
  balance_amount?: number | string | null;
}

interface HubOption {
  id: string | number;
  code?: string | null;
  name?: string | null;
}

interface VendorOption {
  id: string | number;
  code?: string | null;
  name?: string | null;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

const formatDate = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(
    value.length <= 10 ? `${value.slice(0, 10)}T00:00:00` : value,
  );
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("vi-VN");
};

const fundLabel = (fund: CashFundOption) =>
  [fund.code, fund.name].filter(Boolean).join(" - ") || `Quỹ #${fund.id}`;
const hubLabel = (hub: HubOption) =>
  [hub.code, hub.name].filter(Boolean).join(" - ") || `HUB #${hub.id}`;
const vendorLabel = (vendor: VendorOption) =>
  [vendor.code, vendor.name].filter(Boolean).join(" - ") || `NCC #${vendor.id}`;

const STATUS_META: Record<
  PaymentRequestItem["status"],
  { label: string; badgeClass: string }
> = {
  PENDING_TREASURY: {
    label: "Chờ duyệt chi",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  PENDING_TREASURY_REVIEW: {
    label: "Chờ duyệt chi lại",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-800",
  },
  APPROVED: {
    label: "Đã duyệt chi",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  REJECTED: {
    label: "Từ chối",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
  },
};

export default function PaymentRequestsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const currentUser = getStoredAuthUser();
  const roleMask = Number(currentUser?.role_mask || 0);
  const canEdit = (item: PaymentRequestItem) => String(currentUser?.id) === String(item.requester_id) || (roleMask & 64) !== 0;

  const [items, setItems] = useState<PaymentRequestItem[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<string[]>(
    defaultExpenseCategoryNames,
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [statusFilter, setStatusFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchQ, setSearchQ] = useState(() => searchParams.get("q") || "");

  const [colFilters, setColFilters] = useState({
    code: "",
    date: "",
    department: "",
    hubVendor: "",
    beneficiary: "",
    content: "",
    category: "",
    fund: "",
    amount: "",
    status: "",
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [resubmittingItem, setResubmittingItem] = useState<PaymentRequestItem | null>(null);
  const [approvingItem, setApprovingItem] =
    useState<PaymentRequestItem | null>(null);
  const [rejectingItem, setRejectingItem] =
    useState<PaymentRequestItem | null>(null);
  const [sourceItem, setSourceItem] = useState<PaymentRequestItem | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      if (searchQ.trim()) params.set("q", searchQ.trim());
      const query = params.toString();
      const data = await apiRequest<PaymentRequestItem[]>(
        `/finance/payment-requests${query ? `?${query}` : ""}`,
      );
      setItems(Array.isArray(data) ? data : []);
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Không tải được danh sách đề nghị thanh toán.",
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, dateFrom, dateTo, searchQ]);

  useEffect(() => {
    let current = true;
    void loadExpenseCategoryNames().then((names) => { if (current && names.length) setExpenseCategories(names); }).catch(() => undefined);
    return () => { current = false; };
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const filteredItems = useMemo(() => {
    const match = (val: string | number | null | undefined, kw: string) =>
      !kw.trim() ||
      String(val ?? "")
        .toLowerCase()
        .includes(kw.trim().toLowerCase());

    return items.filter((item) => {
      const hubText = [item.hub_code, item.hub_name].filter(Boolean).join(" ");
      const vendorText = [item.vendor_code, item.vendor_name]
        .filter(Boolean)
        .join(" ");
      const fundText = [item.fund_code, item.fund_name]
        .filter(Boolean)
        .join(" ");
      const statusText = STATUS_META[item.status]?.label || item.status;

      return (
        match(item.request_code, colFilters.code) &&
        match(
          `${formatDate(item.request_date)} ${item.request_date}`,
          colFilters.date,
        ) &&
        match(
          `${item.department_name || ""} ${item.requester_name || ""}`,
          colFilters.department,
        ) &&
        match(`${hubText} ${vendorText}`, colFilters.hubVendor) &&
        match(item.beneficiary_name, colFilters.beneficiary) &&
        match(`${item.content} ${item.note || ""}`, colFilters.content) &&
        match(item.cost_category, colFilters.category) &&
        match(fundText, colFilters.fund) &&
        match(
          `${item.amount} ${formatMoney(item.amount)}`,
          colFilters.amount,
        ) &&
        match(statusText, colFilters.status)
      );
    });
  }, [items, colFilters]);

  const summary = useMemo(() => {
    return filteredItems.reduce(
      (acc, item) => {
        const amt = Number(item.amount || 0);
        acc.total += amt;
        if (
          item.status === "PENDING_TREASURY" ||
          item.status === "PENDING_TREASURY_REVIEW"
        ) {
          acc.pending += amt;
          acc.pendingCount += 1;
        } else if (item.status === "APPROVED") {
          acc.approved += amt;
          acc.approvedCount += 1;
        } else if (item.status === "REJECTED") {
          acc.rejected += amt;
          acc.rejectedCount += 1;
        }
        return acc;
      },
      {
        total: 0,
        pending: 0,
        pendingCount: 0,
        approved: 0,
        approvedCount: 0,
        rejected: 0,
        rejectedCount: 0,
      },
    );
  }, [filteredItems]);

  const handleDelete = async (item: PaymentRequestItem) => {
    if (
      !window.confirm(
        `Xóa đề nghị thanh toán ${item.request_code} (${formatMoney(item.amount)})?`,
      )
    ) {
      return;
    }
    setError("");
    setSuccessMsg("");
    try {
      await apiRequest(`/finance/payment-requests/${item.id}`, {
        method: "DELETE",
      });
      setSuccessMsg(`Đã xóa đề nghị ${item.request_code}.`);
      await loadRequests();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Không xóa được đề nghị thanh toán.",
      );
    }
  };

  const handleExportExcel = async () => {
    const XLSX = await import("xlsx");
    const rows = filteredItems.map((item, idx) => ({
      STT: idx + 1,
      "Mã đề nghị": item.request_code,
      "Ngày đề nghị": formatDate(item.request_date),
      "Bộ phận": item.department_name || "",
      "Người lập": item.requester_name,
      "Đối tượng nhận": item.beneficiary_name || "",
      "Bưu cục (HUB)":
        [item.hub_code, item.hub_name].filter(Boolean).join(" - ") || "",
      "Nhà cung cấp":
        [item.vendor_code, item.vendor_name].filter(Boolean).join(" - ") || "",
      "Nội dung": item.content,
      "Ghi chú": item.note || "",
      "Số tiền (VNĐ)": Number(item.amount || 0),
      "Mục hạch toán": item.cost_category || "",
      "Sổ quỹ chi":
        [item.fund_code, item.fund_name].filter(Boolean).join(" - ") || "",
      "Trạng thái": STATUS_META[item.status]?.label || item.status,
      "Người duyệt chi": item.director_approved_name || "",
      "Mã bút toán Sổ nhật ký": item.cash_journal_entry_id || "",
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "DeNghiThanhToan");
    XLSX.writeFile(
      book,
      `de-nghi-thanh-toan-${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  };

  return (
    <div className="flex h-[calc(100dvh-108px)] max-h-[calc(100dvh-108px)] min-h-0 flex-col gap-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-4 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black text-foreground">
              Đề nghị thanh toán
            </h1>
          </div>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Người lập chọn mục hạch toán. Thủ quỹ chọn quỹ và duyệt chi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate("/finance/cash-journal")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-primary hover:bg-blue-100"
          >
            <ExternalLink size={14} />
            Mở Sổ nhật ký thu chi
          </button>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={!filteredItems.length}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <Download size={14} />
            Dow Excel ({filteredItems.length})
          </button>
          <button
            type="button"
            onClick={() => void loadRequests()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-bold text-slate-700 hover:bg-muted"
          >
            <RefreshCw size={14} />
            Làm mới
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-bold text-white shadow-sm hover:bg-primary/90"
          >
            <Plus size={15} />
            Lập đề nghị thanh toán
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-slate-500">
            Tổng đề nghị ({filteredItems.length} phiếu)
          </p>
          <p className="mt-1 text-lg font-black text-slate-900 tabular-nums">
            {formatMoney(summary.total)}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-amber-700">
            Chờ duyệt ({summary.pendingCount} phiếu)
          </p>
          <p className="mt-1 text-lg font-black text-amber-800 tabular-nums">
            {formatMoney(summary.pending)}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-emerald-700">
            Đã duyệt & Ghi sổ ({summary.approvedCount} phiếu)
          </p>
          <p className="mt-1 text-lg font-black text-emerald-800 tabular-nums">
            {formatMoney(summary.approved)}
          </p>
        </div>
        <div className="rounded-xl border border-red-200 bg-red-50/60 px-4 py-3 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-red-700">
            Từ chối ({summary.rejectedCount} phiếu)
          </p>
          <p className="mt-1 text-lg font-black text-red-700 tabular-nums">
            {formatMoney(summary.rejected)}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid gap-2 rounded-xl border border-border bg-white p-3 shadow-sm sm:grid-cols-5">
        <input
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="Tìm mã đề nghị, bộ phận, nội dung, người nhận..."
          className="h-9 rounded-lg border border-border px-3 text-xs font-medium outline-none focus:border-primary sm:col-span-2"
        />
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          title="Từ ngày"
          className="h-9 rounded-lg border border-border px-2.5 text-xs font-medium outline-none focus:border-primary"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          title="Đến ngày"
          className="h-9 rounded-lg border border-border px-2.5 text-xs font-medium outline-none focus:border-primary"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-border px-2.5 text-xs font-bold outline-none focus:border-primary"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="PENDING_TREASURY">Chờ duyệt chi</option>
          <option value="PENDING_TREASURY_REVIEW">Chờ duyệt chi lại</option>
          <option value="APPROVED">Đã duyệt chi</option>
          <option value="REJECTED">Đã từ chối</option>
        </select>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold text-red-700">
          <AlertTriangle size={15} />
          {error}
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-700">
          <CheckCircle2 size={15} />
          {successMsg}
        </div>
      )}

      {/* Table */}
      <DraggableScrollTableContainer>
        {loading ? (
          <div className="flex h-60 items-center justify-center text-sm text-muted-foreground">
            <Loader2 size={18} className="mr-2 animate-spin" />
            Đang tải đề nghị thanh toán...
          </div>
        ) : (
          <table className="w-full min-w-[1450px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-bold uppercase text-slate-700">
              <tr className="border-b border-border">
                <th className="px-3 py-2">Mã ĐN</th>
                <th className="px-3 py-2">Ngày</th>
                <th className="px-3 py-2">Bộ phận / Người lập</th>
                <th className="px-3 py-2">HUB / NCC</th>
                <th className="px-3 py-2">Đối tượng nhận</th>
                <th className="px-3 py-2">Nội dung đề nghị</th>
                <th className="px-3 py-2">Chứng từ</th>
                <th className="px-3 py-2">Mục hạch toán</th>
                <th className="px-3 py-2">Sổ quỹ chi</th>
                <th className="px-3 py-2 text-right">Số tiền</th>
                <th className="px-3 py-2">Trạng thái duyệt</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
              {/* Thanh lọc tiêu đề cột */}
              <tr className="border-b border-border bg-slate-50/90 normal-case">
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.code}
                    onChange={(e) =>
                      setColFilters((p) => ({ ...p, code: e.target.value }))
                    }
                    placeholder="Lọc mã..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.date}
                    onChange={(e) =>
                      setColFilters((p) => ({ ...p, date: e.target.value }))
                    }
                    placeholder="Lọc ngày..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.department}
                    onChange={(e) =>
                      setColFilters((p) => ({
                        ...p,
                        department: e.target.value,
                      }))
                    }
                    placeholder="Lọc bộ phận..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.hubVendor}
                    onChange={(e) =>
                      setColFilters((p) => ({
                        ...p,
                        hubVendor: e.target.value,
                      }))
                    }
                    placeholder="Lọc HUB/NCC..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.beneficiary}
                    onChange={(e) =>
                      setColFilters((p) => ({
                        ...p,
                        beneficiary: e.target.value,
                      }))
                    }
                    placeholder="Lọc người nhận..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.content}
                    onChange={(e) =>
                      setColFilters((p) => ({ ...p, content: e.target.value }))
                    }
                    placeholder="Lọc nội dung..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5 text-center text-[10px] text-slate-400">
                  —
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.category}
                    onChange={(e) =>
                      setColFilters((p) => ({ ...p, category: e.target.value }))
                    }
                    placeholder="Lọc mục HT..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.fund}
                    onChange={(e) =>
                      setColFilters((p) => ({ ...p, fund: e.target.value }))
                    }
                    placeholder="Lọc sổ quỹ..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.amount}
                    onChange={(e) =>
                      setColFilters((p) => ({ ...p, amount: e.target.value }))
                    }
                    placeholder="Lọc tiền..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-right text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    value={colFilters.status}
                    onChange={(e) =>
                      setColFilters((p) => ({ ...p, status: e.target.value }))
                    }
                    placeholder="Lọc TT..."
                    className="h-7 w-full rounded border border-border bg-white px-2 text-[11px] font-medium outline-none focus:border-primary"
                  />
                </th>
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={12}
                    className="px-4 py-12 text-center text-sm text-muted-foreground"
                  >
                    Chưa có đề nghị thanh toán nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const meta = STATUS_META[item.status] || STATUS_META.PENDING_TREASURY;
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-blue-50/30"
                    >
                      <td className="px-3 py-2.5 font-extrabold text-primary">
                        {item.request_code}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-700">
                        {formatDate(item.request_date)}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-slate-900">
                          {item.department_name || "Bộ phận chung"}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Lập bởi: {item.requester_name}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-800">
                          {[item.hub_code, item.hub_name]
                            .filter(Boolean)
                            .join(" - ") || "—"}
                        </p>
                        {item.vendor_name && (
                          <p className="text-[11px] text-purple-700">
                            NCC:{" "}
                            {[item.vendor_code, item.vendor_name]
                              .filter(Boolean)
                              .join(" - ")}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {item.beneficiary_name || "—"}
                      </td>
                      <td className="max-w-[260px] px-3 py-2.5">
                        <p className="font-semibold text-slate-900">
                          {item.content}
                        </p>
                        {item.source_type && <button type="button" onClick={() => setSourceItem(item)} className="text-left text-[11px] font-bold text-primary underline">Mở chứng từ nguồn</button>}
                        {item.note && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {item.note}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {item.attachment_urls?.length ? (
                          <ReceiptImageLinks images={item.attachment_urls} />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-800">
                        {item.cost_category || (
                          <span className="italic text-slate-400">
                            Chọn khi duyệt
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-slate-800">
                        {[item.fund_code, item.fund_name]
                          .filter(Boolean)
                          .join(" - ") || (
                          <span className="italic text-slate-400">
                            Chọn khi duyệt
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-sm font-black text-rose-700 tabular-nums">
                        {formatMoney(item.amount)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                        >
                          {item.status === "APPROVED" ? (
                            <CheckCircle2 size={12} />
                          ) : item.status === "REJECTED" ? (
                            <XCircle size={12} />
                          ) : (
                            <Clock size={12} />
                          )}
                          {meta.label}
                        </span>
                        {item.accountant_approved_name && (
                          <p className="mt-1 text-[10px] text-slate-500">
                            KT: {item.accountant_approved_name}
                          </p>
                        )}
                        {item.director_approved_name && (
                          <p className="text-[10px] text-emerald-700">
                            Duyệt chi: {item.director_approved_name}
                          </p>
                        )}
                        {item.rejected_reason && (
                          <p className="mt-0.5 text-[10px] font-semibold text-red-600">
                            Lý do: {item.rejected_reason}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {item.can_approve && (
                            <>
                              <button
                                type="button"
                                onClick={() => setApprovingItem(item)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700"
                                title="Chọn quỹ và duyệt chi"
                              >
                                <ClipboardCheck size={13} />
                                Duyệt chi
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectingItem(item)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 text-[11px] font-bold text-red-700 hover:bg-red-100"
                                title="Từ chối đề nghị"
                              >
                                Từ chối
                              </button>
                            </>
                          )}
                          {item.status === "REJECTED" && canEdit(item) && (
                            <button type="button" onClick={() => setResubmittingItem(item)} className="h-8 rounded-lg border border-blue-200 px-2 text-[11px] font-bold text-blue-700">Sửa và gửi lại</button>
                          )}
                          {item.status !== "APPROVED" && canEdit(item) && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(item)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                              title="Xóa đề nghị"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </DraggableScrollTableContainer>

      {/* Create Modal */}
      {createOpen && (
        <CreatePaymentRequestModal
          expenseCategories={expenseCategories}
          onClose={() => setCreateOpen(false)}
          onCreated={async (code) => {
            setCreateOpen(false);
            setSuccessMsg(
              `Đã gửi đề nghị ${code}. Chờ Thủ quỹ duyệt chi.`,
            );
            await loadRequests();
          }}
        />
      )}

      {/* Approve & Transfer to Cash Journal Modal */}
      {approvingItem && (
        <ApprovePaymentRequestModal
          item={approvingItem}
          expenseCategories={expenseCategories}
          onClose={() => setApprovingItem(null)}
          onOpenSource={() => setSourceItem(approvingItem)}
          onApproved={async (msg) => {
            setApprovingItem(null);
            setSuccessMsg(msg);
            await loadRequests();
          }}
        />
      )}

      {resubmittingItem && (
        <ApprovePaymentRequestModal
          item={resubmittingItem} resubmit expenseCategories={expenseCategories}
          onClose={() => setResubmittingItem(null)}
          onApproved={async (message) => {
            setResubmittingItem(null);
            setSuccessMsg(message);
            await loadRequests();
          }}
        />
      )}

      {/* Reject Modal */}
      {rejectingItem && (
        <RejectPaymentRequestModal
          item={rejectingItem}
          onClose={() => setRejectingItem(null)}
          onRejected={async () => {
            setRejectingItem(null);
            setSuccessMsg(`Đã từ chối đề nghị ${rejectingItem.request_code}.`);
            await loadRequests();
          }}
        />
      )}
      {sourceItem && <PaymentRequestSourceDialog key={sourceItem.id} item={sourceItem} onClose={() => setSourceItem(null)} />}
    </div>
  );
}

function CreatePaymentRequestModal({
  expenseCategories,
  onClose,
  onCreated,
}: {
  expenseCategories: string[];
  onClose: () => void;
  onCreated: (code: string) => Promise<void>;
}) {
  const [requestDate, setRequestDate] = useState(todayIso());
  const [departmentName, setDepartmentName] = useState("Vận hành kho");
  const [beneficiary, setBeneficiary] = useState("");
  const [hubId, setHubId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [costCategory, setCostCategory] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [content, setContent] = useState("");
  const [note, setNote] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [options, setOptions] = useState<{ hubs: HubOption[]; vendors: VendorOption[] }>();
  const [optionsError, setOptionsError] = useState("");
  const [optionsAttempt, setOptionsAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    void apiRequest<{ hubs: HubOption[]; vendors: VendorOption[] }>("/finance/payment-requests/options", { signal: abort.signal }).then(
      (value) => { if (!abort.signal.aborted) setOptions(value); },
      (failure: unknown) => { if (!abort.signal.aborted) setOptionsError(failure instanceof Error ? failure.message : "Không tải được danh mục HUB và NCC."); },
    );
    return () => abort.abort();
  }, [optionsAttempt]);

  const submit = async () => {
    if (saving || uploading) return;
    const amount = parseAmountInput(amountInput);
    if (amount <= 0) {
      setError("Số tiền đề nghị thanh toán phải lớn hơn 0.");
      return;
    }
    if (!costCategory.trim()) {
      setError("Vui lòng chọn mục hạch toán.");
      return;
    }
    if (!content.trim()) {
      setError("Vui lòng nhập nội dung đề nghị thanh toán.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const created = await apiRequest<PaymentRequestItem>(
        "/finance/payment-requests",
        {
          method: "POST",
          body: {
            request_date: requestDate,
            department_name: departmentName.trim() || null,
            beneficiary_name: beneficiary.trim() || undefined,
            hub_id: hubId || null,
            vendor_id: vendorId || null,
            cost_category: costCategory.trim() || null,
            amount,
            content: content.trim(),
            note: note.trim() || null,
            attachment_urls: attachments,
          },
        },
      );
      await onCreated(created.request_code || "mới");
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Không tạo được đề nghị thanh toán.",
      );
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={() => !saving && !uploading && onClose()}
      />
      <div role="dialog" aria-modal="true" aria-labelledby="create-payment-request-title" className="relative z-10 flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Bộ phận lập phiếu đề nghị
            </p>
            <h2 id="create-payment-request-title" className="text-base font-black text-foreground">
              Lập Đề nghị thanh toán mới
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || uploading}
            aria-label="Đóng form lập đề nghị"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-bold text-slate-700">
              Ngày đề nghị *
              <input
                type="date"
                value={requestDate}
                onChange={(e) => setRequestDate(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-border px-3 text-xs font-semibold"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Bộ phận lập đề nghị *
              <input
                list="eco-department-suggestions"
                value={departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                placeholder="VD: Vận hành kho, Điều phối xe..."
                className="mt-1 h-9 w-full rounded-lg border border-border px-3 text-xs font-semibold"
              />
              <datalist id="eco-department-suggestions">
                <option value="Vận hành kho" />
                <option value="Điều phối xe" />
                <option value="Giao nhận chặng cuối" />
                <option value="Hành chính nhân sự" />
                <option value="Kế toán" />
                <option value="Kinh doanh & CSKH" />
                <option value="Bưu cục HAN" />
                <option value="Bưu cục HCM" />
              </datalist>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Số tiền đề nghị (VNĐ) *
              <input
                type="text"
                inputMode="numeric"
                value={amountInput}
                onChange={(e) =>
                  setAmountInput(formatAmountInput(e.target.value))
                }
                placeholder="0"
                className="mt-1 h-9 w-full rounded-lg border border-border px-3 text-right text-sm font-black text-rose-700"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-bold text-slate-700">
              Đối tượng / Người thụ hưởng (không bắt buộc)
              <input
                value={beneficiary}
                maxLength={255}
                onChange={(e) => setBeneficiary(e.target.value)}
                placeholder="Tên cá nhân / đơn vị nhận tiền..."
                className="mt-1 h-9 w-full rounded-lg border border-border px-3 text-xs font-semibold"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Bưu cục (HUB)
              <select
                value={hubId}
                disabled={!options}
                onChange={(e) => setHubId(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-border px-2.5 text-xs font-semibold"
              >
                <option value="">— Chọn HUB (nếu có) —</option>
                {options?.hubs.map((h) => (
                  <option key={h.id} value={String(h.id)}>
                    {hubLabel(h)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Nhà cung cấp (NCC)
              <select
                value={vendorId}
                disabled={!options}
                onChange={(e) => setVendorId(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-border px-2.5 text-xs font-semibold"
              >
                <option value="">— Không chọn / Nội bộ —</option>
                {options?.vendors.map((v) => (
                  <option key={v.id} value={String(v.id)}>
                    {vendorLabel(v)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!options && !optionsError && <p role="status" className="text-xs text-muted-foreground">Đang tải danh mục HUB và NCC…</p>}
          {optionsError && <p role="alert" className="text-xs text-red-700">{optionsError} <button type="button" className="font-bold underline" onClick={() => { setOptionsError(""); setOptionsAttempt((attempt) => attempt + 1); }}>Tải lại</button></p>}

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Mục hạch toán
            </label>
            <SearchableSelect
              value={costCategory}
              onValueChange={setCostCategory}
              options={[
                { value: "", label: "Chọn mục hạch toán" },
                ...expenseCategories.map((c) => ({ value: c, label: c })),
              ]}
              placeholder="Chọn loại chi phí đề xuất..."
            />
          </div>

          <label className="block text-xs font-bold text-slate-700">
            Nội dung đề nghị thanh toán *
            <input
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="VD: Đề nghị thanh toán tiền mua vật tư băng keo kho HAN..."
              className="mt-1 h-9 w-full rounded-lg border border-border px-3 text-xs font-semibold"
            />
          </label>

          <label className="block text-xs font-bold text-slate-700">
            Ghi chú / Thông tin số tài khoản nhận tiền
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Số TK ngân hàng, tên chủ TK hoặc ghi chú chứng từ..."
              className="mt-1 h-9 w-full rounded-lg border border-border px-3 text-xs font-medium"
            />
          </label>

          <div>
            <p className="mb-1 text-xs font-bold text-slate-700">
              Ảnh hóa đơn / Chứng từ đính kèm
            </p>
            <ReceiptImagePicker
              images={attachments}
              onChange={setAttachments}
              onUploadingChange={setUploading}
              disabled={saving}
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving || uploading}
            className="h-9 rounded-lg border border-border bg-white px-4 text-xs font-bold text-slate-700"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving || uploading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-white disabled:opacity-60"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            Gửi đề nghị thanh toán
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ApprovePaymentRequestModal({ item, expenseCategories, onClose, onOpenSource, onApproved, resubmit = false }: {
  item: PaymentRequestItem;
  expenseCategories: string[];
  onClose: () => void;
  onOpenSource?: () => void;
  onApproved: (message: string) => Promise<void>;
  resubmit?: boolean;
}) {
  const [fundId, setFundId] = useState("");
  const [category, setCategory] = useState(item.cost_category || "");
  const [amount, setAmount] = useState(formatAmountInput(String(item.amount)));
  const [note, setNote] = useState(item.note || "");
  const [attachments, setAttachments] = useState(item.attachment_urls || []);
  const [beneficiary, setBeneficiary] = useState(item.beneficiary_name || "");
  const [content, setContent] = useState(item.content);
  const [proof, setProof] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [funds, setFunds] = useState<CashFundOption[]>();
  const [fundError, setFundError] = useState("");
  const eligibleFunds = funds?.filter((fund) => fund.is_active !== false && (!fund.hub_id || !item.hub_id || String(fund.hub_id) === item.hub_id)) ?? [];
  const categories = [...new Set([category, ...expenseCategories].filter(Boolean))];

  useEffect(() => {
    if (resubmit) return;
    const abort = new AbortController();
    void apiRequest<CashFundOption[]>("/finance/cash-funds", { signal: abort.signal }).then(
      (result) => { if (!abort.signal.aborted) setFunds(result); },
      (failure: unknown) => { if (!abort.signal.aborted) setFundError(failure instanceof Error ? failure.message : "Không tải được quỹ chi."); },
    );
    return () => abort.abort();
  }, [resubmit]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || uploading) return;
    setSaving(true);
    setError("");
    try {
      const body = resubmit
        ? { cost_category: category, note, amount: item.amount_locked ? undefined : parseAmountInput(amount),
          attachment_urls: attachments, beneficiary_name: item.source_type ? undefined : beneficiary.trim(), content: item.source_type ? undefined : content.trim() }
        : { cost_category: category, fund_id: fundId, proof_image_url: proof[0] };
      await apiRequest(`/finance/payment-requests/${item.id}/${resubmit ? "resubmit" : "approve"}`, { method: "PATCH", body });
      await onApproved(resubmit ? `Đã gửi lại đề nghị ${item.request_code}.` : `Đã duyệt chi phiếu ${item.request_code}.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không lưu được đề nghị.");
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "mt-1 h-9 w-full rounded-lg border border-border px-3 text-sm";
  return createPortal(
    <div className="fixed inset-0 z-[9999] grid place-items-center bg-slate-950/45 p-4">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="treasury-action-title" className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-auto rounded-2xl bg-white p-5 shadow-2xl">
        <h2 id="treasury-action-title" className="font-black">{resubmit ? "Sửa và gửi lại" : "Duyệt chi"} · {item.request_code}</h2>
        <p className="text-sm text-slate-700">{item.content} · {formatMoney(item.amount)}</p>
        {item.source_type && onOpenSource && <button type="button" onClick={onOpenSource} className="text-xs font-bold text-primary underline">Mở chứng từ nguồn</button>}
        {resubmit && item.rejected_reason && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{item.rejected_reason}</p>}
        <label className="block text-xs font-bold">Mục hạch toán
          <select required value={category} disabled={Boolean(item.cost_category) && (!resubmit || item.source_type === 'SALARY_ADVANCE')} onChange={(event) => setCategory(event.target.value)} className={inputClass}>
            <option value="">Chọn mục hạch toán</option>
            {categories.map((option) => <option key={option}>{option}</option>)}
          </select>
        </label>
        {resubmit ? <>
          {!item.source_type && <>
            <label className="block text-xs font-bold">Đối tượng / Người thụ hưởng (không bắt buộc)<input maxLength={255} value={beneficiary} onChange={(event) => setBeneficiary(event.target.value)} className={inputClass} /></label>
            <label className="block text-xs font-bold">Nội dung<input required maxLength={1000} value={content} onChange={(event) => setContent(event.target.value)} className={inputClass} /></label>
          </>}
          <label className="block text-xs font-bold">Số tiền (đ)
            <input required inputMode="numeric" disabled={item.amount_locked} value={amount} onChange={(event) => setAmount(formatAmountInput(event.target.value))} className={inputClass} />
          </label>
          <label className="block text-xs font-bold">Ghi chú
            <textarea maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 w-full rounded-lg border border-border p-2 text-sm" />
          </label>
          <ReceiptImagePicker images={attachments} onChange={setAttachments} onUploadingChange={setUploading} disabled={saving} />
        </> : <label className="block text-xs font-bold">Quỹ chi
          <select required disabled={!eligibleFunds.length} value={fundId} onChange={(event) => setFundId(event.target.value)} className={inputClass}>
            <option value="">{fundError ? "Không tải được quỹ chi" : !funds ? "Đang tải quỹ chi…" : eligibleFunds.length ? "Chọn quỹ chi" : "Không có quỹ chi phù hợp"}</option>
            {eligibleFunds.map((fund) => <option key={fund.id} value={fund.id}>{fundLabel(fund)}</option>)}
          </select>
        </label>}
        {!resubmit && <div className="space-y-2">
          <p className="text-xs font-bold">Ảnh chứng từ thanh toán <span className="font-normal text-muted-foreground">(không bắt buộc)</span></p>
          {!!item.attachment_urls?.length && <div className="flex flex-wrap gap-x-3 gap-y-1">
            {item.attachment_urls.map((url, index) => <ProofImageButton key={url} imageUrl={url} label={`Xem ảnh đã có ${index + 1}`} />)}
          </div>}
          <ReceiptImagePicker images={proof} onChange={setProof} maxImages={1} onUploadingChange={setUploading} disabled={saving} />
        </div>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {fundError && <p role="alert" className="text-sm text-red-700">{fundError}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving || uploading} className="rounded-lg border px-3 py-2 text-sm font-bold">Đóng</button>
          <button type="submit" disabled={saving || uploading || (!resubmit && !fundId)} className="rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white disabled:opacity-60">
            {saving ? "Đang lưu…" : resubmit ? "Gửi duyệt lại" : "Xác nhận chi"}
          </button>
        </div>
      </form>
    </div>, document.body,
  );
}

function RejectPaymentRequestModal({
  item,
  onClose,
  onRejected,
}: {
  item: PaymentRequestItem;
  onClose: () => void;
  onRejected: () => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!reason.trim()) { setError("Vui lòng nhập lý do từ chối."); return; }
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/finance/payment-requests/${item.id}/reject`, {
        method: "PATCH",
        body: { reason: reason.trim() },
      });
      await onRejected();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Không từ chối được đề nghị.",
      );
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={() => !saving && onClose()}
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-border bg-white p-5 shadow-2xl">
        <h3 className="text-base font-black text-red-700">
          Từ chối đề nghị {item.request_code}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          {item.content} ({formatMoney(item.amount)})
        </p>
        <label className="mt-3 block text-xs font-bold text-slate-700">
          Lý do từ chối
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Nhập lý do từ chối..."
            className="mt-1 h-9 w-full rounded-lg border border-border px-3 text-xs font-medium"
          />
        </label>
        {error && (
          <p className="mt-2 text-xs font-bold text-red-600">{error}</p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-9 rounded-lg border border-border px-4 text-xs font-bold"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-bold text-white"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            Xác nhận từ chối
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

