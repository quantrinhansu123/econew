import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, IsNull, Raw, Repository } from 'typeorm';
import { clampPaginationLimit } from '../common/pagination';
import { TripStatus, VendorTripPaymentStatus } from '../common/enums';
import { Roles, isManager } from '../common/roles';
import { getAssignedHubIds, getDefaultHubId } from '../common/user-hub-scope';
import { CashFundEntity } from '../finance/cash-fund.entity';
import { submitPaymentProposal } from '../finance/payment-proposal';
import { ManifestWaybillEntity } from '../manifests/manifest-waybill.entity';
import { ExpenseEntity } from '../expenses/expense.entity';
import { TripEntity } from '../trips/trip.entity';
import { UserEntity } from '../users/user.entity';
import { WaybillEntity } from '../waybills/waybill.entity';
import { WaybillSplitEntity } from '../waybills/waybill-split.entity';
import { BulkUpdateTripVendorPaymentDto } from './dto/bulk-update-trip-vendor-payment.dto';
import { CreateVendorPaymentDto } from './dto/create-vendor-payment.dto';
import { VendorPaymentAllocationDto } from './dto/create-vendor-payment.dto';
import { QueryVendorDebtDto } from './dto/query-vendor-debt.dto';
import { QueryVendorTripPayablesDto } from './dto/query-vendor-trip-payables.dto';
import { QueryVendorPaymentsDto } from './dto/query-vendor-payments.dto';
import { QueryVendorsDto } from './dto/query-vendors.dto';
import { UpdateVendorStatusDto } from './dto/update-vendor-status.dto';
import { UpsertVendorDto } from './dto/upsert-vendor.dto';
import { VendorDebtEntryEntity } from './vendor-debt-entry.entity';
import { VendorPaymentAllocationEntity } from './vendor-payment-allocation.entity';
import { VendorPaymentEntity } from './vendor-payment.entity';
import { VendorEntity } from './vendor.entity';

export const DEFAULT_VENDOR_CODE = 'CONG_LE';
export const DEFAULT_VENDOR_NAME = 'Công lẻ';
const DEPARTED_TRIP_STATUSES = [TripStatus.IN_TRANSIT, TripStatus.ARRIVED, TripStatus.COMPLETED];

const mutableFields: Array<keyof UpsertVendorDto> = ['code', 'name', 'service_type', 'contact_name', 'phone', 'email', 'opening_debt', 'bank_name', 'bank_account', 'bank_account_holder', 'qr_image_url', 'province', 'contract_type', 'status', 'routes', 'pricing', 'metadata'];

type LedgerRow = {
  id: string;
  type: 'OPENING' | 'TRIP' | 'COST' | 'PAYMENT' | 'DEBT';
  date: Date;
  amount: number;
  signed_amount: number;
  running_balance: number;
  description: string | null;
  trip_id?: string | null;
  license_plate?: string | null;
  manifest_code?: string | null;
  payment_id?: string | null;
  linked_trip_ids?: string[];
  delivery_run_id?: string;
};

type HcmRunFreight = {
  expense_id: string;
  run_id: string;
  vendor_id: string;
  license_plate: string;
  planned_departure_at: Date;
  incurred_at: Date;
  amount: string;
  paid_at: Date | null;
};

@Injectable()
export class VendorsService {
  constructor(
    @InjectRepository(VendorEntity) private readonly vendorsRepository: Repository<VendorEntity>,
    @InjectRepository(VendorDebtEntryEntity) private readonly debtEntriesRepository: Repository<VendorDebtEntryEntity>,
    @InjectRepository(VendorPaymentEntity) private readonly paymentsRepository: Repository<VendorPaymentEntity>,
    @InjectRepository(TripEntity) private readonly tripsRepository: Repository<TripEntity>,
    @InjectRepository(ManifestWaybillEntity) private readonly manifestWaybillsRepository: Repository<ManifestWaybillEntity>,
    @InjectRepository(ExpenseEntity) private readonly expensesRepository: Repository<ExpenseEntity>,
    @InjectRepository(WaybillEntity) private readonly waybillsRepository: Repository<WaybillEntity>,
    @InjectRepository(VendorPaymentAllocationEntity) private readonly paymentAllocationsRepository?: Repository<VendorPaymentAllocationEntity>,
  ) {}

