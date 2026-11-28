import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Roles, hasRole, isManager } from '../common/roles';
import { getAssignedHubIds } from '../common/user-hub-scope';
import { submitPaymentProposal } from '../finance/payment-proposal';
import type { UserEntity } from '../users/user.entity';
import { WaybillsService } from '../waybills/waybills.service';
import { type CreateDeliveryRunDto, type CreateDeliveryRunExpenseDto, DELIVERY_EXPENSE_LABELS, type ProposeDeliveryRunExpenseDto } from './delivery-runs.dto';

interface DeliveryRun {
  id: string;
  assignment_type: 'INTERNAL' | 'PARTNER';
  truck_id: string | null;
  driver_id: string | null;
  vendor_id: string | null;
  driver_name: string;
  license_plate: string;
  departed_at: string | null;
}

export interface RunTask {
  task_key: string;
  waybill_id: string;
  split_id: string | null;
  trip_id: string | null;
  package_count: number;
}

const READY_TASKS = `
  WITH ready_bills AS (
    SELECT w.id, w.waybill_code, w.receiver_name, w.receiver_phone, w.receiver_address, w.package_count, w.current_state,
      w.delivery_scheduled_at
    FROM waybills w
    WHERE w.dest_hub_id = $1 AND w.deleted_at IS NULL AND w.delivery_preparation_status = 'READY'
      AND w.delivery_assignment_type IS DISTINCT FROM 'CUSTOMER_PICKUP'
      AND w.current_state IN ('IN_TRANSIT', 'AT_DEST_HUB')
      AND ($2::text = '' OR w.waybill_code ILIKE $2 OR w.receiver_name ILIKE $2 OR w.receiver_phone ILIKE $2)
  ), tasks AS (
    SELECT 'waybill:' || w.id AS task_key, w.id AS waybill_id, NULL::bigint AS split_id, NULL::bigint AS trip_id,
      GREATEST(COALESCE(w.package_count, 1), 1) AS package_count,
      w.waybill_code, w.receiver_name, w.receiver_phone, w.receiver_address, w.delivery_scheduled_at
    FROM ready_bills w WHERE w.current_state = 'AT_DEST_HUB'
      AND NOT EXISTS (SELECT 1 FROM waybill_splits s WHERE s.waybill_id = w.id)
    UNION ALL
    SELECT 'split:' || s.id, w.id, s.id, s.trip_id, s.package_count,
      w.waybill_code, w.receiver_name, w.receiver_phone, w.receiver_address, w.delivery_scheduled_at
    FROM ready_bills w JOIN waybill_splits s ON s.waybill_id = w.id
    JOIN trips t ON t.id = s.trip_id AND t.status = 'ARRIVED'
    WHERE s.load_status = 'ARRIVED' AND s.package_count > 0
  )
  SELECT tasks.* FROM tasks
  WHERE ($3::text[] IS NULL OR task_key = ANY($3)) AND NOT EXISTS (
    SELECT 1 FROM delivery_run_tasks x WHERE x.task_key = tasks.task_key
      AND x.released_at IS NULL AND x.handed_over_at IS NULL AND x.run_id IS DISTINCT FROM $4::bigint
  )
  ORDER BY delivery_scheduled_at ASC NULLS LAST, waybill_id DESC, split_id
  LIMIT $5 OFFSET $6`;

@Injectable()
export class DeliveryRunsService {
  constructor(private readonly source: DataSource, private readonly waybills: WaybillsService) {}

  async ready(user: UserEntity, q = '', page = 1) {
    const hub = await this.hub(this.source.manager, user);
    const rows = await this.readyTasks(this.source.manager, hub, null, null, q.trim().slice(0, 100), Math.max(0, Math.min(1000, page - 1)) * 50);
    return { items: rows.slice(0, 50), has_more: rows.length > 50 };
  }

