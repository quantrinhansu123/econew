type Money = string | number | null;
export interface CollectionSource {
  cod_amount?: Money;
  cc_amount?: Money;
  payment_type?: string | null;
  freight_amount?: Money;
  cost_amount?: Money;
}

// Keep in sync with codCollectionSql, including older CC bills without cc_amount.
export function collectionDue(bill: CollectionSource): number {
  const cc = Number(bill.cc_amount) || 0;
  const freight = cc > 0 ? cc : bill.payment_type === 'CC' ? Number(bill.freight_amount ?? bill.cost_amount) || 0 : 0;
  return Math.max(0, (Number(bill.cod_amount) || 0) + freight);
}

// Round the running totals so e.g. 100 dong split three ways is 33 + 34 + 33.
export function allocatedAmount(amount: number, count: number, total: number, prior = 0) {
  if (total <= 0 || count <= 0) return 0;
  const cumulative = (units: number) => Math.round(amount * Math.min(total, units) / total);
  return cumulative(prior + count) - cumulative(prior);
}

// Shared by the cash confirmation screen and HCM delivery history.
// The alias comes from the query builder, never from user input.
export function codCollectionSql(alias: 'waybill' | 'w') {
  const receiverPaidFreightSql = `CASE
      WHEN COALESCE(${alias}.cc_amount, 0) > 0 THEN ${alias}.cc_amount
      WHEN ${alias}.payment_type = 'CC' THEN COALESCE(${alias}.freight_amount, ${alias}.cost_amount, 0)
      ELSE 0
    END`;
  const collectAmountSql = `(COALESCE(${alias}.cod_amount, 0) + (${receiverPaidFreightSql}))`;
  return { receiverPaidFreightSql, collectAmountSql };
}
