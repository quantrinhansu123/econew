// Run from server/ with node --env-file=.env scripts/reconcile-hcm-reports.mjs.
// Dry run by default. --apply commits only unambiguous matches.
import pg from 'pg';
const db = new pg.Client({
  connectionString: process.env.SUPABASE_POOLER_DATABASE_URL || process.env.DATABASE_POOLER_URL || process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 10000,
});
const apply = process.argv.includes('--apply');
await db.connect();
try {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await db.query(`SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='20s';
    CREATE TEMP TABLE matched_reports ON COMMIT DROP AS
    WITH candidates AS (
  SELECT a.*, w.package_count AS bill_qty, w.delivery_photo_url, w.current_state,
    (SELECT sum(other.package_count) FROM delivery_run_tasks other JOIN delivery_runs dr ON dr.id=other.run_id
      WHERE other.waybill_id=a.waybill_id AND other.released_at IS NULL AND dr.deleted_at IS NULL) assigned
  FROM delivery_run_tasks a JOIN delivery_runs r ON r.id=a.run_id AND r.deleted_at IS NULL
  JOIN hubs h ON h.id=r.hub_id AND h.code='HCM'
  JOIN waybills w ON w.id=a.waybill_id AND w.deleted_at IS NULL
  WHERE a.released_at IS NULL AND a.task_key ~ '^split:[0-9]+$' AND a.handed_over_at IS NOT NULL
    AND a.trip_id IS NOT NULL AND a.report_status IS NULL AND w.current_state IN ('AT_DEST_HUB','DELIVERED')
    AND nullif(trim(w.delivery_photo_url),'') IS NOT NULL
    AND EXISTS (SELECT 1 FROM delivery_run_tasks old WHERE old.waybill_id=a.waybill_id
      AND old.split_id IS NULL AND old.task_key LIKE 'split:%' AND old.released_at IS NULL)
), events AS (
  SELECT l.*,lead(l.action) OVER seq next_action,lead(l.id) OVER seq log_id,
    lead(l.created_at) OVER seq delivered, lead(l.changed_by_id) OVER seq reporter,
    lead(l.changes) OVER seq result
  FROM waybill_change_logs l WHERE l.waybill_id IN (SELECT waybill_id FROM candidates)
    AND l.action IN ('DELIVERY_OUT_FOR_DELIVERY','DELIVERY_FAILED','DELIVERY_DELIVERED','STATUS_CORRECTION')
  WINDOW seq AS (PARTITION BY l.waybill_id ORDER BY l.id)
), matched AS (
  SELECT a.*, e.log_id,e.delivered,e.reporter,e.result,
    count(*) over(partition by e.log_id) as links, count(*) over(partition by a.id) as matches
  FROM candidates a JOIN events e ON e.waybill_id=a.waybill_id AND e.action='DELIVERY_OUT_FOR_DELIVERY'
    AND e.created_at=(a.handed_over_at AT TIME ZONE 'UTC')
    AND e.changes#>>'{trip_id,new_value}'=a.trip_id::text
    AND e.next_action='DELIVERY_DELIVERED' AND e.result#>>'{trip_id,new_value}'=a.trip_id::text
    AND e.result#>>'{split_status,new_value}'='DELIVERED' AND e.result#>>'{split_status,old_value}'='OUT_FOR_DELIVERY'
    AND e.delivered>=e.created_at
  WHERE NOT EXISTS (SELECT 1 FROM waybill_change_logs correction WHERE correction.waybill_id=a.waybill_id
    AND correction.action='STATUS_CORRECTION' AND correction.id>e.log_id)
    AND NOT EXISTS (SELECT 1 FROM delivery_run_tasks same WHERE same.id<>a.id AND same.waybill_id=a.waybill_id
      AND same.handed_over_at=a.handed_over_at AND same.trip_id=a.trip_id)
)
SELECT * FROM matched WHERE links=1 AND matches=1 AND assigned<=bill_qty;
    CREATE TEMP TABLE original_totals ON COMMIT DROP AS
      SELECT waybill_id, sum(package_count) qty FROM waybill_splits
      WHERE waybill_id IN (SELECT waybill_id FROM matched_reports) GROUP BY waybill_id;
    SELECT id FROM waybills WHERE id IN (SELECT waybill_id FROM matched_reports) ORDER BY id FOR UPDATE;
    -- Neither release nor recreate a delivery task. Preserve IDs and financial allocations.
    CREATE TEMP TABLE repair_plan ON COMMIT DROP AS
    WITH sources AS (
      SELECT s.*, a.package_count AS linked_qty, a.id AS linked_id
      FROM waybill_splits s LEFT JOIN delivery_run_tasks a ON a.split_id=s.id AND a.released_at IS NULL
      WHERE s.waybill_id IN (SELECT waybill_id FROM matched_reports)
    ), options AS (
      SELECT m.id task, m.waybill_id, m.trip_id, m.task_key, m.package_count qty,
        split_part(m.task_key,':',2)::bigint old_id, s.id source, s.package_count source_qty,
        s.linked_id, s.linked_qty, m.delivered, m.handed_over_at,
        count(*) OVER (PARTITION BY m.id) n
      FROM matched_reports m JOIN sources s ON s.waybill_id=m.waybill_id AND s.trip_id=m.trip_id
      JOIN original_totals totals ON totals.waybill_id=m.waybill_id AND totals.qty=m.bill_qty
      WHERE m.split_id IS NULL AND s.cargo_items IS NULL
        AND NOT EXISTS (SELECT 1 FROM waybill_splits prior WHERE prior.id=split_part(m.task_key,':',2)::bigint)
        AND NOT EXISTS (SELECT 1 FROM delivery_run_tasks other WHERE other.waybill_id=m.waybill_id AND other.trip_id=m.trip_id
          AND other.released_at IS NULL AND NOT EXISTS (SELECT 1 FROM matched_reports ok WHERE ok.id=other.id))
        AND ((s.linked_id IS NOT NULL AND s.load_status='DELIVERED' AND s.package_count>s.linked_qty)
          OR (s.linked_id IS NULL AND s.load_status='ARRIVED' AND s.package_count>=m.package_count
            AND NOT EXISTS (SELECT 1 FROM waybill_change_logs previous WHERE previous.waybill_id=m.waybill_id
              AND previous.action='DELIVERY_DELIVERED' AND previous.changes#>>'{trip_id,new_value}'=m.trip_id::text
              AND NOT EXISTS (SELECT 1 FROM matched_reports ok WHERE ok.log_id=previous.id))))
    ), grouped AS (
      SELECT *,sum(qty) OVER (PARTITION BY source) needed, count(*) OVER (PARTITION BY source) pieces
      FROM options WHERE n=1
    )
    SELECT * FROM grouped WHERE (linked_id IS NOT NULL AND needed+linked_qty=source_qty)
      OR (linked_id IS NULL AND pieces=1 AND needed<=source_qty);
    UPDATE waybill_splits s SET package_count=p.source_qty-p.needed, updated_at=now()
      FROM repair_plan p WHERE s.id=p.source AND p.source_qty>p.needed;
    INSERT INTO waybill_splits(id,waybill_id,trip_id,truck_id,package_count,loading_position,carrier_label,
      created_at,updated_at,load_status,expected_arrival_at)
    SELECT p.old_id,p.waybill_id,p.trip_id,s.truck_id,p.qty,s.loading_position,s.carrier_label,
      p.handed_over_at AT TIME ZONE 'UTC',now(),'DELIVERED',s.expected_arrival_at
    FROM repair_plan p JOIN waybill_splits s ON s.id=p.source WHERE p.source_qty>p.needed;
    UPDATE waybill_splits s SET load_status='DELIVERED',updated_at=now()
      FROM repair_plan p WHERE p.source_qty=p.needed AND s.id=p.source;
    UPDATE delivery_run_tasks a SET
      split_id=CASE WHEN p.source_qty=p.needed THEN p.source ELSE p.old_id END,
      task_key=CASE WHEN p.source_qty=p.needed THEN 'split:'||p.source ELSE p.task_key END
      FROM repair_plan p WHERE a.id=p.task;
    -- Require a verified physical split before attaching a result to a run.
    UPDATE delivery_run_tasks a SET report_status='DELIVERED',reported_at=m.delivered AT TIME ZONE 'UTC',
      reported_by=m.reporter,report_log_id=m.log_id,
      report_photos=CASE WHEN (m.result#>>'{so_anh,old_value}')::int >= 0
        AND (m.result#>>'{so_anh,new_value}')::int > (m.result#>>'{so_anh,old_value}')::int
        AND (m.result#>>'{so_anh,new_value}')::int <= cardinality(string_to_array(m.delivery_photo_url,'|'))
        AND NOT EXISTS (SELECT 1 FROM waybill_change_logs edit WHERE edit.waybill_id=m.waybill_id
          AND edit.id>m.log_id AND edit.changes ? 'so_anh' AND
          (edit.action<>'DELIVERY_DELIVERED' OR (edit.changes#>>'{so_anh,new_value}')::int <= (edit.changes#>>'{so_anh,old_value}')::int))
        THEN array_to_string((string_to_array(m.delivery_photo_url,'|'))[
          (m.result#>>'{so_anh,old_value}')::int+1:(m.result#>>'{so_anh,new_value}')::int], '|') END
    FROM matched_reports m,waybill_splits s
    WHERE a.id=m.id AND a.split_id=s.id AND s.waybill_id=m.waybill_id AND s.trip_id=m.trip_id
      AND s.package_count=m.package_count AND s.load_status='DELIVERED'
      AND m.waybill_id IN (SELECT waybill_id FROM repair_plan);
    CREATE TEMP TABLE completed ON COMMIT DROP AS
      SELECT w.id, max(m.delivered) as finished FROM waybills w JOIN matched_reports m ON m.waybill_id=w.id
      JOIN delivery_run_tasks a ON a.id=m.id AND a.report_log_id=m.log_id
      WHERE w.current_state='AT_DEST_HUB' AND EXISTS (SELECT 1 FROM repair_plan p WHERE p.waybill_id=w.id)
      AND NOT EXISTS (SELECT 1 FROM waybill_splits s WHERE s.waybill_id=w.id AND s.load_status IS DISTINCT FROM 'DELIVERED')
      GROUP BY w.id HAVING sum(m.package_count)=w.package_count;
    UPDATE waybills w SET current_state='DELIVERED',delivery_time=c.finished,delivered_at=c.finished,updated_at=now()
      FROM completed c WHERE c.id=w.id;
    INSERT INTO waybill_change_logs(waybill_id,action,changes)
      SELECT p.waybill_id,'HCM_REPORT_RECONCILED',jsonb_build_object(
        'split_ids',jsonb_build_object('old_value',null,'new_value',jsonb_agg(a.split_id::text)),
        'report_logs',jsonb_build_object('old_value',null,'new_value',jsonb_agg(a.report_log_id::text)))
        || CASE WHEN c.id IS NOT NULL THEN '{"current_state":{"old_value":"AT_DEST_HUB","new_value":"DELIVERED"}}'::jsonb ELSE '{}'::jsonb END
      FROM repair_plan p JOIN delivery_run_tasks a ON a.id=p.task LEFT JOIN completed c ON c.id=p.waybill_id
      GROUP BY p.waybill_id,c.id;
  `);
  const {rows:[stats]} = await db.query(`SELECT
    (SELECT count(*) FROM repair_plan)::int AS restored,
    (SELECT count(DISTINCT waybill_id) FROM repair_plan)::int AS bills,
    (SELECT count(*) FROM completed)::int AS completed,
    (SELECT count(*) FROM repair_plan p JOIN delivery_run_tasks a ON a.id=p.task JOIN waybill_splits s ON s.id=a.split_id
      WHERE a.report_status='DELIVERED' AND s.load_status='DELIVERED' AND a.package_count=s.package_count)::int AS verified,
    (SELECT count(*) FROM original_totals t WHERE t.qty IS DISTINCT FROM
      (SELECT sum(s.package_count) FROM waybill_splits s WHERE s.waybill_id=t.waybill_id))::int AS changed_totals`);
  console.log(stats);
  if (stats.changed_totals || stats.verified !== stats.restored) throw new Error('Reconciliation invariant failed');
  console.log((await db.query('SELECT waybill_id,trip_id,qty,source_qty FROM repair_plan ORDER BY waybill_id')).rows);
  await db.query(apply ? 'COMMIT' : 'ROLLBACK');
  console.log(apply ? 'Committed' : 'Dry run rolled back');
} catch (error) {
  await db.query('ROLLBACK');
  console.error(error.code, error.position, error.message.slice(0,140));
  process.exitCode=1;
} finally {
  await db.end();
}
