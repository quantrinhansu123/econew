import { expect, it } from 'vitest';
import { tripProgress } from './tripProgress';

it('uses this split’s ETA ahead of the last stop and does not label scheduled arrival as actual', () => {
  const line = { trip_id: 10, expected_arrival_at: '2026-12-29T03:15:00Z',
    trip: { id: 10, status: 'IN_TRANSIT', expected_arrival_time: '2026-12-30T04:00:00Z', arrival_time: '2026-12-30T04:30:00Z' } };
  expect(tripProgress(line)).toEqual({ title: 'Đang chạy', detail: expect.stringContaining('Dự kiến đến 10:15') });
  expect(tripProgress({ ...line, trip: { ...line.trip, status: 'COMPLETED' } })).toEqual({
    title: 'Đã đến HUB', detail: expect.stringContaining('Đến lúc 11:30'),
  });
  expect(tripProgress({ trip_id: '1', trip_status: 'ARRIVED' })).toEqual({ title: 'Đã đến HUB', detail: '' });
  expect(tripProgress({ trip_id: null }).title).toBe('Nhập trực tiếp tại HUB');
});
