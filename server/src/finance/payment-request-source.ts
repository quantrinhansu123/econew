import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { DELIVERY_EXPENSE_LABELS } from '../delivery-runs/delivery-runs.dto';
import type { StaffMemberService } from '../staff-members/staff-member.service';
import type { PaymentRequestEntity } from './payment-request.entity';

type SourceField = { label: string; value: string };
type SourceTrip = {
  id: string;
  route: string | null;
  plate: string | null;
  driver: string | null;
  payable?: string;
  paid?: string;
  allocation?: number;
};

const tripSelect = `SELECT t.id, concat_ws(' → ', origin.code, dest.code) AS route,
  COALESCE(t.manual_license_plate, truck.bks, truck.license_plate) AS plate, t.driver_name AS driver`;
const tripFrom = `FROM trips t LEFT JOIN trucks truck ON truck.id = t.truck_id
  LEFT JOIN hubs origin ON origin.id = t.start_hub_id LEFT JOIN hubs dest ON dest.id = t.end_hub_id`;
const vendorAmounts = ', COALESCE(t.trip_cost, t.other_costs, 0) AS payable, t.vendor_paid_amount AS paid';

function sourceId(value: unknown): string | null {
  const id = String(value ?? '');
  return /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n ? id : null;
}

export async function readPaymentRequestSource(manager: EntityManager, request: PaymentRequestEntity, salaryAdvances: Pick<StaffMemberService, 'getSalaryAdvanceSummary'>) {
  const data = request.source_data ?? {};
  const ref = sourceId(request.source_ref);
  const vendorId = sourceId(request.vendor_id ?? data.vendor_id);
  const fields: SourceField[] = [];
  let trips: SourceTrip[] = [];
  let missing = false;
  let qrImageUrl: string | undefined;
  let salaryAdvanceSummary: { month: string; total_amount: number } | undefined;
  const field = (label: string, value?: string | null) => { if (value) fields.push({ label, value }); };

  switch (request.source_type) {
    case 'TRIP_EXPENSE': {
      const tripId = sourceId(data.trip_id) ?? ref;
      field('Chuyến đường trục', tripId && `#${tripId}`);
      trips = await manager.query(`${tripSelect} ${tripFrom} WHERE t.id = $1`, [tripId]);
      missing = !trips.length;
      field('Chi phí đã ghi', request.source_result_id && `#${request.source_result_id}`);
      break;
    }
    case 'TRIP_VENDOR_PAYMENT':
    case 'VENDOR_PAYMENT':
    case 'VENDOR_SETTLEMENT': {
      const [vendor] = await manager.query('SELECT code, name FROM vendors WHERE id = $1', [vendorId]);
      field('Nhà cung cấp', vendor ? [vendor.code, vendor.name].filter(Boolean).join(' · ') : null);
      missing = !vendor;
      if (request.source_type === 'VENDOR_SETTLEMENT') {
        const periodId = sourceId(data.period_id) ?? ref;
        const [period] = await manager.query(`SELECT from_date::text, to_date::text
          FROM vendor_settlements WHERE id = $1 AND vendor_id = $2`, [periodId, vendorId]);
        field('Kỳ công nợ', periodId && `#${periodId}`);
        if (period) {
          field('Thời gian đối soát', `${period.from_date.split('-').reverse().join('/')} – ${period.to_date.split('-').reverse().join('/')}`);
          trips = await manager.query(`${tripSelect}${vendorAmounts} ${tripFrom}
            JOIN vendor_settlement_items i ON i.trip_id = t.id
            WHERE i.settlement_id = $1 ORDER BY t.id`, [periodId]);
        } else missing = true;
      } else {
        const keys = Array.isArray(data.trip_ids) ? data.trip_ids : request.source_type === 'TRIP_VENDOR_PAYMENT' ? [ref] : [];
        const tripIds = [...new Set(keys.map(sourceId).filter((id): id is string => id !== null))];
        if (tripIds.length) {
          trips = await manager.query(`${tripSelect}${vendorAmounts} ${tripFrom}
            WHERE t.id = ANY($1::bigint[])
              AND COALESCE(t.vendor_id, truck.vendor_id) = $2 ORDER BY array_position($1::bigint[], t.id)`, [tripIds, vendorId]);
          missing ||= trips.length !== tripIds.length;
        }
        const allocations = new Map<string, number>();
        if (Array.isArray(data.allocations)) {
          for (const { trip_id, amount } of data.allocations) allocations.set(String(trip_id), Number(amount));
        }
        trips = trips.map((trip) => ({ ...trip, allocation: allocations.get(String(trip.id)) }));
      }
      field('Phiếu chi đã ghi', request.source_result_id && `#${request.source_result_id}`);
      break;
    }
    case 'SALARY_ADVANCE': {
      const staffId = sourceId(data.staff_member_id) ?? ref;
      const [staff] = await manager.query('SELECT employee_code, full_name, department FROM staff_members WHERE id = $1', [staffId]);
      field('Nhân sự', staff ? [staff.employee_code, staff.full_name].filter(Boolean).join(' · ') : null);
      field('Bộ phận', staff?.department);
      field('Số tài khoản nhận tạm ứng', typeof data.bank_account_number === 'string' ? data.bank_account_number : null);
      if (typeof data.qr_image_url === 'string' && data.qr_image_url.startsWith('https://')) qrImageUrl = data.qr_image_url;
      field('Khoản tạm ứng đã ghi', request.source_result_id && `#${request.source_result_id}`);
      const advanceDate = typeof data.advance_date === 'string' && /^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(data.advance_date)
        ? data.advance_date : request.request_date;
      if (staff && staffId && advanceDate) {
        const { month, total_amount } = await salaryAdvances.getSalaryAdvanceSummary(staffId, advanceDate.slice(0, 7));
        salaryAdvanceSummary = { month, total_amount };
      }
      missing = !staff;
      break;
    }
    case 'DELIVERY_RUN_EXPENSE': {
      const [expense] = await manager.query(`SELECT e.kind, e.note, r.license_plate, r.driver_name
        FROM delivery_run_expenses e JOIN delivery_runs r ON r.id = e.run_id
        WHERE e.id = $1 AND r.id = $2 AND e.payment_request_id = $3`, [sourceId(data.expense_id), ref, request.id]);
      field('Chuyến giao HCM', ref && `#${ref}`);
      if (expense) {
        field('Biển số', expense.license_plate);
        field('Tài xế', expense.driver_name);
        field('Loại chi phí', DELIVERY_EXPENSE_LABELS[expense.kind as keyof typeof DELIVERY_EXPENSE_LABELS]);
        field('Ghi chú trên chuyến', expense.note);
      } else missing = true;
      break;
    }
    default:
      throw new NotFoundException('Phiếu chưa có chứng từ nguồn');
  }

  return { source: request.source, fields, trips, missing, qr_image_url: qrImageUrl, salary_advance_summary: salaryAdvanceSummary };
}
