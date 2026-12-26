import { hcmRunHistory } from './hcm-run-history';

describe('HCM history', () => {
  it('filters before pagination and binds literal bill and vendor text', () => {
    const { sql, values } = hcmRunHistory('2', 3, {bill:"a%'_",vendor:'HCM', from:'2026-12-25',proposal:'REJECTED'}, true, true);
    expect(values).toEqual(['2', 100, "a%'_", 'HCM', '2026-12-25', 'REJECTED']);
    expect(sql).not.toContain("a%'_");
    expect(sql.indexOf('bw.waybill_code')).toBeLessThan(sql.indexOf('LIMIT 51'));
    expect(sql).toContain('sum(receivable) OVER()');
  });
  it('omits financial data and filters for dispatchers', () => {
    const { sql, values } = hcmRunHistory('2',1,{proposal:'REJECTED',freight_status:'PAID'},false,false);
    expect(sql).not.toMatch(/amount|receivable|expenses|payment_requests/);
    expect(values).toEqual(['2',0]);
    expect(hcmRunHistory('2',1,{},true,false).sql).not.toContain('w.cost_amount');
  });
  it('scopes COD to permitted staff and applies status before paginating', () => {
    const filter = { cod_status: 'PARTIAL' };
    const query = hcmRunHistory('2', 1, filter, true, false, true);
    expect(query.values).toEqual(['2', 0, 'PARTIAL']);
    expect(query.sql).toContain('cod_reconciled_at IS NOT NULL');
    expect(query.sql).toContain('assigned_count');
    expect(query.sql).toContain('WHERE cod_status=$3');
    expect(query.sql).not.toContain('AS receivable');
    expect(hcmRunHistory('2',1,filter,true,false,false).sql).not.toMatch(/cod_|driver_due/);
    expect(() => hcmRunHistory('2',1,{cod_status:'BAD'},true,true)).toThrow();
  });

  it('rejects nonexistent dates', () => {
    expect(()=>hcmRunHistory('2',1,{to:'2026-02-30'},false,false)).toThrow();
  });
});
