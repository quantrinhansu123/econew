// From server: node --env-file=.env scripts/test-hcm-ready.cjs
// PostgreSQL fixture tables exist only inside the SELECT. No business data is read or written.
require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { findHcmReadyTasks } = require('../src/delivery-runs/hcm-ready-tasks');

const fixtures = `
  WITH waybills AS (
    SELECT id, id::text waybill_code, NULL::text receiver_name, NULL::text receiver_phone,
      NULL::text receiver_address, qty package_count, 'AT_DEST_HUB' current_state, 'READY' delivery_preparation_status,
      NULL::timestamp delivery_scheduled_at, 1 dest_hub_id, NULL::timestamp deleted_at, NULL::text delivery_assignment_type
    FROM (VALUES (1,107),(2,99),(3,5),(4,2),(5,3),(6,4),(7,6),(8,7)) b(id,qty)
  ), trips(id,status) AS (VALUES (1,'COMPLETED'),(2,'PLANNED'),(3,'ARRIVED'),(4,'IN_TRANSIT')),
  waybill_splits AS (
    SELECT s.*, NULL::text carrier_label FROM (VALUES
      (10,1,3,106,'DELIVERED'), (11,1,1,1,'ARRIVED'), (22,2,1,99,'ARRIVED'),
      (33,3,1,2,'ARRIVED'), (44,4,2,2,'LOADED'), (55,5,3,3,'ARRIVED'),
      (66,6,4,4,'IN_TRANSIT'), (77,7,1,6,'LOADED'), (88,8,1,7,'ARRIVED')
    ) s(id,waybill_id,trip_id,package_count,load_status)
  ), delivery_run_tasks AS (
    SELECT t.*, 'split:' || old_id AS task_key, NULL::text report_status FROM (VALUES
      (1,10,10,106,1,now(),NULL::timestamp),
      (2,21,NULL,99,1,now(),NULL),
      (3,32,NULL,1,1,now(),NULL),
      (5,55,55,3,2,NULL,NULL),
      (8,88,88,7,1,now(),now())
    ) t(waybill_id,old_id,split_id,package_count,run_id,handed_over_at,released_at)
  )
`;

async function test() {
  const db = new Client({
    connectionString: process.env.SUPABASE_POOLER_DATABASE_URL || process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000,
  });
  await db.connect();
  try {
    await db.query('BEGIN READ ONLY');
    const manager = { query: async (sql, params) =>
      (await db.query(fixtures + ' SELECT * FROM (' + sql + ') result', params)).rows };
    const list = (status, keys = null, run = null, review = false) =>
      findHcmReadyTasks(manager, '1', keys, run, '', 0, status, null, review);
    const keys = rows => rows.map(row => row.task_key).sort();
    assert.deepEqual(keys(await list('AT_DEST_HUB')), ['split:11', 'split:88']);
    assert.deepEqual(keys(await list('IN_TRANSIT')), ['split:66']);
    assert.deepEqual(keys(await list('REVIEW', null, null, true)), ['split:22', 'split:33']);
    assert.deepEqual(keys(await list('', ['split:11','split:22','split:33','split:44','split:55','split:77'], '3')), ['split:11']);
    assert.deepEqual(keys(await list('', ['split:55'], '2')), ['split:55']);
    assert.deepEqual(keys(await list('', ['split:10'], '1')), []);
    console.log('HCM readiness, handover reservations and review exclusions passed.');
  } finally {
    await db.end();
  }
}

test().catch(error => { console.error(error.message); process.exitCode = 1; });
