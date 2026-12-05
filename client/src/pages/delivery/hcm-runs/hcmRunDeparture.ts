const HCM_OFFSET_HOURS = 7;

export function toHcmDepartureInput(date: Date) {
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() + HCM_OFFSET_HOURS * 3_600_000).toISOString().slice(0, 16);
}

export function fromHcmDepartureInput(value: string) {
  return `${value}:00+07:00`;
}
