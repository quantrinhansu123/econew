import { TripStatus } from '../common/enums';
import { HCM_LOCAL_SPLIT_LABEL } from '../delivery-runs/hcm-ready-tasks';
import { WaybillSplitLoadStatus } from './dto/waybill-split-load-status.enum';
import { WaybillStatus } from './dto/waybill.enums';

export interface DeliveryTaskPageRow {
  total: string;
  waybill_id: string | null;
  split_id: string | null;
  task_state: WaybillStatus | null;
  assigned_count?: string;
  assigned_prior?: string;
  assigned_packages?: number;
  split_prior?: string;
}

export function buildDeliveryTaskPageQuery(
  [scopeSql, scopeParameters]: [string, unknown[]],
  requestedStatuses: string[],
  page: number,
  limit: number,
): [string, unknown[]] {
  const finished = [WaybillStatus.DELIVERED, WaybillStatus.RETURNED];
  const includeFinished = finished.some((status) => requestedStatuses.includes(status));
  const activeWaybillStates = [WaybillStatus.AT_DEST_HUB, WaybillStatus.OUT_FOR_DELIVERY, ...(includeFinished ? finished : [])];
  const arrivedTripStates = [TripStatus.ARRIVED, TripStatus.COMPLETED];
  const activeTripStates = [TripStatus.IN_TRANSIT, ...arrivedTripStates];
  const qualifyingTripStates = !requestedStatuses.length || requestedStatuses.includes(WaybillStatus.IN_TRANSIT)
    ? activeTripStates
    : arrivedTripStates;
  const parameters = [...scopeParameters];
  const bind = (value: unknown) => `$${parameters.push(value)}`;
  const activeTrips = bind(activeTripStates);
  const qualifyingTrips = bind(qualifyingTripStates);
  const activeWaybills = bind(activeWaybillStates);
  const statuses = bind(requestedStatuses);
  const pageLimit = bind(limit);
  const pageOffset = bind(Math.min((page - 1) * limit, Number.MAX_SAFE_INTEGER));

  // Keep task state precedence in sync with WaybillsService.deliveryTaskState.
  const sql = `
    WITH scoped_waybills AS (${scopeSql}),
    active_splits AS (
      SELECT split.id, split.waybill_id, split.loading_position, split.load_status,
        COALESCE(split.delivery_dispatch <> 'null'::jsonb, false) AS has_dispatch,
        COALESCE(trip.status::text, '${TripStatus.ARRIVED}') AS trip_status
      FROM scoped_waybills waybill
      JOIN waybill_splits split ON split.waybill_id = waybill.id
      LEFT JOIN trips trip ON trip.id = split.trip_id
      WHERE ((trip.status::text = ANY(${activeTrips}) AND (trip.status <> '${TripStatus.COMPLETED}'
        OR split.load_status IN ('ARRIVED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED')))
        OR (split.trip_id IS NULL AND split.carrier_label = '${HCM_LOCAL_SPLIT_LABEL}' AND split.load_status IN (
        '${WaybillSplitLoadStatus.ARRIVED}', '${WaybillSplitLoadStatus.OUT_FOR_DELIVERY}',
        '${WaybillSplitLoadStatus.DELIVERED}', '${WaybillSplitLoadStatus.RETURNED}')))
        ${includeFinished ? '' : `AND split.load_status NOT IN ('${WaybillSplitLoadStatus.DELIVERED}', '${WaybillSplitLoadStatus.RETURNED}')`}
    ),
    tasks AS (
      SELECT waybill.id AS waybill_id, waybill.created_at, split.id AS split_id, split.loading_position,
        CASE
          WHEN split.id IS NULL THEN waybill.current_state::text
          WHEN split.load_status = '${WaybillSplitLoadStatus.DELIVERED}' THEN '${WaybillStatus.DELIVERED}'
          WHEN split.load_status = '${WaybillSplitLoadStatus.RETURNED}' THEN '${WaybillStatus.RETURNED}'
          WHEN split.trip_status = '${TripStatus.IN_TRANSIT}' THEN '${WaybillStatus.IN_TRANSIT}'
          WHEN split.load_status = '${WaybillSplitLoadStatus.OUT_FOR_DELIVERY}' THEN '${WaybillStatus.OUT_FOR_DELIVERY}'
          WHEN NOT split.has_dispatch AND waybill.current_state IN ('${WaybillStatus.OUT_FOR_DELIVERY}', '${WaybillStatus.DELIVERED}', '${WaybillStatus.RETURNED}') THEN waybill.current_state::text
          ELSE '${WaybillStatus.AT_DEST_HUB}'
        END AS task_state
      FROM scoped_waybills waybill
      LEFT JOIN active_splits split ON split.waybill_id = waybill.id
      WHERE waybill.current_state <> 'CANCELLED'
        AND (split.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM waybill_splits existing WHERE existing.waybill_id=waybill.id))
        AND (waybill.current_state = ANY(${activeWaybills}) OR EXISTS (
        SELECT 1 FROM active_splits qualifying
        WHERE qualifying.waybill_id = waybill.id AND qualifying.trip_status = ANY(${qualifyingTrips})
      ))
    ),
    matching_tasks AS (
      SELECT * FROM tasks WHERE cardinality(${statuses}::text[]) = 0 OR task_state = ANY(${statuses}::text[])
    )
    SELECT totals.total, page.waybill_id, page.split_id, page.task_state,
      allocation.assigned_count, allocation.assigned_prior, allocation.assigned_packages,
      (SELECT sum(prev.package_count) FROM waybill_splits prev JOIN waybill_splits cur ON cur.id=page.split_id
       WHERE prev.waybill_id=page.waybill_id AND (prev.trip_id,prev.id)<(cur.trip_id,cur.id)) AS split_prior
    FROM (SELECT COUNT(*) AS total FROM matching_tasks) totals
    LEFT JOIN LATERAL (
      SELECT * FROM matching_tasks
      ORDER BY created_at DESC, waybill_id DESC, loading_position ASC NULLS LAST, split_id ASC
      LIMIT ${pageLimit} OFFSET ${pageOffset}
    ) page ON true
    LEFT JOIN LATERAL (
      SELECT * FROM (
        SELECT a.id, a.split_id, a.package_count AS assigned_packages,
          sum(a.package_count) OVER () AS assigned_count,
          sum(a.package_count) OVER (ORDER BY a.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS assigned_prior
        FROM delivery_run_tasks a JOIN delivery_runs dr ON dr.id=a.run_id
        WHERE a.waybill_id=page.waybill_id AND a.released_at IS NULL AND dr.deleted_at IS NULL
      ) assigned WHERE assigned.split_id IS NOT DISTINCT FROM page.split_id
      ORDER BY assigned.id DESC LIMIT 1
    ) allocation ON true
    ORDER BY page.created_at DESC, page.waybill_id DESC, page.loading_position ASC NULLS LAST, page.split_id ASC
  `;
  return [sql, parameters];
}
