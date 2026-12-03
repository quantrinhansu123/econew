import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CashJournalEntryEntity } from '../cash-journal-entries/cash-journal-entry.entity';
import { Roles, hasRole, isDirector, isManager } from '../common/roles';
import { getAssignedHubIds, getDefaultHubId } from '../common/user-hub-scope';
import type { CreateExpenseDto } from '../expenses/dto/create-expense.dto';
import { ExpensesService } from '../expenses/expenses.service';
import type { CreateSalaryAdvanceDto } from '../staff-members/dto/create-salary-advance.dto';
import { StaffMemberService } from '../staff-members/staff-member.service';
import type { UserEntity } from '../users/user.entity';
import type { BulkUpdateTripVendorPaymentDto } from '../vendors/dto/bulk-update-trip-vendor-payment.dto';
import type { CreateVendorPaymentDto } from '../vendors/dto/create-vendor-payment.dto';
import { VendorSettlementsService } from '../vendors/vendor-settlements.service';
import { VendorsService } from '../vendors/vendors.service';
import { CashFundEntity } from './cash-fund.entity';
import type { ApprovePaymentRequestDto, CreatePaymentRequestDto, ResubmitPaymentRequestDto } from './dto/payment-request.dto';
import { RESUBMITTED_STATUS, TREASURY_PENDING, submitPaymentProposal } from './payment-proposal';
import { PaymentRequestEntity } from './payment-request.entity';
import { readPaymentRequestSource } from './payment-request-source';

@Injectable()
export class TreasuryService {
  constructor(
    private readonly source: DataSource,
    private readonly expenses: ExpensesService,
    private readonly staff: StaffMemberService,
    private readonly vendors: VendorsService,
    private readonly settlements: VendorSettlementsService,
  ) {}

  async getCreateOptions(user: UserEntity) {
    const hubIds = isManager(user.role_mask) ? null : getAssignedHubIds(user);
    const [hubs, vendors] = await Promise.all([
      this.source.query(`SELECT id, code, name FROM hubs WHERE is_active AND deleted_at IS NULL
        AND ($1::bigint[] IS NULL OR id = ANY($1)) ORDER BY code`, [hubIds]),
      this.source.query(`SELECT id, code, name FROM vendors WHERE status = 'ACTIVE' ORDER BY name, code`),
    ]);
    return { hubs, vendors };
  }

  create(dto: CreatePaymentRequestDto, user: UserEntity) {
    this.assertHub(dto.hub_id, user);
    return this.source.transaction((manager) => submitPaymentProposal(manager, {
      amount: dto.amount, beneficiary: dto.beneficiary_name, content: dto.content,
      category: dto.cost_category, note: dto.note, date: dto.request_date, department: dto.department_name,
      hubId: dto.hub_id || getDefaultHubId(user), vendorId: dto.vendor_id,
      attachments: dto.attachment_urls, source: dto.source?.trim() || 'Nội bộ',
    }, user));
  }

