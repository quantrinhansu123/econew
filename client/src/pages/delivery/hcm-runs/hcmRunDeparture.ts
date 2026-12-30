const HCM_OFFSET_HOURS = 7;

export function toHcmDepartureInput(date: Date) {
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() + HCM_OFFSET_HOURS * 3_600_000).toISOString().slice(0, 16);
}

export function fromHcmDepartureInput(value: string) {
  return `${value}:00+07:00`;
}

const runTimestamp = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function formatRunTimestamp(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? runTimestamp.format(date) : '—';
}