  async list(user: UserEntity, page: number) {
    const hub = await this.hub(this.source.manager, user);
    const showCosts = this.canSeeCosts(user);
    const rows = await this.source.query(`
      SELECT r.*, v.name AS vendor_name, n.bill_count, n.package_count ${showCosts ? ', e.total_amount, e.paid_amount' : ''}
      FROM (SELECT * FROM delivery_runs WHERE hub_id = $1 ORDER BY planned_departure_at DESC, id DESC LIMIT 51 OFFSET $2) r
      LEFT JOIN vendors v ON v.id = r.vendor_id
      CROSS JOIN LATERAL (
        SELECT count(DISTINCT waybill_id)::int AS bill_count, COALESCE(sum(package_count), 0)::int AS package_count
        FROM delivery_run_tasks WHERE run_id = r.id AND released_at IS NULL
      ) n
      ${showCosts ? `CROSS JOIN LATERAL (
        SELECT COALESCE(sum(amount), 0) AS total_amount, COALESCE(sum(amount) FILTER (WHERE journal_entry_id IS NOT NULL), 0) AS paid_amount
        FROM delivery_run_expenses WHERE run_id = r.id
      ) e` : ''}
      ORDER BY r.planned_departure_at DESC, r.id DESC
    `, [hub, Math.max(0, Math.min(1000, page - 1)) * 50]);
    return { items: rows.slice(0, 50), has_more: rows.length > 50 };
  }

  async options(user: UserEntity) {
    const hub = await this.hub(this.source.manager, user);
    const [trucks, drivers, vendors] = await Promise.all([
      this.source.query(`SELECT id, license_plate AS label FROM trucks WHERE hub_id = $1 AND ownership_type = 'INTERNAL'
        AND status NOT IN ('INACTIVE','MAINTENANCE') ORDER BY license_plate`, [hub]),
      this.source.query(`SELECT id, full_name AS label FROM users WHERE is_active AND (role_mask & $1) <> 0 ORDER BY full_name`, [Roles.DRIVER]),
      this.source.query(`SELECT id, COALESCE(name,code,'#' || id) AS label FROM vendors WHERE status = 'ACTIVE' ORDER BY name`),
    ]);
    return { trucks, drivers, vendors };
  }

  async detail(id: string, user: UserEntity) {
    const hub = await this.hub(this.source.manager, user);
    const run = await this.getRun(this.source.manager, id, hub);
    const [tasks, expenses] = await Promise.all([
      this.source.query(`SELECT a.id, a.task_key, a.package_count, a.handed_over_at, w.waybill_code,
        w.receiver_name, w.receiver_phone, w.receiver_address, COALESCE(s.load_status, w.current_state::text) AS delivery_status
        FROM delivery_run_tasks a JOIN waybills w ON w.id = a.waybill_id
        LEFT JOIN waybill_splits s ON s.id = a.split_id
        WHERE a.run_id = $1 AND a.released_at IS NULL ORDER BY a.id`, [id]),
      this.canSeeCosts(user) ? this.source.query(`SELECT e.*, pr.request_code, pr.status AS proposal_status, pr.rejected_reason
        FROM delivery_run_expenses e LEFT JOIN payment_requests pr ON pr.id = e.payment_request_id WHERE e.run_id = $1 ORDER BY e.id`, [id]) : [],
    ]);
    return { ...run, tasks, expenses };
  }

