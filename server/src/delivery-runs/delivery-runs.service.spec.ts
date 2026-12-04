import type { DataSource } from 'typeorm';
import { Roles } from '../common/roles';
import type { UserEntity } from '../users/user.entity';
import type { WaybillsService } from '../waybills/waybills.service';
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
