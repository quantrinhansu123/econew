import type { DataSource } from 'typeorm';
import { Roles } from '../common/roles';
import type { UserEntity } from '../users/user.entity';
import type { StaffMemberService } from '../staff-members/staff-member.service';
import { CashFundEntity } from './cash-fund.entity';
import { PaymentRequestEntity } from './payment-request.entity';
import { TreasuryService } from './treasury.service';

describe('salary advances in TreasuryService', () => {
  const sourceProof = 'https://example.test/source.png';
  const approvalProof = 'https://example.test/transfer.png';
  const user = { id: '3', username: 'treasurer', role_mask: Roles.TREASURER, hub_id: '2' } as UserEntity;

  function setup(requestOverrides: Partial<PaymentRequestEntity> = {}) {
    const request = {
      id: '14', request_code: 'DNTT-202611-0014', requester_id: '2', hub_id: '2', amount: '6000000',
      status: 'PENDING_TREASURY', source_type: 'SALARY_ADVANCE', source_ref: '8', request_date: '2026-12-01',
      source_data: { staff_member_id: '8', advance_date: '2026-11-30' }, attachment_urls: [], ...requestOverrides,
    };
    const repository = { findOne: jest.fn().mockResolvedValue(request), save: jest.fn().mockImplementation(async (row) => row) };
    const manager = {
      query: jest.fn().mockResolvedValue([{ employee_code: 'NV00008', full_name: 'Nhân viên', department: 'Kho' }]),
      getRepository: jest.fn((entity) => entity === CashFundEntity
        ? { findOne: jest.fn().mockResolvedValue({ id: '9', hub_id: '2' }) } : repository),
    };
    const source = {
      manager, transaction: jest.fn().mockImplementation((work) => work(manager)), getRepository: manager.getRepository,
    } as unknown as DataSource;
    const staff = {
      getSalaryAdvanceSummary: jest.fn().mockResolvedValue({ month: '2026-11', total_amount: 2_500_000, advance_count: 2 }),
      createSalaryAdvance: jest.fn().mockResolvedValue({ id: '18', cash_journal_entry_id: '20' }),
    };
    return { service: new TreasuryService(source, null!, staff as unknown as StaffMemberService, null!, null!), staff, manager, repository };
  }

  it('shows posted advances for the employee and month of the proposal', async () => {
    const { service, staff } = setup();
    await expect(service.readSource('14', user)).resolves.toMatchObject({ salary_advance_summary: { month: '2026-11', total_amount: 2_500_000 } });
    expect(staff.getSalaryAdvanceSummary).toHaveBeenCalledWith('8', '2026-11');
  });

  it('uses the request date for older proposals without an advance date', async () => {
    const { service, staff } = setup({ source_data: null });
    await service.readSource('14', user);
    expect(staff.getSalaryAdvanceSummary).toHaveBeenCalledWith('8', '2026-12');
  });

  it.each([
    { proof: undefined, existing: [], expected: [] },
    { proof: approvalProof, existing: [sourceProof], expected: [sourceProof, approvalProof] },
  ])('approves a salary advance and records the supplied proofs ($proof)', async ({ proof, existing, expected }) => {
    const { service, staff, manager, repository } = setup({ attachment_urls: existing });
    const dto = { fund_id: '9', cost_category: '334-Phải trả người lao động', proof_image_url: proof };
    await service.approve('14', dto, user);
    await service.approve('14', dto, user);

    expect(staff.createSalaryAdvance).toHaveBeenCalledTimes(1);
    expect(staff.createSalaryAdvance).toHaveBeenCalledWith(expect.objectContaining({ attachment_urls: expected }), user, manager);
    expect(manager.getRepository).toHaveBeenCalledWith(PaymentRequestEntity);
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'APPROVED', attachment_urls: expected, cash_journal_entry_id: '20' }));
  });
});
