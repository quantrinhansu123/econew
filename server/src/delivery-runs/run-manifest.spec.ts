import { allocatedAmount, collectionDue } from '../finance/cod-collection-sql';
import { runManifestTask, type RunManifestTask } from './run-manifest';

const task: RunManifestTask = {
  order_total_packages: 5, package_count: 1, split_id: '19',
  bill_cargo: [{ code: 'A', package_count: 3, weight: 30, volume_m3: 1 },
    { code: 'B', package_count: 2, weight: 70, volume_m3: 3 }],
  split_cargo: [{ code: 'B', package_count: 2 }], delivery_status: 'DELIVERED',
  weight: 100, the_tich_m3: 4, volumetric_weight: 800,
};

describe('HCM manifest', () => {
  it('uses the actual loaded selection, preserving bill quantities and per-item dimensions', () => {
    expect(runManifestTask(task)).toMatchObject({
      bill_cargo_description: 'A · 3 kiện\nB · 2 kiện', loaded_cargo_description: 'B · 1 kiện',
      weight: 35, the_tich_m3: 1.5, volumetric_weight: 160, delivery_status: 'DELIVERED',
    });
  });
  it('does not assign an arbitrary cargo code to legacy partial loads', () => {
    const actual = runManifestTask({ ...task, split_cargo: null, note: 'user_note=abc | cuoc_chinh=43 | phu_phi=50' });
    expect(actual).toMatchObject({ loaded_cargo_description: '1 kiện', weight: 20, the_tich_m3: 0.8, note: 'user_note=abc' });
    expect(actual).not.toHaveProperty('allocated_collect');
  });
  it('uses the unstructured original contents for a full bill and converts PG numeric amounts', () => {
    const actual = runManifestTask({ ...task, package_count: 5, bill_cargo: null, split_cargo: null,
      order_note: 'content=Máy sấy', allocated_cod: '63848000', allocated_collect: '65848000' });
    expect(actual).toMatchObject({ bill_cargo_description: 'Máy sấy', loaded_cargo_description: 'Máy sấy',
      allocated_cod: 63848000, allocated_collect: 65848000 });
    expect(actual).not.toHaveProperty('order_note');
  });
  it('keeps COD separate from receiver freight, including legacy CC and PP bills', () => {
    const bill = { cod_amount: '63848000.00', freight_amount: 2000000 };
    expect(collectionDue({ ...bill, payment_type: 'CC' })).toBe(65848000);
    expect(collectionDue({ ...bill, payment_type: 'PP' })).toBe(63848000);
    expect(collectionDue({ ...bill, payment_type: 'CC', cc_amount: '1700000' })).toBe(65548000);
    expect(collectionDue({ payment_type: 'CC', cost_amount: '2000000' })).toBe(2000000);
    expect(collectionDue({ payment_type: 'COD', cod_amount: 0 })).toBe(0);
    expect([0, 1, 2].map(i => allocatedAmount(100, 1, 3, i))).toEqual([33, 34, 33]);
  });
});