  async readSource(id: string, user: UserEntity) {
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
      throw new NotFoundException('Không tìm thấy đề nghị thanh toán');
    }
    const request = await this.source.getRepository(PaymentRequestEntity).findOne({ where: { id } });
    const assignedHubs = getAssignedHubIds(user);
    const canReadAll = isManager(user.role_mask) || hasRole(user.role_mask, Roles.ACCOUNTANT);
    const canReadAtHub = hasRole(user.role_mask, Roles.TREASURER) && assignedHubs.length > 0
      && (request?.hub_id == null || assignedHubs.includes(String(request.hub_id)));
    if (!request || (!canReadAll && !canReadAtHub && request.requester_id !== user.id)) {
      throw new NotFoundException('Không tìm thấy đề nghị thanh toán');
    }
    return readPaymentRequestSource(this.source.manager, request, this.staff);
  }

  approve(id: string, dto: ApprovePaymentRequestDto, user: UserEntity) {
    this.assertTreasurer(user);
    return this.source.transaction(async (manager) => {
      const request = await this.lockRequest(manager, id);
      this.assertHub(request.hub_id, user);
      if (request.status === 'APPROVED') return this.result(request);
      this.assertPending(request);
      const fund = await manager.getRepository(CashFundEntity).findOne({ where: { id: dto.fund_id, is_active: true } });
      if (!fund) throw new NotFoundException('Sổ quỹ không tồn tại hoặc đã ngừng sử dụng');
      this.assertHub(fund.hub_id, user);
      const hubId = request.hub_id || fund.hub_id || getDefaultHubId(user);
      if (!hubId) throw new BadRequestException('Phiếu chi cần bưu cục');
      if (fund.hub_id && fund.hub_id !== hubId) throw new BadRequestException('Chọn quỹ dùng chung hoặc quỹ của bưu cục đề nghị');
      const category = request.cost_category || dto.cost_category?.trim();
      if (!category) throw new BadRequestException('Phiếu chi cần mục hạch toán');
      const amount = Number(request.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Số tiền phiếu không hợp lệ');
      const proof = dto.proof_image_url || request.attachment_urls?.[0];
      request.attachment_urls = [...new Set([...(request.attachment_urls || []), ...(proof ? [proof] : [])])];
      const applied = await this.post(manager, request, fund.id, hubId, category, proof, user);
      Object.assign(request, {
        status: 'APPROVED', fund_id: fund.id, hub_id: hubId, cost_category: category,
        director_approved_by: user.id, director_approved_name: this.displayName(user), director_approved_at: new Date(),
        cash_journal_entry_id: applied.journalId || null, source_result_id: applied.sourceId || null,
      });
      return this.result(await manager.getRepository(PaymentRequestEntity).save(request));
    });
  }

  reject(id: string, reason: string, user: UserEntity) {
    this.assertTreasurer(user);
    if (!reason?.trim()) throw new BadRequestException('Vui lòng ghi lý do từ chối');
    return this.source.transaction(async (manager) => {
      const request = await this.lockRequest(manager, id);
      this.assertHub(request.hub_id, user);
      this.assertPending(request);
      request.status = 'REJECTED';
      request.rejected_by_name = this.displayName(user);
      request.rejected_reason = reason.trim();
      return this.result(await manager.getRepository(PaymentRequestEntity).save(request));
    });
  }

  resubmit(id: string, dto: ResubmitPaymentRequestDto, user: UserEntity) {
    return this.source.transaction(async (manager) => {
      const request = await this.lockRequest(manager, id);
      if (request.requester_id !== user.id && !isDirector(user.role_mask)) throw new ForbiddenException('Chỉ người lập hoặc giám đốc được gửi lại đề nghị');
      this.assertHub(request.hub_id, user);
      if (request.status !== 'REJECTED') throw new ConflictException('Chỉ được gửi lại đề nghị đã bị từ chối');
      if (request.source_type === 'DELIVERY_RUN_EXPENSE') {
        const [expense] = await manager.query(`SELECT e.id FROM delivery_run_expenses e JOIN delivery_runs r ON r.id = e.run_id
          WHERE e.id = $1 AND e.run_id = $2 AND e.payment_request_id = $3 AND r.deleted_at IS NULL`,
        [request.source_data?.expense_id, request.source_ref, request.id]);
        if (!expense) throw new ConflictException('Khoản chi nguồn đã thay đổi hoặc bị xóa. Vui lòng tạo đề nghị mới từ chuyến');
      }
      if (!dto.cost_category?.trim()) throw new BadRequestException('Vui lòng chọn mục hạch toán');
      if (request.source_type === 'TRIP_EXPENSE' && dto.cost_category.trim().length > 100) throw new BadRequestException('Mục hạch toán chi phí chuyến tối đa 100 ký tự');
      if (dto.amount !== undefined && dto.amount !== Number(request.amount)) {
        if (request.source_data?.allocations || request.source_type === 'DELIVERY_RUN_EXPENSE') throw new BadRequestException('Số tiền phải khớp với chứng từ nguồn');
        if (!Number.isFinite(dto.amount) || dto.amount <= 0 || dto.amount >= 1e12) throw new BadRequestException('Số tiền đề nghị không hợp lệ');
        request.amount = String(dto.amount);
      }
      if (request.source_type !== 'SALARY_ADVANCE') request.cost_category = dto.cost_category.trim();
      request.note = dto.note?.trim() || null;
      if (dto.attachment_urls !== undefined) request.attachment_urls = [...new Set(dto.attachment_urls)];
      if (!request.source_type) {
        if (dto.beneficiary_name !== undefined) request.beneficiary_name = dto.beneficiary_name?.trim() || '';
        request.content = dto.content?.trim() || request.content;
      }
      request.status = RESUBMITTED_STATUS;
      return this.result(await manager.getRepository(PaymentRequestEntity).save(request));
    });
  }

  private async post(manager: EntityManager, request: PaymentRequestEntity, fundId: string, hubId: string,
    category: string, proof: string | undefined, user: UserEntity): Promise<{ sourceId?: string; journalId?: string }> {
    const payload = request.source_data || {};
    const amount = Number(request.amount);
    if (request.source_type === 'SALARY_ADVANCE') {
      const advance = await this.staff.createSalaryAdvance({ ...(payload as unknown as CreateSalaryAdvanceDto), amount, fund_id: fundId,
        note: request.note || undefined, attachment_urls: request.attachment_urls }, user, manager);
      return { sourceId: advance.id, journalId: advance.cash_journal_entry_id || undefined };
    }
    if (request.source_type === 'TRIP_EXPENSE') {
      const expense = await this.expenses.create({ ...payload, amount, fund_id: Number(fundId), category,
        description: request.note || undefined, receipt_urls: request.attachment_urls } as CreateExpenseDto, user, manager);
      return { sourceId: expense.id };
    }
    if (request.source_type === 'TRIP_VENDOR_PAYMENT') {
      const paid = await this.vendors.bulkUpdateTripVendorPayment({ ...payload, payment_amount: amount, fund_id: fundId,
        cost_category: category, payment_note: request.note || undefined, proof_image_url: proof } as BulkUpdateTripVendorPaymentDto, user, manager, request.vendor_id ?? undefined);
      if (!paid.payment_id) throw new ConflictException('Không ghi nhận được khoản chi cho chuyến đã chọn');
      return { sourceId: paid.payment_id };
    }
    if (request.source_type === 'VENDOR_PAYMENT' || request.source_type === 'VENDOR_SETTLEMENT') {
      const dto = { ...payload, amount, payment_date: new Date(), fund_id: fundId, cost_category: category,
        description: request.note || undefined, proof_image_url: proof } as CreateVendorPaymentDto;
      const vendorId = String(payload.vendor_id);
      const payment = request.source_type === 'VENDOR_SETTLEMENT'
        ? await this.settlements.pay(vendorId, String(payload.period_id), dto, user, manager)
        : await this.vendors.recordPayment(vendorId, dto, user, manager);
      if (!payment) throw new ConflictException('Không ghi nhận được khoản chi cho nhà cung cấp');
      return { sourceId: payment.id };
    }
    if (request.source_type && request.source_type !== 'DELIVERY_RUN_EXPENSE') throw new BadRequestException('Nguồn đề nghị không hợp lệ');
    const journalRepo = manager.getRepository(CashJournalEntryEntity);
    const journal = await journalRepo.save(journalRepo.create({
      entry_date: new Date().toISOString().slice(0, 10), voucher_type: 'Chi', source: request.source,
      fund_id: fundId, vendor_id: request.vendor_id, hub_id: hubId, cost_category: category,
      detail: request.beneficiary_name || request.content, note: request.note, content: `[${request.request_code}] ${request.content}`,
      income_amount: '0', expense_amount: request.amount, attachment_urls: request.attachment_urls,
      created_by_id: user.id, created_by_name: this.displayName(user),
    }));
    if (request.source_type === 'DELIVERY_RUN_EXPENSE') {
      const [expense] = await manager.query(`SELECT id FROM delivery_run_expenses WHERE id = $1 AND run_id = $2 AND payment_request_id = $3
        AND amount = $4 AND journal_entry_id IS NULL FOR UPDATE`, [payload.expense_id, request.source_ref, request.id, request.amount]);
      if (!expense) throw new ConflictException('Khoản chi của chuyến giao đã thay đổi hoặc đã chi');
      await manager.query('UPDATE delivery_run_expenses SET journal_entry_id = $1 WHERE id = $2', [journal.id, expense.id]);
      return { journalId: journal.id, sourceId: expense.id };
    }
    return { journalId: journal.id };
  }

  private async lockRequest(manager: EntityManager, id: string) {
    const request = await manager.getRepository(PaymentRequestEntity).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!request) throw new NotFoundException('Không tìm thấy đề nghị thanh toán');
    return request;
  }

  private assertPending(request: PaymentRequestEntity) {
    if (!TREASURY_PENDING.includes(request.status)) throw new ConflictException('Phiếu hiện tại không ở trạng thái chờ duyệt chi');
  }

  private assertTreasurer(user: UserEntity) {
    if (!hasRole(user.role_mask, Roles.TREASURER)) throw new ForbiddenException('Cần quyền Thủ quỹ để duyệt chi');
  }

  private assertHub(hubId: string | null | undefined, user: UserEntity) {
    if (!hubId || isManager(user.role_mask)) return;
    if (!getAssignedHubIds(user).includes(String(hubId))) throw new ForbiddenException('Bưu cục nằm ngoài phạm vi được phân quyền');
  }

  private displayName(user: UserEntity) {
    return user.full_name?.trim() || user.username;
  }

  private result(request: PaymentRequestEntity) {
    const { id, request_code, status, fund_id, source_result_id, cash_journal_entry_id } = request;
    return { id, request_code, status, fund_id, source_result_id, cash_journal_entry_id };
  }
}
