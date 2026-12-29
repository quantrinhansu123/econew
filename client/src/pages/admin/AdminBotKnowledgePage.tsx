import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Loader2, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { ConfirmDialog, type ConfirmDialogState } from '../../components/ui/ConfirmDialog';

type KnowledgeItem = {
  id: string;
  title: string;
  content: string;
  tags: string;
  is_active: boolean;
  updated_at: string;
};

type KnowledgeListResponse = {
  items: KnowledgeItem[];
  meta?: { total?: number; page?: number; limit?: number };
};

type FormState = {
  id?: string;
  title: string;
  content: string;
  tags: string;
  is_active: boolean;
};

const emptyForm: FormState = { title: '', content: '', tags: '', is_active: true };
const inputClass =
  'w-full rounded-xl border border-border bg-white px-3 py-2 text-[13px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/10';

export default function AdminBotKnowledgePage() {
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<FormState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);

  const load = useCallback(async (page = meta.page) => {
    setIsLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(meta.limit) });
      if (keyword.trim()) params.set('keyword', keyword.trim());
      const res = await apiRequest<KnowledgeListResponse>(`/bot-knowledge?${params.toString()}`);
      const list = res.items ?? [];
      const total = res.meta?.total ?? list.length;
      setItems(list);
      setMeta((prev) => ({ ...prev, page, total }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được tri thức bot.');
      setItems([]);
    } finally {
      setIsLoading(false);
    }
  }, [keyword, meta.limit, meta.page]);

  useEffect(() => {
    void load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword]);

  const openCreate = () => {
    setFormError('');
    setForm({ ...emptyForm });
  };

  const openEdit = (item: KnowledgeItem) => {
    setFormError('');
    setForm({ id: item.id, title: item.title, content: item.content, tags: item.tags, is_active: item.is_active });
  };

  const submitForm = async () => {
    if (!form) return;
    if (!form.title.trim() || !form.content.trim()) {
      setFormError('Vui lòng nhập tiêu đề và nội dung.');
      return;
    }
    setIsSubmitting(true);
    setFormError('');
    try {
      const payload = {
        title: form.title.trim(),
        content: form.content.trim(),
        tags: form.tags.trim(),
        is_active: form.is_active,
      };
      if (form.id) await apiRequest(`/bot-knowledge/${form.id}`, { method: 'PATCH', body: payload });
      else await apiRequest('/bot-knowledge', { method: 'POST', body: payload });
      setForm(null);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Không lưu được tri thức.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const removeItem = (item: KnowledgeItem) => {
    setConfirmDialog({
      title: 'Xoá tri thức bot',
      message: `Bạn có chắc muốn xoá "${item.title}"?`,
      confirmLabel: 'Xoá',
      danger: true,
      onConfirm: async () => {
        try {
          await apiRequest(`/bot-knowledge/${item.id}`, { method: 'DELETE' });
          await load();
        } catch (err) {
          setError(err instanceof ApiError ? err.message : 'Không xoá được tri thức.');
        }
      },
    });
  };

  const totalPages = Math.max(1, Math.ceil(meta.total / meta.limit));

  return (
    <div className="flex h-full flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-foreground">
            <BookOpen size={22} /> Tri thức Bot Zalo
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Nội dung bot econew dùng để trả lời câu hỏi thông tin dự án (giới thiệu, tính năng, quy trình, FAQ...).
          </p>
        </div>
        <button type="button" onClick={openCreate} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-[13px] font-bold text-white shadow-sm hover:bg-primary/90">
          <Plus size={16} /> Thêm tri thức
        </button>
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2">
        <Search size={16} className="text-muted-foreground" />
        <input
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="Tìm theo tiêu đề, nội dung, tags..."
          className="w-full bg-transparent text-[13px] font-medium outline-none"
        />
      </div>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] font-semibold text-red-600">{error}</div> : null}

      <div className="flex-1 overflow-auto rounded-2xl border border-border bg-card">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-muted-foreground"><Loader2 size={18} className="animate-spin" /> Đang tải...</div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-muted-foreground">Chưa có tri thức nào. Bấm "Thêm tri thức" để tạo nội dung đầu tiên.</div>
        ) : (
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-border bg-muted/40 text-[12px] uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Tiêu đề</th>
                <th className="hidden px-4 py-3 md:table-cell">Tags</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="hidden px-4 py-3 lg:table-cell">Cập nhật</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b border-border/70 last:border-0">
                  <td className="max-w-[360px] px-4 py-3">
                    <div className="font-bold text-foreground">{item.title}</div>
                    <div className="mt-0.5 line-clamp-2 text-[12px] text-muted-foreground">{item.content}</div>
                  </td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {item.tags ? item.tags.split(',').map((tag) => tag.trim()).filter(Boolean).map((tag) => (
                        <span key={tag} className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{tag}</span>
                      )) : <span className="text-muted-foreground">—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${item.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {item.is_active ? 'Đang bật' : 'Đã tắt'}
                    </span>
                  </td>
                  <td className="hidden px-4 py-3 text-[12px] text-muted-foreground lg:table-cell">
                    {item.updated_at ? new Date(item.updated_at).toLocaleString('vi-VN') : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => openEdit(item)} title="Sửa" className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil size={15} /></button>
                      <button type="button" onClick={() => removeItem(item)} title="Xoá" className="rounded-lg p-2 text-red-500 hover:bg-red-50"><Trash2 size={15} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {meta.total > meta.limit ? (
        <div className="flex items-center justify-end gap-2 text-[13px]">
          <button type="button" disabled={meta.page <= 1} onClick={() => void load(meta.page - 1)} className="rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40">Trước</button>
          <span className="text-muted-foreground">Trang {meta.page}/{totalPages}</span>
          <button type="button" disabled={meta.page >= totalPages} onClick={() => void load(meta.page + 1)} className="rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40">Sau</button>
        </div>
      ) : null}

      {form ? (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setForm(null)}>
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h2 className="text-[15px] font-extrabold">{form.id ? 'Sửa tri thức bot' : 'Thêm tri thức bot'}</h2>
              <button type="button" onClick={() => setForm(null)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"><X size={18} /></button>
            </div>
            <div className="max-h-[70vh] space-y-4 overflow-y-auto p-5">
              <label className="block">
                <span className="mb-1 block text-[12px] font-bold">Tiêu đề *</span>
                <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} maxLength={255} className={inputClass} placeholder="VD: Giới thiệu hệ thống ECO Transport" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-bold">Nội dung *</span>
                <textarea value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} maxLength={20000} rows={10} className={`${inputClass} resize-y leading-6`} placeholder="Nội dung chi tiết bot dùng để trả lời..." />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-bold">Tags (phân cách bằng dấu phẩy)</span>
                <input value={form.tags} onChange={(event) => setForm({ ...form, tags: event.target.value })} maxLength={500} className={inputClass} placeholder="giới thiệu, tính năng, quy trình" />
              </label>
              <label className="flex items-center gap-2 text-[13px] font-semibold">
                <input type="checkbox" checked={form.is_active} onChange={(event) => setForm({ ...form, is_active: event.target.checked })} />
                Đang bật (bot được dùng nội dung này)
              </label>
              {formError ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-semibold text-red-600">{formError}</div> : null}
            </div>
            <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-4">
              <button type="button" onClick={() => setForm(null)} className="rounded-xl border border-border px-4 py-2 text-[13px] font-bold text-muted-foreground hover:bg-muted">Hủy</button>
              <button type="button" disabled={isSubmitting} onClick={() => void submitForm()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-[13px] font-bold text-white hover:bg-primary/90 disabled:opacity-60">
                {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : null} Lưu
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
    </div>
  );
}
