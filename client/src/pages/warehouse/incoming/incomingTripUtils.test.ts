import { describe, expect, it } from 'vitest';
import type { IncomingTrip } from './types';
import {
  collectPlateOptions,
  collectVendorCodeOptions,
  filterTripsByDateRange,
  filterTripsByVendorCode,
  formatTripDepartureDate,
  getTripPaidAmount,
  getTripPayableAmount,
  getPlateLabel,
  getTripProvisionalProfit,
  getTripWaitingPaymentDays,
  getVendorPaymentStatus,
  isExpectedArrivingTrip,
  summarizeIncomingTrips,
} from './incomingTripUtils';

describe('incoming trip summary', () => {
  it('filters overview by the displayed Vietnam departure day, preserving arrival filtering on the arrivals page', () => {
    const trips: IncomingTrip[] = [
      { id: 1, departure_time: '2026-11-30T16:30:00Z', expected_arrival_time: '2026-12-03T12:00:00Z' },
      { id: 2, departure_time: '2026-11-30T18:30:00Z', expected_arrival_time: '2026-12-04T12:00:00Z' },
    ];
    expect(formatTripDepartureDate(trips[1]).day).toBe('01/12/2026');
    expect(filterTripsByDateRange(trips, '2026-12-01', '2026-12-03')).toEqual([trips[1]]);
    expect(filterTripsByDateRange(trips, '2026-12-01', '2026-12-03', 'arrival')).toEqual([trips[0]]);
  });
  it('counts only departed/in-transit trips as expected arrivals', () => {
    const trips: IncomingTrip[] = [
      { id: 1, status: 'PLANNED' },
      { id: 2, status: 'IN_TRANSIT' },
      { id: 3, status: 'DEPARTED' },
      { id: 4, status: 'ARRIVED' },
    ];

    expect(isExpectedArrivingTrip(trips[0])).toBe(false);
    expect(isExpectedArrivingTrip(trips[1])).toBe(true);
    expect(isExpectedArrivingTrip(trips[2])).toBe(true);
    expect(summarizeIncomingTrips(trips)).toMatchObject({
      total: 4,
      expectedArriving: 2,
      arrived: 1,
    });
  });

  it('only uses real license plates in the BKS filter', () => {
    const trips: IncomingTrip[] = [
      { id: 35, license_plate: '39H-1234' },
      { id: 36, license_plate: null, truck: null },
    ];

    expect(collectPlateOptions(trips)).toEqual(['39H-1234']);
    expect(getPlateLabel(trips[1])).toBe('Chưa gán BKS');
  });

  it('filters by vendor code and keeps the vendor name in the option label', () => {
    const trips: IncomingTrip[] = [
      { id: 1, vendor_code: 'NAMTHAO', vendor_name: 'Xe Nam Thảo' },
      { id: 2, vendor_code: 'ECO', vendor_name: 'ECO' },
    ];

    expect(collectVendorCodeOptions(trips)).toEqual([
      { value: 'ECO', label: 'ECO · ECO' },
      { value: 'NAMTHAO', label: 'NAMTHAO · Xe Nam Thảo' },
    ]);
    expect(filterTripsByVendorCode(trips, 'namthao')).toEqual([trips[0]]);
  });

  it('only totals payable manifests after departure and does not count a manifest twice', () => {
    const trips: IncomingTrip[] = [
      { id: 1, manifest_id: 10, status: 'PLANNED', trip_cost: 100_000, total_collect: 500_000 },
      { id: 2, manifest_id: 10, status: 'IN_TRANSIT', trip_cost: 100_000, total_collect: 500_000 },
      { id: 3, manifest_id: 11, status: 'ARRIVED', trip_cost: 200_000, total_collect: 700_000 },
      { id: 4, manifest_id: 12, status: 'PLANNED', trip_cost: 300_000, total_collect: 900_000 },
    ];

    expect(summarizeIncomingTrips(trips)).toMatchObject({
      totalCollect: 2_100_000,
      totalPayable: 300_000,
      payableManifestCount: 2,
    });
  });

  it('formats departure data and calculates the provisional manifest figures', () => {
    const trip: IncomingTrip = {
      id: 1,
      departure_time: '2026-08-05T09:30:00.000Z',
      total_revenue: 1_000_000,
      trip_cost: 400_000,
      fuel_cost: 50_000,
      other_costs: 20_000,
      expense_total: 30_000,
    };

    expect(formatTripDepartureDate(trip).day).not.toBe('—');
    expect(getTripProvisionalProfit(trip)).toBe(500_000);
    expect(getTripWaitingPaymentDays(trip, new Date('2026-08-09T12:00:00.000Z'))).toBe(4);
  });

  it('uses allocated bill freight for the filtered receivable total', () => {
    const trips: IncomingTrip[] = [
      { id: 1, manifest_id: 10, status: 'IN_TRANSIT', total_collect: 1_000_000, total_revenue: 250_000 },
      { id: 2, manifest_id: 11, status: 'IN_TRANSIT', total_collect: 1_000_000, total_revenue: 750_000 },
    ];

    expect(summarizeIncomingTrips(trips).totalCollect).toBe(1_000_000);
  });

  it('derives vendor payment status and remaining balance from money, not a client status field', () => {
    const trip: IncomingTrip = {
      id: 9,
      trip_cost: 1_000_000,
      other_costs: 1_000_000,
      vendor_paid_amount: 250_000,
      vendor_payment_status: 'PAID',
    };

    expect(getTripPayableAmount(trip)).toBe(1_000_000);
    expect(getTripPaidAmount(trip)).toBe(250_000);
    expect(getVendorPaymentStatus(trip)).toBe('PARTIAL');
  });
});
