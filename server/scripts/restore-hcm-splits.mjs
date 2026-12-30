// Run in server with node --env-file=.env scripts/restore-hcm-splits.mjs [--apply].
// Rebuild only merged physical splits. An aggregate proof does not identify
// which individual report photo or timestamp belonged to which driver.
import pg from 'pg';
import assert from 'node:assert/strict';

const db = new pg.Client({
  connectionString: process.env.SUPABASE_POOLER_DATABASE_URL || process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000,
});
const apply = process.argv.includes('--apply');
await db.connect();
try {
  await db.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  await db.query(`SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='25s';
    CREATE TEMP TABLE eligible ON COMMIT DROP AS
    WITH lost AS (
      SELECT DISTINCT waybill_id,trip_id FROM delivery_run_tasks
      WHERE split_id IS NULL AND task_key ~ '^split:[0-9]+$' AND released_at IS NULL
    ), totals AS (
      SELECT w.id,w.waybill_code,w.cargo_items
      FROM waybills w WHERE w.current_state='DELIVERED' AND w.deleted_at IS NULL
      AND w.id IN (SELECT waybill_id FROM lost)
      AND nullif(trim(w.delivery_photo_url),'') IS NOT NULL
      AND w.package_count=(SELECT sum(package_count) FROM delivery_run_tasks WHERE waybill_id=w.id AND released_at IS NULL)
      AND w.package_count=(SELECT sum(package_count) FROM waybill_splits WHERE waybill_id=w.id)
      AND NOT EXISTS (SELECT FROM waybill_splits WHERE waybill_id=w.id AND load_status IS DISTINCT FROM 'DELIVERED')
      AND NOT EXISTS (SELECT FROM waybill_change_logs WHERE waybill_id=w.id AND action IN ('DELIVERY_FAILED','STATUS_CORRECTION'))
      AND NOT EXISTS (SELECT FROM delivery_run_tasks t JOIN delivery_runs r ON r.id=t.run_id
          WHERE t.waybill_id=w.id AND t.released_at IS NULL
          AND (t.handed_over_at IS NULL OR r.deleted_at IS NOT NULL OR t.report_status IS NOT NULL))
    )
    SELECT w.id AS bill,w.waybill_code,w.cargo_items AS cargo,s.id AS source,s.package_count AS qty,s.trip_id,
      min(t.package_count) FILTER (WHERE t.split_id=s.id) AS kept,
      jsonb_agg(jsonb_build_object('id',t.id::text,'key',t.task_key,'qty',t.package_count)
        ORDER BY t.id) FILTER (WHERE t.split_id IS NULL) AS missing
    FROM lost g JOIN totals w ON w.id=g.waybill_id
    JOIN waybill_splits s ON s.waybill_id=w.id AND s.trip_id=g.trip_id
    JOIN delivery_run_tasks t ON t.waybill_id=w.id AND t.trip_id=s.trip_id AND t.released_at IS NULL
    JOIN delivery_runs r ON r.id=t.run_id JOIN hubs h ON h.id=r.hub_id
    WHERE (SELECT count(*) FROM waybill_splits WHERE waybill_id=w.id AND trip_id=g.trip_id)=1
      AND (SELECT count(*) FROM lost WHERE waybill_id=w.id)=1
    GROUP BY w.id,w.waybill_code,w.cargo_items,s.id
    HAVING count(*) FILTER (WHERE t.split_id=s.id)=1
       AND sum(t.package_count)=s.package_count
       AND count(*)=count(distinct t.task_key)
       AND bool_and(h.code='HCM' AND t.package_count>0 AND t.task_key ~ '^split:[0-9]+$'
         AND (t.split_id IS NULL OR t.task_key='split:'||s.id)
         AND EXISTS (SELECT FROM waybill_change_logs l WHERE l.waybill_id=t.waybill_id
           AND l.action='DELIVERY_OUT_FOR_DELIVERY' AND l.created_at=(t.handed_over_at AT TIME ZONE 'UTC')
           AND l.changes#>>'{trip_id,new_value}'=t.trip_id::text))
       AND count(*)=(SELECT count(*) FROM waybill_change_logs l WHERE l.waybill_id=w.id
          AND l.action='DELIVERY_DELIVERED' AND l.changes#>>'{trip_id,new_value}'=s.trip_id::text
          AND l.changes#>>'{split_status,new_value}'='DELIVERED'
          AND l.changes#>>'{split_status,old_value}'='OUT_FOR_DELIVERY');
    SELECT id FROM waybills WHERE id IN (SELECT bill FROM eligible) ORDER BY id FOR UPDATE;
    SELECT id FROM waybill_splits WHERE waybill_id IN (SELECT bill FROM eligible) ORDER BY id FOR UPDATE;
    SELECT id FROM delivery_run_tasks WHERE waybill_id IN (SELECT bill FROM eligible) ORDER BY id FOR UPDATE;`);
  const plans = (await db.query('SELECT * FROM eligible ORDER BY bill')).rows;
  let restored = 0;
  for (const plan of plans) {
    const { bill, source, kept, qty, missing, cargo } = plan;
    if (!missing?.length || !kept) continue;
    const splits = (await db.query('SELECT id,package_count,cargo_items FROM waybill_splits WHERE waybill_id=$1',[bill])).rows;
    let remainder = null;
    if (cargo?.length) {
      // Multiple missing rows could have many different cargo allocations.
      if (missing.length !== 1) continue;
      const counts = new Map(cargo.map(item => [item.code,item.package_count]));
      if (counts.size !== cargo.length) continue;
      let valid = true;
      for (const split of splits) {
        const items = split.cargo_items ?? [];
        if (items.reduce((n,item)=>n+item.package_count,0) !== (split.id === source ? kept : split.package_count)) valid=false;
        for (const item of items) {
          const remaining = counts.get(item.code) - item.package_count;
          if (!Number.isInteger(remaining) || remaining<0) valid=false;
          counts.set(item.code,remaining);
        }
      }
      if (!valid) continue;
      remainder = [...counts].filter(([,n])=>n>0).map(([code,package_count])=>({code,package_count}));
      if (remainder.reduce((n,item)=>n+item.package_count,0)!==missing[0].qty) continue;
    } else if (splits.some(split=>split.cargo_items?.length)) continue;
    const keys=missing.map(item=>item.key);
    const ids=keys.map(key=>key.slice(6));
    if ((await db.query(`SELECT 1 FROM waybill_splits WHERE id=ANY($1::bigint[])
        UNION ALL SELECT 1 FROM delivery_run_tasks WHERE task_key=ANY($2::text[]) AND released_at IS NULL
        AND NOT (id=ANY($3::bigint[]))`, [ids,keys,missing.map(m=>m.id)])).rowCount) continue;
    assert.equal(kept+missing.reduce((n,item)=>n+item.qty,0),qty);
    assert.equal((await db.query(`UPDATE waybill_splits SET package_count=$2,updated_at=now()
      WHERE id=$1 AND package_count=$3`, [source,kept,qty])).rowCount,1);
    for (const item of missing) {
      const oldId=item.key.slice(6);
      assert.equal((await db.query(`INSERT INTO waybill_splits
        (id,waybill_id,trip_id,truck_id,package_count,loading_position,carrier_label,created_at,updated_at,load_status,expected_arrival_at,cargo_items)
        SELECT $1,s.waybill_id,s.trip_id,s.truck_id,t.package_count,s.loading_position,s.carrier_label,
          t.loaded_at AT TIME ZONE 'UTC',now(),'DELIVERED',s.expected_arrival_at,$4::jsonb
        FROM waybill_splits s JOIN delivery_run_tasks t ON t.waybill_id=s.waybill_id AND t.trip_id=s.trip_id
        WHERE s.id=$2 AND t.id=$3`,[oldId,source,item.id,remainder?JSON.stringify(remainder):null])).rowCount,1);
      assert.equal((await db.query(`UPDATE delivery_run_tasks SET split_id=$1
        WHERE id=$2 AND split_id IS NULL AND task_key=$3 AND released_at IS NULL`,[oldId,item.id,item.key])).rowCount,1);
    }
    const audit = {source_split_id:source,restored_split_ids:ids,source_quantity_before:qty,source_quantity_after:kept,
      tasks:missing,reason:'Exact trip totals and delivery events. No attribution of individual photos or times.'};
    await db.query(`INSERT INTO waybill_change_logs(waybill_id,action,changes)
      VALUES ($1,'HCM_SPLITS_RESTORED',jsonb_build_object('split_repair',jsonb_build_object('old_value',null,'new_value',$2::jsonb)))`,
      [bill,JSON.stringify(audit)]);
    const {rows:[check]}=await db.query(`SELECT
      (SELECT sum(s.package_count) FROM waybill_splits s WHERE s.waybill_id=w.id)=w.package_count AS balanced,
      NOT EXISTS (SELECT 1 FROM delivery_run_tasks a LEFT JOIN waybill_splits s ON s.id=a.split_id
        WHERE a.waybill_id=w.id AND a.released_at IS NULL AND (s.id IS NULL OR
        (s.waybill_id,s.trip_id,s.package_count,s.load_status) IS DISTINCT FROM (w.id,a.trip_id,a.package_count,'DELIVERED'::varchar))) AS verified
      FROM waybills w WHERE w.id=$1`,[bill]);
    assert.ok(check.balanced && check.verified);
    console.log(plan.waybill_code, 'restored:',ids.join(','));
    restored+=ids.length;
  }
  await db.query(apply?'COMMIT':'ROLLBACK');
  console.log(apply?'Committed':'Dry run rolled back', {restored});
} catch (error) {
  await db.query('ROLLBACK');
  console.error(error.code,error.message,error.position);
  process.exitCode=1;
} finally { await db.end(); }