  create(dto: CreateDeliveryRunDto, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const internal = dto.assignment_type === 'INTERNAL';
      if (internal && (dto.vendor_id || dto.freight)) throw new BadRequestException('Xe nội bộ không có cước phải trả đối tác');
      if (!internal && !dto.vendor_id) throw new BadRequestException('Vui lòng chọn đối tác giao hàng');
      if (!internal && (dto.truck_id || dto.driver_id)) throw new BadRequestException('Điền tên tài xế và biển số của xe đối tác');
      const [truck] = dto.truck_id ? await manager.query(`SELECT license_plate FROM trucks WHERE id = $1 AND hub_id = $2
        AND ownership_type = 'INTERNAL' AND status NOT IN ('INACTIVE', 'MAINTENANCE')`, [dto.truck_id, hub]) : [];
      if (dto.truck_id && !truck) throw new BadRequestException('Xe nội bộ phải đang hoạt động và thuộc HCM');
      const [driver] = dto.driver_id ? await manager.query('SELECT full_name FROM users WHERE id = $1 AND is_active AND (role_mask & $2) <> 0', [dto.driver_id, Roles.DRIVER]) : [];
      if (dto.driver_id && !driver) throw new BadRequestException('Tài xế nội bộ không hợp lệ');
      const [vendor] = dto.vendor_id ? await manager.query(`SELECT id FROM vendors WHERE id = $1 AND status = 'ACTIVE'`, [dto.vendor_id]) : [];
      if (dto.vendor_id && !vendor) throw new BadRequestException('Đối tác không hoạt động');
      const driverName = dto.driver_name?.trim() || driver?.full_name;
      const plate = (truck?.license_plate || dto.license_plate?.trim())?.toUpperCase();
      if (!driverName || !plate) throw new BadRequestException('Vui lòng nhập tài xế và biển số');
      const [run] = await manager.query(`INSERT INTO delivery_runs
        (hub_id, assignment_type, truck_id, vendor_id, driver_id, driver_name, license_plate, planned_departure_at, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [hub, dto.assignment_type, dto.truck_id ?? null, dto.vendor_id ?? null, dto.driver_id ?? null, driverName, plate, dto.planned_departure_at, user.id]);
      if (dto.freight) {
        await manager.query(`INSERT INTO delivery_run_expenses (run_id, kind, amount) VALUES ($1, 'FREIGHT', $2)`, [run.id, dto.freight]);
      }
      return run as { id: string };
    });
  }

  load(id: string, keys: string[], user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      if (run.departed_at) throw new ConflictException('Chuyến đã bàn giao');
      const requested = [...new Set(keys)];
      const candidates = await this.readyTasks(manager, hub, requested, id);
      if (candidates.length !== requested.length) throw new ConflictException('Có vận đơn chưa sẵn sàng hoặc đã xếp lên chuyến khác');
      await this.lockTasks(manager, candidates);
      const tasks = await this.readyTasks(manager, hub, requested, id);
      if (tasks.length !== requested.length) throw new ConflictException('Có vận đơn chưa sẵn sàng hoặc đã xếp lên chuyến khác');
      await manager.query(`INSERT INTO delivery_run_tasks (run_id, task_key, waybill_id, split_id, trip_id, package_count)
        SELECT $1, t.task_key, t.waybill_id, t.split_id, t.trip_id, t.package_count
        FROM jsonb_to_recordset($2::jsonb) AS t(task_key text, waybill_id bigint, split_id bigint, trip_id bigint, package_count int)
        ON CONFLICT (task_key) WHERE released_at IS NULL AND handed_over_at IS NULL DO NOTHING`, [id, JSON.stringify(tasks)]);
      return { loaded: tasks.length };
    });
  }

  release(id: string, keys: string[], user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      if (run.departed_at) throw new ConflictException('Chuyến đã bàn giao');
      await manager.query(`UPDATE delivery_run_tasks SET released_at = now() WHERE run_id = $1 AND task_key = ANY($2::text[]) AND released_at IS NULL`, [id, keys]);
      return { success: true };
    });
  }

  handover(id: string, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      if (run.departed_at) return { success: true };
      const loaded: RunTask[] = await manager.query('SELECT * FROM delivery_run_tasks WHERE run_id = $1 AND released_at IS NULL ORDER BY waybill_id, split_id', [id]);
      if (!loaded.length) throw new BadRequestException('Cần xếp vận đơn trước khi bàn giao');
      await this.lockTasks(manager, loaded);
      const ready = await this.readyTasks(manager, hub, loaded.map((task) => task.task_key), id);
      const byKey = new Map(ready.map((task) => [task.task_key, task]));
      if (ready.length !== loaded.length || loaded.some((task) => byKey.get(task.task_key)?.package_count !== task.package_count)) {
        throw new ConflictException('Có vận đơn thay đổi sau khi xếp xe. Gỡ và xếp lại vận đơn trước khi bàn giao');
      }
      await this.waybills.handoverDeliveryRun(manager, loaded, run, user);
      await manager.query('UPDATE delivery_run_tasks SET handed_over_at = now() WHERE run_id = $1 AND released_at IS NULL', [id]);
      await manager.query('UPDATE delivery_runs SET departed_at = now() WHERE id = $1', [id]);
      return { success: true };
    });
  }

  addExpense(id: string, dto: CreateDeliveryRunExpenseDto, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      await this.getRun(manager, id, hub);
      const [expense] = await manager.query('INSERT INTO delivery_run_expenses (run_id, kind, amount, note) VALUES ($1,$2,$3,$4) RETURNING id',
        [id, dto.kind, dto.amount, dto.note?.trim() || null]);
      return expense as { id: string };
    });
  }

  proposeExpense(id: string, expenseId: string, dto: ProposeDeliveryRunExpenseDto, user: UserEntity) {
    if (!dto.cost_category.trim()) throw new BadRequestException('Vui lòng chọn mục hạch toán');
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub);
      const [expense] = await manager.query(`SELECT e.*, v.name AS vendor_name FROM delivery_run_expenses e
        JOIN delivery_runs r ON r.id = e.run_id LEFT JOIN vendors v ON v.id = r.vendor_id
        WHERE e.run_id = $1 AND e.id = $2 FOR UPDATE OF e`, [id, expenseId]);
      if (!expense) throw new NotFoundException('Không tìm thấy khoản chi của chuyến xe');
      if (expense.journal_entry_id || expense.payment_request_id) throw new ConflictException('Khoản chi đã có đề nghị. Mở đề nghị thanh toán để theo dõi hoặc gửi lại');
      const label = DELIVERY_EXPENSE_LABELS[expense.kind as keyof typeof DELIVERY_EXPENSE_LABELS];
      const request = await submitPaymentProposal(manager, { amount: Number(expense.amount),
        beneficiary: expense.vendor_name || run.driver_name, content: `${label} · Chuyến giao HCM #${id} (${run.license_plate})`,
        category: dto.cost_category, note: dto.note || expense.note, hubId: hub, vendorId: run.vendor_id,
        source: 'Chuyến giao HCM', sourceType: 'DELIVERY_RUN_EXPENSE', sourceRef: id, data: { expense_id: expenseId },
      }, user);
      await manager.query('UPDATE delivery_run_expenses SET payment_request_id = $1 WHERE id = $2', [request.id, expenseId]);
      return { id: request.id, request_code: request.request_code };
    });
  }

  private async hub(manager: EntityManager, user: UserEntity): Promise<string> {
    const [hub] = await manager.query(`SELECT id FROM hubs WHERE UPPER(code) = 'HCM' AND deleted_at IS NULL LIMIT 1`);
    if (!hub) throw new NotFoundException('Chưa cấu hình bưu cục HCM');
    if (!isManager(user.role_mask) && !getAssignedHubIds(user).includes(hub.id)) throw new ForbiddenException('Cần quyền tại bưu cục HCM');
    return hub.id;
  }

  private canSeeCosts(user: UserEntity) {
    return isManager(user.role_mask) || hasRole(user.role_mask, Roles.ACCOUNTANT) || hasRole(user.role_mask, Roles.TREASURER);
  }

  private async getRun(manager: EntityManager, id: string, hub: string, lock = false): Promise<DeliveryRun> {
    const [run] = await manager.query(`SELECT * FROM delivery_runs WHERE id = $1 AND hub_id = $2 ${lock ? 'FOR UPDATE' : ''}`, [id, hub]);
    if (!run) throw new NotFoundException('Không tìm thấy chuyến giao HCM');
    return run;
  }

  private readyTasks(manager: EntityManager, hub: string, keys: string[] | null, runId: string | null, q = '', offset = 0): Promise<RunTask[]> {
    return manager.query(READY_TASKS, [hub, q ? `%${q}%` : '', keys, runId, keys?.length ?? 51, offset]);
  }

  private async lockTasks(manager: EntityManager, tasks: RunTask[]) {
    await manager.query('SELECT id FROM waybills WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [tasks.map((task) => task.waybill_id)]);
    const splits = tasks.flatMap((task) => task.split_id ? [task.split_id] : []);
    if (splits.length) await manager.query('SELECT id FROM waybill_splits WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [splits]);
  }
}
