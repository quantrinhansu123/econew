import { BadRequestException } from '@nestjs/common';
import { codCollectionSql } from '../finance/cod-collection-sql';

type Filters = Record<string, unknown>;

// Use differences of rounded cumulative amounts so the final VND reconciles
// even for uneven splits. One run gets the bill in full if it is the only assignee.
export function allocatedTaskAmount(amount: string) {
  return `(
    round((${amount})::numeric * (al.prior + a.package_count) / nullif(al.assigned_count, 0)) -
    round((${amount})::numeric * al.prior / nullif(al.assigned_count, 0))
  )`;
}

function allocatedCollection(amount: string) {
  return `coalesce(sum(${allocatedTaskAmount(amount)}), 0)`;
}

export function hcmRunHistory(hub:string, page:number, filters:Filters, costs:boolean, revenue:boolean, collections = revenue) {
  const values: (number|string)[] = [hub, Math.max(0, page-1)*50];
  const bind = (value:string) => '$'+values.push(value);
  const get = (key:string) => typeof filters[key] === 'string' ? filters[key].trim().slice(0,100) : '';
  const where = ['r.hub_id=$1','r.deleted_at IS NULL'];
  const after:string[] = [];
  const match = (column:string, term:string) => `strpos(lower(${column}),lower(${bind(term)}))>0`;
  const bill = (term:string) => `EXISTS (SELECT FROM delivery_run_tasks bt JOIN waybills bw ON bw.id=bt.waybill_id
    WHERE bt.run_id=r.id AND bt.released_at IS NULL AND ${match('bw.waybill_code',term)})`;
  if (get('q')) where.push(`(${match("concat_ws(' ', 'HCM #'||r.id,r.license_plate,r.driver_name,v.name)",get('q'))} OR ${bill(get('q'))})`);
  if (get('bill')) where.push(bill(get('bill')));
  if (get('run')) where.push(`r.id::text=${bind(get('run').replace(/^HCM\s*#?\s*/i,'').replace(/^#/,''))}`);
  if (get('vehicle')) where.push(match("r.license_plate||' '||r.driver_name",get('vehicle')));
  if (get('vendor')) where.push(match("CASE WHEN r.assignment_type='INTERNAL' THEN 'Nội bộ' ELSE v.name END",get('vendor')));
  for (const key of ['from','to']) {
    const day=get(key);
    if (!day) continue;
    const date=new Date(day);
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(+date) || date.toISOString().slice(0,10)!==day)
      throw new BadRequestException('Ngày khởi hành không hợp lệ');
    where.push(`(r.planned_departure_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date ${key==='from'?'>=':'<='} ${bind(day)}::date`);
  }
  if (get('from') && get('to') && get('from')>get('to')) throw new BadRequestException('Ngày bắt đầu sau ngày kết thúc');
  if (get('status')) after.push(`run_status=${bind(get('status'))}`);
  if (collections && get('cod_status')) {
    const status = get('cod_status');
    if (!['NONE', 'UNCONFIRMED', 'PARTIAL', 'CONFIRMED', 'MISMATCH'].includes(status))
      throw new BadRequestException('Trạng thái xác nhận COD không hợp lệ');
    after.push(`cod_status=${bind(status)}`);
  }
  if (costs) {
    for(const column of ['expense_status','freight_status']) {
      if(get(column)) after.push(`${column}=${bind(get(column))}`);
    }
    if (get('proposal')) after.push(`${bind(get('proposal'))}=ANY(proposals)`);
  }

  // Allocate the bill once across active runs, including splits outside the filtered page.
  const allocate = revenue || collections;
  const due = codCollectionSql('w').collectAmountSql;
  const confirmed = 'CASE WHEN w.cod_reconciled_at IS NOT NULL THEN coalesce(w.cod_collected_amount,0) ELSE 0 END';
  const sql = `WITH ${allocate ? `allocations AS (
    SELECT a.id,
      ${collections ? `sum(a.package_count) OVER(PARTITION BY a.waybill_id) AS assigned_count,
        min(a.run_id) OVER(PARTITION BY a.waybill_id) <> max(a.run_id) OVER(PARTITION BY a.waybill_id) AS split_bill,` : ''}
      COALESCE(sum(a.package_count) OVER(PARTITION BY a.waybill_id ORDER BY a.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior
    FROM delivery_run_tasks a JOIN delivery_runs dr ON dr.id=a.run_id
    WHERE dr.hub_id=$1 AND dr.deleted_at IS NULL AND a.released_at IS NULL
  ),` : ''} records AS (
    SELECT r.*,v.name AS vendor_name,n.*,
      CASE WHEN r.departed_at IS NOT NULL THEN 'HANDED' WHEN r.loading_started_at IS NOT NULL THEN 'LOADING' ELSE 'PLANNED' END AS run_status
      ${collections ? `, CASE
        WHEN n.cod_mismatch THEN 'MISMATCH'
        WHEN n.driver_due=0 THEN 'NONE'
        WHEN n.cod_confirmed=0 THEN 'UNCONFIRMED'
        WHEN n.cod_confirmed<n.driver_due THEN 'PARTIAL'
        ELSE 'CONFIRMED' END AS cod_status` : ''}
      ${costs ? `,e.*,to_jsonb(freight) AS freight,
        CASE WHEN e.total_amount=0 THEN 'NONE' WHEN e.paid_amount=0 THEN 'UNPAID'
          WHEN e.paid_amount<e.total_amount THEN 'PARTIAL' ELSE 'PAID' END AS expense_status,
        CASE WHEN freight.id IS NULL THEN 'NONE' WHEN freight.journal_entry_id IS NULL THEN 'UNPAID' ELSE 'PAID' END AS freight_status` : ''}
    FROM delivery_runs r LEFT JOIN vendors v ON v.id=r.vendor_id
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT a.waybill_id)::int AS bill_count, coalesce(sum(a.package_count),0)::int AS package_count,
        count(*) FILTER (WHERE coalesce(a.report_status,s.load_status::text,CASE WHEN a.task_key NOT LIKE 'split:%' THEN w.current_state::text END)='DELIVERED')::int AS delivered_count,
        count(*) FILTER (WHERE coalesce(a.report_status,s.load_status::text,CASE WHEN a.task_key NOT LIKE 'split:%' THEN w.current_state::text END)='RETURNED')::int AS failed_count
        ${revenue ? `, coalesce(sum(
          round(coalesce(w.freight_amount,w.cost_amount,0)*least(al.prior+a.package_count,greatest(w.package_count,1))/greatest(w.package_count,1)) -
          round(coalesce(w.freight_amount,w.cost_amount,0)*least(al.prior,greatest(w.package_count,1))/greatest(w.package_count,1))),0) AS receivable` : ''}
        ${collections ? `, ${allocatedCollection(due)} AS driver_due,
          ${allocatedCollection(confirmed)} AS cod_confirmed,
          coalesce(bool_or(al.split_bill AND ${due} > 0), false) AS cod_allocated,
          coalesce(bool_or(w.cod_reconciled_at IS NOT NULL AND
            (coalesce(w.cod_collected_amount,0) > ${due} OR coalesce(w.cod_collected_amount,0) < 0)),false) AS cod_mismatch` : ''}
      FROM delivery_run_tasks a JOIN waybills w ON w.id=a.waybill_id LEFT JOIN waybill_splits s ON s.id=a.split_id
      ${allocate ? 'JOIN allocations al ON al.id=a.id' : ''}
      WHERE a.run_id=r.id AND a.released_at IS NULL
    ) n
    ${costs ? `CROSS JOIN LATERAL (
      SELECT coalesce(sum(x.amount) FILTER (WHERE kind<>'FREIGHT'),0) AS total_amount,
        coalesce(sum(x.amount) FILTER (WHERE kind<>'FREIGHT' AND x.journal_entry_id IS NOT NULL),0) AS paid_amount,
        coalesce(sum(x.amount),0) AS payable,coalesce(sum(x.amount) FILTER (WHERE x.journal_entry_id IS NULL),0) AS remaining,
        array_agg(DISTINCT coalesce(pr.status::text,'NONE')) AS proposals
      FROM delivery_run_expenses x LEFT JOIN payment_requests pr ON pr.id=x.payment_request_id WHERE x.run_id=r.id
    ) e LEFT JOIN LATERAL (
      SELECT x.id::text,x.kind,x.amount,x.journal_entry_id::text,pr.request_code,pr.status AS proposal_status
      FROM delivery_run_expenses x LEFT JOIN payment_requests pr ON pr.id=x.payment_request_id
      WHERE x.run_id=r.id AND x.kind='FREIGHT' ORDER BY x.id LIMIT 1
    ) freight ON true` : ''}
    WHERE ${where.join(' AND ')}
  )
  SELECT records.*,count(*) OVER()::int AS run_count
    ${costs ? ',sum(payable) OVER() AS total_payable,sum(remaining) OVER() AS total_remaining' : ''}
    ${collections ? ',sum(driver_due) OVER() AS total_driver_due,sum(cod_confirmed) OVER() AS total_cod_confirmed' : ''}
    ${revenue ? ',sum(receivable) OVER() AS total_receivable' : ''}
  FROM records ${after.length?'WHERE '+after.join(' AND '):''}
  ORDER BY planned_departure_at DESC,id DESC LIMIT 51 OFFSET $2`;
  return {sql,values};
}
