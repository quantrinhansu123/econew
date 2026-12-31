import 'reflect-metadata';
import type { DataSource } from 'typeorm';
import { validateSync } from 'class-validator';
import { Roles } from '../common/roles';
import type { UserEntity } from '../users/user.entity';
import type { WaybillsService } from '../waybills/waybills.service';
import { UpdateDeliveryRunDto } from './delivery-runs.dto';
import { DeliveryRunsService } from './delivery-runs.service';

const director = { id: '7', role_mask: Roles.DIRECTOR, full_name: 'Quản lý ECO' } as UserEntity;
const tasks = [
  { task_key: 'waybill:10', waybill_id: '10', split_id: null },
  { task_key: 'split:21', waybill_id: '20', split_id: '21' },
  { task_key: 'split:31', waybill_id: '30', split_id: '31' },
];

function setup({ departed = true, expense, requestStatus }: {
  departed?: boolean;
  expense?: { journal_entry_id?: string; payment_request_id?: string };
  requestStatus?: string;
} = {}) {
  const manager = {
    query: jest.fn(async (sql: string, _parameters: unknown[]) => {
      if (sql.includes('SELECT id FROM hubs')) return [{ id: '2' }];
      if (sql.includes('SELECT * FROM delivery_runs')) return [{ id: '16', departed_at: departed ? '2026-12-01' : null }];
      if (sql.includes('SELECT * FROM delivery_run_expenses')) return expense ? [expense] : [];
      if (sql.includes('SELECT status FROM payment_requests')) return [{ status: requestStatus }];
      if (sql.includes('SELECT * FROM delivery_run_tasks')) return tasks;
      if (sql.includes('SELECT id FROM waybill')) return [];
      if (sql.includes('WITH reported AS')) return tasks.slice(0, 2);
      if (sql.startsWith('UPDATE delivery_run')) return [];
      throw new Error(`Unexpected SQL: ${sql}`);
    }),
  };
  const releaseDeliveryRunTasks = jest.fn().mockResolvedValue(undefined);
  const source = { transaction: (operation: (transactionManager: typeof manager) => Promise<unknown>) => operation(manager) };
  const service = new DeliveryRunsService(source as unknown as DataSource, { releaseDeliveryRunTasks } as unknown as WaybillsService);
  return { service, manager, releaseDeliveryRunTasks };
}

describe('editing the scheduled departure of an HCM run', () => {
  const departure = '2026-12-05T08:45:00+07:00';

  it.each([true, false])('saves the new date and time with handed-over status %s', async (departed) => {
    const { service, manager } = setup({ departed });
    const dispatcher = { id: '8', role_mask: Roles.DISPATCHER, hub_id: '2' } as UserEntity;

    await expect(service.update('16', { planned_departure_at: departure }, dispatcher)).resolves.toEqual({ id: '16' });

    expect(manager.query.mock.calls.filter(([sql]) => sql.startsWith('UPDATE'))).toEqual([
      ['UPDATE delivery_runs SET planned_departure_at = $2 WHERE id = $1', ['16', departure]],
    ]);
  });

  it('requires dispatch access to change the schedule', async () => {
    const { service, manager } = setup();
    const accountant = { id: '3', role_mask: Roles.ACCOUNTANT, hub_id: '2' } as UserEntity;

    await expect(service.update('16', { planned_departure_at: departure }, accountant)).rejects.toThrow('Cần quyền Điều phối hoặc Quản lý');
    expect(manager.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE delivery_runs'), expect.anything());
  });

  it('requires a valid date, time and offset when a planned departure is supplied', () => {
    const dto = new UpdateDeliveryRunDto();
    expect(validateSync(dto)).toEqual([]);
    dto.planned_departure_at = departure;
    expect(validateSync(dto)).toEqual([]);
    for (const invalid of ['2026-12-05', '2026-12-05T08:45', '2026-02-30T08:45:00+07:00']) {
      dto.planned_departure_at = invalid;
      expect(validateSync(dto)[0]?.property).toBe('planned_departure_at');
    }
  });
});

describe('deleting an HCM delivery run', () => {
  it('releases reported links and sends only pending rows through the return-to-hub workflow', async () => {
    const { service, manager, releaseDeliveryRunTasks } = setup();

    await expect(service.remove('16', director)).resolves.toEqual({ id: '16' });

    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining("reported.status IN ('DELIVERED', 'RETURNED')"), ['16', director.id, director.full_name]);
    expect(releaseDeliveryRunTasks).toHaveBeenCalledWith(manager, [tasks[2]], director);
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE delivery_run_tasks SET released_at'), ['16']);
    expect(manager.query).toHaveBeenLastCalledWith(expect.stringContaining('UPDATE delivery_runs SET deleted_at'), ['16', director.id]);
  });

  it('releases the links of an undeparted run without changing waybills', async () => {
    const { service, manager, releaseDeliveryRunTasks } = setup({ departed: false });

    await expect(service.remove('16', director)).resolves.toEqual({ id: '16' });

    expect(releaseDeliveryRunTasks).not.toHaveBeenCalled();
    expect(manager.query).not.toHaveBeenCalledWith(expect.stringContaining('WITH reported AS'), expect.anything());
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE delivery_run_tasks SET released_at'), ['16']);
  });

  it.each([
    { expense: { journal_entry_id: '50' }, message: 'Khoản chi đã ghi sổ' },
    { expense: { payment_request_id: '51' }, requestStatus: 'PENDING', message: 'Khoản chi có đề nghị thanh toán' },
  ])('keeps the finance guard for $message', async ({ expense, requestStatus, message }) => {
    const { service, manager, releaseDeliveryRunTasks } = setup({ expense, requestStatus });

    await expect(service.remove('16', director)).rejects.toThrow(message);

    expect(releaseDeliveryRunTasks).not.toHaveBeenCalled();
    expect(manager.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE delivery_run'), expect.anything());
  });
});

describe('HCM manifest notes', () => {
  it('saves a trimmed note on a departed run and permits clearing it', async () => {
    const { service, manager } = setup();
    await service.update('16', { manifest_note: '  Giao trước 9h  ' }, director);
    await service.update('16', { manifest_note: '  ' }, director);
    const update = 'UPDATE delivery_runs SET manifest_note = $2 WHERE id = $1';
    expect(manager.query).toHaveBeenCalledWith(update, ['16', 'Giao trước 9h']);
    expect(manager.query).toHaveBeenCalledWith(update, ['16', null]);
  });

  it('does not allow an accountant to edit dispatch instructions', async () => {
    const { service } = setup();
    await expect(service.update('16', { manifest_note: 'Ghi chú' },
      { id: '3', role_mask: Roles.ACCOUNTANT, hub_id: '2' } as UserEntity)).rejects.toThrow('Cần quyền Điều phối');
  });
});
