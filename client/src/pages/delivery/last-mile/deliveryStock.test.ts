import { describe, expect, it } from 'vitest';
import { processingGroup, stockStates, stockSummary } from './deliveryStock';
import type { LastMileWaybill } from './types';

const row = { id: '1', current_state: 'AT_DEST_HUB', delivery_preparation_status: 'READY',
  trip_package_count: 2, package_count: 5, actual_weight: 10, the_tich_m3: 1 } as LastMileWaybill;

describe('delivery stock', () => {
  it('defaults to all unfinished work including inbound and failed attempts', () => {
    expect(stockStates).toEqual(['IN_TRANSIT', 'AT_DEST_HUB', 'OUT_FOR_DELIVERY', 'RETURNED']);
    expect(processingGroup(row)).toBe('READY_DISPATCH');
    expect(processingGroup({ ...row, delivery_assignment_type: 'CUSTOMER_PICKUP' })).toBe('READY_PICKUP');
    expect(processingGroup({ ...row, current_state: 'RETURNED' })).toBe('RETURNED');
    expect(processingGroup({ ...row, delivery_runs: [{ run_id: '335', status: 'LOADED', package_count: 2 }] })).toBe('LOADED');
  });

  it('counts one bill but the weight, volume and packages of both portions', () => {
    expect(stockSummary([row, { ...row, trip_package_count: 3, actual_weight: '15', the_tich_m3: 1.5 }]))
      .toEqual({ bills: 1, packages: 5, kg: 25, volume: 2.5 });
  });
});