  async create(dto: UpsertVendorDto, currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.MANAGER, Roles.DIRECTOR]);
    if (dto.code) await this.assertUniqueCode(dto.code);
    const vendor = this.vendorsRepository.create(this.pickMutable(dto));
    vendor.status = vendor.status || 'ACTIVE';
    const saved = await this.vendorsRepository.save(vendor);
    await this.refreshPayableBalance(saved.id);
    return this.findOne(saved.id);
  }

  async findAll(query: QueryVendorsDto) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 500);
    const qb = this.vendorsRepository.createQueryBuilder('vendor');
    this.applyFilters(qb, query);
    const [items, total] = await qb.orderBy('vendor.id', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    return { items, meta: { total, page, limit, total_pages: Math.ceil(total / limit) } };
  }

  async findActive(query: QueryVendorsDto) {
    return this.findAll({ ...query, status: 'ACTIVE' });
  }

  async findOne(id: string, manager?: EntityManager) {
    const vendor = await (manager?.getRepository(VendorEntity) ?? this.vendorsRepository).findOne({ where: { id } });
    if (!vendor) throw new NotFoundException('Vendor not found');
    return vendor;
  }

  async update(id: string, dto: UpsertVendorDto, currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.MANAGER, Roles.DIRECTOR]);
    const vendor = await this.findOne(id);
    if (dto.code && dto.code !== vendor.code) await this.assertUniqueCode(dto.code, id);
    Object.assign(vendor, this.pickMutable(dto));
    const saved = await this.vendorsRepository.save(vendor);
    await this.refreshPayableBalance(saved.id);
    return this.findOne(saved.id);
  }

  async updateStatus(id: string, dto: UpdateVendorStatusDto, currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.MANAGER, Roles.DIRECTOR]);
    const vendor = await this.findOne(id);
    vendor.status = dto.status;
    return this.vendorsRepository.save(vendor);
  }

  async updateRoutes(id: string, routes: Record<string, unknown> | unknown[], currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.MANAGER, Roles.DIRECTOR]);
    const vendor = await this.findOne(id);
    vendor.routes = routes;
    return this.vendorsRepository.save(vendor);
  }

  async updatePricing(id: string, pricing: Record<string, unknown> | unknown[], currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.MANAGER, Roles.DIRECTOR]);
    const vendor = await this.findOne(id);
    vendor.pricing = pricing;
    return this.vendorsRepository.save(vendor);
  }

  async delete(id: string, currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.DIRECTOR]);
    await this.findOne(id);
    await this.vendorsRepository.delete(id);
  }

  async getDebtReport(query: QueryVendorDebtDto = {}) {
    const qb = this.vendorsRepository.createQueryBuilder('vendor')
      .leftJoinAndSelect('vendor.trucks', 'trucks')
      .orderBy('vendor.payable_balance', 'DESC');

    if (query.vendor_id) qb.andWhere('vendor.id = :vendorId', { vendorId: String(query.vendor_id) });
    if (query.keyword?.trim()) {
      const keyword = `%${query.keyword.trim()}%`;
      qb.andWhere(new Brackets((inner) => {
        inner.where('vendor.name ILIKE :keyword', { keyword })
          .orWhere('vendor.code ILIKE :keyword', { keyword });
      }));
    }

    const vendors = await qb.getMany();
    const balanceMap = await this.computeBalancesForVendors(vendors.map((v) => v.id));

    return {
      items: vendors.map((vendor) => {
        const bal = balanceMap.get(vendor.id) ?? { total_incurred: 0, total_paid: 0, remaining: 0 };
        return {
          id: vendor.id,
          code: vendor.code,
          name: vendor.name,
          payable_balance: bal.remaining,
          total_incurred: bal.total_incurred,
          total_paid: bal.total_paid,
          truck_count: vendor.trucks?.length ?? 0,
          license_plates: (vendor.trucks ?? []).map((t) => t.bks || t.license_plate).filter(Boolean),
        };
      }).sort((left, right) => right.payable_balance - left.payable_balance),
      grand_total: vendors.reduce((sum, v) => sum + (balanceMap.get(v.id)?.remaining ?? 0), 0),
    };
  }

  async getDebtDashboard(vendorId: string, query: QueryVendorDebtDto) {
    const vendor = await this.findOne(vendorId);
    const [trips, paymentsInPeriod, hcmFreights] = await Promise.all([
      this.queryVendorTrips(vendorId, query.from, query.to),
      this.queryVendorPayments(vendorId, query.from, query.to),
      this.queryHcmRunFreights([vendorId]),
    ]);
    const inPeriod = (date: Date) => (!query.from || date >= query.from) && (!query.to || date <= query.to);
    const runsInPeriod = hcmFreights.filter((row) => inPeriod(row.incurred_at));
    const periodTotal = trips.reduce((sum, t) => sum + this.tripCost(t), 0)
      + runsInPeriod.reduce((sum, row) => sum + Number(row.amount), 0);
    const periodPaid = paymentsInPeriod.reduce((sum, p) => sum + Number(p.amount), 0)
      + hcmFreights.reduce((sum, row) => sum + (row.paid_at && inPeriod(row.paid_at) ? Number(row.amount) : 0), 0);
    const licensePlates = [...new Set([...trips.map((t) => t.truck?.bks || t.truck?.license_plate), ...runsInPeriod.map((row) => row.license_plate)].filter(Boolean))] as string[];
    const balance = (await this.computeBalancesForVendors([vendorId], undefined, hcmFreights)).get(vendorId)!;

    return {
      vendor: {
        id: vendor.id,
        code: vendor.code,
        name: vendor.name,
        opening_debt: Number(vendor.opening_debt ?? 0),
        bank_name: vendor.bank_name,
        bank_account: vendor.bank_account,
        bank_account_holder: vendor.bank_account_holder,
        qr_image_url: vendor.qr_image_url,
      },
      period: { from: query.from ?? null, to: query.to ?? null },
      summary: {
        trip_count: trips.length + runsInPeriod.length,
        license_plates: licensePlates,
        total_incurred: periodTotal,
        total_paid: periodPaid,
      },
      balance: {
        total_incurred: balance.total_incurred,
        total_paid: balance.total_paid,
        remaining_debt: balance.remaining,
      },
      trips: trips.map((trip) => ({
        id: trip.id,
        departure_time: trip.departure_time,
        status: trip.status,
        trip_cost: this.tripCost(trip),
        paid_amount: this.toNumber(trip.vendor_paid_amount),
        remaining_amount: Math.max(0, this.tripCost(trip) - this.toNumber(trip.vendor_paid_amount)),
        payment_status: this.resolveVendorPaymentStatus(this.toNumber(trip.vendor_paid_amount), this.tripCost(trip)),
        license_plate: trip.truck?.bks || trip.truck?.license_plate || null,
        manifest_id: trip.manifest_id,
        manifest_code: trip.manifest?.manifest_code ?? null,
      })),
      delivery_runs: runsInPeriod.map((row) => ({
        id: row.run_id, departure_time: row.planned_departure_at, license_plate: row.license_plate,
        trip_cost: Number(row.amount), paid_amount: row.paid_at ? Number(row.amount) : 0,
        remaining_amount: row.paid_at ? 0 : Number(row.amount),
      })),
    };
  }

  async getLedger(vendorId: string, query: QueryVendorDebtDto) {
    await this.findOne(vendorId);
    const hcmFreights = await this.queryHcmRunFreights([vendorId]);
    const rows = await this.buildLedger(vendorId, hcmFreights, query.from, query.to);
    const balance = (await this.computeBalancesForVendors([vendorId], undefined, hcmFreights)).get(vendorId)!;
    return {
      vendor_id: vendorId,
      balance,
      entries: rows,
    };
  }

  async getTripPayablesLedger(query: QueryVendorTripPayablesDto, _currentUser: UserEntity) {
    const page = query.page ?? 1;
    const limit = clampPaginationLimit(query.limit, 50);
    const qb = this.tripsRepository.createQueryBuilder('trip')
      .leftJoinAndSelect('trip.truck', 'truck')
      .leftJoinAndSelect('trip.vendor', 'trip_vendor')
      .leftJoinAndSelect('truck.vendor', 'truck_vendor')
      .leftJoinAndSelect('trip.manifest', 'manifest')
      .leftJoinAndSelect('trip.start_hub', 'start_hub')
      .leftJoinAndSelect('trip.end_hub', 'end_hub')
      .where('trip.status IN (:...statuses)', { statuses: DEPARTED_TRIP_STATUSES })
      .andWhere('COALESCE(trip.vendor_id, truck.vendor_id) IS NOT NULL')
      .andWhere('(COALESCE(trip.trip_cost, 0) > 0 OR COALESCE(trip.other_costs, 0) > 0)');

    if (query.vendor_id) qb.andWhere('COALESCE(trip.vendor_id, truck.vendor_id) = :vendorId', { vendorId: String(query.vendor_id) });
    if (query.from) qb.andWhere('trip.departure_time >= :from', { from: query.from });
    if (query.to) qb.andWhere('trip.departure_time <= :to', { to: query.to });
    if (query.payment_status) {
      const paymentStatusSql = `CASE
        WHEN COALESCE(trip.trip_cost, trip.other_costs, 0) <= 0 AND COALESCE(trip.vendor_paid_amount, 0) > 0 THEN 'PAID'
        WHEN COALESCE(trip.trip_cost, trip.other_costs, 0) <= 0 THEN 'UNPAID'
        WHEN COALESCE(trip.vendor_paid_amount, 0) >= COALESCE(trip.trip_cost, trip.other_costs, 0) THEN 'PAID'
        WHEN COALESCE(trip.vendor_paid_amount, 0) > 0 THEN 'PARTIAL'
        ELSE 'UNPAID'
      END`;
      qb.andWhere(`${paymentStatusSql} = :paymentStatus`, { paymentStatus: query.payment_status });
    }
    if (query.keyword?.trim()) {
      const keyword = `%${query.keyword.trim()}%`;
      qb.andWhere(new Brackets((inner) => inner
        .where('trip_vendor.name ILIKE :keyword', { keyword })
        .orWhere('trip_vendor.code ILIKE :keyword', { keyword })
        .orWhere('truck_vendor.name ILIKE :keyword', { keyword })
        .orWhere('truck_vendor.code ILIKE :keyword', { keyword })
        .orWhere('trip.driver_name ILIKE :keyword', { keyword })
        .orWhere('trip.driver_phone ILIKE :keyword', { keyword })
        .orWhere('truck.bks ILIKE :keyword', { keyword })
        .orWhere('truck.license_plate ILIKE :keyword', { keyword })
        .orWhere('manifest.manifest_code ILIKE :keyword', { keyword })));
    }

    const [trips, total] = await qb
      .orderBy('trip.departure_time', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const revenueMap = await this.computeManifestRevenueMap(trips.map((trip) => trip.manifest_id).filter(Boolean) as string[]);
    const items = trips.map((trip) => this.mapTripPayableRow(trip, revenueMap));
    const summary = items.reduce(
      (acc, row) => ({
        trip_count: acc.trip_count + 1,
        total_payable: acc.total_payable + row.total_payable,
        total_paid: acc.total_paid + row.total_paid,
        total_receivable: acc.total_receivable + row.total_receivable,
        estimated_profit: acc.estimated_profit + row.estimated_profit,
      }),
      { trip_count: 0, total_payable: 0, total_paid: 0, total_receivable: 0, estimated_profit: 0 },
    );

    return { items, summary, meta: { total, page, limit, total_pages: Math.ceil(total / limit) } };
  }

  async proposeTripVendorPayment(dto: BulkUpdateTripVendorPaymentDto, currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR]);
    const ids = [...new Set(dto.trip_ids.map(String))];
    const trips = await this.tripsRepository.find({ where: { id: In(ids) }, relations: ['truck', 'vendor'] });
    if (trips.length !== ids.length) throw new NotFoundException('Không tìm thấy tất cả chuyến xe');
    const vendorIds = [...new Set(trips.map((trip) => this.resolveTripVendorId(trip)))];
    const vendorId = vendorIds[0];
    if (vendorIds.length !== 1 || !vendorId) throw new BadRequestException('Chọn các chuyến của cùng một nhà cung cấp');
    const vendor = await this.findOne(vendorId);
    const ordered = ids.map((id) => trips.find((trip) => String(trip.id) === id)!);
    const remaining = ordered.reduce((sum, trip) => sum + Math.max(0, this.tripCost(trip) - this.toNumber(trip.vendor_paid_amount)), 0);
    const amount = dto.payment_amount ?? (dto.payment_status === VendorTripPaymentStatus.PAID ? remaining : dto.paid_amount ?? 0);
    if (dto.payment_status === VendorTripPaymentStatus.UNPAID || amount <= 0) throw new BadRequestException('Nhập số tiền muốn đề nghị chi');
    this.buildPaymentAllocations(amount, ordered, dto.allocations);
    const hubId = getDefaultHubId(currentUser) || ordered[0].start_hub_id;
    return this.paymentsRepository.manager.transaction((manager) => submitPaymentProposal(manager, {
      amount, beneficiary: vendor.name || vendor.code || `NCC #${vendorId}`, content: `Cước chuyến ${ids.map(id => `#${id}`).join(', ')}`.slice(0, 1000),
      category: dto.cost_category || 'Thanh toán cước chuyến', note: dto.payment_note, hubId, vendorId,
      attachments: dto.proof_image_url ? [dto.proof_image_url] : [], source: 'Chi trả xe',
      sourceType: 'TRIP_VENDOR_PAYMENT', sourceRef: ids.length === 1 ? ids[0] : `NCC-${vendorId}`,
      data: { trip_ids: dto.trip_ids, payment_status: dto.payment_status, allocations: dto.allocations },
    }, currentUser));
  }

  async bulkUpdateTripVendorPayment(dto: BulkUpdateTripVendorPaymentDto, currentUser: UserEntity, transaction?: EntityManager, expectedVendorId?: string) {
    this.assertRole(currentUser, [Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR, ...(transaction ? [Roles.TREASURER] : [])]);
    const tripIds = [...new Set(dto.trip_ids.map((id) => String(id)))];
    const trips = await (transaction?.getRepository(TripEntity) ?? this.tripsRepository).find({ where: { id: In(tripIds) }, relations: ['truck', 'vendor'] });
    if (trips.length !== tripIds.length) throw new NotFoundException('One or more trips not found');
    const fund = dto.fund_id ? await this.findActiveCashFund(dto.fund_id, currentUser, transaction) : null;
    const paymentId = await this.runInTransaction(async (manager) => {
      const paymentsRepository = manager?.getRepository(VendorPaymentEntity) ?? this.paymentsRepository;
      const allocationsRepository = manager?.getRepository(VendorPaymentAllocationEntity) ?? this.paymentAllocationsRepository;
      const tripsRepository = manager?.getRepository(TripEntity) ?? this.tripsRepository;
      const transactionTrips = await this.lockTripsForPaymentUpdate(trips, manager);
      const tripById = new Map(transactionTrips.map((trip) => [String(trip.id), trip]));
      const orderedTrips = tripIds.map((id) => tripById.get(id)).filter((trip): trip is TripEntity => Boolean(trip));
      const vendorIds = [...new Set(orderedTrips.map((trip) => this.resolveTripVendorId(trip)).filter(Boolean))] as string[];
      if (vendorIds.length > 1) throw new BadRequestException('Một phiếu chi chỉ được gắn các chuyến của cùng một NCC');
      const vendorId = vendorIds[0] ?? null;
      if (expectedVendorId && vendorId !== expectedVendorId) throw new ConflictException('Nhà cung cấp của chuyến đã thay đổi sau khi lập đề nghị');

      // payment_amount is the amount of this payment. paid_amount remains
      // accepted as the old "target total paid" contract for integrations.
      const isIncrement = dto.payment_amount != null || dto.allocations != null;
      const requestedAmount = dto.payment_amount ?? dto.paid_amount ?? 0;
      const incrementByTrip = new Map<string, number>();

      if (dto.allocations) {
        const seen = new Set<string>();
        let allocatedTotal = 0;
        for (const allocation of dto.allocations) {
          const tripId = String(allocation.trip_id);
          if (seen.has(tripId) || !tripById.has(tripId)) throw new BadRequestException(`Phân bổ chuyến #${tripId} không hợp lệ`);
          seen.add(tripId);
          const amount = Number(allocation.amount);
          if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Số tiền phân bổ phải lớn hơn 0');
          incrementByTrip.set(tripId, amount);
          allocatedTotal += amount;
        }
        if (Math.abs(allocatedTotal - requestedAmount) > 0.01) {
          throw new BadRequestException('Tổng phân bổ phải bằng số tiền phiếu chi');
        }
      } else if (isIncrement) {
        let remainingToAllocate = requestedAmount;
        if (!Number.isFinite(remainingToAllocate) || remainingToAllocate <= 0) {
          throw new BadRequestException('Số tiền lần chi phải lớn hơn 0');
        }
        for (const trip of orderedTrips) {
          const outstanding = Math.max(0, this.tripCost(trip) - this.toNumber(trip.vendor_paid_amount));
          const amount = Math.min(outstanding, remainingToAllocate);
          if (amount > 0) incrementByTrip.set(String(trip.id), amount);
          remainingToAllocate -= amount;
          if (remainingToAllocate <= 0.009) break;
        }
        if (remainingToAllocate > 0.01) throw new BadRequestException('Số tiền chi vượt quá tổng dư nợ các chuyến đã chọn');
      } else if (dto.paid_amount != null) {
        // Backwards compatible target-total mode.
        for (const trip of orderedTrips) {
          const target = Math.max(0, Number(dto.paid_amount));
          const current = this.toNumber(trip.vendor_paid_amount);
          const payable = this.tripCost(trip);
          if (target < current) throw new BadRequestException(`Không thể giảm số tiền đã chi của chuyến #${trip.id}`);
          const amount = Math.min(payable, target) - current;
          if (amount > 0) incrementByTrip.set(String(trip.id), amount);
        }
      }

      const totalIncrease = [...incrementByTrip.values()].reduce((sum, amount) => sum + amount, 0);
      let savedPaymentId: string | undefined;
      if (totalIncrease > 0) {
        if (!fund) throw new BadRequestException('Vui lòng chọn sổ quỹ chi tiền');
        if (!vendorId) throw new BadRequestException('Các chuyến đã chọn chưa gán nhà cung cấp');
        const payment = await paymentsRepository.save(paymentsRepository.create({
          vendor_id: vendorId,
          amount: String(totalIncrease),
          payment_date: new Date(),
          fund_id: String(fund.id),
          cost_category: dto.cost_category?.trim() || 'Thanh toán cước chuyến',
          description: dto.payment_note?.trim() || `Thanh toán cước ${orderedTrips.map((trip) => `chuyến #${trip.id}`).join(', ')}`,
          proof_image_url: dto.proof_image_url?.trim() || null,
          created_by: currentUser.id,
          trips: orderedTrips.filter((trip) => incrementByTrip.has(String(trip.id))),
        }));
        savedPaymentId = payment.id;
        if (allocationsRepository) {
          await allocationsRepository.save([...incrementByTrip.entries()].map(([tripId, amount]) => allocationsRepository.create({
            payment_id: String(payment.id),
            trip_id: tripId,
            amount: String(amount),
          })));
        }
      }

      const changedVendorIds = new Set<string>();
      for (const trip of orderedTrips) {
        const currentPaid = this.toNumber(trip.vendor_paid_amount);
        const increment = incrementByTrip.get(String(trip.id)) ?? 0;
        const nextPaid = currentPaid + increment;
        const payable = this.tripCost(trip);
        if (nextPaid > payable + 0.01) throw new BadRequestException(`Số tiền chi vượt quá dư nợ chuyến #${trip.id}`);
        trip.vendor_paid_amount = String(Math.min(payable, nextPaid));
        trip.vendor_payment_status = this.resolveVendorPaymentStatus(nextPaid, payable);
        if (dto.proof_image_url?.trim()) trip.vendor_payment_proof_url = dto.proof_image_url.trim();
        if (dto.payment_note !== undefined) trip.vendor_payment_note = dto.payment_note.trim() || null;
        if (increment > 0) {
          const resolvedVendor = this.resolveTripVendorId(trip);
          if (resolvedVendor) changedVendorIds.add(resolvedVendor);
        }
        if (trip.vendor_payment_status === VendorTripPaymentStatus.PAID && !trip.vendor_payment_proof_url?.trim()) {
          throw new BadRequestException(`Chuyến #${trip.id} đã đủ cước nhưng chưa có ảnh chứng từ`);
        }
        await tripsRepository.save(trip);
      }

      for (const changedVendorId of changedVendorIds) await this.refreshPayableBalance(changedVendorId, manager);
      return savedPaymentId;
    }, transaction);

    return { updated_count: trips.length, trip_ids: tripIds, ...(paymentId ? { payment_id: paymentId } : {}) };
  }

  async listPayments(vendorId: string) {
    await this.findOne(vendorId);
    return this.paymentsRepository.find({
      where: { vendor_id: vendorId },
      relations: ['trips', 'allocations', 'creator', 'fund'],
      order: { payment_date: 'DESC' },
    });
  }

  async listAllPayments(query: QueryVendorPaymentsDto = {}) {
    const page = query.page ?? 1;
    const limit = clampPaginationLimit(query.limit, 50);

    const qb = this.paymentsRepository.createQueryBuilder('payment')
      .leftJoinAndSelect('payment.vendor', 'vendor')
      .leftJoinAndSelect('payment.creator', 'creator')
      .leftJoinAndSelect('payment.fund', 'fund')
      .leftJoinAndSelect('payment.trips', 'trips')
      .leftJoinAndSelect('payment.allocations', 'allocations');

    if (query.vendor_id?.trim()) {
      qb.andWhere('payment.vendor_id = :vendorId', { vendorId: query.vendor_id.trim() });
    }
    if (query.keyword?.trim()) {
      const keyword = `%${query.keyword.trim()}%`;
      qb.andWhere(new Brackets((inner) => inner
        .where('vendor.code ILIKE :keyword', { keyword })
        .orWhere('vendor.name ILIKE :keyword', { keyword })
        .orWhere('payment.description ILIKE :keyword', { keyword })));
    }
    if (query.from_date) {
      qb.andWhere('payment.payment_date >= :fromDate', { fromDate: query.from_date });
    }
    if (query.to_date) {
      qb.andWhere(`payment.payment_date < (:toDate::date + interval '1 day')`, { toDate: query.to_date });
    }
    if (query.trip_id?.trim()) {
      qb.andWhere('trips.id = :tripId', { tripId: query.trip_id.trim() });
    }

    const totalsQb = qb.clone();
    const totalAmountRaw = await totalsQb
      .select('COALESCE(SUM(payment.amount), 0)', 'sum_amount')
      .getRawOne<{ sum_amount: string }>();

    const [items, total] = await qb
      .orderBy('payment.payment_date', 'DESC')
      .addOrderBy('payment.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      items,
      meta: {
        total,
        page,
        limit,
        total_amount: Number(totalAmountRaw?.sum_amount ?? 0),
      },
    };
  }

  async proposeVendorPayment(vendorId: string, dto: Omit<CreateVendorPaymentDto, 'fund_id'>, currentUser: UserEntity, periodId?: string) {
    this.assertRole(currentUser, [Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR]);
    const vendor = await this.findOne(vendorId);
    if (dto.trip_ids?.length && !periodId) this.buildPaymentAllocations(dto.amount, await this.validateTripsForVendor(vendorId, dto.trip_ids.map(String)), dto.allocations);
    return this.paymentsRepository.manager.transaction((manager) => submitPaymentProposal(manager, {
      amount: dto.amount, beneficiary: vendor.name || vendor.code || `NCC #${vendorId}`, content: periodId ? `Thanh toán kỳ công nợ NCC #${periodId}` : `Thanh toán NCC ${vendor.name || vendor.code || vendorId}`,
      category: dto.cost_category, note: dto.description, date: dto.payment_date?.toISOString().slice(0, 10), hubId: getDefaultHubId(currentUser), vendorId,
      attachments: dto.proof_image_url ? [dto.proof_image_url] : [], source: 'Trả NCC',
      sourceType: periodId ? 'VENDOR_SETTLEMENT' : 'VENDOR_PAYMENT', sourceRef: periodId || vendorId,
      data: { vendor_id: vendorId, period_id: periodId, trip_ids: dto.trip_ids, allocations: dto.allocations },
    }, currentUser));
  }

  async recordPayment(vendorId: string, dto: CreateVendorPaymentDto, currentUser: UserEntity, transaction?: EntityManager) {
    this.assertRole(currentUser, [Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR, ...(transaction ? [Roles.TREASURER] : [])]);
    await this.findOne(vendorId, transaction);
    if (dto.amount <= 0) throw new BadRequestException('Payment amount must be positive');
    const fund = await this.findActiveCashFund(dto.fund_id, currentUser, transaction);

    let linkedTrips: TripEntity[] = [];
    if (dto.trip_ids?.length) {
      linkedTrips = await this.validateTripsForVendor(vendorId, dto.trip_ids.map(String), transaction);
    }

    const payment = await this.runInTransaction(async (manager) => {
      const paymentsRepository = manager?.getRepository(VendorPaymentEntity) ?? this.paymentsRepository;
      const allocationsRepository = manager?.getRepository(VendorPaymentAllocationEntity) ?? this.paymentAllocationsRepository;
      const tripsRepository = manager?.getRepository(TripEntity) ?? this.tripsRepository;
      const transactionTrips = await this.lockTripsForPaymentUpdate(linkedTrips, manager);
      const incrementByTrip = this.buildPaymentAllocations(dto.amount, transactionTrips, dto.allocations);
      const savedPayment = await paymentsRepository.save(
        paymentsRepository.create({
          vendor_id: vendorId,
          amount: String(dto.amount),
          payment_date: dto.payment_date,
          fund_id: String(fund.id),
          cost_category: dto.cost_category.trim(),
          description: dto.description?.trim() || null,
          proof_image_url: dto.proof_image_url?.trim() || null,
          created_by: currentUser.id,
          trips: transactionTrips.filter((trip) => incrementByTrip.has(String(trip.id))),
        }),
      );

      if (allocationsRepository && incrementByTrip.size) {
        await allocationsRepository.save([...incrementByTrip.entries()].map(([tripId, amount]) => allocationsRepository.create({
          payment_id: String(savedPayment.id),
          trip_id: tripId,
          amount: String(amount),
        })));
      }
      for (const trip of transactionTrips) {
        const increment = incrementByTrip.get(String(trip.id)) ?? 0;
        if (increment <= 0) continue;
        const payable = this.tripCost(trip);
        const currentPaid = this.toNumber(trip.vendor_paid_amount);
        const nextPaid = currentPaid + increment;
        trip.vendor_paid_amount = String(nextPaid);
        trip.vendor_payment_status = this.resolveVendorPaymentStatus(nextPaid, payable);
        if (dto.proof_image_url?.trim()) trip.vendor_payment_proof_url = dto.proof_image_url.trim();
        await tripsRepository.save(trip);
      }

      await this.refreshPayableBalance(vendorId, manager);
      return savedPayment;
    }, transaction);

    if (transaction) return payment;
    return this.paymentsRepository.findOne({
      where: { id: payment.id },
      relations: ['trips', 'allocations', 'creator', 'fund'],
    });
  }

  async deletePayments(paymentIds: string[], currentUser: UserEntity) {
    this.assertRole(currentUser, [Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR]);
    const ids = [...new Set(paymentIds.map((id) => String(id).trim()).filter(Boolean))];
    if (!ids.length) throw new BadRequestException('Payment ids are required');

    const payments = await this.paymentsRepository.find({
      where: { id: In(ids) },
      relations: ['trips', 'allocations'],
    });
    if (payments.length !== ids.length) {
      throw new NotFoundException('One or more vendor payments not found');
    }

    const vendorIds = [...new Set(payments.map((payment) => String(payment.vendor_id)))];
    await this.runInTransaction(async (manager) => {
      const paymentsRepository = manager?.getRepository(VendorPaymentEntity) ?? this.paymentsRepository;
      const tripsRepository = manager?.getRepository(TripEntity) ?? this.tripsRepository;
      if (manager) {
        // Serialize deletion with attaching an existing payment to a period, then reload its allocations.
        await manager.query('SELECT id FROM vendor_payments WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [ids]);
        const current = await paymentsRepository.find({ where: { id: In(ids) }, relations: ['trips', 'allocations'] });
        if (current.length !== ids.length) throw new NotFoundException('One or more vendor payments not found');
        payments.splice(0, payments.length, ...current);
      }
      const lockedTrips = await this.lockTripsForPaymentUpdate(
        [...payments.reduce((map, payment) => {
          for (const trip of payment.trips ?? []) map.set(String(trip.id), trip);
          return map;
        }, new Map<string, TripEntity>()).values()],
        manager,
      );
      const lockedTripById = new Map(lockedTrips.map((trip) => [String(trip.id), trip]));
      const deductionByTrip = new Map<string, { trip: TripEntity; amount: number }>();
      for (const payment of payments) {
        const linkedTrips = payment.trips ?? [];
        if (!linkedTrips.length) continue;
        const allocationByTrip = new Map((payment.allocations ?? []).map((allocation) => [String(allocation.trip_id), Number(allocation.amount ?? 0)]));
        const fallbackContribution = Number(payment.amount ?? 0) / linkedTrips.length;
        for (const trip of linkedTrips) {
          const tripId = String(trip.id);
          const contribution = allocationByTrip.get(tripId) ?? fallbackContribution;
          const current = deductionByTrip.get(tripId) ?? { trip: lockedTripById.get(tripId) ?? trip, amount: 0 };
          current.amount += contribution;
          deductionByTrip.set(tripId, current);
        }
      }

      for (const { trip, amount } of deductionByTrip.values()) {
        const payable = this.tripCost(trip);
        const nextPaid = Math.max(0, Number(trip.vendor_paid_amount ?? 0) - amount);
        trip.vendor_paid_amount = String(nextPaid);
        trip.vendor_payment_status = this.resolveVendorPaymentStatus(nextPaid, payable);
        if (nextPaid === 0) trip.vendor_payment_proof_url = null;
        await tripsRepository.save(trip);
      }

      await paymentsRepository.remove(payments);
      for (const vendorId of vendorIds) await this.refreshPayableBalance(vendorId, manager);
    });

    return { deleted_count: payments.length, deleted_ids: ids };
  }

  async resolveDefaultVendorId(manager?: EntityManager): Promise<string> {
    const vendorsRepository = manager?.getRepository(VendorEntity) ?? this.vendorsRepository;
    let vendor = await vendorsRepository.findOne({
      where: [{ code: DEFAULT_VENDOR_CODE }, { name: DEFAULT_VENDOR_NAME }],
    });
    if (!vendor) {
      vendor = await vendorsRepository.save(
        vendorsRepository.create({
          code: DEFAULT_VENDOR_CODE,
          name: DEFAULT_VENDOR_NAME,
          status: 'ACTIVE',
          payable_balance: '0',
        }),
      );
    }
    return vendor.id;
  }

  async addPayableDebt(vendorId: string, amount: number, tripId?: string, description?: string, manager?: EntityManager): Promise<void> {
    if (!amount || amount <= 0) return;
    const saveDebt = async (transactionManager?: EntityManager) => {
      const vendorsRepository = transactionManager?.getRepository(VendorEntity) ?? this.vendorsRepository;
      const debtEntriesRepository = transactionManager?.getRepository(VendorDebtEntryEntity) ?? this.debtEntriesRepository;
      const vendor = await vendorsRepository.findOne({
        where: { id: vendorId },
        ...(transactionManager ? { lock: { mode: 'pessimistic_write' as const } } : {}),
      });
      if (!vendor) throw new NotFoundException('Vendor not found');
      const current = Number(vendor.payable_balance ?? 0);
      vendor.payable_balance = String(current + amount);
      await vendorsRepository.save(vendor);
      await debtEntriesRepository.save(
        debtEntriesRepository.create({
          vendor_id: vendorId,
          trip_id: tripId ?? null,
          amount: String(amount),
          description: description ?? null,
        }),
      );
    };
    if (manager) return saveDebt(manager);
    await this.runInTransaction(saveDebt);
  }

  async refreshPayableBalance(vendorId: string, manager?: EntityManager): Promise<void> {
    const vendorsRepository = manager?.getRepository(VendorEntity) ?? this.vendorsRepository;
    const vendor = await vendorsRepository.findOne({
      where: { id: vendorId },
      ...(manager ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!vendor) return;
    const balance = (await this.computeBalancesForVendors([vendorId], manager)).get(vendorId);
    vendor.payable_balance = String(Math.max(0, balance?.remaining ?? 0));
    await vendorsRepository.save(vendor);
  }

  private async queryVendorTrips(vendorId: string, from?: Date, to?: Date, manager?: EntityManager): Promise<TripEntity[]> {
    const tripsRepository = manager?.getRepository(TripEntity) ?? this.tripsRepository;
    const qb = tripsRepository.createQueryBuilder('trip')
      .leftJoinAndSelect('trip.truck', 'truck')
      .leftJoinAndSelect('trip.vendor', 'trip_vendor')
      .leftJoinAndSelect('truck.vendor', 'truck_vendor')
      .leftJoinAndSelect('trip.manifest', 'manifest')
      .where('COALESCE(trip.vendor_id, truck.vendor_id) = :vendorId', { vendorId })
      .andWhere('(COALESCE(trip.trip_cost, 0) > 0 OR COALESCE(trip.other_costs, 0) > 0)');

    if (from) qb.andWhere('trip.departure_time >= :from', { from });
    if (to) qb.andWhere('trip.departure_time <= :to', { to });
    return qb.orderBy('trip.departure_time', 'DESC').getMany();
  }

  private async queryVendorPayments(vendorId: string, from?: Date, to?: Date): Promise<VendorPaymentEntity[]> {
    const qb = this.paymentsRepository.createQueryBuilder('payment')
      .where('payment.vendor_id = :vendorId', { vendorId });
    if (from) qb.andWhere('payment.payment_date >= :from', { from });
    if (to) qb.andWhere('payment.payment_date <= :to', { to });
    return qb.orderBy('payment.payment_date', 'DESC').getMany();
  }

  private async validateTripsForVendor(vendorId: string, tripIds: string[], manager?: EntityManager): Promise<TripEntity[]> {
    const trips = await (manager?.getRepository(TripEntity) ?? this.tripsRepository).find({
      where: { id: In(tripIds) },
      relations: ['truck', 'vendor'],
    });
    if (trips.length !== tripIds.length) throw new NotFoundException('One or more trips not found');
    const invalid = trips.filter((t) => (t.vendor_id ?? t.vendor?.id ?? t.truck?.vendor_id) !== vendorId);
    if (invalid.length) throw new BadRequestException('All trip_ids must belong to this vendor');
    return trips;
  }

  private buildPaymentAllocations(
    amount: number,
    trips: TripEntity[],
    requested?: VendorPaymentAllocationDto[],
  ): Map<string, number> {
    const result = new Map<string, number>();
    if (!trips.length) {
      if (requested?.length) throw new BadRequestException('Phân bổ chuyến phải đi kèm trip_ids');
      return result;
    }
    const tripById = new Map(trips.map((trip) => [String(trip.id), trip]));

    if (requested) {
      let total = 0;
      for (const item of requested) {
        const tripId = String(item.trip_id);
        if (result.has(tripId) || !tripById.has(tripId)) {
          throw new BadRequestException(`Phân bổ chuyến #${tripId} không hợp lệ`);
        }
        const allocation = Number(item.amount);
        if (!Number.isFinite(allocation) || allocation <= 0) throw new BadRequestException('Số tiền phân bổ phải lớn hơn 0');
        const trip = tripById.get(tripId)!;
        const outstanding = Math.max(0, this.tripCost(trip) - this.toNumber(trip.vendor_paid_amount));
        if (allocation > outstanding + 0.01) throw new BadRequestException(`Phân bổ vượt dư nợ chuyến #${tripId}`);
        result.set(tripId, allocation);
        total += allocation;
      }
      if (Math.abs(total - amount) > 0.01) throw new BadRequestException('Tổng phân bổ phải bằng số tiền phiếu chi');
      return result;
    }

    let remaining = amount;
    for (const trip of trips) {
      const outstanding = Math.max(0, this.tripCost(trip) - this.toNumber(trip.vendor_paid_amount));
      const allocation = Math.min(outstanding, remaining);
      if (allocation > 0) result.set(String(trip.id), allocation);
      remaining -= allocation;
      if (remaining <= 0.01) break;
    }
    if (remaining > 0.01) throw new BadRequestException('Số tiền chi vượt quá tổng dư nợ các chuyến đã chọn');
    return result;
  }

  private tripCost(trip: TripEntity): number {
    const cost = Number(trip.trip_cost ?? trip.other_costs ?? 0);
    return Number.isFinite(cost) ? cost : 0;
  }

  private toNumber(value: unknown): number {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private resolveTripVendorId(trip: TripEntity): string | null {
    const id = trip.vendor_id ?? trip.vendor?.id ?? trip.truck?.vendor_id ?? trip.truck?.vendor?.id;
    return id == null || String(id).trim() === '' ? null : String(id);
  }

  private resolveVendorPaymentStatus(paid: number, payable: number, preferred?: VendorTripPaymentStatus): VendorTripPaymentStatus {
    if (payable <= 0) return paid > 0 ? VendorTripPaymentStatus.PAID : VendorTripPaymentStatus.UNPAID;
    if (paid >= payable) return VendorTripPaymentStatus.PAID;
    if (paid > 0) return VendorTripPaymentStatus.PARTIAL;
    return VendorTripPaymentStatus.UNPAID;
  }

  private mapTripPayableRow(trip: TripEntity, revenueMap: Map<string, number>) {
    const totalPayable = this.tripCost(trip);
    const totalPaid = Number(trip.vendor_paid_amount ?? 0);
    const totalReceivable = revenueMap.get(String(trip.manifest_id ?? '')) ?? 0;
    const fuelCost = Number(trip.fuel_cost ?? 0);
    const otherCosts = Number(trip.other_costs ?? 0);
    const totalCost = totalPayable + fuelCost + otherCosts;
    const estimatedProfit = totalReceivable - totalCost;
    return {
      id: trip.id,
      departure_time: trip.departure_time,
      status: trip.status,
      vendor: trip.vendor
        ? { id: trip.vendor.id, code: trip.vendor.code, name: trip.vendor.name }
        : trip.truck?.vendor
          ? { id: trip.truck.vendor.id, code: trip.truck.vendor.code, name: trip.truck.vendor.name }
          : null,
      driver_name: trip.driver_name || trip.truck?.ten_lai_xe || null,
      driver_phone: trip.driver_phone || null,
      license_plate: trip.truck?.bks || trip.truck?.license_plate || null,
      manifest_id: trip.manifest_id,
      manifest_code: trip.manifest?.manifest_code ?? null,
      start_hub: trip.start_hub ? { id: trip.start_hub.id, code: trip.start_hub.code, name: trip.start_hub.name } : null,
      end_hub: trip.end_hub ? { id: trip.end_hub.id, code: trip.end_hub.code, name: trip.end_hub.name } : null,
      total_payable: totalPayable,
      total_paid: totalPaid,
      total_remaining: Math.max(0, totalPayable - totalPaid),
      total_receivable: totalReceivable,
      fuel_cost: fuelCost,
      other_costs: otherCosts,
      estimated_profit: estimatedProfit,
      payment_status: this.resolveVendorPaymentStatus(totalPaid, totalPayable),
      vendor_payment_status: this.resolveVendorPaymentStatus(totalPaid, totalPayable),
    };
  }

  private async computeManifestRevenueMap(manifestIds: string[]) {
    const map = new Map<string, number>();
    const uniqueIds = [...new Set(manifestIds.map(String).filter(Boolean))];
    if (!uniqueIds.length) return map;
    const links = await this.manifestWaybillsRepository.find({
      where: { manifest_id: In(uniqueIds) },
      relations: ['waybill'],
    });
    for (const link of links) {
      const manifestId = String(link.manifest_id);
      const amount = Number(link.waybill?.cost_amount ?? 0);
      map.set(manifestId, (map.get(manifestId) ?? 0) + amount);
    }
    return map;
  }

  private async queryLastMileCosts(vendorId: string, manager?: EntityManager): Promise<Array<WaybillEntity & { last_mile_split_id?: string }>> {
    const waybills = manager?.getRepository(WaybillEntity) ?? this.waybillsRepository;
    const splits = (manager ?? waybills.manager).getRepository(WaybillSplitEntity);
    const [legacy, assigned] = await Promise.all([
      waybills.find({ where: { last_mile_vendor_id: vendorId } as any, order: { created_at: 'ASC' } }),
      splits.find({ where: { delivery_dispatch: Raw(alias => `${alias} ->> 'kind' = 'ASSIGNMENT' AND ${alias} ->> 'vendor_id' = :dispatchVendor`, { dispatchVendor: vendorId }) } as any, relations: ['waybill'] }),
    ]);
    const covered = legacy.length ? await splits.find({
      select: { waybill_id: true },
      where: { waybill_id: In(legacy.map(waybill => String(waybill.id))), delivery_dispatch: Raw(alias => `${alias} ->> 'kind' = 'ASSIGNMENT'`) } as any,
    }) : [];
    const coveredIds = new Set(covered.map(split => String(split.waybill_id)));
    return [
      ...legacy.filter(waybill => !coveredIds.has(String(waybill.id))),
      ...assigned.filter(split => split.delivery_dispatch?.kind === 'ASSIGNMENT' && split.delivery_dispatch.vendor_id === vendorId && split.waybill && !split.waybill.deleted_at)
        .map(split => ({ ...split.waybill, last_mile_split_id: String(split.id), last_mile_vendor_id: vendorId,
          last_mile_cost_amount: String(split.delivery_dispatch!.delivery_cost), last_mile_license_plate: split.delivery_dispatch!.license_plate })),
    ];
  }

  private queryHcmRunFreights(vendorIds: string[], manager?: EntityManager): Promise<HcmRunFreight[]> {
    return (manager ?? this.vendorsRepository.manager).query(`SELECT e.id AS expense_id, r.id AS run_id, r.vendor_id,
      r.license_plate, r.planned_departure_at, e.created_at AS incurred_at, e.amount, j.created_at AS paid_at
      FROM delivery_runs r JOIN delivery_run_expenses e ON e.run_id = r.id AND e.kind = 'FREIGHT'
      LEFT JOIN cash_journal_entries j ON j.id = e.journal_entry_id
      WHERE r.assignment_type = 'PARTNER' AND r.deleted_at IS NULL AND r.vendor_id = ANY($1::bigint[])
      ORDER BY e.created_at DESC, e.id DESC`, [vendorIds]);
  }

  private async computeBalancesForVendors(vendorIds: string[], manager?: EntityManager, hcmFreights?: HcmRunFreight[]) {
    const map = new Map<string, { total_incurred: number; total_paid: number; remaining: number }>();
    if (!vendorIds.length) return map;

    const vendorsRepository = manager?.getRepository(VendorEntity) ?? this.vendorsRepository;
    const expensesRepository = manager?.getRepository(ExpenseEntity) ?? this.expensesRepository;
    const debtEntriesRepository = manager?.getRepository(VendorDebtEntryEntity) ?? this.debtEntriesRepository;
    const paymentsRepository = manager?.getRepository(VendorPaymentEntity) ?? this.paymentsRepository;
    const hcmTotals = new Map<string, { incurred: number; paid: number }>();
    for (const row of hcmFreights ?? await this.queryHcmRunFreights(vendorIds, manager)) {
      const totals = hcmTotals.get(row.vendor_id) ?? { incurred: 0, paid: 0 };
      totals.incurred += Number(row.amount);
      if (row.paid_at) totals.paid += Number(row.amount);
      hcmTotals.set(row.vendor_id, totals);
    }

    for (const vendorId of vendorIds) {
      const vendor = await vendorsRepository.findOne({ where: { id: vendorId } });
      const trips = await this.queryVendorTrips(vendorId, undefined, undefined, manager);
      const tripIncurred = trips.reduce((sum, t) => sum + this.tripCost(t), 0);
      const [vendorExpenses, lastMileCosts] = await Promise.all([
        expensesRepository.find({ where: { vendor_id: vendorId, fund_id: IsNull() } }),
        this.queryLastMileCosts(vendorId, manager),
      ]);
      const expenseIncurred = vendorExpenses.reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0);
      const lastMileIncurred = lastMileCosts.reduce((sum, waybill) => sum + Number(waybill.last_mile_cost_amount ?? 0), 0);
      const stackDebts = await debtEntriesRepository.find({
        where: { vendor_id: vendorId, trip_id: IsNull() },
      });
      const stackIncurred = stackDebts.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0);
      const openingDebt = Number(vendor?.opening_debt ?? 0);
      const hcm = hcmTotals.get(vendorId);
      const totalIncurred = openingDebt + tripIncurred + stackIncurred + expenseIncurred + lastMileIncurred + (hcm?.incurred ?? 0);
      const payments = await paymentsRepository.find({ where: { vendor_id: vendorId } });
      const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount), 0) + (hcm?.paid ?? 0);
      map.set(vendorId, {
        total_incurred: totalIncurred,
        total_paid: totalPaid,
        remaining: totalIncurred - totalPaid,
      });
    }
    return map;
  }

  private async buildLedger(vendorId: string, hcmFreights: HcmRunFreight[], from?: Date, to?: Date): Promise<LedgerRow[]> {
    const vendor = await this.findOne(vendorId);
    const trips = await this.queryVendorTrips(vendorId);
    const payments = await this.paymentsRepository.find({
      where: { vendor_id: vendorId },
      relations: ['trips'],
      order: { payment_date: 'ASC' },
    });

    type RawEvent = Omit<LedgerRow, 'running_balance'>;
    const events: RawEvent[] = [];

    const openingDebt = Number(vendor.opening_debt ?? 0);
    if (openingDebt > 0) {
      events.push({
        id: `opening-${vendor.id}`,
        type: 'OPENING',
        date: vendor.created_at,
        amount: openingDebt,
        signed_amount: openingDebt,
        description: 'Công nợ tồn đầu kỳ',
      });
    }

    for (const trip of trips) {
      const cost = this.tripCost(trip);
      if (cost <= 0) continue;
      events.push({
        id: `trip-${trip.id}`,
        type: 'TRIP',
        date: trip.departure_time,
        amount: cost,
        signed_amount: cost,
        description: trip.manifest?.manifest_code ? `Chuyến #${trip.id} · ${trip.manifest.manifest_code}` : `Chi phí chuyến #${trip.id}`,
        trip_id: trip.id,
        license_plate: trip.truck?.bks || trip.truck?.license_plate || null,
        manifest_code: trip.manifest?.manifest_code ?? null,
      });
    }

    const [vendorExpenses, lastMileCosts] = await Promise.all([
      this.expensesRepository.find({
        where: { vendor_id: vendorId, fund_id: IsNull() },
        relations: ['trip'],
        order: { created_at: 'ASC' },
      }),
      this.queryLastMileCosts(vendorId),
    ]);
    for (const expense of vendorExpenses) {
      const amount = Number(expense.amount ?? 0);
      if (amount <= 0) continue;
      events.push({
        id: `expense-${expense.id}`,
        type: 'COST',
        date: expense.created_at,
        amount,
        signed_amount: amount,
        description: expense.description || `Chi phí ${expense.category || 'khác'} · chuyến #${expense.trip_id}`,
        trip_id: expense.trip_id,
      });
    }
    for (const waybill of lastMileCosts) {
      const amount = Number(waybill.last_mile_cost_amount ?? 0);
      if (amount <= 0) continue;
      events.push({
        id: `last-mile-${waybill.id}${waybill.last_mile_split_id ? `-split-${waybill.last_mile_split_id}` : ''}`,
        type: 'COST',
        date: waybill.delivery_confirmed_at ?? waybill.created_at,
        amount,
        signed_amount: amount,
        description: `Cước giao chặng cuối ${waybill.waybill_code}${waybill.last_mile_license_plate ? ` · BKS ${waybill.last_mile_license_plate}` : ''}`,
        license_plate: waybill.last_mile_license_plate,
      });
    }

    for (const payment of payments) {
      events.push({
        id: `payment-${payment.id}`,
        type: 'PAYMENT',
        date: payment.payment_date,
        amount: Number(payment.amount),
        signed_amount: -Number(payment.amount),
        description: payment.description,
        payment_id: payment.id,
        linked_trip_ids: (payment.trips ?? []).map((t) => t.id),
      });
    }

    for (const freight of hcmFreights) {
      const amount = Number(freight.amount);
      const context = { amount, license_plate: freight.license_plate, delivery_run_id: freight.run_id };
      events.push({ ...context, id: `hcm-freight-${freight.expense_id}`, type: 'COST', date: freight.incurred_at,
        description: `Cước chuyến HCM #${freight.run_id}`, signed_amount: amount });
      if (freight.paid_at) events.push({ ...context, id: `hcm-payment-${freight.expense_id}`, type: 'PAYMENT', date: freight.paid_at,
        description: `Thanh toán cước HCM #${freight.run_id}`, signed_amount: -amount });
    }

    const stackDebts = await this.debtEntriesRepository.find({
      where: { vendor_id: vendorId, trip_id: IsNull() },
      order: { created_at: 'ASC' },
    });
    for (const entry of stackDebts) {
      const amount = Number(entry.amount ?? 0);
      if (amount <= 0) continue;
      events.push({
        id: `debt-${entry.id}`,
        type: 'DEBT',
        date: entry.created_at,
        amount,
        signed_amount: amount,
        description: entry.description,
      });
    }

    events.sort((a, b) => a.date.getTime() - b.date.getTime() || (a.type === 'PAYMENT' ? 1 : 0) - (b.type === 'PAYMENT' ? 1 : 0));

    const fromMs = from?.getTime() ?? -Infinity;
    const toMs = to?.getTime() ?? Infinity;
    let opening = 0;
    for (const event of events) {
      if (event.date.getTime() < fromMs) opening += event.signed_amount;
      else break;
    }

    const scoped = events.filter((row) => row.date.getTime() >= fromMs && row.date.getTime() <= toMs);
    let running = opening;
    return scoped.map((event) => {
      running += event.signed_amount;
      return { ...event, running_balance: running };
    });
  }

  private applyFilters(qb: any, query: QueryVendorsDto) {
    if (query.keyword?.trim()) {
      const keyword = `%${query.keyword.trim()}%`;
      qb.andWhere(new Brackets((builder) => builder.where('vendor.code ILIKE :keyword', { keyword }).orWhere('vendor.name ILIKE :keyword', { keyword }).orWhere('vendor.contact_name ILIKE :keyword', { keyword }).orWhere('vendor.phone ILIKE :keyword', { keyword }).orWhere('vendor.email ILIKE :keyword', { keyword })));
    }
    ['status', 'service_type', 'province', 'contract_type'].forEach((field) => {
      const value = (query as Record<string, string | undefined>)[field];
      if (!value) return;
      const values = value.split(',').map((item) => item.trim()).filter(Boolean);
      if (!values.length) return;

      if (field === 'province') {
        qb.andWhere(
          new Brackets((builder) => {
            values.forEach((provinceValue, index) => {
              builder.orWhere(`CONCAT(',', COALESCE(vendor.province, ''), ',') LIKE :provincePattern${index}`, {
                [`provincePattern${index}`]: `%,${provinceValue},%`,
              });
            });
          }),
        );
        return;
      }

      if (values.length === 1) qb.andWhere(`vendor.${field} = :${field}`, { [field]: values[0] });
      else if (values.length > 1) qb.andWhere(`vendor.${field} IN (:...${field}Values)`, { [`${field}Values`]: values });
    });
  }

  private pickMutable(dto: UpsertVendorDto) {
    const values = Object.fromEntries(mutableFields.filter((field) => dto[field] !== undefined).map((field) => [field, dto[field]]));
    if (dto.opening_debt !== undefined) values.opening_debt = String(dto.opening_debt);
    return values;
  }

  private async runInTransaction<T>(work: (manager?: EntityManager) => Promise<T>, transaction?: EntityManager): Promise<T> {
    if (transaction) return work(transaction);
    const repositoryManager = this.paymentsRepository.manager;
    if (!repositoryManager?.transaction) return work(undefined);
    return repositoryManager.transaction((manager) => work(manager));
  }

  private async lockTripsForPaymentUpdate(trips: TripEntity[], manager?: EntityManager): Promise<TripEntity[]> {
    if (!manager || !trips.length) return trips;
    const tripIds = [...new Set(trips.map((trip) => String(trip.id)))];
    const lockedTrips = await manager.getRepository(TripEntity).createQueryBuilder('trip')
      .leftJoinAndSelect('trip.truck', 'truck')
      .leftJoinAndSelect('trip.vendor', 'vendor')
      .where('trip.id IN (:...tripIds)', { tripIds })
      .orderBy('trip.id', 'ASC')
      .setLock('pessimistic_write', undefined, ['trip'])
      .getMany();
    if (lockedTrips.length !== tripIds.length) throw new NotFoundException('One or more trips not found');
    return lockedTrips;
  }

  private async findActiveCashFund(fundId: string, currentUser: UserEntity, manager?: EntityManager) {
    const fund = await (manager ?? this.paymentsRepository.manager).getRepository(CashFundEntity).findOne({
      where: { id: fundId, is_active: true },
      relations: ['hub'],
    });
    if (!fund) throw new NotFoundException('Sổ quỹ không tồn tại hoặc đã ngừng sử dụng');
    if (!isManager(currentUser.role_mask) && fund.hub_id && !getAssignedHubIds(currentUser).includes(String(fund.hub_id))) {
      throw new ForbiddenException('Không được ghi nhận vào sổ quỹ của bưu cục khác');
    }
    return fund;
  }

  private async assertUniqueCode(code: string, currentId?: string) {
    const existing = await this.vendorsRepository.findOne({ where: { code } });
    if (existing && existing.id !== currentId) throw new ConflictException('Vendor code already exists');
  }

  private assertRole(currentUser: UserEntity, roles: number[]) {
    if (!roles.some((role) => (currentUser.role_mask & role) !== 0)) throw new ForbiddenException('Insufficient role permissions');
  }
}
