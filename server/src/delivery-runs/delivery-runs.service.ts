import { codCollectionSql } from '../finance/cod-collection-sql';
import { runManifestTask, type RunManifestTask } from './run-manifest';
import { allocatedTaskAmount, hcmRunHistory } from './hcm-run-history';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Roles, hasRole, isManager } from '../common/roles';
import { getAssignedHubIds } from '../common/user-hub-scope';
import { submitPaymentProposal } from '../finance/payment-proposal';
import type { UserEntity } from '../users/user.entity';
import { WaybillsService } from '../waybills/waybills.service';
import { remainingCargo, takeCargo, type CargoAllocation } from '../waybills/cargo-items';
import { type CreateDeliveryRunDto, type CreateDeliveryRunExpenseDto, DELIVERY_EXPENSE_LABELS, type DeliveryRunQuantityDto, type ProposeDeliveryRunExpenseDto, type ProposeDeliveryRunFreightDto, type UpdateDeliveryRunDto } from './delivery-runs.dto';
import { findHcmReadyTasks, HCM_LOCAL_SPLIT_LABEL, type RunTask } from './hcm-ready-tasks';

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

interface DeliveryRunExpense {
  id: string;
  kind: keyof typeof DELIVERY_EXPENSE_LABELS;
  amount: string;
  note: string | null;
  payment_request_id: string | null;
  journal_entry_id: string | null;
}

@Injectable()
export class DeliveryRunsService {
  constructor(private readonly source: DataSource, private readonly waybills: WaybillsService) {}

  async ready(user: UserEntity, q = '', page = 1, status = '') {
    const hub = await this.hub(this.source.manager, user);
    const filter = ['DELIVERED', 'AT_DEST_HUB', 'IN_TRANSIT', 'REVIEW'].includes(status) ? status : '';
    const rows = await findHcmReadyTasks(this.source.manager, hub, null, null, q.trim().slice(0, 100),
      Math.max(0, Math.min(1000, page - 1)) * 50, filter, null, true);
    return { items: rows.slice(0, 50), has_more: rows.length > 50 };
  }

