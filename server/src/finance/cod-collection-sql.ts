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
