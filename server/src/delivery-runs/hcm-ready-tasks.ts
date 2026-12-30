import type { EntityManager } from 'typeorm';

export const HCM_LOCAL_SPLIT_LABEL = 'Giao hàng HCM';

export interface RunTask {
  task_key: string;
  waybill_id: string;
  split_id: string | null;
  trip_id: string | null;
  package_count: number;
  delivery_status: 'IN_TRANSIT' | 'AT_DEST_HUB' | 'DELIVERED';
}

export type DeliveryRunTaskRef = Pick<RunTask, 'task_key' | 'waybill_id' | 'split_id'>;

export function findHcmReadyTasks(
  manager: EntityManager, hubId: string, keys: string[] | null, runId: string | null,
  q = '', offset = 0, status = '', waybillIds: string[] | null = null,
): Promise<RunTask[]> {
  return manager.query(`
    WITH eligible_bills AS (
      SELECT w.id, w.waybill_code, w.receiver_name, w.receiver_phone, w.receiver_address, w.package_count,
        w.current_state, w.delivery_preparation_status, w.delivery_scheduled_at
      FROM waybills w
      WHERE w.dest_hub_id = $1 AND w.deleted_at IS NULL
        AND w.delivery_assignment_type IS DISTINCT FROM 'CUSTOMER_PICKUP'
        AND ($2::text = '' OR w.waybill_code ILIKE $2 OR w.receiver_name ILIKE $2 OR w.receiver_phone ILIKE $2)
        AND ($8::bigint[] IS NULL OR w.id = ANY($8))
    ), tasks AS (
      SELECT 'waybill:' || w.id AS task_key, w.id AS waybill_id, NULL::bigint AS split_id, NULL::bigint AS trip_id,
        GREATEST(COALESCE(w.package_count, 1), 1) AS package_count,
        w.waybill_code, w.receiver_name, w.receiver_phone, w.receiver_address, w.delivery_scheduled_at,
        w.package_count AS order_total_packages, w.current_state::text AS delivery_status
      FROM eligible_bills w
      WHERE (w.current_state = 'DELIVERED' OR (w.current_state = 'AT_DEST_HUB' AND w.delivery_preparation_status = 'READY'))
        AND NOT EXISTS (SELECT 1 FROM waybill_splits s WHERE s.waybill_id = w.id)
      UNION ALL
      SELECT 'split:' || s.id, w.id, s.id, s.trip_id, s.package_count,
        w.waybill_code, w.receiver_name, w.receiver_phone, w.receiver_address, w.delivery_scheduled_at, w.package_count,
        CASE WHEN s.load_status = 'DELIVERED' THEN 'DELIVERED' WHEN t.status = 'IN_TRANSIT' THEN 'IN_TRANSIT' ELSE 'AT_DEST_HUB' END
      FROM eligible_bills w JOIN waybill_splits s ON s.waybill_id = w.id
      LEFT JOIN trips t ON t.id = s.trip_id
      -- A later portion can still be in the warehouse or on a planned manifest.
      -- Qualify each portion by its own trip and loading state.
      WHERE s.package_count > 0 AND w.current_state <> 'CANCELLED' AND (
        (s.load_status = 'DELIVERED' AND ((s.trip_id IS NULL AND s.carrier_label = '${HCM_LOCAL_SPLIT_LABEL}') OR t.status IN ('IN_TRANSIT', 'ARRIVED', 'COMPLETED')))
        OR (s.load_status = 'ARRIVED' AND ((s.trip_id IS NULL AND s.carrier_label = '${HCM_LOCAL_SPLIT_LABEL}') OR t.status = 'ARRIVED') AND w.delivery_preparation_status = 'READY'
          AND w.current_state NOT IN ('DELIVERED', 'RETURNED'))
        OR (t.status = 'IN_TRANSIT' AND s.load_status IN ('DEPARTED', 'IN_TRANSIT')
          AND w.delivery_preparation_status = 'READY' AND w.current_state NOT IN ('DELIVERED', 'RETURNED'))
      )
    )
    SELECT tasks.* FROM tasks
    WHERE ($3::text[] IS NULL OR task_key = ANY($3)) AND ($7::text = '' OR delivery_status = $7)
      AND NOT EXISTS (
        SELECT 1 FROM delivery_run_tasks x WHERE x.task_key = tasks.task_key AND x.released_at IS NULL
          AND x.run_id IS DISTINCT FROM $4::bigint AND x.handed_over_at IS NULL
      )
      AND (tasks.delivery_status <> 'DELIVERED' OR NOT EXISTS (
        SELECT 1 FROM delivery_run_tasks x WHERE x.task_key = tasks.task_key AND x.released_at IS NULL
          AND x.run_id IS DISTINCT FROM $4::bigint AND x.handed_over_at IS NOT NULL
      ))
    ORDER BY (delivery_status = 'DELIVERED'), delivery_scheduled_at ASC NULLS LAST, waybill_id DESC, split_id
    LIMIT $5 OFFSET $6`, [hubId, q ? `%${q}%` : '', keys, runId, keys?.length ?? 51, offset, status, waybillIds]);
}
