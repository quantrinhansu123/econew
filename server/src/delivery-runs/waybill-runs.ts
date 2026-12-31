import type { EntityManager } from 'typeorm';

export interface WaybillRun {
  waybill_id: string;
  task_key: string;
  run_id: string;
  license_plate: string | null;
  driver_name: string | null;
  package_count: number;
  status: string;
}

// Call only with the IDs from the caller's hub-scoped page. Historical tasks
// can retain their original key after the split itself has been removed.
export async function waybillRuns(db: Pick<EntityManager, 'query'>, ids: string[]) {
  const grouped = new Map<string, WaybillRun[]>();
  if (!ids.length) return grouped;
  const rows = await db.query<WaybillRun[]>(`
    SELECT a.waybill_id, a.task_key, a.run_id, r.license_plate, r.driver_name, a.package_count,
      CASE WHEN a.report_status IS NOT NULL THEN a.report_status
           WHEN a.task_key LIKE 'split:%' AND s.id IS NULL THEN 'HANDED_OVER'
           WHEN a.handed_over_at IS NULL THEN 'LOADED'
           WHEN coalesce(s.load_status::text, w.current_state::text) IN ('DELIVERED','RETURNED')
             THEN coalesce(s.load_status::text, w.current_state::text)
           ELSE 'OUT_FOR_DELIVERY' END AS status
    FROM delivery_run_tasks a
    JOIN delivery_runs r ON r.id=a.run_id AND r.deleted_at IS NULL
    JOIN waybills w ON w.id=a.waybill_id AND w.dest_hub_id=r.hub_id
    LEFT JOIN waybill_splits s ON s.id=a.split_id AND s.waybill_id=a.waybill_id
    WHERE a.waybill_id=ANY($1::bigint[]) AND a.released_at IS NULL
      AND (a.task_key NOT LIKE 'split:%' OR s.id IS NOT NULL OR a.handed_over_at IS NOT NULL)
    ORDER BY a.waybill_id, a.id`, [ids]);
  for (const row of rows) {
    const list = grouped.get(row.waybill_id) ?? [];
    list.push(row);
    grouped.set(row.waybill_id, list);
  }
  return grouped;
}
