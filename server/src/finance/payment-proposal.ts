import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { In, type EntityManager } from 'typeorm';
import type { UserEntity } from '../users/user.entity';
import { PaymentRequestEntity } from './payment-request.entity';

export const TREASURY_PENDING = ['PENDING_TREASURY', 'PENDING_TREASURY_REVIEW', 'PENDING_ACCOUNTANT', 'PENDING_DIRECTOR'];
export const PROPOSAL_STATUS = 'PENDING_TREASURY';
export const RESUBMITTED_STATUS = 'PENDING_TREASURY_REVIEW';

export interface PaymentProposalInput {
  amount: number;
  beneficiary?: string;
  content: string;
  category?: string;
  note?: string;
  date?: string;
  hubId?: string | null;
  vendorId?: string | null;
  department?: string;
  attachments?: string[];
  source: string;
  sourceType?: 'SALARY_ADVANCE' | 'TRIP_EXPENSE' | 'TRIP_VENDOR_PAYMENT' | 'VENDOR_PAYMENT' | 'VENDOR_SETTLEMENT' | 'DELIVERY_RUN_EXPENSE';
  sourceRef?: string;
  data?: Record<string, unknown>;
}

export async function submitPaymentProposal(manager: EntityManager, input: PaymentProposalInput, user: UserEntity) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount >= 1e12) throw new BadRequestException('Số tiền đề nghị không hợp lệ');
  if (!input.content.trim()) throw new BadRequestException('Vui lòng nhập nội dung đề nghị');
  const beneficiary = input.beneficiary?.trim() || '';
  if (input.sourceType && !beneficiary) throw new BadRequestException('Vui lòng nhập người nhận');
  const repo = manager.getRepository(PaymentRequestEntity);
  if (input.sourceType && input.sourceRef) {
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`payment:${input.sourceType}:${input.sourceRef}`]);
    const pending = await repo.find({ where: { source_type: input.sourceType, source_ref: input.sourceRef, requester_id: user.id, status: In(TREASURY_PENDING) } });
    const duplicate = pending.find((request) => request.source_data?.fingerprint === fingerprint);
    if (duplicate) return duplicate;
    input = { ...input, data: { ...input.data, fingerprint } };
  }
  const date = input.date?.slice(0, 10) || new Date().toISOString().slice(0, 10);
  const [{ id }] = await manager.query(`SELECT nextval(pg_get_serial_sequence('payment_requests', 'id'))::text AS id`);
  return repo.save(repo.create({
    id,
    request_code: `DNTT-${date.slice(0, 7).replace('-', '')}-${String(id).padStart(4, '0')}`,
    request_date: date,
    hub_id: input.hubId || null,
    department_name: input.department?.trim() || null,
    requester_id: user.id,
    requester_name: user.full_name?.trim() || user.username,
    beneficiary_name: beneficiary,
    vendor_id: input.vendorId || null,
    amount: String(amount),
    content: input.content.trim(),
    note: input.note?.trim() || null,
    attachment_urls: input.attachments || [],
    status: PROPOSAL_STATUS,
    fund_id: null,
    cost_category: input.category?.trim() || null,
    source: input.source,
    source_type: input.sourceType || null,
    source_ref: input.sourceRef || null,
    source_data: input.data || null,
  }));
}