  async list(user: UserEntity, page: number, filters: Record<string, unknown> = {}) {
    const hub = await this.hub(this.source.manager, user);
    const costs = this.canSeeCosts(user);
    const revenue = isManager(user.role_mask);
    const collections = revenue || hasRole(user.role_mask, Roles.ACCOUNTANT);
    const { sql, values } = hcmRunHistory(hub, page, filters, costs, revenue, collections);
    const rows = await this.source.query(sql, values);
    const first = rows[0];
    return { items: rows.slice(0, 50), has_more: rows.length > 50, total: first?.run_count ?? 0,
      ...(costs ? { total_payable: first?.total_payable ?? 0, total_remaining: first?.total_remaining ?? 0 } : {}),
      ...(collections ? { total_driver_due: first?.total_driver_due ?? 0, total_cod_confirmed: first?.total_cod_confirmed ?? 0 } : {}),
      ...(revenue ? { total_receivable: first?.total_receivable ?? 0 } : {}) };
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

  async open(user: UserEntity) {
    const hub = await this.hub(this.source.manager, user);
    return this.source.query(`SELECT id, license_plate, driver_name FROM delivery_runs
      WHERE hub_id = $1 AND departed_at IS NULL AND deleted_at IS NULL ORDER BY planned_departure_at DESC, id DESC`, [hub]);
  }

  async detail(id: string, user: UserEntity) {
    const hub = await this.hub(this.source.manager, user);
    const run = await this.getRun(this.source.manager, id, hub);
    const collections = isManager(user.role_mask) || hasRole(user.role_mask, Roles.ACCOUNTANT);
    // Read all active assignments for the selected bills before filtering to this run.
    const allocation = collections ? `WITH allocations AS (
      SELECT x.id, sum(x.package_count) OVER (PARTITION BY x.waybill_id) AS assigned_count,
        coalesce(sum(x.package_count) OVER (PARTITION BY x.waybill_id ORDER BY x.id
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS prior
      FROM delivery_run_tasks x JOIN delivery_runs dr ON dr.id=x.run_id
      WHERE dr.hub_id=$2 AND dr.deleted_at IS NULL AND x.released_at IS NULL
        AND x.waybill_id IN (SELECT waybill_id FROM delivery_run_tasks WHERE run_id=$1 AND released_at IS NULL)
    )` : '';
    const [tasks, expenses] = await Promise.all([
      this.source.query<(RunManifestTask & Pick<RunTask, 'task_key' | 'waybill_id'>)[]>(`${allocation}
        SELECT a.id, a.task_key, a.waybill_id, a.split_id, a.trip_id, a.package_count, a.handed_over_at, w.waybill_code,
        w.package_count AS order_total_packages, w.sent_date::text, w.created_at, w.sender_info, w.receiver_info,
        w.noi_dung, w.noi_den, w.weight, w.the_tich_m3, w.volumetric_weight, w.cargo_items AS bill_cargo,
        s.cargo_items AS split_cargo, o.note AS order_note, CASE WHEN a.report_status IS NOT NULL THEN a.report_photos ELSE w.delivery_photo_url END AS delivery_photo_url,
        coalesce(a.reported_at, w.delivery_time AT TIME ZONE 'UTC') AS delivery_time,
        w.delivery_preparation_status, w.delivery_preparation_note, w.delivery_scheduled_at, w.delivery_hold_reason,
        ${collections ? `${allocatedTaskAmount('coalesce(w.cod_amount,0)')} AS allocated_cod,
          ${allocatedTaskAmount(codCollectionSql('w').collectAmountSql)} AS allocated_collect,` : ''}
        w.note,
        COALESCE(s.package_count, GREATEST(COALESCE(w.package_count, 1), 1)) AS available_packages,
        w.receiver_name, w.receiver_phone, w.receiver_address,
        CASE WHEN a.report_status IS NOT NULL THEN a.report_status
             WHEN a.task_key LIKE 'split:%' AND s.id IS NULL AND a.handed_over_at IS NOT NULL THEN 'HANDED_OVER'
             WHEN a.task_key LIKE 'split:%' THEN s.load_status::text ELSE w.current_state::text END AS delivery_status,
        CASE WHEN a.report_reason IS NOT NULL THEN a.report_reason WHEN s.load_status = 'RETURNED' THEN failure.reason
             WHEN a.task_key NOT LIKE 'split:%' AND w.current_state = 'RETURNED' THEN w.last_delivery_failure_reason END AS delivery_failure_reason
        FROM delivery_run_tasks a JOIN waybills w ON w.id = a.waybill_id
        LEFT JOIN waybill_splits s ON s.id = a.split_id
        LEFT JOIN orders o ON o.id = w.order_id
        ${collections ? 'JOIN allocations al ON al.id=a.id' : ''}
        LEFT JOIN LATERAL (
          SELECT COALESCE(log.changes #>> '{failure_reason,new_value}', log.changes #>> '{last_delivery_failure_reason,new_value}') AS reason
          FROM waybill_change_logs log
          WHERE s.load_status = 'RETURNED' AND log.waybill_id = w.id AND log.action = 'DELIVERY_FAILED'
            AND (log.changes #> '{split_ids,new_value}' ? s.id::text OR (
              NOT (log.changes ? 'split_ids')
              AND log.changes #>> '{split_status,new_value}' = 'RETURNED'
              AND (log.changes #>> '{trip_id,new_value}') IS NOT DISTINCT FROM s.trip_id::text
              AND NOT EXISTS (SELECT 1 FROM waybill_splits other
                WHERE other.waybill_id = s.waybill_id AND other.id <> s.id
                  AND other.trip_id IS NOT DISTINCT FROM s.trip_id AND other.load_status = 'RETURNED')
            ))
          ORDER BY log.created_at DESC, log.id DESC LIMIT 1
        ) failure ON true
        WHERE a.run_id = $1 AND a.released_at IS NULL ORDER BY a.id`, collections ? [id, hub] : [id]),
      this.canSeeCosts(user) ? this.source.query(`SELECT e.*, pr.request_code, pr.status AS proposal_status, pr.rejected_reason
        FROM delivery_run_expenses e LEFT JOIN payment_requests pr ON pr.id = e.payment_request_id WHERE e.run_id = $1 ORDER BY e.id`, [id]) : [],
    ]);
    const pending = !run.departed_at && tasks.length
      ? await findHcmReadyTasks(this.source.manager, hub, tasks.map(t => t.task_key), id,
        '', 0, '', tasks.map(t => t.waybill_id), true)
      : [];
    const reasons = new Map(pending.map(task => [task.task_key, task.review_reason]));
    return { ...run, tasks: tasks.map(task => ({
      ...runManifestTask(task), review_reason: reasons.get(task.task_key),
    })), expenses };
  }

  update(id: string, dto: UpdateDeliveryRunDto, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      if (dto.manifest_note !== undefined) {
        this.assertDispatchAccess(user);
        await manager.query('UPDATE delivery_runs SET manifest_note = $2 WHERE id = $1', [id, dto.manifest_note?.trim() || null]);
      }
      if (dto.planned_departure_at != null) {
        this.assertDispatchAccess(user);
        await manager.query('UPDATE delivery_runs SET planned_departure_at = $2 WHERE id = $1', [id, dto.planned_departure_at]);
      }
      if (dto.freight != null) {
        if (!this.canSeeCosts(user)) throw new ForbiddenException('Cần quyền xem chi phí chuyến');
        if (dto.freight > 0 && run.assignment_type !== 'PARTNER') throw new BadRequestException('Cước chuyến chỉ áp dụng cho xe đối tác');
        await this.updateFreight(manager, run.id, dto.freight);
      }
      if (dto.driver_name !== undefined || dto.driver_id !== undefined) {
        this.assertDispatchAccess(user);
        const driverName = dto.driver_name?.trim() ?? run.driver_name;
        if (!driverName) throw new BadRequestException('Vui lòng nhập tên tài xế');
        const driverId = dto.driver_id === undefined ? run.driver_id : dto.driver_id;
        if (driverId && (run.assignment_type !== 'INTERNAL' || driverId !== run.driver_id)) {
          const [driver] = await manager.query('SELECT id FROM users WHERE id = $1 AND is_active AND (role_mask & $2) <> 0', [driverId, Roles.DRIVER]);
          if (!driver || run.assignment_type !== 'INTERNAL') throw new BadRequestException('Tài xế nội bộ không hợp lệ');
        }
        if (driverName !== run.driver_name || driverId !== run.driver_id) {
          if (run.departed_at) {
            const tasks = await this.assignedTasks(manager, id);
            await this.lockTasks(manager, tasks);
            await this.waybills.updateDeliveryRunDriver(manager, tasks, { id: driverId, name: driverName }, user);
          }
          await manager.query('UPDATE delivery_runs SET driver_name = $2, driver_id = $3 WHERE id = $1', [id, driverName, driverId]);
        }
      }
      return { id };
    });
  }

  create(dto: CreateDeliveryRunDto, user: UserEntity) {
    if (dto.quantities?.length && !dto.task_keys?.length) throw new BadRequestException('Chọn dòng hàng trước khi nhập số kiện');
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
      if (dto.task_keys?.length) await this.loadTasks(manager, hub, run.id, dto.task_keys, dto.quantities);
      return run as { id: string };
    });
  }

  load(id: string, keys: string[], user: UserEntity, quantities?: DeliveryRunQuantityDto[]) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      if (!run.departed_at) {
        const result = await this.loadTasks(manager, hub, id, keys, quantities);
        await manager.query('UPDATE delivery_runs SET loading_started_at = COALESCE(loading_started_at, now()) WHERE id = $1', [id]);
        return result;
      }
      this.assertDispatchAccess(user);
      const alreadyAssigned = new Set((await this.assignedTasks(manager, id, keys)).map((task) => task.task_key));
      const newKeys = keys.filter((key) => !alreadyAssigned.has(key));
      if (!newKeys.length) return { loaded: 0 };
      const result = await this.loadTasks(manager, hub, id, newKeys, quantities?.filter((row) => !alreadyAssigned.has(row.task_key)));
      await this.handoverTasks(manager, hub, run, await this.assignedTasks(manager, id, newKeys), user);
      return result;
    });
  }

  release(id: string, keys: string[], user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      if (run.departed_at) {
        this.assertDispatchAccess(user);
        const tasks = await this.assignedTasks(manager, id, keys);
        await this.lockTasks(manager, tasks);
        await this.assertOrdersNotReported(manager, id, keys);
        await this.waybills.releaseDeliveryRunTasks(manager, tasks, user);
      }
      await manager.query(`UPDATE delivery_run_tasks SET released_at = now() WHERE run_id = $1 AND task_key = ANY($2::text[]) AND released_at IS NULL`, [id, keys]);
      return { success: true };
    });
  }

  handover(id: string, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      if (run.departed_at) return { success: true };
      const loaded = await this.assignedTasks(manager, id);
      if (!loaded.length) throw new BadRequestException('Cần xếp vận đơn trước khi bàn giao');
      await this.handoverTasks(manager, hub, run, loaded, user);
      await manager.query('UPDATE delivery_runs SET departed_at = now() WHERE id = $1', [id]);
      return { success: true };
    });
  }

  private async handoverTasks(manager: EntityManager, hub: string, run: DeliveryRun, loaded: RunTask[], user: UserEntity) {
    await this.lockTasks(manager, loaded);
    const ready = await findHcmReadyTasks(manager, hub, loaded.map((task) => task.task_key), run.id);
    if (ready.some((task) => task.delivery_status === 'IN_TRANSIT')) throw new ConflictException('Chờ tất cả hàng đến HUB HCM trước khi bàn giao');
    const byKey = new Map(ready.map((task) => [task.task_key, task]));
    if (ready.length !== loaded.length || loaded.some((task) => (byKey.get(task.task_key)?.package_count ?? 0) < task.package_count)) {
      throw new ConflictException('Có vận đơn thay đổi sau khi xếp xe. Gỡ và xếp lại vận đơn trước khi bàn giao');
    }
    const awaitingDelivery: RunTask[] = [];
    const handedOverKeys: string[] = [];
    for (const task of loaded) {
      const source = byKey.get(task.task_key)!;
      const prepared = task.package_count < source.package_count
        ? await this.splitRunTask(manager, run.id, source, task.package_count, user.id) : source;
      handedOverKeys.push(prepared.task_key);
      if (prepared.delivery_status !== 'DELIVERED') awaitingDelivery.push(prepared);
    }
    if (awaitingDelivery.length) await this.waybills.handoverDeliveryRun(manager, awaitingDelivery, run, user);
    await manager.query(`UPDATE delivery_run_tasks SET handed_over_at = now()
      WHERE run_id = $1 AND task_key = ANY($2::text[]) AND released_at IS NULL AND handed_over_at IS NULL`, [run.id, handedOverKeys]);
  }

  addExpense(id: string, dto: CreateDeliveryRunExpenseDto, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      await this.getRun(manager, id, hub, true);
      const [expense] = await manager.query('INSERT INTO delivery_run_expenses (run_id, kind, amount, note) VALUES ($1,$2,$3,$4) RETURNING id',
        [id, dto.kind, dto.amount, dto.note?.trim() || null]);
      return expense as { id: string };
    });
  }

  changeExpense(id: string, expenseId: string, dto: CreateDeliveryRunExpenseDto | null, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      await this.getRun(manager, id, hub, true);
      const [expense] = await manager.query<DeliveryRunExpense[]>(`SELECT * FROM delivery_run_expenses WHERE run_id = $1 AND id = $2 AND kind <> 'FREIGHT'`, [id, expenseId]);
      if (!expense) throw new NotFoundException('Không tìm thấy chi phí phát sinh');
      await this.assertExpenseEditable(manager, expense);
      if (dto) {
        await manager.query(`UPDATE delivery_run_expenses SET kind = $2, amount = $3, note = $4, payment_request_id = NULL WHERE id = $1`,
          [expense.id, dto.kind, dto.amount, dto.note?.trim() || null]);
      } else {
        await manager.query('DELETE FROM delivery_run_expenses WHERE id = $1', [expense.id]);
      }
      return { id: expense.id };
    });
  }

  remove(id: string, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      const expenses = await manager.query<DeliveryRunExpense[]>('SELECT * FROM delivery_run_expenses WHERE run_id = $1 ORDER BY id', [id]);
      for (const expense of expenses) await this.assertExpenseEditable(manager, expense);
      const tasks = await this.assignedTasks(manager, id);
      await this.lockTasks(manager, tasks);
      if (run.departed_at && tasks.length) {
        const reported = await this.releaseReportedTasks(manager, id, user);
        const pending = tasks.filter((task) => !reported.has(task.task_key));
        if (pending.length) await this.waybills.releaseDeliveryRunTasks(manager, pending, user);
      }
      await manager.query('UPDATE delivery_run_tasks SET released_at = now() WHERE run_id = $1 AND released_at IS NULL', [id]);
      await manager.query('UPDATE delivery_runs SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [id, user.id]);
      return { id };
    });
  }

  private async releaseReportedTasks(manager: EntityManager, id: string, user: UserEntity) {
    // A run may contain hundreds of reported rows. Release and audit their links in one query.
    const released = await manager.query<{ task_key: string }[]>(`
      WITH reported AS (
        SELECT a.id, CASE WHEN a.report_status IS NOT NULL THEN a.report_status WHEN a.split_id IS NOT NULL THEN s.load_status ELSE w.current_state::text END AS status
        FROM delivery_run_tasks a
        JOIN waybills w ON w.id = a.waybill_id
        LEFT JOIN waybill_splits s ON s.id = a.split_id AND s.waybill_id = a.waybill_id
        WHERE a.run_id = $1 AND a.released_at IS NULL
      ), released AS (
        UPDATE delivery_run_tasks a SET released_at = now()
        FROM reported
        WHERE a.id = reported.id AND reported.status IN ('DELIVERED', 'RETURNED')
        RETURNING a.task_key, a.waybill_id, a.split_id, reported.status
      ), logged AS (
        INSERT INTO waybill_change_logs (waybill_id, action, changed_by_id, changed_by_name, changes)
        SELECT waybill_id, 'HCM_RUN_TASK_RELEASED', $2::bigint, $3::varchar, jsonb_build_object(
          'split_id', jsonb_build_object('old_value', split_id::text, 'new_value', split_id::text),
          'delivery_status', jsonb_build_object('old_value', status, 'new_value', status)
        ) FROM released
      )
      SELECT task_key FROM released`, [id, user.id, user.full_name?.trim() || user.username?.trim() || `User #${user.id}`]);
    return new Set(released.map(({ task_key }) => task_key));
  }

  private async assertOrdersNotReported(manager: EntityManager, id: string, keys: string[]) {
    const [reported] = await manager.query(`SELECT 1 FROM delivery_run_tasks a
      JOIN waybills w ON w.id = a.waybill_id LEFT JOIN waybill_splits s ON s.id = a.split_id
      WHERE a.run_id = $1 AND a.released_at IS NULL AND a.task_key = ANY($2::text[])
        AND COALESCE(a.report_status, s.load_status::text, w.current_state::text) IN ('DELIVERED', 'RETURNED') LIMIT 1`, [id, keys]);
    if (reported) throw new ConflictException('Có đơn đã báo phát, không thể nhả khỏi chuyến');
  }

  private async assertExpenseEditable(manager: EntityManager, expense: DeliveryRunExpense) {
    if (expense.journal_entry_id) throw new ConflictException('Khoản chi đã ghi sổ. Vui lòng xử lý tại Tài chính');
    if (!expense.payment_request_id) return;
    const [request] = await manager.query('SELECT status FROM payment_requests WHERE id = $1 FOR UPDATE', [expense.payment_request_id]);
    if (request?.status !== 'REJECTED') throw new ConflictException('Khoản chi có đề nghị thanh toán. Vui lòng xử lý đề nghị trước');
  }

  proposeExpense(id: string, expenseId: string, dto: ProposeDeliveryRunExpenseDto, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      const [expense] = await manager.query<DeliveryRunExpense[]>('SELECT * FROM delivery_run_expenses WHERE run_id = $1 AND id = $2 FOR UPDATE', [id, expenseId]);
      if (!expense) throw new NotFoundException('Không tìm thấy khoản chi của chuyến xe');
      return this.submitExpenseProposal(manager, run, hub, expense, dto, user);
    });
  }

  proposeFreight(id: string, dto: ProposeDeliveryRunFreightDto, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const hub = await this.hub(manager, user);
      const run = await this.getRun(manager, id, hub, true);
      let [freight] = await manager.query<DeliveryRunExpense[]>(`SELECT * FROM delivery_run_expenses WHERE run_id = $1 AND kind = 'FREIGHT' FOR UPDATE`, [id]);
      if (!freight) {
        if (run.assignment_type !== 'PARTNER' || !dto.amount) throw new BadRequestException('Vui lòng nhập cước chuyến lớn hơn 0');
        [freight] = await manager.query<DeliveryRunExpense[]>(`INSERT INTO delivery_run_expenses (run_id, kind, amount)
          VALUES ($1, 'FREIGHT', $2) RETURNING *`, [id, dto.amount]);
      } else if (dto.amount != null && Number(freight.amount) !== dto.amount) {
        throw new ConflictException('Cước chuyến đã thay đổi. Tải lại bảng chuyến trước khi gửi đề nghị');
      }
      return this.submitExpenseProposal(manager, run, hub, freight, dto, user);
    });
  }

  private async submitExpenseProposal(manager: EntityManager, run: DeliveryRun, hub: string, expense: DeliveryRunExpense,
    dto: ProposeDeliveryRunExpenseDto, user: UserEntity) {
    if (!dto.cost_category.trim()) throw new BadRequestException('Vui lòng chọn mục hạch toán');
    if (expense.journal_entry_id || expense.payment_request_id) throw new ConflictException('Khoản chi đã có đề nghị. Mở đề nghị thanh toán để theo dõi hoặc gửi lại');
    const [vendor] = run.vendor_id ? await manager.query('SELECT name FROM vendors WHERE id = $1', [run.vendor_id]) : [];
    const label = DELIVERY_EXPENSE_LABELS[expense.kind];
    const request = await submitPaymentProposal(manager, { amount: Number(expense.amount),
      beneficiary: vendor?.name || run.driver_name, content: `${label} · Chuyến giao HCM #${run.id} (${run.license_plate})`,
      category: dto.cost_category, note: dto.note || expense.note || undefined, hubId: hub, vendorId: run.vendor_id,
      source: 'Chuyến giao HCM', sourceType: 'DELIVERY_RUN_EXPENSE', sourceRef: run.id, data: { expense_id: expense.id },
    }, user);
    await manager.query('UPDATE delivery_run_expenses SET payment_request_id = $1 WHERE id = $2', [request.id, expense.id]);
    return { id: request.id, request_code: request.request_code };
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

  private assertDispatchAccess(user: UserEntity) {
    if (!isManager(user.role_mask) && !hasRole(user.role_mask, Roles.DISPATCHER)) {
      throw new ForbiddenException('Cần quyền Điều phối hoặc Quản lý để thực hiện thao tác này');
    }
  }

  private assignedTasks(manager: EntityManager, id: string, keys: string[] | null = null): Promise<RunTask[]> {
    return manager.query(`SELECT * FROM delivery_run_tasks WHERE run_id = $1 AND released_at IS NULL
      AND ($2::text[] IS NULL OR task_key = ANY($2)) ORDER BY waybill_id, split_id`, [id, keys]);
  }

  private async updateFreight(manager: EntityManager, id: string, amount: number) {
    const [expense] = await manager.query<DeliveryRunExpense[]>(`SELECT * FROM delivery_run_expenses
      WHERE run_id = $1 AND kind = 'FREIGHT'`, [id]);
    if (Number(expense?.amount ?? 0) === amount) return;
    if (expense) await this.assertExpenseEditable(manager, expense);
    if (!expense) await manager.query(`INSERT INTO delivery_run_expenses (run_id, kind, amount) VALUES ($1, 'FREIGHT', $2)`, [id, amount]);
    else if (amount === 0) await manager.query('DELETE FROM delivery_run_expenses WHERE id = $1', [expense.id]);
    else await manager.query('UPDATE delivery_run_expenses SET amount = $2, payment_request_id = NULL WHERE id = $1', [expense.id, amount]);
  }

  private async getRun(manager: EntityManager, id: string, hub: string, lock = false): Promise<DeliveryRun> {
    const [run] = await manager.query(`SELECT * FROM delivery_runs WHERE id = $1 AND hub_id = $2 AND deleted_at IS NULL ${lock ? 'FOR UPDATE' : ''}`, [id, hub]);
    if (!run) throw new NotFoundException('Không tìm thấy chuyến giao HCM');
    return run;
  }

  private async loadTasks(manager: EntityManager, hub: string, runId: string, keys: string[], quantities: DeliveryRunQuantityDto[] = []) {
    const requested = [...new Set(keys)];
    const counts = new Map(quantities.map(({ task_key, package_count }) => [task_key, package_count]));
    if (counts.size !== quantities.length || [...counts.keys()].some((key) => !requested.includes(key))) {
      throw new BadRequestException('Số kiện phải thuộc dòng đã chọn');
    }
    const candidates = await findHcmReadyTasks(manager, hub, requested, runId);
    if (candidates.length !== requested.length) throw new ConflictException('Có vận đơn chưa sẵn sàng hoặc đã xếp lên chuyến khác');
    await this.lockTasks(manager, candidates);
    const tasks = await findHcmReadyTasks(manager, hub, requested, runId);
    if (tasks.length !== requested.length) throw new ConflictException('Có vận đơn chưa sẵn sàng hoặc đã xếp lên chuyến khác');
    for (const task of tasks) {
      const count = counts.get(task.task_key);
      if (count == null) continue;
      if (!Number.isInteger(count) || count < 1 || count > task.package_count) {
        throw new BadRequestException(`Số kiện của ${task.task_key} phải từ 1 đến ${task.package_count}`);
      }
      task.package_count = count;
    }
    await manager.query(`INSERT INTO delivery_run_tasks (run_id, task_key, waybill_id, split_id, trip_id, package_count)
      SELECT $1, t.task_key, t.waybill_id, t.split_id, t.trip_id, t.package_count
      FROM jsonb_to_recordset($2::jsonb) AS t(task_key text, waybill_id bigint, split_id bigint, trip_id bigint, package_count int)
      ON CONFLICT (task_key) WHERE released_at IS NULL AND handed_over_at IS NULL DO NOTHING`, [runId, JSON.stringify(tasks)]);
    if (counts.size) {
      await manager.query(`UPDATE delivery_run_tasks a SET package_count = input.package_count
        FROM jsonb_to_recordset($2::jsonb) AS input(task_key text, package_count int)
        WHERE a.run_id = $1 AND a.task_key = input.task_key AND a.released_at IS NULL AND a.handed_over_at IS NULL`, [runId, JSON.stringify(quantities)]);
    }
    return { loaded: tasks.length };
  }

  private async splitRunTask(manager: EntityManager, runId: string, task: RunTask, actual: number, userId: string): Promise<RunTask> {
    const remaining = task.package_count - actual;
    const [source] = task.split_id
      ? await manager.query<{ cargo_items: CargoAllocation[] | null }[]>('SELECT cargo_items FROM waybill_splits WHERE id = $1', [task.split_id])
      : await manager.query<{ cargo_items: CargoAllocation[] | null }[]>('SELECT cargo_items FROM waybills WHERE id = $1', [task.waybill_id]);
    const availableCargo = source?.cargo_items ?? [];
    const actualCargo = takeCargo(availableCargo, actual);
    const pendingCargo = remainingCargo(availableCargo, [{ package_count: actual, cargo_items: actualCargo }]);
    const loadedItems = actualCargo.length ? JSON.stringify(actualCargo) : null;
    const remainingItems = pendingCargo.length ? JSON.stringify(pendingCargo) : null;
    if (task.split_id) {
      await manager.query(`INSERT INTO waybill_splits
        (waybill_id, trip_id, truck_id, package_count, loading_position, carrier_label, note, load_status, expected_arrival_at, delivery_dispatch, created_by, cargo_items)
        SELECT waybill_id, trip_id, truck_id, $2, loading_position, carrier_label, note, load_status, expected_arrival_at, delivery_dispatch, $3, $4::jsonb
        FROM waybill_splits WHERE id = $1`, [task.split_id, remaining, userId, remainingItems]);
      await manager.query('UPDATE waybill_splits SET package_count = $2, cargo_items = $3::jsonb, updated_at = now() WHERE id = $1', [task.split_id, actual, loadedItems]);
      return { ...task, package_count: actual };
    }
    const status = task.delivery_status === 'DELIVERED' ? 'DELIVERED' : 'ARRIVED';
    const [split] = await manager.query(`WITH loaded AS (
      INSERT INTO waybill_splits (waybill_id, package_count, load_status, created_by, carrier_label, cargo_items)
      VALUES ($1, $2, $4, $5, $6, $7::jsonb) RETURNING id
    ), remaining AS (
      INSERT INTO waybill_splits (waybill_id, package_count, load_status, created_by, carrier_label, cargo_items)
      VALUES ($1, $3, $4, $5, $6, $8::jsonb)
    ) SELECT id FROM loaded`, [task.waybill_id, actual, remaining, status, userId, HCM_LOCAL_SPLIT_LABEL, loadedItems, remainingItems]);
    const taskKey = `split:${split.id}`;
    await manager.query(`UPDATE delivery_run_tasks SET split_id = $3, task_key = $4
      WHERE run_id = $1 AND task_key = $2 AND released_at IS NULL`, [runId, task.task_key, split.id, taskKey]);
    return { ...task, package_count: actual, split_id: split.id, task_key: taskKey };
  }

  private async lockTasks(manager: EntityManager, tasks: RunTask[]) {
    if (!tasks.length) return;
    await manager.query('SELECT id FROM waybills WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [tasks.map((task) => task.waybill_id)]);
    const splits = tasks.flatMap((task) => task.split_id ? [task.split_id] : []);
    if (splits.length) await manager.query('SELECT id FROM waybill_splits WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [splits]);
  }
}
