import type { LastMileWaybill } from './types';

const dateTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  day: '2-digit', month: '2-digit', year: 'numeric',
});

function time(value?: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? dateTime.format(new Date(value)) : '';
}

type TripLine = Pick<LastMileWaybill, 'trip' | 'trip_id' | 'trip_status' | 'expected_arrival_at'>;

export function tripProgress(line: TripLine) {
  const trip = line.trip;
  const status = trip?.status || line.trip_status;
  if (!line.trip_id && !trip?.id) return { title: 'Nhập trực tiếp tại HUB', detail: '' };
  if (status === 'ARRIVED' || status === 'COMPLETED') {
    const actual = time(trip?.arrival_time);
    return { title: 'Đã đến HUB', detail: actual ? 'Đến lúc ' + actual : '' };
  }
  const expected = time(line.expected_arrival_at) || time(trip?.expected_arrival_time) || time(trip?.arrival_time);
  const title = status === 'IN_TRANSIT' ? 'Đang chạy' : status === 'PLANNED' ? 'Chưa khởi hành' : 'Chưa rõ trạng thái';
  return { title, detail: expected ? 'Dự kiến đến ' + expected : 'Chưa có giờ dự kiến' };
}
