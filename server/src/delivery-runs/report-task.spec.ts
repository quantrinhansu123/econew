import type { EntityManager } from 'typeorm';
import { reportTask } from './report-task';
import { Roles } from '../common/roles';
import type { UserEntity } from '../users/user.entity';
import { WaybillStatus } from '../waybills/dto/waybill.enums';

const user = { id: '7', role_mask: Roles.DISPATCHER } as UserEntity;
const task = { id: '12', run_id: '335', task_key: 'split:4503', trip_id: '513',
  handed_over_at: new Date(), state: 'OUT_FOR_DELIVERY', quantity: 2, package_count: 2 };
const dto = { delivery_run_id: '335', split_id: '4503', trip_id: '513',
  status: WaybillStatus.DELIVERED, delivery_photo_url: 'new.jpg' };

function setup(row: object) {
  const query = jest.fn().mockResolvedValueOnce([row]);
  return { query, manager: { query } as unknown as EntityManager };
}

describe('HCM delivery report', () => {
  it('records exactly the handed over portion and its proof', async () => {
    const { query, manager } = setup(task);
    await reportTask(manager, '1', { ...dto }, user);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('UPDATE delivery_run_tasks'),
      ['12', 'DELIVERED', '7', 'new.jpg', null]);
  });
  it.each([{ handed_over_at: null }, { report_status: 'DELIVERED' }, { run_id: '343' },
    { state: 'ARRIVED' }, { quantity: 5 }, { trip_id: '456' }])('rejects a stale or duplicate report %p', async override => {
    const { query, manager } = setup({ ...task, ...override });
    await expect(reportTask(manager, '1', { ...dto }, user)).rejects.toThrow();
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('requires evidence for this delivery and restricts drivers to their run', async () => {
    await expect(reportTask(setup(task).manager, '1', { ...dto, delivery_photo_url: '' }, user)).rejects.toThrow('ảnh');
    await expect(reportTask(setup(task).manager, '1', { ...dto }, { ...user, role_mask: Roles.DRIVER } as UserEntity)).rejects.toThrow('phụ trách');
  });
});
