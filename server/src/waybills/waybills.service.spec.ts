import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { In } from 'typeorm';
import { WaybillsService } from './waybills.service';
import { Roles } from '../common/roles';
import { HubEntity } from '../hubs/hub.entity';
import { ManifestWaybillEntity } from '../manifests/manifest-waybill.entity';
import { ManifestEntity } from '../manifests/manifest.entity';
import { OrderEntity } from '../orders/order.entity';
import { TripEntity } from '../trips/trip.entity';
import { TruckEntity } from '../trucks/truck.entity';
import { VendorEntity } from '../vendors/vendor.entity';
import { WaybillPriority, WaybillStatus } from './dto/waybill.enums';
import { WaybillSplitLoadStatus } from './dto/waybill-split-load-status.enum';
import { WaybillSplitEntity } from './waybill-split.entity';
import { WaybillEntity } from './waybill.entity';
import { WaybillChangeLogEntity } from './waybill-change-log.entity';
import { WaybillCashVoucherEntity } from './waybill-cash-voucher.entity';
import { ManifestStatus } from '../manifests/dto/manifest.enums';
import { CustomerPaymentStatus, PaymentType, TripStatus } from '../common/enums';
import { CashFundEntity } from '../finance/cash-fund.entity';
import { WarehouseIntakeMethod } from './dto/receive-waybill.dto';
import { WaybillPricingField } from './dto/update-waybill-pricing.dto';
import { UserEntity } from '../users/user.entity';

const manager = { id: 'u1', role_mask: Roles.MANAGER, hub_id: '1' } as any;
const warehouse = { id: 'u2', role_mask: Roles.WAREHOUSE, hub_id: '1' } as any;
const accountant = { id: 'u3', role_mask: Roles.ACCOUNTANT, hub_id: '1' } as any;
const director = { id: 'u4', role_mask: Roles.DIRECTOR, hub_id: null } as any;

const makeWaybill = (overrides: Record<string, any> = {}) => ({
  id: '1',
  waybill_code: 'ECO1',
  sender_info: 'Sender | 090 | A',
  receiver_info: 'Receiver | 091 | B',
  origin_hub_id: '1',
  dest_hub_id: '2',
  current_hub_id: '1',
  current_state: WaybillStatus.RECEIVED,
  status: WaybillStatus.RECEIVED,
  priority: WaybillPriority.NORMAL,
  cod_amount: 0,
  freight_amount: 0,
  cc_amount: 0,
  package_count: 1,
  created_at: new Date('2026-01-01'),
  ...overrides,
});

const createQueryBuilder = () => {
  const qb: any = {
    where: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    innerJoinAndSelect: jest.fn().mockReturnThis(),
    distinct: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    clone: jest.fn().mockImplementation(() => qb),
    setParameters: jest.fn().mockReturnThis(),
    setLock: jest.fn().mockReturnThis(),
    getRawOne: jest.fn().mockResolvedValue({ maxSeq: '0' }),
    getRawMany: jest.fn().mockResolvedValue([]),
    getQueryAndParameters: jest.fn().mockReturnValue(['SELECT id, created_at, current_state FROM waybills', []]),
    getOne: jest.fn().mockResolvedValue(makeWaybill()),
    getMany: jest.fn().mockResolvedValue([makeWaybill()]),
    getCount: jest.fn().mockResolvedValue(1),
    getManyAndCount: jest.fn().mockResolvedValue([[makeWaybill()], 1]),
  };
  return qb;
};

const evaluateFirstBrackets = (qb: ReturnType<typeof createQueryBuilder>) => {
  const brackets = qb.andWhere.mock.calls
    .map(([condition]: [any]) => condition)
    .find((condition: any) => typeof condition?.whereFactory === 'function');
  expect(brackets).toBeDefined();
  const inner = {
    where: jest.fn().mockReturnThis(),
    orWhere: jest.fn().mockReturnThis(),
  };
  brackets.whereFactory(inner);
  return inner;
};

describe('WaybillsService', () => {
  let service: WaybillsService;
  let waybillsRepository: any;
  let changeLogsRepository: any;
  let hubsRepository: any;
  let splitsRepository: any;
  let tripsRepository: any;
  let trucksRepository: any;
  let usersRepository: any;
  let vendorsRepository: any;
  let manifestsRepository: any;
  let manifestWaybillsRepository: any;
  let cashVouchersRepository: any;
  let cashFundsRepository: any;
  let transactionOrderRepository: any;
  let dataSource: any;
  let ordersService: any;
  let vendorsService: any;

  beforeEach(() => {
    waybillsRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      createQueryBuilder: jest.fn(createQueryBuilder),
    };
    changeLogsRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
      find: jest.fn().mockResolvedValue([]),
    };
    hubsRepository = {
      findOne: jest.fn(async ({ where }: any) => ({ id: where.id, code: where.id === '2' ? 'HCM' : 'HAN', is_active: true })),
    };
    splitsRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      delete: jest.fn(),
      update: jest.fn(),
      save: jest.fn(async (value) => value),
      create: jest.fn((value) => value),
    };
    tripsRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (value) => value),
      create: jest.fn((value) => value),
    };
    trucksRepository = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn(async (value) => value),
    };
    usersRepository = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn(createQueryBuilder),
    };
    vendorsRepository = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };
    manifestsRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (value) => value),
      create: jest.fn((value) => value),
      exist: jest.fn().mockResolvedValue(false),
      createQueryBuilder: jest.fn(createQueryBuilder),
    };
    manifestWaybillsRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      delete: jest.fn(),
      save: jest.fn(async (value) => value),
      create: jest.fn((value) => value),
    };
    cashVouchersRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      save: jest.fn(async (value) => value),
      create: jest.fn((value) => value),
      createQueryBuilder: jest.fn(createQueryBuilder),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    cashFundsRepository = {
      findOne: jest.fn().mockResolvedValue({ id: 'fund-1', code: 'QUY_HAN', name: 'Quỹ Hà Nội', is_active: true, hub_id: '1' }),
    };
    transactionOrderRepository = {
      update: jest.fn().mockResolvedValue(undefined),
    };
    const transactionRepositories = new Map<any, any>([
      [WaybillEntity, waybillsRepository],
      [UserEntity, usersRepository],
      [HubEntity, hubsRepository],
      [ManifestEntity, manifestsRepository],
      [ManifestWaybillEntity, manifestWaybillsRepository],
      [WaybillSplitEntity, splitsRepository],
      [WaybillCashVoucherEntity, cashVouchersRepository],
      [WaybillChangeLogEntity, changeLogsRepository],
      [CashFundEntity, cashFundsRepository],
      [TripEntity, tripsRepository],
      [TruckEntity, trucksRepository],
      [VendorEntity, vendorsRepository],
      [OrderEntity, transactionOrderRepository],
    ]);
    const transactionQuery = jest.fn().mockResolvedValue([]);
    dataSource = {
      query: transactionQuery,
      transaction: jest.fn(async (isolationOrCallback, callback = isolationOrCallback) => callback({
        query: transactionQuery,
        getRepository: (entity: any) => transactionRepositories.get(entity),
      })),
    };
    ordersService = {
      createFromWaybillEntry: jest.fn().mockResolvedValue({ id: 'o1', order_code: 'DH20260101-001' }),
      syncRoutingFromWaybill: jest.fn().mockResolvedValue(undefined),
      syncFromWaybill: jest.fn().mockResolvedValue(undefined),
    };
    vendorsService = {
      findOne: jest.fn(),
      resolveDefaultVendorId: jest.fn(),
      addPayableDebt: jest.fn(),
      refreshPayableBalance: jest.fn(),
    };
    service = new WaybillsService(
      waybillsRepository,
      changeLogsRepository,
      hubsRepository,
      splitsRepository,
      tripsRepository,
      trucksRepository,
      usersRepository,
      vendorsRepository,
      manifestsRepository,
      manifestWaybillsRepository,
      cashVouchersRepository,
      dataSource,
      ordersService,
      vendorsService,
    );
    jest.spyOn(Date, 'now').mockReturnValue(1770000000000);
    jest.spyOn(Math, 'random').mockReturnValue(0.123);
  });

  afterEach(() => jest.restoreAllMocks());

  it('create requires manual waybill_code', async () => {
    await expect(service.create({ waybill_code: '', sender_name: 'A', sender_phone: '1', sender_address: 'HN', receiver_name: 'B', receiver_phone: '2', receiver_address: 'HCM', origin_hub_id: '1', dest_hub_id: '2', weight: 3 }, manager)).rejects.toThrow(BadRequestException);
  });

  it('create normalizes a legacy hyphenated waybill_code to the contiguous format', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    const result = await service.create({ waybill_code: 'ECO-HAN-109602', sender_name: 'A', sender_phone: '1', sender_address: 'HN', receiver_name: 'B', receiver_phone: '2', receiver_address: 'HCM', origin_hub_id: '1', dest_hub_id: '2', weight: 3 }, manager);
    expect(result.waybill_code).toBe('ECOHAN109602');
    expect(result.order_code).toBe('DH20260101-001');
    expect(result.status).toBe(WaybillStatus.RECEIVED);
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(ordersService.createFromWaybillEntry).toHaveBeenCalledWith(expect.any(Object), manager, expect.anything());
    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ waybill_code: 'ECOHAN109602', current_state: WaybillStatus.RECEIVED }));
    expect(waybillsRepository.findOne).toHaveBeenCalledWith({
      where: [
        expect.objectContaining({ waybill_code: 'ECOHAN109602' }),
        expect.objectContaining({ waybill_code: 'ECO-HAN-109602' }),
      ],
    });
  });

  it('rounds the_tich_m3 to 2 decimal places on create', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    await service.create({
      waybill_code: 'ECOHAN109603',
      sender_name: 'A',
      sender_phone: '1',
      sender_address: 'HN',
      receiver_name: 'B',
      receiver_phone: '2',
      receiver_address: 'HCM',
      origin_hub_id: '1',
      dest_hub_id: '2',
      weight: 3,
      the_tich_m3: 41.1264,
    }, manager);

    expect(waybillsRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ the_tich_m3: 41.13 }),
    );
  });

  it('create stores a missing customer phone as null', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    const result = await service.create({
      waybill_code: 'ECOHAN1',
      sender_name: 'A',
      sender_address: 'HN',
      receiver_name: 'B',
      receiver_phone: '2',
      receiver_address: 'HCM',
      origin_hub_id: '1',
      dest_hub_id: '2',
      weight: 3,
    }, manager);

    expect(result.sender_phone).toBeNull();
    expect(result.sender_info).toBe('A | HN');
  });

  it('create keeps a past sent date separate from the system creation time', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    const result = await service.create({
      waybill_code: 'ECOHAN2', sender_name: 'A', origin_hub_id: '1', dest_hub_id: '2',
      sent_date: '2026-07-31',
    }, manager);

    expect(result.sent_date).toBe('2026-07-31');
    expect(result.created_at).not.toBe(result.sent_date);
  });

  it('create stores an empty receiver name without shifting phone and address fields', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    const result = await service.create({
      waybill_code: 'ECOHAN1',
      sender_name: 'A',
      receiver_phone: '0901234567',
      receiver_address: 'TP.HCM',
      origin_hub_id: '1',
      dest_hub_id: '2',
      weight: 3,
    }, manager);

    expect(result.receiver_name).toBeNull();
    expect(result.receiver_info).toBe(' | 0901234567 | TP.HCM');
  });

  it('create accepts missing receiver information and stores nullable detail fields', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    const result = await service.create({
      waybill_code: 'ECOHAN1',
      sender_name: 'A',
      origin_hub_id: '1',
      dest_hub_id: '2',
      weight: 3,
    }, manager);

    expect(result.receiver_name).toBeNull();
    expect(result.receiver_phone).toBeNull();
    expect(result.receiver_address).toBeNull();
    expect(result.receiver_info).toBe(' |  | ');
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      action: 'CREATED',
      changes: {},
      changed_by_id: manager.id,
    }));
  });

  it('suggests every distinct address for a phone and matches formatted phone input by digits', async () => {
    const qb = createQueryBuilder();
    qb.getRawMany.mockResolvedValue([
      {
        normalized_phone: '0934 455-122',
        receiver_address: 'Địa chỉ mới',
        receiver_name: 'Người nhận mới',
        receiver_company_name: null,
        last_used_at: '2026-07-23T10:00:00.000Z',
      },
      {
        normalized_phone: '0934455122',
        receiver_address: 'Địa chỉ cũ',
        receiver_name: 'Người nhận cũ',
        receiver_company_name: null,
        last_used_at: '2026-07-22T10:00:00.000Z',
      },
      {
        normalized_phone: '0934455122',
        receiver_address: '  ĐỊA CHỈ MỚI  ',
        receiver_name: 'Bản ghi trùng',
        receiver_company_name: null,
        last_used_at: '2026-07-21T10:00:00.000Z',
      },
    ]);
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    await expect(service.findReceiverContacts({ phone: '0934-455', limit: 12 })).resolves.toEqual([
      {
        phone: '0934455122',
        receiver_address: 'Địa chỉ mới',
        receiver_name: 'Người nhận mới',
        receiver_company_name: null,
        last_used_at: '2026-07-23T10:00:00.000Z',
      },
      {
        phone: '0934455122',
        receiver_address: 'Địa chỉ cũ',
        receiver_name: 'Người nhận cũ',
        receiver_company_name: null,
        last_used_at: '2026-07-22T10:00:00.000Z',
      },
    ]);
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('LIKE :receiverPhone'), {
      receiverPhone: '%0934455%',
    });
  });

  it('create rejects waybill_code with wrong hub prefix', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    await expect(service.create({ waybill_code: 'ECOHCM1', sender_name: 'A', sender_phone: '1', sender_address: 'HN', receiver_name: 'B', receiver_phone: '2', receiver_address: 'HCM', origin_hub_id: '1', dest_hub_id: '2', weight: 3 }, manager)).rejects.toThrow(BadRequestException);
  });

  it.each(['ECOHAN0', 'ECO-HAN-000', 'ECOHANABC'])('create rejects invalid waybill sequence %s', async (waybillCode) => {
    waybillsRepository.findOne.mockResolvedValue(null);
    await expect(service.create({ waybill_code: waybillCode, sender_name: 'A', sender_phone: '1', sender_address: 'HN', receiver_name: 'B', receiver_phone: '2', receiver_address: 'HCM', origin_hub_id: '1', dest_hub_id: '2', weight: 3 }, manager)).rejects.toThrow(BadRequestException);
  });

  it('create detects a legacy code as duplicate of its contiguous equivalent', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ id: 'legacy', waybill_code: 'ECO-HAN-109602' }));
    await expect(service.create({ waybill_code: 'ECOHAN109602', sender_name: 'A', sender_phone: '1', sender_address: 'HN', receiver_name: 'B', receiver_phone: '2', receiver_address: 'HCM', origin_hub_id: '1', dest_hub_id: '2', weight: 3 }, manager)).rejects.toThrow(ConflictException);
  });

  it('update clears all receiver information when the form sends blank values', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      receiver_name: 'B',
      receiver_phone: '2',
      receiver_address: 'HCM',
    }));

    const result = await service.update('1', {
      receiver_name: ' ',
      receiver_phone: ' ',
      receiver_address: ' ',
    }, manager);

    expect(result.receiver_name).toBeNull();
    expect(result.receiver_phone).toBeNull();
    expect(result.receiver_address).toBeNull();
    expect(result.receiver_info).toBe(' |  | ');
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      action: 'UPDATED',
      changes: expect.objectContaining({
        receiver_name: { old_value: 'B', new_value: null },
        receiver_phone: { old_value: '2', new_value: null },
        receiver_address: { old_value: 'HCM', new_value: null },
      }),
    }));
  });

  it('returns the newest field-level edit history for a manager', async () => {
    const history = [{
      id: '9',
      waybill_id: '1',
      action: 'UPDATED',
      changes: { cod_amount: { old_value: 0, new_value: 500000 } },
      changed_by_name: 'Quản trị viên',
      changed_by: {
        id: 'manager',
        username: 'manager',
        full_name: 'Quản trị viên',
        password_hash: 'must-not-leak',
        hub_id: '1',
      },
      created_at: new Date('2026-08-05T08:00:00.000Z'),
    }];
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    changeLogsRepository.find.mockResolvedValue(history);

    await expect(service.findHistory('1', manager)).resolves.toEqual([expect.objectContaining({
      id: '9',
      changed_by: {
        id: 'manager',
        username: 'manager',
        name: 'Quản trị viên',
        full_name: 'Quản trị viên',
        hub_id: '1',
      },
    })]);
    expect(changeLogsRepository.find).toHaveBeenCalledWith({
      where: { waybill_id: '1' },
      relations: ['changed_by'],
      order: { created_at: 'DESC' },
      take: 100,
    });
  });

  it('update normalizes a legacy waybill code and ignores the same record in duplicate checks', async () => {
    const existing = makeWaybill({
      waybill_code: 'ECO-HAN-7',
      origin_hub: { id: '1', code: 'HAN' },
    });
    waybillsRepository.findOne
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(null);

    await expect(service.update('1', { waybill_code: ' ECO-HAN-7 ' }, manager))
      .resolves.toMatchObject({ waybill_code: 'ECOHAN7' });
    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      id: '1',
      waybill_code: 'ECOHAN7',
    }));
  });

  it('update synchronizes revised bill values to the linked order', async () => {
    const existing = makeWaybill({
      order_id: 'o1',
      sender_name: 'Người gửi cũ',
      sender_phone: '0900000000',
      sender_address: 'Hà Nội',
      receiver_name: 'Người nhận cũ',
      receiver_phone: '0911111111',
      receiver_address: 'Hồ Chí Minh',
      package_count: 154,
      weight: 4125,
      payment_type: 'PP',
      note: 'ma_kh=KH01|content=Hàng cũ',
    });
    waybillsRepository.findOne.mockResolvedValue(existing);

    const result = await service.update('1', {
      sender_name: 'Người gửi mới',
      receiver_company_name: 'Công ty nhận mới',
      receiver_name: 'Người nhận mới',
      receiver_phone: '0988888888',
      receiver_address: 'Thủ Đức, Hồ Chí Minh',
      package_count: 86,
      weight: 4000,
      freight_amount: 120000,
      cod_amount: 500000,
      cc_amount: 120000,
      note: 'ma_kh=KH01|content=Hàng mới',
    }, manager);

    expect(result.package_count).toBe(86);
    expect(ordersService.syncFromWaybill).toHaveBeenCalledWith('o1', expect.objectContaining({
      sender_name: 'Người gửi mới',
      receiver_company_name: 'Công ty nhận mới',
      receiver_name: 'Người nhận mới',
      receiver_phone: '0988888888',
      receiver_address: 'Thủ Đức, Hồ Chí Minh',
      package_count: 86,
      weight: 4000,
      freight_amount: '120000',
      cod_amount: '500000',
      cc_amount: '120000',
      note: 'ma_kh=KH01|content=Hàng mới',
    }));
  });

  it('update reduces an allocated trip split and manifest quantity when package count decreases', async () => {
    const existing = makeWaybill({ package_count: 112, order_id: 'o1' });
    const split = {
      id: 's120',
      waybill_id: '1',
      trip_id: '45',
      package_count: 112,
      created_at: new Date('2026-08-08T10:00:00Z'),
      trip: { id: '45', manifest_id: 'm45' },
    } as WaybillSplitEntity;
    const manifestLink = {
      manifest_id: 'm45',
      waybill_id: '1',
      dispatch_fields: { so_luong: '112', ghi_chu_1: 'Giữ nguyên' },
    } as unknown as ManifestWaybillEntity;
    waybillsRepository.findOne.mockResolvedValue(existing);
    splitsRepository.find.mockResolvedValue([split]);
    manifestWaybillsRepository.find.mockResolvedValue([manifestLink]);

    await service.update('1', { package_count: 86 }, manager);

    expect(splitsRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({ id: 's120', package_count: 86 }),
    ]);
    expect(splitsRepository.delete).not.toHaveBeenCalled();
    expect(manifestWaybillsRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({
        manifest_id: 'm45',
        dispatch_fields: expect.objectContaining({ so_luong: '86', ghi_chu_1: 'Giữ nguyên' }),
      }),
    ]);
  });

  it('update removes excess from the newest allocated split first', async () => {
    const existing = makeWaybill({ package_count: 112 });
    const firstSplit = {
      id: 's1', waybill_id: '1', package_count: 70,
      created_at: new Date('2026-08-08T09:00:00Z'), trip: null,
    } as WaybillSplitEntity;
    const newestSplit = {
      id: 's2', waybill_id: '1', package_count: 42,
      created_at: new Date('2026-08-08T10:00:00Z'), trip: null,
    } as WaybillSplitEntity;
    waybillsRepository.findOne.mockResolvedValue(existing);
    splitsRepository.find.mockResolvedValue([firstSplit, newestSplit]);

    await service.update('1', { package_count: 86 }, manager);

    expect(firstSplit.package_count).toBe(70);
    expect(newestSplit.package_count).toBe(16);
    expect(splitsRepository.save).toHaveBeenCalledWith([newestSplit]);
  });

  it('update persists a mutable destination to the FK, relation, and linked order', async () => {
    const existing = makeWaybill({
      order_id: 'o1',
      dest_hub: { id: '2', code: 'HCM', name: 'Hồ Chí Minh' },
    });
    const danHub = { id: '3', code: 'DAN', name: 'Đà Nẵng', is_active: true };
    waybillsRepository.findOne.mockImplementation(async () => ({ ...existing }));
    hubsRepository.findOne.mockResolvedValue(danHub);

    const result = await service.update('1', { dest_hub_id: '3' }, manager);

    expect(result).toMatchObject({
      dest_hub_id: '3',
      dest_hub: danHub,
    });
    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      id: '1',
      dest_hub_id: '3',
      dest_hub: danHub,
    }));
    expect(transactionOrderRepository.update).toHaveBeenCalledWith(
      { id: 'o1' },
      { dest_hub_id: '3' },
    );
  });

  it('update rejects an inactive destination hub', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      order_id: 'o1',
      dest_hub: { id: '2', code: 'HCM' },
    }));
    hubsRepository.findOne.mockResolvedValue(null);

    await expect(service.update('1', { dest_hub_id: '3' }, manager))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(transactionOrderRepository.update).not.toHaveBeenCalled();
  });

  const setupPlannedDestinationChange = (sharedTrip = true, missingLink = false) => {
    const sourceTrip = {
      id: 't1',
      truck_id: 'truck-1',
      manifest_id: 'm1',
      start_hub_id: '1',
      end_hub_id: '2',
      departure_time: new Date('2026-07-21T01:00:00Z'),
      arrival_time: new Date('2026-07-21T12:00:00Z'),
      expected_arrival_time: new Date('2026-07-21T12:00:00Z'),
      status: TripStatus.PLANNED,
    };
    const sourceManifest = {
      id: 'm1',
      manifest_code: 'BK-HCM',
      origin_hub_id: '1',
      dest_hub_id: '2',
      status: ManifestStatus.ASSIGNED_TO_TRIP,
      trips: [sourceTrip],
    };
    const sourceLink = {
      manifest_id: 'm1',
      waybill_id: '1',
      loading_position: 4,
      loaded_at: new Date('2026-07-20T02:00:00Z'),
      dispatch_fields: { ma_tinh: 'HCM', so_luong: '20', ghi_chu_1: 'Giữ nguyên' },
      manifest: sourceManifest,
    };
    const split = {
      id: 's1',
      waybill_id: '1',
      trip_id: 't1',
      truck_id: 'truck-1',
      package_count: 20,
      loading_position: 4,
      load_status: WaybillSplitLoadStatus.LOADED,
    };
    const existing = makeWaybill({
      order_id: 'o1',
      package_count: 20,
      manifest_id: 'm1',
      trip_id: 't1',
      status: WaybillStatus.MANIFEST_CLOSED,
      current_state: WaybillStatus.MANIFEST_CLOSED,
      dest_hub: { id: '2', code: 'HCM' },
    });
    const danHub = { id: '3', code: 'DAN', name: 'Đà Nẵng', is_active: true };

    waybillsRepository.findOne.mockImplementation(async () => ({ ...existing }));
    waybillsRepository.save.mockImplementation(async (value: any) => {
      Object.assign(existing, value);
      return value;
    });
    hubsRepository.findOne.mockImplementation(async ({ where }: any) => (
      String(where.id) === '3' ? danHub : { id: '2', code: 'HCM', is_active: true }
    ));
    const manifestLinks: any[] = [
      ...(missingLink ? [] : [sourceLink]),
      ...(sharedTrip ? [{ manifest_id: 'm1', waybill_id: 'other' }] : []),
    ];
    manifestWaybillsRepository.find.mockImplementation(async ({ where }: any) => {
      return manifestLinks.filter((link) => (
        where?.waybill_id ? link.waybill_id === where.waybill_id : link.manifest_id === where.manifest_id
      ));
    });
    manifestWaybillsRepository.save.mockImplementation(async (value: any) => {
      if (!manifestLinks.some((link) => link.waybill_id === value.waybill_id)) manifestLinks.push(value);
      return value;
    });
    splitsRepository.find.mockImplementation(async ({ where }: any) => (
      where?.trip_id && sharedTrip
        ? [split, { waybill_id: 'other', trip_id: 't1', package_count: 1 }]
        : [split]
    ));
    tripsRepository.findOne.mockResolvedValue(sourceTrip);
    tripsRepository.find.mockResolvedValue([]);
    manifestsRepository.findOne.mockResolvedValue(sourceManifest);
    manifestsRepository.save.mockImplementation(async (value: any) => {
      if (!value.id) value.id = 'm2';
      return value;
    });
    tripsRepository.save.mockImplementation(async (value: any) => {
      if (!value.id) value.id = 't2';
      return value;
    });

    return { sourceTrip, sourceManifest, sourceLink, split, existing, danHub, manifestLinks };
  };

  it('keeps a destination change on the same planned multi-HUB trip and manifest', async () => {
    const { sourceTrip, sourceManifest, split, danHub } = setupPlannedDestinationChange();

    await expect(service.update('1', { dest_hub_id: '3' }, manager))
      .resolves.toMatchObject({ dest_hub_id: '3', dest_hub: danHub });

    expect(manifestsRepository.create).not.toHaveBeenCalled();
    expect(tripsRepository.create).not.toHaveBeenCalled();
    expect(manifestWaybillsRepository.delete).not.toHaveBeenCalled();
    expect(manifestWaybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      manifest_id: 'm1',
      waybill_id: '1',
      dispatch_fields: expect.objectContaining({ ma_tinh: 'DAN', so_luong: '20', ghi_chu_1: 'Giữ nguyên' }),
    }));
    expect(split).toMatchObject({ trip_id: 't1', truck_id: 'truck-1', package_count: 20 });
    expect(sourceTrip.end_hub_id).toBe('2');
    expect(sourceManifest.dest_hub_id).toBe('2');
    expect(transactionOrderRepository.update).toHaveBeenCalledWith(
      { id: 'o1' },
      { dest_hub_id: '3' },
    );
  });

  it('allows changing the destination back before departure without creating a second trip', async () => {
    const { split, manifestLinks } = setupPlannedDestinationChange();

    await service.update('1', { dest_hub_id: '3' }, manager);
    await expect(service.update('1', { dest_hub_id: '2' }, manager))
      .resolves.toMatchObject({ dest_hub_id: '2', current_state: WaybillStatus.MANIFEST_CLOSED });

    expect(manifestLinks.find((link) => link.waybill_id === '1').dispatch_fields.ma_tinh).toBe('HCM');
    expect(split).toMatchObject({ trip_id: 't1', package_count: 20, load_status: WaybillSplitLoadStatus.LOADED });
    expect(tripsRepository.create).not.toHaveBeenCalled();
    expect(manifestWaybillsRepository.delete).not.toHaveBeenCalled();
  });

  it('repairs a missing manifest link from the planned trip allocation when changing destination', async () => {
    const { split } = setupPlannedDestinationChange(true, true);

    await expect(service.update('1', { dest_hub_id: '3' }, manager))
      .resolves.toMatchObject({ dest_hub_id: '3' });

    expect(manifestWaybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      manifest_id: 'm1', waybill_id: '1', loading_position: 4,
      dispatch_fields: expect.objectContaining({ ma_tinh: 'DAN', so_luong: '20' }),
    }));
    expect(split.trip_id).toBe('t1');
    expect(tripsRepository.create).not.toHaveBeenCalled();
  });

  it('updates the route endpoints when the planned trip contains only the corrected bill', async () => {
    const { sourceTrip, sourceManifest } = setupPlannedDestinationChange(false);

    await service.update('1', { dest_hub_id: '3' }, manager);

    expect(sourceTrip.end_hub_id).toBe('3');
    expect(sourceManifest.dest_hub_id).toBe('3');
    expect(tripsRepository.create).not.toHaveBeenCalled();
  });

  it('counts other split allocations before changing a shared trip endpoint with missing links', async () => {
    const { sourceTrip, sourceManifest } = setupPlannedDestinationChange();
    manifestWaybillsRepository.find.mockImplementation(async ({ where }: any) => (
      where?.waybill_id ? [{ manifest_id: 'm1', waybill_id: '1', manifest: sourceManifest }] : []
    ));

    await service.update('1', { dest_hub_id: '3' }, manager);

    expect(sourceTrip.end_hub_id).toBe('2');
    expect(sourceManifest.dest_hub_id).toBe('2');
  });

  it.each([TripStatus.IN_TRANSIT, TripStatus.ARRIVED, TripStatus.COMPLETED, TripStatus.CANCELLED])(
    'rejects destination changes when the assigned trip is %s even if split status is stale', async (status) => {
      const { sourceTrip } = setupPlannedDestinationChange();
      sourceTrip.status = status;

      await expect(service.update('1', { dest_hub_id: '3' }, manager)).rejects.toBeInstanceOf(ConflictException);

      expect(waybillsRepository.save).not.toHaveBeenCalled();
      expect(manifestWaybillsRepository.save).not.toHaveBeenCalled();
      expect(transactionOrderRepository.update).not.toHaveBeenCalled();
    },
  );

  it('rejects destination changes when waybill transport state is ahead of its planned trip', async () => {
    const { existing } = setupPlannedDestinationChange();
    existing.current_state = WaybillStatus.IN_TRANSIT;
    existing.status = WaybillStatus.IN_TRANSIT;

    await expect(service.update('1', { dest_hub_id: '3' }, manager)).rejects.toBeInstanceOf(ConflictException);

    expect(manifestWaybillsRepository.save).not.toHaveBeenCalled();
    expect(waybillsRepository.save).not.toHaveBeenCalled();
  });

  it('rejects a manifest link that disagrees with the allocated trip', async () => {
    const { sourceTrip } = setupPlannedDestinationChange();
    sourceTrip.manifest_id = 'different-manifest';

    await expect(service.update('1', { dest_hub_id: '3' }, manager)).rejects.toBeInstanceOf(ConflictException);

    expect(manifestWaybillsRepository.save).not.toHaveBeenCalled();
    expect(transactionOrderRepository.update).not.toHaveBeenCalled();
  });

  it('keeps destination changes on a draft manifest separate from physical trips', async () => {
    const { sourceLink, sourceManifest } = setupPlannedDestinationChange();
    sourceManifest.status = ManifestStatus.DRAFT;
    sourceManifest.trips = [];
    splitsRepository.find.mockResolvedValue([]);

    await service.update('1', { dest_hub_id: '3' }, manager);

    expect(manifestsRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      origin_hub_id: '1', dest_hub_id: '3', status: ManifestStatus.DRAFT,
    }));
    expect(tripsRepository.create).not.toHaveBeenCalled();
    expect(manifestWaybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      manifest_id: 'm2', loading_position: sourceLink.loading_position,
      dispatch_fields: expect.objectContaining({ ma_tinh: 'DAN', so_luong: '20' }),
    }));
  });

  it('rejects a destination reroute after a split has departed', async () => {
    const existing = makeWaybill({
      order_id: 'o1',
      status: WaybillStatus.MANIFEST_CLOSED,
      current_state: WaybillStatus.MANIFEST_CLOSED,
    });
    waybillsRepository.findOne.mockImplementation(async () => ({ ...existing }));
    hubsRepository.findOne.mockResolvedValue({ id: '3', code: 'DAN', is_active: true });
    manifestWaybillsRepository.find.mockResolvedValue([]);
    splitsRepository.find.mockResolvedValue([{
      id: 's1',
      waybill_id: '1',
      trip_id: 't1',
      load_status: WaybillSplitLoadStatus.DEPARTED,
    }]);

    await expect(service.update('1', { dest_hub_id: '3' }, manager))
      .rejects.toBeInstanceOf(ConflictException);
    expect(transactionOrderRepository.update).not.toHaveBeenCalled();
  });

  const setupMixedDestinationBulkStack = (truckOverrides: Record<string, any> = {}) => {
    const waybills = {
      w1: makeWaybill({
        id: 'w1',
        waybill_code: 'ECOHAN1',
        current_state: WaybillStatus.IN_WAREHOUSE,
        status: WaybillStatus.IN_WAREHOUSE,
        dest_hub_id: '2',
        origin_hub: { id: '1', code: 'HAN' },
        dest_hub: { id: '2', code: 'HCM' },
      }),
      w2: makeWaybill({
        id: 'w2',
        waybill_code: 'ECOHAN2',
        current_state: WaybillStatus.IN_WAREHOUSE,
        status: WaybillStatus.IN_WAREHOUSE,
        package_count: 3,
        dest_hub_id: '3',
        origin_hub: { id: '1', code: 'HAN' },
        dest_hub: { id: '3', code: 'DAN' },
      }),
    };
    waybillsRepository.findOne.mockImplementation(async ({ where }: any) => (
      waybills[where.id as keyof typeof waybills] ?? null
    ));
    trucksRepository.findOne.mockResolvedValue({
      id: 'truck-1',
      bks: '29A-12345',
      nha_xe: null,
      vendor_id: null,
      vendor: null,
      ...truckOverrides,
    });
    splitsRepository.find.mockResolvedValue([]);
    let splitSequence = 0;
    splitsRepository.save.mockImplementation(async (value: any) => {
      if (!Array.isArray(value) && !value.id) value.id = `s${++splitSequence}`;
      return value;
    });
    let manifestSequence = 0;
    manifestsRepository.save.mockImplementation(async (value: any) => {
      if (!value.id) value.id = `m${++manifestSequence}`;
      return value;
    });
    let tripSequence = 0;
    tripsRepository.save.mockImplementation(async (value: any) => {
      if (!value.id) value.id = `t${++tripSequence}`;
      return value;
    });
    tripsRepository.findOne.mockResolvedValue(null);
  };

  it('bulk stack deterministically allocates shared vendor cost and links a selected vendor to a legacy truck', async () => {
    setupMixedDestinationBulkStack();
    const selectedVendor = { id: 'vendor-1', name: 'Công ty Anh Dũng', status: 'ACTIVE' };
    vendorsService.findOne.mockResolvedValue(selectedVendor);

    const result = await service.bulkStackOntoTruck({
      items: [
        { waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 },
        { waybill_id: 'w2', truck_id: 'truck-1', package_count: 3 },
      ],
      driver_name: ' Nguyễn Văn A ',
      driver_phone: ' 0901234567 ',
      vendor_id: 'vendor-1',
      vendor_cost: 100.01,
    }, manager);

    expect(result.saved_count).toBe(2);
    expect(result.manifests).toEqual([
      expect.objectContaining({ id: 'm1', dest_hub_id: '3', trip_id: 't1', waybill_count: 2 }),
    ]);
    expect(manifestsRepository.create.mock.calls.map(([value]: [any]) => value.dest_hub_id))
      .toEqual(['3']);
    expect(tripsRepository.create.mock.calls.map(([value]: [any]) => value.end_hub_id))
      .toEqual(['3']);
    expect(tripsRepository.create.mock.calls.map(([value]: [any]) => value.driver_name))
      .toEqual(['Nguyễn Văn A']);
    expect(tripsRepository.create.mock.calls.map(([value]: [any]) => value.driver_phone))
      .toEqual(['0901234567']);
    expect(tripsRepository.create.mock.calls.map(([value]: [any]) => value.trip_cost))
      .toEqual(['100.01']);
    expect(tripsRepository.create.mock.calls.map(([value]: [any]) => value.vendor_id))
      .toEqual(['vendor-1']);
    expect(tripsRepository.create.mock.calls.map(([value]: [any]) => value.other_costs))
      .toEqual([null]);
    for (const [tripData] of tripsRepository.create.mock.calls) {
      expect(tripData.expected_arrival_time.getTime()).toBeGreaterThan(tripData.departure_time.getTime());
      expect(tripData.expected_arrival_time.getTime() - tripData.departure_time.getTime())
        .toBe(3 * 24 * 60 * 60 * 1000);
    }
    expect(vendorsService.findOne).toHaveBeenCalledWith('vendor-1');
    expect(trucksRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      vendor_id: 'vendor-1',
      vendor: selectedVendor,
      nha_xe: 'Công ty Anh Dũng',
    }));
    expect(vendorsService.addPayableDebt).toHaveBeenCalledTimes(1);
    expect(vendorsService.addPayableDebt).toHaveBeenNthCalledWith(
      1, 'vendor-1', 100.01, 't1', expect.stringContaining('Chi phí chuyến #t1'), expect.anything(),
    );
    expect(vendorsService.resolveDefaultVendorId).not.toHaveBeenCalled();
    expect(vendorsService.addPayableDebt.mock.invocationCallOrder[0])
      .toBeGreaterThan(tripsRepository.save.mock.invocationCallOrder[0]);
    expect(manifestWaybillsRepository.save).toHaveBeenCalledTimes(1);
  });

  it('bulk stack một phần giữ số kiện còn lại trong tồn kho', async () => {
    setupMixedDestinationBulkStack();
    const partialWaybill = makeWaybill({
      id: 'w1',
      waybill_code: 'ECOHAN138',
      package_count: 138,
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      origin_hub: { id: '1', code: 'HAN' },
      dest_hub: { id: '2', code: 'HCM' },
    });
    waybillsRepository.findOne.mockResolvedValue(partialWaybill);

    await service.bulkStackOntoTruck({
      items: [{ waybill_id: 'w1', truck_id: 'truck-1', package_count: 38 }],
    }, manager);

    expect(partialWaybill.current_state).toBe(WaybillStatus.IN_WAREHOUSE);
    expect(partialWaybill.status).toBe(WaybillStatus.IN_WAREHOUSE);
    expect(waybillsRepository.save).not.toHaveBeenCalled();
    expect(manifestWaybillsRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({ dispatch_fields: expect.objectContaining({ so_luong: '38' }) }),
    ]);
  });

  it('bulk stack cho phép chọn NCC khi chưa có biển số xe', async () => {
    setupMixedDestinationBulkStack();
    vendorsService.findOne.mockResolvedValue({ id: 'vendor-1', name: 'Xe lẻ', status: 'ACTIVE' });

    await service.bulkStackOntoTruck({
      items: [{ waybill_id: 'w1', package_count: 1 }],
      vendor_id: 'vendor-1',
      departure_time: new Date('2025-08-07T01:00:00Z'),
    }, manager);

    expect(splitsRepository.create).toHaveBeenCalledWith(expect.objectContaining({ truck_id: null, carrier_label: 'Xe lẻ' }));
    expect(tripsRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      truck_id: null,
      vendor_id: 'vendor-1',
      departure_time: new Date('2025-08-07T01:00:00Z'),
    }));
  });

  it('bulk stack keeps shared vendor cost allocation stable when selection order is reversed', async () => {
    const selectedVendor = { id: 'vendor-1', name: 'Công ty Anh Dũng', status: 'ACTIVE' };
    setupMixedDestinationBulkStack({ vendor_id: 'vendor-1', vendor: selectedVendor });
    vendorsService.findOne.mockResolvedValue(selectedVendor);

    await service.bulkStackOntoTruck({
      items: [
        { waybill_id: 'w2', truck_id: 'truck-1', package_count: 3 },
        { waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 },
      ],
      vendor_id: 'vendor-1',
      vendor_cost: 100.01,
    }, manager);

    const costByDestination = Object.fromEntries(
      tripsRepository.create.mock.calls.map(([value]: [any]) => [value.end_hub_id, Number(value.trip_cost)]),
    );
    expect(costByDestination).toEqual({ '2': 100.01 });
    expect(Object.values(costByDestination).reduce((sum, cost) => sum + cost, 0)).toBeCloseTo(100.01, 2);
    expect(vendorsService.addPayableDebt.mock.calls.map(([, amount, tripId]: [string, number, string]) => [amount, tripId]))
      .toEqual([[100.01, 't1']]);
  });

  it('bulk stack keeps legacy line vendor costs local to their destination group', async () => {
    const vendor = { id: 'vendor-1', name: 'Công ty Anh Dũng', status: 'ACTIVE' };
    setupMixedDestinationBulkStack({ vendor_id: 'vendor-1', vendor });

    await service.bulkStackOntoTruck({
      items: [
        { waybill_id: 'w2', truck_id: 'truck-1', package_count: 3, vendor_cost: 20.25 },
        { waybill_id: 'w1', truck_id: 'truck-1', package_count: 1, vendor_cost: 10.1 },
      ],
    }, manager);

    const costByDestination = Object.fromEntries(
      tripsRepository.create.mock.calls.map(([value]: [any]) => [value.end_hub_id, Number(value.trip_cost)]),
    );
    expect(costByDestination).toEqual({ '2': 30.35 });
    expect(vendorsService.addPayableDebt.mock.calls.map(([vendorId, amount, tripId]: [string, number, string]) => [vendorId, amount, tripId]))
      .toEqual([['vendor-1', 30.35, 't1']]);
  });

  it('bulk stack rejects shared vendor cost across multiple trucks', async () => {
    await expect(service.bulkStackOntoTruck({
      items: [
        { waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 },
        { waybill_id: 'w2', truck_id: 'truck-2', package_count: 1 },
      ],
      vendor_cost: 100,
    }, manager)).rejects.toBeInstanceOf(BadRequestException);

    expect(trucksRepository.findOne).not.toHaveBeenCalled();
    expect(splitsRepository.save).not.toHaveBeenCalled();
  });

  it('bulk stack rejects duplicate waybills before reading or mutating repositories', async () => {
    await expect(service.bulkStackOntoTruck({
      items: [
        { waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 },
        { waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 },
      ],
    }, manager)).rejects.toBeInstanceOf(BadRequestException);

    expect(vendorsService.findOne).not.toHaveBeenCalled();
    expect(trucksRepository.findOne).not.toHaveBeenCalled();
    expect(waybillsRepository.findOne).not.toHaveBeenCalled();
    expect(splitsRepository.find).not.toHaveBeenCalled();
    expect(splitsRepository.save).not.toHaveBeenCalled();
    expect(tripsRepository.save).not.toHaveBeenCalled();
  });

  it('keeps an existing trip assignment and repairs its missing manifest link when saving splits', async () => {
    const waybill = makeWaybill({
      id: '909',
      waybill_code: 'ECOHAN109728',
      package_count: 94,
      current_state: WaybillStatus.MANIFEST_CLOSED,
      status: WaybillStatus.MANIFEST_CLOSED,
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    splitsRepository.find.mockResolvedValue([{
      id: '961',
      waybill_id: '909',
      trip_id: '166',
      truck_id: '125',
      package_count: 94,
      loading_position: 3,
      load_status: WaybillSplitLoadStatus.LOADED,
    }]);
    tripsRepository.findOne.mockResolvedValue({
      id: '166',
      manifest_id: '149',
      truck_id: '125',
      truck: { id: '125', license_plate: 'XE GHÉP THẮNG LỢI' },
    });
    trucksRepository.findOne.mockResolvedValue({ id: '125', license_plate: 'XE GHÉP THẮNG LỢI' });
    manifestWaybillsRepository.findOne.mockResolvedValue(null);
    manifestWaybillsRepository.find.mockResolvedValue([
      { manifest_id: '149', waybill_id: '892', loading_position: 1 },
      { manifest_id: '149', waybill_id: '907', loading_position: 2 },
    ]);
    jest.spyOn(service, 'getPackageSplits').mockResolvedValue({ repaired: true } as any);

    await service.savePackageSplits('909', {
      splits: [{
        id: '961',
        truck_id: '125',
        package_count: 94,
        loading_position: 3,
        load_status: WaybillSplitLoadStatus.LOADED,
      }],
    }, manager);

    expect(splitsRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({ trip_id: '166', truck_id: '125', package_count: 94 }),
    ]);
    expect(manifestWaybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      manifest_id: '149',
      waybill_id: '909',
      loading_position: 3,
      dispatch_fields: expect.objectContaining({ so_luong: '94' }),
    }));
  });

  it('bulk stack stops when package allocation changes after the waybill lock is acquired', async () => {
    setupMixedDestinationBulkStack();
    splitsRepository.find
      .mockReset()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'other-split', waybill_id: 'w1', package_count: 1 }]);

    await expect(service.bulkStackOntoTruck({
      items: [{ waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 }],
    }, manager)).rejects.toBeInstanceOf(ConflictException);

    expect(splitsRepository.save).not.toHaveBeenCalled();
    expect(manifestsRepository.save).not.toHaveBeenCalled();
    expect(tripsRepository.save).not.toHaveBeenCalled();
  });

  it('bulk stack rejects an explicit vendor that conflicts with the truck vendor', async () => {
    setupMixedDestinationBulkStack({ vendor_id: 'vendor-existing' });
    vendorsService.findOne.mockResolvedValue({ id: 'vendor-selected', name: 'NCC mới', status: 'ACTIVE' });

    await expect(service.bulkStackOntoTruck({
      items: [{ waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 }],
      vendor_id: 'vendor-selected',
      vendor_cost: 100,
    }, manager)).rejects.toBeInstanceOf(BadRequestException);

    expect(trucksRepository.save).not.toHaveBeenCalled();
    expect(splitsRepository.save).not.toHaveBeenCalled();
    expect(tripsRepository.save).not.toHaveBeenCalled();
    expect(vendorsService.addPayableDebt).not.toHaveBeenCalled();
  });

  it('bulk stack does not persist a vendor link until every waybill passes pre-validation', async () => {
    setupMixedDestinationBulkStack();
    vendorsService.findOne.mockResolvedValue({ id: 'vendor-1', name: 'NCC mới', status: 'ACTIVE' });
    waybillsRepository.findOne
      .mockReset()
      .mockResolvedValueOnce(makeWaybill({ id: 'w1', waybill_code: 'ECOHAN1', current_state: WaybillStatus.IN_WAREHOUSE, status: WaybillStatus.IN_WAREHOUSE }))
      .mockResolvedValueOnce(null);

    await expect(service.bulkStackOntoTruck({
      items: [
        { waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 },
        { waybill_id: 'missing', truck_id: 'truck-1', package_count: 1 },
      ],
      vendor_id: 'vendor-1',
    }, manager)).rejects.toThrow('Waybill missing not found');

    expect(trucksRepository.save).not.toHaveBeenCalled();
    expect(splitsRepository.save).not.toHaveBeenCalled();
    expect(tripsRepository.save).not.toHaveBeenCalled();
  });

  it('bulk stack rejects an explicitly selected inactive vendor', async () => {
    vendorsService.findOne.mockResolvedValue({ id: 'vendor-inactive', name: 'NCC nghỉ', status: 'INACTIVE' });

    await expect(service.bulkStackOntoTruck({
      items: [{ waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 }],
      vendor_id: 'vendor-inactive',
      vendor_cost: 100,
    }, manager)).rejects.toBeInstanceOf(BadRequestException);

    expect(trucksRepository.findOne).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: 'shared root cost',
      payload: {
        items: [{ waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 }],
        vendor_cost: 100,
      },
    },
    {
      label: 'legacy line cost',
      payload: {
        items: [{ waybill_id: 'w1', truck_id: 'truck-1', package_count: 1, vendor_cost: 100 }],
      },
    },
  ])('bulk stack rejects $label from non-manager before financial mutation', async ({ payload }) => {
    await expect(service.bulkStackOntoTruck(payload, warehouse))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(vendorsService.findOne).not.toHaveBeenCalled();
    expect(trucksRepository.findOne).not.toHaveBeenCalled();
    expect(waybillsRepository.findOne).not.toHaveBeenCalled();
    expect(splitsRepository.save).not.toHaveBeenCalled();
    expect(tripsRepository.save).not.toHaveBeenCalled();
    expect(vendorsService.addPayableDebt).not.toHaveBeenCalled();
  });

  it('bulk stack allows an operational vendor link for warehouse users without exposing vendor cost', async () => {
    setupMixedDestinationBulkStack();
    vendorsService.findOne.mockResolvedValue({ id: 'vendor-1', name: 'NCC vận tải', status: 'ACTIVE' });

    const result = await service.bulkStackOntoTruck({
      items: [{ waybill_id: 'w1', truck_id: 'truck-1', package_count: 1 }],
      vendor_id: 'vendor-1',
    }, warehouse);

    expect(trucksRepository.save).toHaveBeenCalledWith(expect.objectContaining({ vendor_id: 'vendor-1' }));
    expect(result.items[0]).not.toHaveProperty('vendor_cost');
    expect(vendorsService.addPayableDebt).not.toHaveBeenCalled();
  });

  it('preview next code uses independent hub prefix sequence', async () => {
    const qb = createQueryBuilder();
    qb.getRawOne.mockResolvedValue({ maxSeq: '7' });
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    waybillsRepository.findOne.mockResolvedValue(null);

    await expect(service.previewNextWaybillCode('1', warehouse)).resolves.toEqual({ waybill_code: 'ECOHAN8' });
    expect(qb.setParameters).toHaveBeenCalledWith({ codePattern: '^ECO-?HAN-?[0-9]+$', codeReplacePattern: '^ECO-?HAN-?' });
  });

  it('create blocks missing or inactive hub', async () => {
    hubsRepository.findOne.mockResolvedValueOnce(null);
    await expect(service.create({ waybill_code: 'ECOHAN1', sender_name: 'A', sender_phone: '1', sender_address: 'HN', receiver_name: 'B', receiver_phone: '2', receiver_address: 'HCM', origin_hub_id: '1', dest_hub_id: '2', weight: 3 }, manager)).rejects.toThrow(BadRequestException);
  });

  it('findAll applies keyword/status/hub/priority/date filters', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    await service.findAll({ keyword: 'ECO', status: WaybillStatus.RECEIVED, origin_hub_id: '1', dest_hub_id: '2', priority: WaybillPriority.HIGH, from_date: '2026-01-01', to_date: '2026-01-31', sent_from: '2025-12-31', sent_to: '2026-01-15' }, manager);
    expect(qb.andWhere).toHaveBeenCalledWith('waybill.current_state IN (:...statuses)', { statuses: [WaybillStatus.RECEIVED] });
    expect(qb.andWhere).toHaveBeenCalledWith('waybill.origin_hub_id = :originHubId', { originHubId: '1' });
    expect(qb.andWhere).toHaveBeenCalledWith('waybill.priority IN (:...priorities)', { priorities: [WaybillPriority.HIGH] });
    expect(qb.andWhere).toHaveBeenCalledWith('waybill.sent_date >= :sentFrom', { sentFrom: '2025-12-31' });
    expect(qb.andWhere).toHaveBeenCalledWith('waybill.sent_date <= :sentTo', { sentTo: '2026-01-15' });
  });

  it.each(['ECOHAN108962', 'ECO-HAN-108962'])(
    'findAll matches both legacy and contiguous bill codes for keyword %s',
    async (keyword) => {
      const qb = createQueryBuilder();
      waybillsRepository.createQueryBuilder.mockReturnValue(qb);

      await service.findAll({ keyword }, manager);

      const inner = evaluateFirstBrackets(qb);
      expect(inner.orWhere).toHaveBeenCalledWith(
        `REGEXP_REPLACE(UPPER(waybill.waybill_code), '[-[:space:]]+', '', 'g') ILIKE :normalizedWaybillKeyword`,
        { normalizedWaybillKeyword: '%ECOHAN108962%' },
      );
    },
  );

  it('findAll keeps ordinary keyword search unchanged', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    await service.findAll({ keyword: 'Nguyen Van A' }, manager);

    const inner = evaluateFirstBrackets(qb);
    expect(inner.where).toHaveBeenCalledWith(
      'waybill.waybill_code ILIKE :keyword',
      { keyword: '%Nguyen Van A%' },
    );
    expect(inner.orWhere.mock.calls.some(([condition]) => String(condition).includes('REGEXP_REPLACE'))).toBe(false);
  });

  it('findAll searches contact, customer, and goods data across the whole bill', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    await service.findAll({ keyword: '0934 455-122' }, manager);

    const inner = evaluateFirstBrackets(qb);
    const keyword = { keyword: '%0934 455-122%' };
    expect(inner.orWhere).toHaveBeenCalledWith('waybill.sender_phone ILIKE :keyword', keyword);
    expect(inner.orWhere).toHaveBeenCalledWith('waybill.receiver_phone ILIKE :keyword', keyword);
    expect(inner.orWhere).toHaveBeenCalledWith('waybill.noi_dung ILIKE :keyword', keyword);
    expect(inner.orWhere).toHaveBeenCalledWith('waybill.ma_kh ILIKE :keyword', keyword);
    expect(inner.orWhere).toHaveBeenCalledWith('"order".sender_name ILIKE :keyword', keyword);
    expect(inner.orWhere).toHaveBeenCalledWith('"order".receiver_company_name ILIKE :keyword', keyword);
    expect(inner.orWhere).toHaveBeenCalledWith(
      `REGEXP_REPLACE(CONCAT_WS('', waybill.sender_phone, waybill.receiver_phone, waybill.sender_info, waybill.receiver_info, "order".sender_phone, "order".receiver_phone), '[^0-9]+', '', 'g') LIKE :normalizedPhoneKeyword`,
      { normalizedPhoneKeyword: '%0934455122%' },
    );
  });

  it('cash voucher search matches bill codes across legacy and contiguous formats', async () => {
    const qb = createQueryBuilder();
    cashVouchersRepository.createQueryBuilder.mockReturnValue(qb);

    await service.searchCashVouchers({ keyword: 'ECOHAN108962' }, manager);

    const inner = evaluateFirstBrackets(qb);
    expect(inner.orWhere).toHaveBeenCalledWith(
      `REGEXP_REPLACE(UPPER(voucher.waybill_code), '[-[:space:]]+', '', 'g') ILIKE :normalizedWaybillKeyword`,
      { normalizedWaybillKeyword: '%ECOHAN108962%' },
    );
    expect(inner.orWhere).toHaveBeenCalledWith(
      `REGEXP_REPLACE(UPPER(waybill.waybill_code), '[-[:space:]]+', '', 'g') ILIKE :normalizedWaybillKeyword`,
      { normalizedWaybillKeyword: '%ECOHAN108962%' },
    );
  });

  it('user hub only sees waybills in assigned hub scope', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    await service.findAll({}, warehouse);
    expect(qb.andWhere).toHaveBeenCalled();
  });

  it('user assigned to multiple hubs is scoped to every assigned hub', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    await service.findAll({}, { ...warehouse, hub_ids: ['1', '2'] } as any);

    const inner = evaluateFirstBrackets(qb);
    expect(inner.where).toHaveBeenCalledWith(
      'waybill.origin_hub_id IN (:...assignedHubIds)',
      { assignedHubIds: ['1', '2'] },
    );
    expect(inner.orWhere).toHaveBeenCalledWith(
      'waybill.dest_hub_id IN (:...assignedHubIds)',
      { assignedHubIds: ['1', '2'] },
    );
  });

  it('releases only package splits that are not attached to a trip', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
    }));
    splitsRepository.find.mockResolvedValue([
      { id: 'split-orphan', waybill_id: '1', trip_id: null, truck_id: 'truck-1' },
    ]);

    await expect(service.releaseUnassignedPackageSplits('1', warehouse)).resolves.toEqual({ released_count: 1 });

    expect(splitsRepository.delete).toHaveBeenCalledWith({ id: expect.any(Object) });
  });

  it('does not release a waybill when there is no orphan package split', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
    }));
    splitsRepository.find.mockResolvedValue([]);

    await expect(service.releaseUnassignedPackageSplits('1', warehouse)).rejects.toThrow(BadRequestException);
    expect(splitsRepository.delete).not.toHaveBeenCalled();
  });

  it('create stores up to four normalized bill images', async () => {
    waybillsRepository.findOne.mockResolvedValue(null);
    const result = await service.create({
      waybill_code: 'ECOHAN109603',
      sender_name: 'A',
      sender_phone: '1',
      sender_address: 'HN',
      receiver_name: 'B',
      receiver_phone: '2',
      receiver_address: 'HCM',
      origin_hub_id: '1',
      dest_hub_id: '2',
      weight: 3,
      delivery_photo_url: ' https://example.com/1.jpg | https://example.com/2.jpg ',
    }, manager);
    expect(result.delivery_photo_url).toBe('https://example.com/1.jpg|https://example.com/2.jpg');
  });

  it('inventory combines summary queries and loads only split allocation fields for pending rows', async () => {
    const qb = createQueryBuilder();
    qb.getRawOne.mockResolvedValue({ total_waybills: '1', total_freight: '120000' });
    qb.getMany.mockResolvedValue([makeWaybill({ package_count: 3, freight_amount: 120000 })]);
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    splitsRepository.find.mockResolvedValue([{ id: 's1', waybill_id: '1', package_count: 1 }]);

    const result = await service.getInventoryTripLines(
      { page: 1, limit: 10, only_incomplete_split: '1' },
      manager,
    );

    expect(qb.addSelect).toHaveBeenCalledWith(
      'COALESCE(SUM(COALESCE(waybill.freight_amount, waybill.cost_amount, 0)), 0)',
      'total_freight',
    );
    expect(splitsRepository.find).toHaveBeenCalledWith({
      select: { id: true, waybill_id: true, package_count: true },
      where: expect.any(Object),
    });
    expect(result.meta).toMatchObject({ total_waybills: 1, total_freight: 120000 });
    expect(result.items[0]).toMatchObject({ remaining_packages: 2, trip_package_count: 2 });
    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('waybill.current_hub', 'current_hub');
    expect(qb.andWhere).toHaveBeenCalledWith(
      'waybill.current_state IN (:...statuses)',
      { statuses: expect.arrayContaining([WaybillStatus.IN_TRANSIT]) },
    );
  });

  it('bounds list rows and split loading to the requested page while preserving global totals', async () => {
    const qb = createQueryBuilder();
    qb.getRawOne.mockResolvedValue({ total_waybills: '10000', total_freight: '1200000000' });
    qb.getMany.mockResolvedValue([makeWaybill({ id: '26' }), makeWaybill({ id: '27' })]);
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getInventoryTripLines({ list_scope: 'all_orders', page: 2, limit: 25, sort_by: 'sent_date' }, manager);

    expect(qb.offset).toHaveBeenCalledWith(25);
    expect(qb.limit).toHaveBeenCalledWith(25);
    expect(qb.skip).not.toHaveBeenCalled();
    expect(qb.orderBy).toHaveBeenCalledWith('waybill.sent_date', 'DESC', 'NULLS LAST');
    expect(qb.addOrderBy).toHaveBeenCalledWith('waybill.id', 'DESC');
    expect(result.items.map((item) => item.id)).toEqual(['26', '27']);
    expect(result.meta).toMatchObject({ total_waybills: 10000, total_pages: 400, page: 2, limit: 25, total_freight: 1200000000 });
    expect(splitsRepository.find).toHaveBeenCalledWith(expect.objectContaining({
      where: { waybill_id: In(['26', '27']) },
    }));
  });

  it('does not aggregate or expose freight totals for warehouse staff', async () => {
    const qb = createQueryBuilder();
    qb.getRawOne.mockResolvedValue({ total_waybills: '10000' });
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getInventoryTripLines({ list_scope: 'all_orders' }, warehouse);

    expect(qb.addSelect).not.toHaveBeenCalled();
    expect(result.meta.total_freight).toBeUndefined();
    expect(result.items[0].cost_amount).toBeUndefined();
  });

  it('filters vendor assignments using EXISTS so multiple splits cannot duplicate page rows or freight', async () => {
    const qb = createQueryBuilder();
    qb.getRawOne.mockResolvedValue({ total_waybills: '1', total_freight: '120000' });
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getInventoryTripLines({ list_scope: 'all_orders', vendor_id: '9' }, manager);

    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('OR EXISTS ('), { vendorId: '9' });
    expect(qb.leftJoin).not.toHaveBeenCalledWith('waybill_splits', 'vendor_split', expect.anything());
    expect(qb.getRawOne).toHaveBeenCalledTimes(1);
    expect(result.meta.total_freight).toBe(120000);
  });

  it('inventory uses the revised waybill package count when the linked order is stale', async () => {
    const qb = createQueryBuilder();
    qb.getMany.mockResolvedValue([makeWaybill({
      package_count: 86,
      order: { id: 'o1', package_count: 154 },
    })]);
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    splitsRepository.find.mockResolvedValue([]);

    const result = await service.getInventoryTripLines(
      { page: 1, limit: 10, only_incomplete_split: '1' },
      manager,
    );

    expect(result.items[0]).toMatchObject({
      package_count: 86,
      remaining_packages: 86,
      trip_package_count: 86,
      order_total_packages: 86,
    });
  });

  it('all-orders does not silently limit a manager to the assigned hub', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    await service.getInventoryTripLines({ list_scope: 'all_orders' }, manager);

    expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('waybill.last_mile_driver', 'last_mile_driver');

    expect(qb.andWhere).not.toHaveBeenCalledWith(
      'COALESCE(waybill.current_hub_id, waybill.origin_hub_id) IN (:...hubIds)',
      { hubIds: ['1'] },
    );
  });

  it('all-orders shows warehouse staff bills from every hub', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    await service.getInventoryTripLines({ list_scope: 'all_orders' }, warehouse);

    expect(qb.andWhere).not.toHaveBeenCalledWith(
      'COALESCE(waybill.current_hub_id, waybill.origin_hub_id) IN (:...hubIds)',
      { hubIds: ['1'] },
    );
  });

  it('all-inventory shows addable stock from every hub without including final statuses', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    await service.getInventoryTripLines({ list_scope: 'all_inventory', only_incomplete_split: '1' }, warehouse);

    expect(qb.andWhere).not.toHaveBeenCalledWith(
      'COALESCE(waybill.current_hub_id, waybill.origin_hub_id) IN (:...hubIds)',
      { hubIds: ['1'] },
    );
    const statusCall = qb.andWhere.mock.calls.find((call: any[]) => call[0] === 'waybill.current_state IN (:...statuses)');
    expect(statusCall?.[1]?.statuses).toEqual(expect.arrayContaining([WaybillStatus.IN_WAREHOUSE, WaybillStatus.IN_TRANSIT]));
    expect(statusCall?.[1]?.statuses).not.toEqual(expect.arrayContaining([WaybillStatus.DELIVERED, WaybillStatus.CANCELLED]));
  });

  it('all-orders includes cancelled bills and keeps pagination order stable by creation time', async () => {
    const qb = createQueryBuilder();
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);

    await service.getInventoryTripLines({ list_scope: 'all_orders' }, manager);

    expect(qb.andWhere).toHaveBeenCalledWith(
      'waybill.current_state IN (:...statuses)',
      { statuses: expect.arrayContaining([WaybillStatus.CANCELLED]) },
    );
    expect(qb.orderBy).toHaveBeenCalledWith('waybill.created_at', 'DESC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('waybill.id', 'DESC');
  });

  it('all-orders keeps one bill row and exposes every split trip with its package count and status', async () => {
    const qb = createQueryBuilder();
    qb.getMany.mockResolvedValue([makeWaybill({ package_count: 187 })]);
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    splitsRepository.find.mockResolvedValue([
      {
        id: 's41', waybill_id: '1', trip_id: '41', package_count: 127,
        trip: {
          id: '41', manifest_id: '141', status: TripStatus.COMPLETED, departure_time: new Date('2026-08-06T01:00:00Z'),
          truck: { bks: '15H-29078' },
        },
      },
      {
        id: 's46', waybill_id: '1', trip_id: '46', package_count: 60,
        expected_arrival_at: new Date('2026-08-08T11:00:00Z'),
        trip: {
          manual_license_plate: '29E-078.04', vendor: { name: 'NCC A' },
          expected_arrival_time: new Date('2026-08-08T12:00:00Z'),
          id: '46', manifest_id: '146', status: TripStatus.IN_TRANSIT, departure_time: new Date('2026-08-08T01:00:00Z'),
          truck: null,
        },
      },
    ]);
    const assignments = [{ waybill_id: '1', run_id: '335', task_key: 'split:old', status: 'HANDED_OVER' },
      { waybill_id: '1', run_id: '343', task_key: 'split:s41', status: 'DELIVERED' }];
    dataSource.query.mockResolvedValueOnce(assignments);

    const result = await service.getInventoryTripLines({ list_scope: 'all_orders' }, manager);
    expect(result.items[0]).toMatchObject({ delivery_runs: assignments });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      remaining_packages: 0,
      trip_history: [
        expect.objectContaining({ trip_id: '41', manifest_id: '141', package_count: 127, license_plate: '15H-29078', status: TripStatus.COMPLETED }),
        expect.objectContaining({ trip_id: '46', manifest_id: '146', package_count: 60, license_plate: '29E-078.04', carrier_label: 'NCC A', expected_arrival_time: new Date('2026-08-08T11:00:00Z'), status: TripStatus.IN_TRANSIT }),
      ],
    });
  });

  it('receive transitions RECEIVED to IN_WAREHOUSE', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    trucksRepository.findOne.mockResolvedValue({
      id: 'truck-1',
      bks: '29H-123.45',
      license_plate: '29H-123.45',
      vendor_id: null,
      driver_id: 'driver-1',
      driver: { id: 'driver-1', full_name: 'Toàn', role_mask: Roles.DRIVER, is_active: true },
    });
    const result = await service.receive('1', {
      intake_method: WarehouseIntakeMethod.INTERNAL,
      truck_id: 'truck-1',
      note: 'Hàng nguyên đai',
    }, warehouse);
    expect(result.status).toBe(WaybillStatus.IN_WAREHOUSE);
    expect(result.received_by).toBe(warehouse.id);
    expect(result).toMatchObject({
      warehouse_intake_method: WarehouseIntakeMethod.INTERNAL,
      warehouse_intake_license_plate: '29H-123.45',
      warehouse_intake_driver_name: 'Toàn',
      warehouse_intake_note: 'Hàng nguyên đai',
      xe_lay: 'Xe nội bộ - BKS 29H-123.45 - lái xe Toàn',
    });
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'WAREHOUSE_RECEIVED' }));
  });

  it('receive accepts customer drop-off without a photo or vehicle', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ delivery_photo_url: 'https://example.com/bill.jpg' }));
    const result = await service.receive('1', {
      intake_method: WarehouseIntakeMethod.CUSTOMER_DROPOFF,
    }, warehouse);
    expect(result).toMatchObject({
      status: WaybillStatus.IN_WAREHOUSE,
      warehouse_intake_method: WarehouseIntakeMethod.CUSTOMER_DROPOFF,
      delivery_photo_url: 'https://example.com/bill.jpg',
      xe_lay: 'Khách mang đến',
    });
  });

  it('corrects warehouse intake details without changing status or received time', async () => {
    const receivedAt = new Date('2026-08-21T08:00:00+07:00');
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      status: WaybillStatus.MANIFEST_CLOSED,
      current_state: WaybillStatus.MANIFEST_CLOSED,
      received_at: receivedAt,
      current_hub_id: '2',
      warehouse_intake_method: WarehouseIntakeMethod.CUSTOMER_DROPOFF,
      xe_lay: 'Khách mang đến',
    }));
    trucksRepository.findOne.mockResolvedValue({
      id: 'truck-1',
      bks: '29H-123.45',
      license_plate: '29H-123.45',
      vendor_id: null,
      driver_id: null,
      driver: null,
    });

    const result = await service.updateWarehouseIntake('1', {
      intake_method: WarehouseIntakeMethod.INTERNAL,
      truck_id: 'truck-1',
      note: 'A Hà đi bốc',
    }, warehouse);

    expect(result).toMatchObject({
      status: WaybillStatus.MANIFEST_CLOSED,
      current_state: WaybillStatus.MANIFEST_CLOSED,
      received_at: receivedAt,
      warehouse_intake_method: WarehouseIntakeMethod.INTERNAL,
      warehouse_intake_license_plate: '29H-123.45',
      warehouse_intake_note: 'A Hà đi bốc',
      xe_lay: 'Xe nội bộ - BKS 29H-123.45',
    });
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'WAREHOUSE_INTAKE_UPDATED' }));
  });

  it('does not correct intake details before the waybill is received', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());

    await expect(service.updateWarehouseIntake('1', {
      intake_method: WarehouseIntakeMethod.CUSTOMER_DROPOFF,
    }, warehouse)).rejects.toThrow('Vận đơn chưa được xác nhận nhập kho');
  });

  it('hides pricing changes from warehouse history while preserving the operator account', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    changeLogsRepository.find.mockResolvedValue([{
      id: '10',
      waybill_id: '1',
      action: 'UPDATED',
      changes: {
        receiver_name: { old_value: 'A', new_value: 'B' },
        freight_amount: { old_value: 100000, new_value: 120000 },
        last_mile_cost_amount: { old_value: 0, new_value: 50000 },
        cod_amount: { old_value: 0, new_value: 200000 },
        cod_reconciliation_note: { old_value: null, new_value: 'Nội dung thu tiền' },
      },
      changed_by_id: manager.id,
      changed_by_name: 'Quản trị viên',
      changed_by: { id: manager.id, username: 'manager', full_name: 'Quản trị viên', hub_id: '1' },
      created_at: new Date('2026-08-05T08:00:00.000Z'),
    }]);

    await expect(service.findHistory('1', warehouse)).resolves.toEqual([
      expect.objectContaining({
        changes: { receiver_name: { old_value: 'A', new_value: 'B' } },
        changed_by: expect.objectContaining({ username: 'manager', full_name: 'Quản trị viên' }),
      }),
    ]);
  });

  it('receive blocks wrong status', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.IN_WAREHOUSE, current_state: WaybillStatus.IN_WAREHOUSE }));
    await expect(service.receive('1', { intake_method: WarehouseIntakeMethod.INTERNAL }, warehouse)).rejects.toThrow(BadRequestException);
  });

  it('recovers only the active legacy COD confirmation note from its voucher', async () => {
    const confirmedAt = new Date('2026-09-29T08:35:31.000Z');
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ cod_reconciled_at: confirmedAt }));
    changeLogsRepository.find.mockResolvedValue([
      { id: 'new', action: 'COD_RECONCILED', changes: { cod_reconciled_at: { old_value: null, new_value: confirmedAt.toISOString() } } },
      { id: 'old', action: 'COD_RECONCILED', changes: { cod_reconciled_at: { old_value: null, new_value: '2026-09-28T08:35:31.000Z' } } },
    ]);
    cashVouchersRepository.findOne.mockResolvedValue({ note: 'Thu COD tháng 9\nĐã kiểm tra' });
    const history = await service.findHistory('1', accountant);
    expect(history[0].changes.cod_reconciliation_note).toEqual({ old_value: null, new_value: 'Thu COD tháng 9\nĐã kiểm tra' });
    expect(history[1].changes.cod_reconciliation_note).toBeUndefined();
  });

  it('preserves audited COD notes and does not restore notes after reversal', async () => {
    const log = { id: 'old', action: 'COD_RECONCILED', changes: { cod_reconciliation_note: { old_value: null, new_value: 'Ghi chú lúc xác nhận' } } };
    changeLogsRepository.find.mockResolvedValue([log]);
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ cod_reconciled_at: null }));
    const history = await service.findHistory('1', accountant);
    expect(history[0].changes.cod_reconciliation_note.new_value).toBe('Ghi chú lúc xác nhận');
    expect(cashVouchersRepository.findOne).not.toHaveBeenCalled();
  });

  it('updateStatus cannot bypass warehouse intake details', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    await expect(service.updateStatus('1', { status: WaybillStatus.IN_WAREHOUSE }, warehouse)).rejects.toThrow(BadRequestException);
  });

  it('updateStatus blocks skipped transition', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    await expect(service.updateStatus('1', { status: WaybillStatus.IN_TRANSIT }, warehouse)).rejects.toThrow(BadRequestException);
  });

  it('updatePhotos works without changing logistics status', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      status: WaybillStatus.IN_TRANSIT,
      current_state: WaybillStatus.IN_TRANSIT,
      manifest_id: 'm1',
    }));
    const result = await service.updatePhotos('1', {
      delivery_photo_url: 'https://example.com/1.jpg|https://example.com/2.jpg',
    }, warehouse);
    expect(result).toMatchObject({
      status: WaybillStatus.IN_TRANSIT,
      delivery_photo_url: 'https://example.com/1.jpg|https://example.com/2.jpg',
    });
  });

  it('assignPriority blocks URGENT without reason', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    await expect(service.assignPriority('1', { priority: WaybillPriority.URGENT }, manager)).rejects.toThrow(BadRequestException);
  });

  it('assignRoute requires the waybill to be physically received first', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.RECEIVED }));
    await expect(service.assignRoute('1', { route_code: 'R1' }, manager)).rejects.toThrow(BadRequestException);
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.IN_WAREHOUSE, current_state: WaybillStatus.IN_WAREHOUSE }));
    await expect(service.assignRoute('1', { route_code: 'R2' }, manager)).resolves.toMatchObject({ route_code: 'R2' });
  });

  it('assignRoute blocks invalid status', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.IN_TRANSIT, current_state: WaybillStatus.IN_TRANSIT }));
    await expect(service.assignRoute('1', { route_code: 'R1' }, manager)).rejects.toThrow(BadRequestException);
  });

  it('updateCodFee blocks negative numbers', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    await expect(service.updateCodFee('1', { cod_amount: -1 }, accountant)).rejects.toThrow(BadRequestException);
  });

  it('confirms the total COD and receiver-paid freight into a cash fund', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ dest_hub_id: '1', payment_type: PaymentType.COD, cod_amount: 500000, cc_amount: 120000 }));
    cashFundsRepository.findOne.mockResolvedValue({ id: 'fund-1', code: 'QUY_HAN', name: 'Quỹ Hà Nội', is_active: true, hub_id: '1' });
    cashVouchersRepository.findOne.mockResolvedValue(null);

    const result = await service.updateCodReconciliation('1', {
      confirmed: true,
      fund_id: 'fund-1',
      note: 'Đã đối chiếu tiền mặt với lái xe',
    }, accountant);

    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      cod_reconciled_at: expect.any(Date),
      cod_reconciled_by: accountant.id,
      cod_fund_id: 'fund-1',
      cod_collected_amount: '620000',
      updated_by: accountant.id,
    }));
    expect(cashVouchersRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      waybill_id: '1',
      voucher_type: 'Thu',
      source_type: 'COD_COLLECTION',
      fund_id: 'fund-1',
      amount: '620000',
      note: 'Đã đối chiếu tiền mặt với lái xe',
    }));
    expect(result.cod_reconciled_at).toEqual(expect.any(Date));
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      action: 'COD_RECONCILED',
      changed_by_id: accountant.id,
      changes: expect.objectContaining({
        cod_collected_amount: { old_value: 0, new_value: 620000 },
        cod_fund_id: { old_value: null, new_value: 'fund-1' },
        cod_reconciliation_note: { old_value: null, new_value: 'Đã đối chiếu tiền mặt với lái xe' },
      }),
    }));
  });

  it('rejects hub COD reconciliation when the bill has nothing to collect', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ dest_hub_id: '1', payment_type: PaymentType.PP }));

    await expect(service.updateCodReconciliation('1', { confirmed: true, fund_id: 'fund-1' }, accountant)).rejects.toThrow(BadRequestException);
  });

  it('audits both the previous and new note when updating a COD confirmation', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ dest_hub_id: '1', payment_type: PaymentType.COD, cod_amount: 500000 }));
    cashFundsRepository.findOne.mockResolvedValue({ id: 'fund-1', is_active: true });
    cashVouchersRepository.findOne.mockResolvedValue({ id: 'voucher-1', note: 'Nội dung cũ' });
    await service.updateCodReconciliation('1', { confirmed: true, fund_id: 'fund-1', note: '  Nội dung mới  ' }, accountant);
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      action: 'COD_RECONCILED',
      changes: expect.objectContaining({ cod_reconciliation_note: { old_value: 'Nội dung cũ', new_value: 'Nội dung mới' } }),
    }));
  });

  it('uses freight as the receiver-paid amount for legacy CC bills without cc_amount', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      dest_hub_id: '1',
      payment_type: PaymentType.CC,
      freight_amount: '350000',
      cc_amount: 0,
    }));
    cashFundsRepository.findOne.mockResolvedValue({ id: 'fund-1', code: 'QUY_HAN', name: 'Quỹ Hà Nội', is_active: true, hub_id: '1' });
    cashVouchersRepository.findOne.mockResolvedValue(null);

    await service.updateCodReconciliation('1', { confirmed: true, fund_id: 'fund-1' }, accountant);

    expect(cashVouchersRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      amount: '350000',
      source_type: 'COD_COLLECTION',
    }));
  });

  it('only allows the destination hub to reconcile COD', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      origin_hub_id: '1',
      dest_hub_id: '2',
      payment_type: PaymentType.COD,
      cod_amount: 100000,
    }));
    await expect(service.updateCodReconciliation('1', { confirmed: true, fund_id: 'fund-1' }, accountant))
      .rejects.toThrow(ForbiddenException);
    expect(cashVouchersRepository.save).not.toHaveBeenCalled();
  });

  it.each([
    { hub_id: null, label: 'không gắn HUB' },
    { hub_id: '2', label: 'thuộc HUB khác' },
  ])('confirms COD into an existing cash fund $label while keeping the destination HUB', async ({ hub_id }) => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      dest_hub_id: '1',
      payment_type: PaymentType.COD,
      cod_amount: 100000,
    }));
    cashFundsRepository.findOne.mockResolvedValue({
      id: 'fund-existing',
      code: 'QUY_CU',
      name: 'Quỹ đã tạo',
      is_active: true,
      hub_id,
    });

    const result = await service.updateCodReconciliation('1', {
      confirmed: true,
      fund_id: 'fund-existing',
    }, manager);
    expect(result).toMatchObject({ dest_hub_id: '1', cod_fund_id: 'fund-existing', cod_collected_amount: '100000' });
    expect(cashVouchersRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      waybill_id: '1', voucher_type: 'Thu', source_type: 'COD_COLLECTION', fund_id: 'fund-existing', amount: '100000',
    }));
  });

  it('allows an accountant to confirm COD into a shared fund without a HUB', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ dest_hub_id: '1', cod_amount: 400000 }));
    cashFundsRepository.findOne.mockResolvedValue({ id: 'shared', is_active: true, hub_id: null });

    await expect(service.updateCodReconciliation('1', { confirmed: true, fund_id: 'shared' }, accountant))
      .resolves.toMatchObject({ dest_hub_id: '1', cod_fund_id: 'shared', cod_collected_amount: '400000' });
  });

  it('allows central COD confirmation into an existing fund belonging to another HUB', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ dest_hub_id: '1', cod_amount: 100000 }));
    cashFundsRepository.findOne.mockResolvedValue({ id: 'other', is_active: true, hub_id: '2' });

    await expect(service.updateCodReconciliation('1', { confirmed: true, fund_id: 'other' }, accountant))
      .resolves.toMatchObject({ dest_hub_id: '1', cod_fund_id: 'other', cod_collected_amount: '100000' });
    expect(cashVouchersRepository.save).toHaveBeenCalledWith(expect.objectContaining({ fund_id: 'other', source_type: 'COD_COLLECTION' }));
  });

  it('ACCOUNTANT can update COD after MANIFEST_CLOSED and WAREHOUSE cannot', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.MANIFEST_CLOSED, current_state: WaybillStatus.MANIFEST_CLOSED }));
    await expect(service.updateCodFee('1', { cod_amount: 100 }, accountant)).resolves.toMatchObject({ status: WaybillStatus.MANIFEST_CLOSED });
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      action: 'COD_FEE_UPDATED',
      changes: expect.objectContaining({
        cod_amount: { old_value: 0, new_value: 100 },
      }),
    }));
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.MANIFEST_CLOSED, current_state: WaybillStatus.MANIFEST_CLOSED }));
    await expect(service.updateCodFee('1', { cod_amount: 100 }, warehouse)).rejects.toThrow(ForbiddenException);
  });

  it('cancel only allows RECEIVED or IN_WAREHOUSE', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.IN_WAREHOUSE }));
    await expect(service.cancel('1', { reason: 'customer request' }, warehouse)).resolves.toMatchObject({ status: WaybillStatus.CANCELLED });
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.IN_TRANSIT }));
    await expect(service.cancel('1', { reason: 'customer request' }, warehouse)).rejects.toThrow(BadRequestException);
  });

  it('softDelete blocks MANIFEST_CLOSED waybill', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ status: WaybillStatus.MANIFEST_CLOSED }));
    await expect(service.softDelete('1', director)).rejects.toThrow(BadRequestException);
  });

  it('reconcileTransportStatesForTrips repairs a fully arrived waybill stuck in warehouse', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      package_count: 171,
      dest_hub_id: '2',
    });
    const arrivedSplit = {
      id: '116',
      waybill_id: '1',
      trip_id: '39',
      package_count: 171,
      load_status: WaybillSplitLoadStatus.ARRIVED,
    };
    splitsRepository.find
      .mockResolvedValueOnce([arrivedSplit])
      .mockResolvedValueOnce([arrivedSplit]);
    waybillsRepository.find.mockResolvedValue([waybill]);

    await expect(service.reconcileTransportStatesForTrips(['39'])).resolves.toBe(1);

    expect(waybillsRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({
        current_state: WaybillStatus.AT_DEST_HUB,
        current_hub_id: '2',
        last_audit_action: 'TRIP_SPLIT_STATE_RECONCILE',
      }),
    ]);
  });

  it('reconcileTransportStatesForTrips keeps a partially allocated order in warehouse', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      package_count: 187,
    });
    const arrivedSplit = {
      id: 's41',
      waybill_id: '1',
      trip_id: '41',
      package_count: 127,
      load_status: WaybillSplitLoadStatus.ARRIVED,
    };
    splitsRepository.find
      .mockResolvedValueOnce([arrivedSplit])
      .mockResolvedValueOnce([arrivedSplit]);
    waybillsRepository.find.mockResolvedValue([waybill]);

    await expect(service.reconcileTransportStatesForTrips(['41'])).resolves.toBe(0);
    expect(waybillsRepository.save).not.toHaveBeenCalled();
  });

  it('getDeliveryTasks đưa phần kiện của chuyến đã đến vào danh sách giao', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      package_count: 138,
      weight: 1380,
      volumetric_weight: 690,
      the_tich_m3: 13.8,
    });
    const qb = createQueryBuilder();
    qb.getMany.mockResolvedValue([]);
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    waybillsRepository.find.mockResolvedValueOnce([waybill]);
    dataSource.query.mockResolvedValueOnce([{ total: '1', waybill_id: '1', split_id: 's38', task_state: WaybillStatus.AT_DEST_HUB }]);
    splitsRepository.find.mockResolvedValueOnce([{
      id: 's38',
      waybill_id: '1',
      trip_id: 't1',
      package_count: 38,
      load_status: WaybillSplitLoadStatus.ARRIVED,
      trip: { id: 't1', status: TripStatus.ARRIVED, truck_id: null },
    }]);

    const result = await service.getDeliveryTasks({
      status: `${WaybillStatus.AT_DEST_HUB},${WaybillStatus.OUT_FOR_DELIVERY}`,
      page: 1,
      limit: 100,
    }, manager);

    expect(result.items).toEqual([
      expect.objectContaining({
        task_id: 'split:s38',
        split_id: 's38',
        trip_id: 't1',
        current_state: WaybillStatus.AT_DEST_HUB,
        trip_package_count: 38,
        order_total_packages: 138,
        weight: 380,
        volumetric_weight: 190,
        the_tich_m3: 3.8,
      }),
    ]);
  });

  it('shares concurrent trip backfills for the same hub and releases the slot afterwards', async () => {
    const qb = createQueryBuilder();
    qb.getMany.mockResolvedValue([]);
    manifestsRepository.createQueryBuilder.mockReturnValue(qb);

    await expect(Promise.all([service.backfillInTransitTripsForHub('1'), service.backfillInTransitTripsForHub('1')]))
      .resolves.toEqual([0, 0]);
    expect(qb.getMany).toHaveBeenCalledTimes(1);
    await service.backfillInTransitTripsForHub('1');
    expect(qb.getMany).toHaveBeenCalledTimes(2);
  });

  it('getDeliveryTasks đưa xe đang chạy vào bước gọi hẹn trước và vẫn giữ trạng thái chuyến riêng', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      package_count: 187,
    });
    const qb = createQueryBuilder();
    qb.getMany.mockResolvedValue([]);
    waybillsRepository.createQueryBuilder.mockReturnValue(qb);
    waybillsRepository.find.mockResolvedValueOnce([waybill]);
    dataSource.query.mockResolvedValueOnce([{ total: '1', waybill_id: '1', split_id: 's46', task_state: WaybillStatus.IN_TRANSIT }]);
    splitsRepository.find.mockResolvedValueOnce([{
      id: 's46', waybill_id: '1', trip_id: '46', package_count: 60,
      load_status: WaybillSplitLoadStatus.IN_TRANSIT,
      trip: { id: '46', status: TripStatus.IN_TRANSIT, departure_time: new Date('2026-08-08T01:00:00Z'), truck_id: null },
    }]);

    const result = await service.getDeliveryTasks({ status: WaybillStatus.IN_TRANSIT, page: 1, limit: 100 }, manager);

    expect(result.items).toEqual([
      expect.objectContaining({
        task_id: 'split:s46',
        trip_id: '46',
        current_state: WaybillStatus.IN_TRANSIT,
        trip_status: TripStatus.IN_TRANSIT,
        trip_package_count: 60,
      }),
    ]);
  });

  it('hydrates only the selected task IDs, preserving SQL order and hub permissions', async () => {
    const scope = createQueryBuilder();
    waybillsRepository.createQueryBuilder
      .mockReturnValueOnce(Object.assign(createQueryBuilder(), { getMany: jest.fn().mockResolvedValue([]) }))
      .mockReturnValueOnce(scope);
    const waybill = makeWaybill({
      dest_hub_id: '1', freight_amount: 50000, current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB,
    });
    waybillsRepository.find.mockResolvedValueOnce([waybill]);
    splitsRepository.find.mockResolvedValueOnce([
      { id: '20', waybill_id: '1', package_count: 1 },
      { id: '21', waybill_id: '1', package_count: 1 },
    ]);
    dataSource.query.mockResolvedValueOnce([
      { total: '105', waybill_id: '1', split_id: '21', task_state: WaybillStatus.AT_DEST_HUB },
      { total: '105', waybill_id: '1', split_id: '20', task_state: WaybillStatus.OUT_FOR_DELIVERY },
    ]);

    const result = await service.getDeliveryTasks({ page: 2, limit: 2 }, warehouse);

    expect(result.meta).toEqual({ total: 105, page: 2, limit: 2, total_pages: 53 });
    expect(result.items.map((item) => item.task_id)).toEqual(['split:21', 'split:20']);
    expect(result.items.every((item) => !('freight_amount' in item))).toBe(true);
    expect(scope.andWhere).toHaveBeenCalledWith('waybill.dest_hub_id IN (:...deliveryHubIds)', { deliveryHubIds: ['1'] });
    expect(waybillsRepository.find.mock.calls[0][0].where.id).toEqual(In(['1']));
    expect(splitsRepository.find.mock.calls[0][0].where.id).toEqual(In(['21', '20']));
    expect(waybillsRepository.find).toHaveBeenCalledTimes(1);
    expect(splitsRepository.find).toHaveBeenCalledTimes(1);
  });

  it.each([[3, 6], [Number.MAX_VALUE, Number.MAX_SAFE_INTEGER]])('keeps the total for out-of-range delivery page %s', async (page, offset) => {
    waybillsRepository.createQueryBuilder.mockReturnValue(Object.assign(createQueryBuilder(), { getMany: jest.fn().mockResolvedValue([]) }));
    dataSource.query.mockResolvedValueOnce([{ total: '5', waybill_id: null, split_id: null, task_state: null }]);

    await expect(service.getDeliveryTasks({ page, limit: 3 }, manager)).resolves.toEqual({
      items: [], meta: { total: 5, page, limit: 3, total_pages: 2 },
    });
    expect(dataSource.query.mock.calls[0][1].at(-1)).toBe(offset);
    expect(waybillsRepository.find).not.toHaveBeenCalled();
    expect(splitsRepository.find).not.toHaveBeenCalled();
  });

  describe('delivery dispatch plans and edits', () => {
    const input = { assignment_type: 'TECHNOLOGY' as const, driver_name: 'Grab / Anh Nam', license_plate: '51h-12345', delivery_cost: 150000, route_code: 'HCM-01', note: 'Gọi trước 15 phút', expected_version: 0 };

    it('saves a per-split plan in transit without dispatching, changing other splits, or creating payable costs', async () => {
      const waybill = makeWaybill({ current_state: WaybillStatus.IN_WAREHOUSE, status: WaybillStatus.IN_WAREHOUSE });
      const split = { id: 's1', waybill_id: '1', trip_id: 't1', load_status: WaybillSplitLoadStatus.IN_TRANSIT };
      waybillsRepository.findOne.mockResolvedValue(waybill);
      splitsRepository.findOne.mockResolvedValue(split);
      tripsRepository.findOne.mockResolvedValue({ id: 't1', status: TripStatus.IN_TRANSIT });
      const result = await service.updateDeliveryDispatch('1', { ...input, split_id: 's1', trip_id: 't1' }, manager);
      expect(result).toMatchObject({ current_state: WaybillStatus.IN_TRANSIT, delivery_dispatch: {
        kind: 'PLAN', driver_name: 'Grab / Anh Nam', license_plate: '51H-12345', delivery_cost: 150000, version: 1, updated_by_id: manager.id,
      } });
      expect(waybill.current_state).toBe(WaybillStatus.IN_WAREHOUSE);
      expect((waybill as any).last_mile_vendor_id).toBeUndefined();
      expect((waybill as any).delivery_dispatch).toBeUndefined();
      expect(split.load_status).toBe(WaybillSplitLoadStatus.IN_TRANSIT);
      expect(splitsRepository.save).toHaveBeenCalledTimes(1);
      expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELIVERY_PLAN_CREATED', changed_by_id: manager.id, changes: expect.objectContaining({
        dispatch_driver_name: { old_value: null, new_value: 'Grab / Anh Nam' }, split_id: { old_value: 's1', new_value: 's1' },
      }) }));
      expect(vendorsService.refreshPayableBalance).not.toHaveBeenCalled();
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    });

    it('allows a plan before READY and preserves the original waybill status and carrier fields', async () => {
      const waybill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB, delivery_preparation_status: 'PENDING_CONFIRMATION' });
      waybillsRepository.findOne.mockResolvedValue(waybill);
      await service.updateDeliveryDispatch('1', input, manager);
      expect(waybill).toMatchObject({ current_state: WaybillStatus.AT_DEST_HUB, delivery_preparation_status: 'PENDING_CONFIRMATION', delivery_dispatch: { kind: 'PLAN' } });
      expect((waybill as any).delivery_assignment_type).toBeUndefined();
    });

    it('records old/new values for every changed plan and rejects stale edits', async () => {
      const waybill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB });
      waybillsRepository.findOne.mockResolvedValue(waybill);
      await service.updateDeliveryDispatch('1', input, manager);
      await service.updateDeliveryDispatch('1', { ...input, driver_name: 'Grab / Anh Bình', expected_version: 1 }, manager);
      expect((waybill as any).delivery_dispatch.version).toBe(2);
      expect(changeLogsRepository.save).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'DELIVERY_PLAN_UPDATED', changes: expect.objectContaining({
        dispatch_driver_name: { old_value: 'Grab / Anh Nam', new_value: 'Grab / Anh Bình' },
      }) }));
      await expect(service.updateDeliveryDispatch('1', { ...input, expected_version: 1 }, manager)).rejects.toThrow(ConflictException);
      expect(changeLogsRepository.save).toHaveBeenCalledTimes(2);
    });

    it('keeps a partner plan out of the actual carrier and payable balance', async () => {
      const waybill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB,
        last_mile_vendor_id: 'old-vendor', last_mile_cost_amount: '20000' });
      waybillsRepository.findOne.mockResolvedValue(waybill);
      vendorsRepository.findOne.mockResolvedValue({ id: 'new-vendor', name: 'NCC dự kiến', status: 'ACTIVE' });
      await service.updateDeliveryDispatch('1', { ...input, assignment_type: 'PARTNER', vendor_id: 'new-vendor' }, manager);
      expect(waybill).toMatchObject({ last_mile_vendor_id: 'old-vendor', last_mile_cost_amount: '20000',
        delivery_dispatch: { kind: 'PLAN', vendor_id: 'new-vendor', vendor_name: 'NCC dự kiến', delivery_cost: 150000 } });
      expect(vendorsService.refreshPayableBalance).not.toHaveBeenCalled();
    });

    it('keeps a legacy assignment editable when its split was never given a last-mile state', async () => {
      waybillsRepository.findOne.mockResolvedValue(makeWaybill({ current_state: WaybillStatus.OUT_FOR_DELIVERY, status: WaybillStatus.OUT_FOR_DELIVERY, delivery_assignment_type: 'TECHNOLOGY' }));
      splitsRepository.findOne.mockResolvedValue({ id: 's1', waybill_id: '1', trip_id: 't1', load_status: WaybillSplitLoadStatus.ARRIVED });
      tripsRepository.findOne.mockResolvedValue({ id: 't1', status: TripStatus.ARRIVED });
      const result = await service.updateDeliveryDispatch('1', { ...input, split_id: 's1', trip_id: 't1' }, manager);
      expect(result).toMatchObject({ current_state: WaybillStatus.OUT_FOR_DELIVERY, delivery_dispatch: { kind: 'ASSIGNMENT' } });
    });

    it.each([WaybillStatus.OUT_FOR_DELIVERY, WaybillStatus.DELIVERED, WaybillStatus.RETURNED])('edits an existing %s assignment without changing status, proof, or delivery time', async status => {
      const waybill = makeWaybill({ current_state: status, status, delivery_assignment_type: 'PARTNER', last_mile_vendor_id: 'old-vendor',
        delivery_photo_url: 'https://example.com/proof.jpg', delivery_time: new Date('2026-10-20T01:00:00Z') });
      waybillsRepository.findOne.mockResolvedValue(waybill);
      await service.updateDeliveryDispatch('1', input, manager);
      expect(waybill).toMatchObject({ current_state: status, status, delivery_photo_url: 'https://example.com/proof.jpg',
        delivery_time: new Date('2026-10-20T01:00:00Z'), delivery_assignment_type: 'TECHNOLOGY', last_mile_vendor_id: null,
        delivery_dispatch: { kind: 'ASSIGNMENT', version: 1 } });
      expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELIVERY_ASSIGNMENT_UPDATED' }));
      expect(vendorsService.refreshPayableBalance).toHaveBeenCalledWith('old-vendor');
    });

    it('rejects unauthorized users, incorrect splits, cancelled bills, and pre-departure plans', async () => {
      await expect(service.updateDeliveryDispatch('1', input, warehouse)).rejects.toThrow(ForbiddenException);
      waybillsRepository.findOne.mockResolvedValue(makeWaybill());
      await expect(service.updateDeliveryDispatch('1', input, manager)).rejects.toThrow(BadRequestException);
      await expect(service.updateDeliveryDispatch('1', { ...input, split_id: 'other-split' }, manager)).rejects.toThrow(BadRequestException);
      waybillsRepository.findOne.mockResolvedValue(makeWaybill({ current_state: WaybillStatus.CANCELLED, status: WaybillStatus.CANCELLED }));
      await expect(service.updateDeliveryDispatch('1', input, manager)).rejects.toThrow(ConflictException);
      expect(changeLogsRepository.save).not.toHaveBeenCalled();
    });

    it('rejects a dispatcher assigned only to the origin hub', async () => {
      waybillsRepository.findOne.mockResolvedValue(makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB }));
      await expect(service.updateDeliveryDispatch('1', input, { id: 'dispatch', role_mask: Roles.DISPATCHER, hub_id: '1' } as any)).rejects.toThrow(ForbiddenException);
    });

    it('uses the transaction repository for history and fails the save if history cannot be written', async () => {
      waybillsRepository.findOne.mockResolvedValue(makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB }));
      changeLogsRepository.save.mockRejectedValue(new Error('history unavailable'));
      await expect(service.updateDeliveryDispatch('1', input, manager)).rejects.toThrow('history unavailable');
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(vendorsService.refreshPayableBalance).not.toHaveBeenCalled();
    });

    it('does not start delivery or apply a stale plan during handover', async () => {
      hubsRepository.findOne.mockResolvedValue({ id: '2', code: 'HAN', is_active: true });
      const waybill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB, delivery_preparation_status: 'READY', delivery_dispatch: { version: 2 } });
      waybillsRepository.findOne.mockResolvedValue(waybill);
      await expect(service.updateStatus('1', { status: WaybillStatus.OUT_FOR_DELIVERY, assignment_type: 'TECHNOLOGY', driver_name: 'Grab', delivery_dispatch_version: 1 }, manager)).rejects.toThrow(ConflictException);
      expect(waybillsRepository.save).not.toHaveBeenCalled();
      expect(changeLogsRepository.save).not.toHaveBeenCalled();
    });

    it('keeps reconciliation cost and the saved assignment version in sync', async () => {
      const waybill = makeWaybill({ current_state: WaybillStatus.OUT_FOR_DELIVERY, status: WaybillStatus.OUT_FOR_DELIVERY, delivery_assignment_type: 'PARTNER', last_mile_vendor_id: 'v1', last_mile_cost_amount: '100000' });
      const split = { id: 's1', waybill_id: '1', delivery_dispatch: { kind: 'ASSIGNMENT', delivery_cost: 100000, vendor_id: 'v1', version: 2 } };
      waybillsRepository.findOne.mockResolvedValue(waybill);
      splitsRepository.find.mockResolvedValue([split]);
      await service.updateLastMileCost('1', { amount: 120000 }, accountant);
      expect(split.delivery_dispatch).toMatchObject({ delivery_cost: 120000, version: 3 });
      expect(waybill).toMatchObject({ last_mile_cost_amount: '120000' });
      expect(vendorsService.refreshPayableBalance).toHaveBeenCalledWith('v1');
      expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'LAST_MILE_COST_UPDATED' }));
    });

    it('requires per-line cost edits if a bill has several actual assignments', async () => {
      waybillsRepository.findOne.mockResolvedValue(makeWaybill({ current_state: WaybillStatus.OUT_FOR_DELIVERY, status: WaybillStatus.OUT_FOR_DELIVERY, delivery_assignment_type: 'PARTNER' }));
      splitsRepository.find.mockResolvedValue([{ delivery_dispatch: { kind: 'ASSIGNMENT' } }, { delivery_dispatch: { kind: 'ASSIGNMENT' } }]);
      await expect(service.updateLastMileCost('1', { amount: 120000 }, accountant)).rejects.toThrow('nhiều dòng điều phối');
      expect(waybillsRepository.save).not.toHaveBeenCalled();
    });

    it('allows correcting a historical assignment after its existing driver has been deactivated', async () => {
      waybillsRepository.findOne.mockResolvedValue(makeWaybill({ current_state: WaybillStatus.DELIVERED, status: WaybillStatus.DELIVERED, delivery_assignment_type: 'INTERNAL', last_mile_driver_id: 'd1' }));
      usersRepository.findOne.mockResolvedValue({ id: 'd1', full_name: 'Tài xế cũ', role_mask: 0, is_active: false });
      await service.updateDeliveryDispatch('1', { ...input, assignment_type: 'INTERNAL', driver_id: 'd1', driver_name: 'Tài xế cũ' }, manager);
      expect(usersRepository.findOne).toHaveBeenCalledWith({ where: { id: 'd1' } });
      expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELIVERY_ASSIGNMENT_UPDATED' }));
    });
  });

  it('updateDeliveryPreparation allows calling the receiver while the split trip is in transit', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
    }));
    splitsRepository.find.mockResolvedValue([{
      id: 's46', waybill_id: '1', load_status: WaybillSplitLoadStatus.IN_TRANSIT,
      trip: { id: '46', status: TripStatus.IN_TRANSIT },
    }]);

    const result = await service.updateDeliveryPreparation('1', {
      status: 'READY',
      note: '  Khách nhận sau 18:00  ',
    }, manager);

    expect(result).toMatchObject({
      delivery_preparation_status: 'READY',
      delivery_preparation_note: 'Khách nhận sau 18:00',
    });
    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      delivery_preparation_status: 'READY',
      delivery_preparation_note: 'Khách nhận sau 18:00',
    }));
  });

  it('lưu lựa chọn khách tới HUB lấy và xóa phân xe cũ', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
      delivery_assignment_type: 'PARTNER',
      last_mile_vendor_id: 'v1',
      last_mile_driver_name: 'Tài xế cũ',
      last_mile_license_plate: '50H-12345',
      last_mile_cost_amount: '120000',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    const result = await service.updateDeliveryPreparation('1', {
      status: 'READY',
      ready_mode: 'CUSTOMER_PICKUP',
      note: 'Khách sẽ tới kho lấy lúc 18:00',
    }, manager);

    expect(result).toMatchObject({
      delivery_preparation_status: 'READY',
      delivery_assignment_type: 'CUSTOMER_PICKUP',
      delivery_preparation_note: 'Khách sẽ tới kho lấy lúc 18:00',
      last_mile_vendor_id: null,
      last_mile_driver_name: null,
      last_mile_license_plate: null,
      last_mile_cost_amount: '0',
    });
    expect(vendorsService.refreshPayableBalance).toHaveBeenCalledWith('v1');
  });

  it('đổi từ khách tới lấy về điều phối xe sẽ bỏ cờ khách tự lấy', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
      delivery_assignment_type: 'CUSTOMER_PICKUP',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    await service.updateDeliveryPreparation('1', {
      status: 'READY',
      ready_mode: 'DISPATCH',
    }, manager);

    expect((waybill as any).delivery_assignment_type).toBeNull();
  });

  it('khách tới lấy có thể báo phát thành công trực tiếp bằng ảnh, không cần điều phối xe', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
      delivery_preparation_status: 'READY',
      delivery_assignment_type: 'CUSTOMER_PICKUP',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    await service.updateStatus('1', {
      status: WaybillStatus.DELIVERED,
      delivery_photo_url: 'https://example.com/customer-pickup.jpg',
    }, warehouse);

    expect(waybill).toMatchObject({
      current_state: WaybillStatus.DELIVERED,
      delivery_assignment_type: 'CUSTOMER_PICKUP',
      delivery_photo_url: 'https://example.com/customer-pickup.jpg',
    });
  });

  it('giao phần kiện không đổi toàn bộ vận đơn khỏi danh sách tồn', async () => {
    const split = {
      id: 's38',
      waybill_id: '1',
      trip_id: 't1',
      package_count: 38,
      load_status: WaybillSplitLoadStatus.ARRIVED,
    };
    const waybill = makeWaybill({
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      package_count: 138,
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    splitsRepository.find.mockResolvedValue([split]);
    tripsRepository.findOne.mockResolvedValue({ id: 't1', status: TripStatus.ARRIVED, manifest_id: null, truck_id: null });

    const result = await service.updateStatus('1', {
      status: WaybillStatus.DELIVERED,
      delivery_photo_url: 'https://example.com/partial-delivery.jpg',
      trip_id: 't1',
      split_id: 's38',
    }, manager);

    expect(split.load_status).toBe(WaybillSplitLoadStatus.DELIVERED);
    expect(waybill.current_state).toBe(WaybillStatus.IN_WAREHOUSE);
    expect(result).toMatchObject({
      current_state: WaybillStatus.DELIVERED,
      trip_id: 't1',
      split_id: 's38',
    });
    expect(tripsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ status: TripStatus.COMPLETED }));
  });

  it('hands over the last 1/107 packages and reports it without reopening the completed line-haul', async () => {
    const bill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB,
      delivery_preparation_status: 'READY', package_count: 107 });
    const delivered = { id: '4002', waybill_id: '1', trip_id: '464', package_count: 106, load_status: WaybillSplitLoadStatus.DELIVERED };
    const pending = { id: '4037', waybill_id: '1', trip_id: '471', package_count: 1, load_status: WaybillSplitLoadStatus.ARRIVED };
    waybillsRepository.findOne.mockResolvedValue(bill);
    splitsRepository.find.mockImplementation(async ({ where }: any) => where.id ? [pending] : [delivered, pending]);
    tripsRepository.findOne.mockResolvedValue({ id: '471', status: TripStatus.COMPLETED });
    const part = { trip_id: '471', split_id: '4037' };
    await dataSource.transaction((tx: any) => service.handoverDeliveryRun(tx, [{ ...part, waybill_id: '1' }], {
      assignment_type: 'INTERNAL', driver_id: null, truck_id: null, vendor_id: null, driver_name: 'Driver', license_plate: '51A',
    }, manager));
    expect(pending.load_status).toBe(WaybillSplitLoadStatus.OUT_FOR_DELIVERY);
    expect(bill.current_state).not.toBe(WaybillStatus.DELIVERED);
    await service.updateStatus('1', { ...part, status: WaybillStatus.DELIVERED,
      delivery_photo_url: 'https://example.com/proof.jpg' }, manager);
    expect(bill.current_state).toBe(WaybillStatus.DELIVERED);
    expect(pending.load_status).toBe(WaybillSplitLoadStatus.DELIVERED);
    expect(delivered.package_count).toBe(106);
    expect(tripsRepository.save).not.toHaveBeenCalled();
  });

  it.each([
    [TripStatus.COMPLETED, WaybillSplitLoadStatus.ARRIVED, '1'],
    [TripStatus.COMPLETED, WaybillSplitLoadStatus.DELIVERED, '1'],
    [TripStatus.COMPLETED, WaybillSplitLoadStatus.OUT_FOR_DELIVERY, undefined],
    [TripStatus.IN_TRANSIT, WaybillSplitLoadStatus.OUT_FOR_DELIVERY, '1'],
  ])('refuses invalid reports on %s / %s with split %s', async (status, load_status, split_id) => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB }));
    splitsRepository.find.mockResolvedValue([{ id: '1', trip_id: '471', package_count: 1, load_status }]);
    tripsRepository.findOne.mockResolvedValue({ id: '471', status });
    await expect(service.updateStatus('1', { trip_id: '471', split_id, status: WaybillStatus.DELIVERED,
      delivery_photo_url: 'https://example.com/proof.jpg' }, manager)).rejects.toThrow('Delivery can only be updated');
    expect(splitsRepository.save).not.toHaveBeenCalled();
  });

  it('reports delivery of an HCM-only split while the remaining packages stay at the hub', async () => {
    const waybill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB, package_count: 5 });
    const loaded = { id: '11', waybill_id: '1', trip_id: null, carrier_label: 'Giao hàng HCM',
      package_count: 2, load_status: WaybillSplitLoadStatus.OUT_FOR_DELIVERY };
    const remaining = { ...loaded, id: '12', package_count: 3, load_status: WaybillSplitLoadStatus.ARRIVED };
    waybillsRepository.findOne.mockResolvedValue(waybill);
    splitsRepository.find.mockResolvedValueOnce([loaded]).mockResolvedValueOnce([loaded, remaining]);

    const result = await service.updateStatus('1', {
      status: WaybillStatus.DELIVERED, split_id: '11', delivery_photo_url: 'https://example.test/proof.jpg',
    }, manager);

    expect(result).toMatchObject({ current_state: WaybillStatus.DELIVERED, split_id: '11', trip_id: null });
    expect(loaded.load_status).toBe(WaybillSplitLoadStatus.DELIVERED);
    expect(remaining.load_status).toBe(WaybillSplitLoadStatus.ARRIVED);
    expect(waybill.current_state).toBe(WaybillStatus.AT_DEST_HUB);
    expect(tripsRepository.findOne).not.toHaveBeenCalled();
  });

  it('returns a released HCM split to the hub without clearing a sibling delivery', async () => {
    const waybill = makeWaybill({ current_state: WaybillStatus.OUT_FOR_DELIVERY, status: WaybillStatus.OUT_FOR_DELIVERY });
    const first = { id: '11', waybill_id: '1', trip_id: '2', load_status: WaybillSplitLoadStatus.OUT_FOR_DELIVERY, delivery_dispatch: null };
    const sibling = { ...first, id: '12' };
    waybillsRepository.findOne.mockResolvedValue(waybill);
    splitsRepository.findOne.mockResolvedValue(first);
    splitsRepository.find.mockResolvedValue([sibling]);

    await dataSource.transaction((tx: any) => service.releaseDeliveryRunTasks(tx, [{ task_key: 'split:11', waybill_id: '1', split_id: '11' }], manager));

    expect(first.load_status).toBe(WaybillSplitLoadStatus.ARRIVED);
    expect(sibling.load_status).toBe(WaybillSplitLoadStatus.OUT_FOR_DELIVERY);
    expect(waybill.current_state).toBe(WaybillStatus.AT_DEST_HUB);
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'HCM_RUN_TASK_RELEASED' }));
  });

  it('records the failed report reason for the exact HCM split', async () => {
    const waybill = makeWaybill({ current_state: WaybillStatus.OUT_FOR_DELIVERY, status: WaybillStatus.OUT_FOR_DELIVERY, package_count: 5 });
    const split = { id: '11', waybill_id: '1', trip_id: null, package_count: 2, load_status: WaybillSplitLoadStatus.OUT_FOR_DELIVERY };
    waybillsRepository.findOne.mockResolvedValue(waybill);
    splitsRepository.find.mockResolvedValue([split]);

    await service.updateStatus('1', { status: WaybillStatus.RETURNED, split_id: '11', failure_reason: 'Khách hẹn nhận lại' }, manager);

    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELIVERY_FAILED', changes: expect.objectContaining({
      split_ids: { old_value: null, new_value: ['11'] },
      failure_reason: { old_value: null, new_value: 'Khách hẹn nhận lại' },
    }) }));
  });

  it.each([WaybillSplitLoadStatus.DELIVERED, WaybillSplitLoadStatus.RETURNED])('keeps the %s report when releasing a row from an HCM run', async (status) => {
    const waybill = makeWaybill({ delivery_photo_url: 'proof.jpg', last_delivery_failure_reason: 'Khách hẹn nhận lại' });
    const split = { id: '11', waybill_id: '1', load_status: status };
    waybillsRepository.findOne.mockResolvedValue(waybill);
    splitsRepository.findOne.mockResolvedValue(split);

    await dataSource.transaction((tx: any) => service.releaseDeliveryRunTasks(tx, [{ task_key: 'split:11', waybill_id: '1', split_id: '11' }], manager));

    expect(splitsRepository.save).not.toHaveBeenCalled();
    expect(waybillsRepository.save).not.toHaveBeenCalled();
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'HCM_RUN_TASK_RELEASED' }));
  });

  it('updateStatus cho phép giao đơn đã nằm trong bảng kê và tự hoàn tất chuyến', async () => {
    const split = {
      id: 's1', waybill_id: '1', trip_id: 't1', package_count: 1,
      load_status: WaybillSplitLoadStatus.IN_TRANSIT,
    };
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.OUT_FOR_DELIVERY,
      status: WaybillStatus.OUT_FOR_DELIVERY,
      manifest_id: 'm1',
    }));
    splitsRepository.find.mockResolvedValue([split]);
    manifestWaybillsRepository.find.mockResolvedValue([]);
    tripsRepository.find.mockResolvedValue([{ id: 't1', status: TripStatus.ARRIVED }]);
    tripsRepository.findOne.mockResolvedValue({ id: 't1', status: TripStatus.ARRIVED, manifest_id: 'm1', truck_id: null });
    manifestsRepository.findOne.mockResolvedValue({ id: 'm1', status: ManifestStatus.IN_TRANSIT });

    await service.updateStatus('1', {
      status: WaybillStatus.DELIVERED,
      delivery_photo_url: 'https://example.com/delivered.jpg',
      trip_id: 't1',
    }, warehouse);

    expect(split.load_status).toBe(WaybillSplitLoadStatus.DELIVERED);
    expect(tripsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ status: TripStatus.COMPLETED }));
    expect(manifestsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ status: ManifestStatus.COMPLETED }));
  });

  it('redirects HCM handover to a delivery run without changing the waybill', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
    }));

    await expect(service.updateStatus('1', {
      status: WaybillStatus.OUT_FOR_DELIVERY,
      assignment_type: 'INTERNAL',
      driver_name: 'Tài xế',
    }, manager)).rejects.toThrow('Xếp vận đơn vào chuyến giao HCM trước khi bàn giao');
    expect(waybillsRepository.save).not.toHaveBeenCalled();
  });

  it('lưu phân công tài xế và xe nội bộ khi nhận giao chặng cuối', async () => {
    hubsRepository.findOne.mockResolvedValue({ id: '2', code: 'HAN', is_active: true });
    const waybill = makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
      dest_hub_id: '2',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    usersRepository.findOne.mockResolvedValue({ id: 'd1', full_name: 'Tài xế A', role_mask: Roles.DRIVER, hub_id: '1', is_active: true });
    trucksRepository.findOne.mockResolvedValue({ id: 'x1', license_plate: '51A-12345', bks: '51A-12345', ownership_type: 'INTERNAL', hub_id: '2' });

    await service.updateStatus('1', {
      status: WaybillStatus.OUT_FOR_DELIVERY,
      assignment_type: 'INTERNAL',
      route_code: 'HCM-Q1',
      driver_id: 'd1',
      truck_id: 'x1',
      driver_name: 'Tài xế A',
      license_plate: '51A-12345',
      delivery_cost: 150000,
    }, manager);

    expect(waybill).toMatchObject({
      current_state: WaybillStatus.OUT_FOR_DELIVERY,
      delivery_assignment_type: 'INTERNAL',
      last_mile_driver_id: 'd1',
      last_mile_truck_id: 'x1',
      last_mile_vendor_id: null,
      last_mile_driver_name: 'Tài xế A',
      last_mile_license_plate: '51A-12345',
      last_mile_cost_amount: '150000',
      xe_phat: '51A-12345',
      route_code: 'HCM-Q1',
    });
  });

  it('danh sách giao hàng lấy tài xế độc lập và chỉ lấy xe nội bộ đúng HUB', async () => {
    const driversQb = createQueryBuilder();
    driversQb.getMany.mockResolvedValue([
      { id: 'd1', full_name: 'Tài xế Hà Nội', role_mask: Roles.DRIVER, hub_id: '1', is_active: true },
    ]);
    usersRepository.createQueryBuilder.mockReturnValue(driversQb);
    trucksRepository.find.mockResolvedValue([
      { id: 'x1', ownership_type: 'INTERNAL', hub_id: '2', license_plate: '51A-12345' },
    ]);

    const result = await service.getDeliveryResources('2', manager);

    expect(result.drivers).toEqual([expect.objectContaining({ id: 'd1', name: 'Tài xế Hà Nội', hub_id: '1' })]);
    expect(trucksRepository.find).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ ownership_type: 'INTERNAL', hub_id: '2' }),
    }));
    expect(result.trucks).toEqual([expect.objectContaining({ id: 'x1', ownership_type: 'INTERNAL', hub_id: '2' })]);
  });

  it('chỉ ràng buộc xe nội bộ theo HUB đến, không ràng buộc HUB của tài xế', async () => {
    hubsRepository.findOne.mockResolvedValue({ id: '2', code: 'HAN', is_active: true });
    const waybill = makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
      dest_hub_id: '2',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    usersRepository.findOne.mockResolvedValue({ id: 'd1', full_name: 'Tài xế Hà Nội', role_mask: Roles.DRIVER, hub_id: '1', is_active: true });
    trucksRepository.findOne.mockResolvedValue({ id: 'x1', ownership_type: 'INTERNAL', hub_id: '2' });

    await service.updateStatus('1', {
      status: WaybillStatus.OUT_FOR_DELIVERY,
      assignment_type: 'INTERNAL',
      driver_id: 'd1',
      truck_id: 'x1',
      driver_name: 'Tài xế Hà Nội',
    }, manager);

    expect(waybill).toMatchObject({ last_mile_driver_id: 'd1', last_mile_truck_id: 'x1' });
  });

  it('chặn xe nội bộ không thuộc HUB đến của vận đơn', async () => {
    hubsRepository.findOne.mockResolvedValue({ id: '2', code: 'HAN', is_active: true });
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
      dest_hub_id: '2',
    }));
    usersRepository.findOne.mockResolvedValue({ id: 'd1', full_name: 'Tài xế A', role_mask: Roles.DRIVER, is_active: true });
    trucksRepository.findOne.mockResolvedValue({ id: 'x1', ownership_type: 'INTERNAL', hub_id: '1' });

    await expect(service.updateStatus('1', {
      status: WaybillStatus.OUT_FOR_DELIVERY,
      assignment_type: 'INTERNAL',
      driver_id: 'd1',
      truck_id: 'x1',
      driver_name: 'Tài xế A',
    }, manager)).rejects.toThrow('Xe nội bộ không thuộc HUB đến');
  });

  it('cash voucher creation rejects a stale row when id and bill code do not match', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      id: '76',
      waybill_code: 'ECOHAN109076',
      freight_amount: '8400000',
    }));

    await expect(service.createCashVoucher('76', {
      waybill_code: 'ECOHAN109092',
      voucher_type: 'Thu',
      amount: 8_400_000,
      fund_id: 'fund-1',
    }, manager)).rejects.toThrow(ConflictException);

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(cashVouchersRepository.save).not.toHaveBeenCalled();
  });

  it('cash voucher creation binds the payment to one bill and marks that bill paid when fully collected', async () => {
    const waybill = makeWaybill({
      id: '76',
      waybill_code: 'ECOHAN109076',
      freight_amount: '8400000',
      customer_payment_status: null,
    });
    const voucherQb = createQueryBuilder();
    voucherQb.getRawOne.mockResolvedValue({ net_paid: '0' });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    cashVouchersRepository.createQueryBuilder.mockReturnValue(voucherQb);
    cashVouchersRepository.save.mockImplementation(async (value: any) => ({ id: 'voucher-1', ...value }));

    const result = await service.createCashVoucher('76', {
      waybill_code: 'ECOHAN109076',
      voucher_type: 'Thu',
      amount: 8_400_000,
      fund_id: 'fund-1',
      note: 'CK TK cty ECO ngày 11/8',
    }, manager);

    expect(cashVouchersRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      waybill_id: '76',
      waybill_code: 'ECOHAN109076',
      amount: '8400000',
    }));
    expect(voucherQb.where).toHaveBeenCalledWith('voucher.waybill_id = :waybillId', { waybillId: '76' });
    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      id: '76',
      customer_payment_status: CustomerPaymentStatus.PAID,
    }));
    expect(result).toEqual(expect.objectContaining({
      id: 'voucher-1',
      waybill_id: '76',
      waybill_code: 'ECOHAN109076',
      customer_payment_status: CustomerPaymentStatus.PAID,
    }));
  });

  it('creates a customer payout only up to the credit balance produced by COD offset', async () => {
    const waybill = makeWaybill({
      id: '76',
      waybill_code: 'ECOHAN109076',
      freight_amount: '400000',
      customer_payment_status: CustomerPaymentStatus.PAID,
    });
    const voucherQb = createQueryBuilder();
    voucherQb.getRawOne.mockResolvedValue({ net_paid: '1000000' });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    cashVouchersRepository.createQueryBuilder.mockReturnValue(voucherQb);

    await expect(service.createCashVoucher('76', {
      waybill_code: 'ECOHAN109076',
      voucher_type: 'Chi',
      source_type: 'CUSTOMER_PAYOUT',
      amount: 600000,
      fund_id: 'fund-1',
    }, accountant)).resolves.toEqual(expect.objectContaining({
      source_type: 'CUSTOMER_PAYOUT',
      amount: '600000',
    }));

    await expect(service.createCashVoucher('76', {
      waybill_code: 'ECOHAN109076',
      voucher_type: 'Chi',
      source_type: 'CUSTOMER_PAYOUT',
      amount: 600001,
      fund_id: 'fund-1',
    }, accountant)).rejects.toThrow(BadRequestException);
  });

  it('updates an inline unit price and recalculates the bill freight without changing logistics state', async () => {
    const waybill = makeWaybill({
      id: '76',
      current_state: WaybillStatus.DELIVERED,
      status: WaybillStatus.DELIVERED,
      volumetric_weight: '100',
      freight_amount: '170000',
      cost_amount: '170000',
      note: 'ma_kh=KHACHLE | billing_unit=Kg | unit_price=1500 | phu_phi=20000 | cuoc_chinh=150000 | tong_cuoc=170000 | thanh_toan=170000',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    const result = await service.updatePricing('76', {
      field: WaybillPricingField.UNIT_PRICE,
      amount: 1800,
    }, manager);

    expect(result).toMatchObject({
      id: '76',
      current_state: WaybillStatus.DELIVERED,
      freight_amount: 200000,
      cost_amount: '200000',
    });
    expect(result.note).toContain('unit_price=1800');
    expect(result.note).toContain('cuoc_chinh=180000');
    expect(result.note).toContain('tong_cuoc=200000');
  });

  it.each([
    { manual: 0, vat: 13600, expectedVat: 16000, expectedFreight: 216000 },
    { manual: 1, vat: 12000, expectedVat: 12000, expectedFreight: 212000 },
  ])('preserves VAT mode $manual when an inline unit price changes', async ({ manual, vat, expectedVat, expectedFreight }) => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      id: '76',
      volumetric_weight: '100',
      freight_amount: String(170000 + vat),
      note: `billing_unit=Kg | unit_price=1500 | phu_phi=20000 | cuoc_chinh=150000 | vat_enabled=1 | vat_manual=${manual} | vat=${vat}`,
    }));
    const result = await service.updatePricing('76', { field: WaybillPricingField.UNIT_PRICE, amount: 1800 }, manager);
    expect(result.freight_amount).toBe(expectedFreight);
    expect(result.note).toContain(`vat=${expectedVat}`);
    expect(result.note).toContain(`thanh_toan=${expectedFreight}`);
  });

  it('includes VAT when inline extra services change', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      id: '76',
      freight_amount: '183600',
      note: 'cuoc_chinh=150000 | phu_phi=20000 | vat_enabled=1 | vat_manual=0 | vat=13600',
    }));
    const result = await service.updatePricing('76', { field: WaybillPricingField.SURCHARGE, amount: 50000 }, manager);
    expect(result.freight_amount).toBe(216000);
    expect(result.note).toContain('vat=16000');
  });

  it('retains VAT when changing COD without taxing the COD amount', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      id: '76',
      freight_amount: '183600',
      cod_amount: '500000',
      note: 'phuong_thuc=Người nhận thanh toán | cuoc_chinh=150000 | phu_phi=20000 | vat_enabled=1 | vat=13600',
    }));
    const result = await service.updatePricing('76', { field: WaybillPricingField.COD_AMOUNT, amount: 600000 }, manager);
    expect(result.freight_amount).toBe(183600);
    expect(result.cc_amount).toBe(183600);
    expect(result.note).toContain('vat=13600');
    expect(result.note).toContain('thanh_toan=783600');
  });

  it('recalculates automatic VAT when the inline billing unit changes', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      id: '76',
      volumetric_weight: '100',
      freight_amount: '183600',
      note: 'billing_unit=Kg | unit_price=1500 | phu_phi=20000 | cuoc_chinh=150000 | vat_enabled=1 | vat_manual=0 | vat=13600',
    }));
    const result = await service.updateBillingUnit('76', { billing_unit: 'Trọn gói' }, manager);
    expect(result.freight_amount).toBe(23220);
    expect(result.note).toContain('vat=1720');
    expect(result.note).toContain('thanh_toan=23220');
  });

  it('updates inline billing_unit and recalculates freight if unit_price is present', async () => {
    const waybill = makeWaybill({
      id: '77',
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      volumetric_weight: '100',
      freight_amount: '170000',
      cost_amount: '170000',
      note: 'ma_kh=KHACHLE | billing_unit=Kg | unit_price=1500 | phu_phi=20000 | cuoc_chinh=150000 | tong_cuoc=170000 | thanh_toan=170000',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    const result = await service.updateBillingUnit('77', {
      billing_unit: 'Trọn gói',
    }, manager);

    expect(result).toMatchObject({
      id: '77',
      freight_amount: 21500, // 1 * 1500 + 20000 = 21500
    });
    expect(result.note).toContain('billing_unit=Trọn gói');
    expect(result.note).toContain('cuoc_chinh=1500');
    expect(result.note).toContain('tong_cuoc=21500');
  });

  it('updates inline billing_unit when unit_price is 0 without changing freight', async () => {
    const waybill = makeWaybill({
      id: '78',
      current_state: WaybillStatus.IN_WAREHOUSE,
      status: WaybillStatus.IN_WAREHOUSE,
      freight_amount: '50000',
      cost_amount: '50000',
      note: 'ma_kh=KHACHLE | billing_unit=Kg | unit_price=0 | cuoc_chinh=50000',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    const result = await service.updateBillingUnit('78', {
      billing_unit: 'Khối',
    }, manager);

    expect(result).toMatchObject({
      id: '78',
      freight_amount: 50000,
    });
    expect(result.note).toContain('billing_unit=Khối');
  });

  it('bulk payment creates one exact payment per selected bill and marks each bill paid', async () => {
    const firstWaybill = makeWaybill({
      id: '76',
      waybill_code: 'ECOHAN109076',
      freight_amount: '8400000',
      customer_payment_status: null,
    });
    const secondWaybill = makeWaybill({
      id: '92',
      waybill_code: 'ECOHAN109092',
      freight_amount: '11592000',
      customer_payment_status: null,
    });
    waybillsRepository.find.mockResolvedValue([firstWaybill, secondWaybill]);
    cashVouchersRepository.find.mockResolvedValue([]);

    const result = await service.createBulkCashPayment({
      items: [
        { waybill_id: '76', waybill_code: 'ECOHAN109076', amount: 8_400_000 },
        { waybill_id: '92', waybill_code: 'ECOHAN109092', amount: 11_592_000 },
      ],
      fund_id: 'fund-1',
      note: 'Thanh toán khách hàng FUHUA',
    }, manager);

    expect(cashVouchersRepository.create).toHaveBeenNthCalledWith(1, expect.objectContaining({
      waybill_id: '76',
      waybill_code: 'ECOHAN109076',
      amount: '8400000',
      voucher_type: 'Thu',
    }));
    expect(cashVouchersRepository.create).toHaveBeenNthCalledWith(2, expect.objectContaining({
      waybill_id: '92',
      waybill_code: 'ECOHAN109092',
      amount: '11592000',
      voucher_type: 'Thu',
    }));
    expect(waybillsRepository.save).toHaveBeenCalledWith([
      expect.objectContaining({ id: '76', customer_payment_status: CustomerPaymentStatus.PAID }),
      expect.objectContaining({ id: '92', customer_payment_status: CustomerPaymentStatus.PAID }),
    ]);
    expect(result.updated_waybill_ids).toEqual(['76', '92']);
  });

  it('uses collected surplus across bills and records only the actual cash in the fund', async () => {
    const debt = makeWaybill({ id: '1', waybill_code: 'DEBT', ma_kh: 'KH', freight_amount: '11100000' });
    const cod = makeWaybill({ id: '2', waybill_code: 'COD', ma_kh: 'KH', freight_amount: '1800000' });
    const manual = makeWaybill({ id: '3', waybill_code: 'MANUAL', ma_kh: 'KH', freight_amount: '1000000' });
    waybillsRepository.find.mockResolvedValue([debt, cod, manual]);
    dataSource.query.mockImplementation(async (sql: string) => sql.includes('FROM customers') ? [{ id: '8' }] : []);
    cashVouchersRepository.find.mockResolvedValue([
      { waybill_id: '2', voucher_type: 'Thu', amount: '6714000', fund_id: 'fund-1', source_type: 'COD_COLLECTION' },
      { waybill_id: '3', voucher_type: 'Thu', amount: '2276000', fund_id: 'fund-1', source_type: 'MANUAL' },
    ]);

    const result = await service.createBulkCashPayment({
      items: [{ waybill_id: '1', waybill_code: 'DEBT', amount: 11_100_000, expected_remaining: 11_100_000 }],
      credit_waybill_ids: ['2', '3'], customer_code: 'KH', fund_id: 'fund-1', expected_cash_amount: 4_910_000,
    }, manager);

    expect(result.items).toEqual([
      expect.objectContaining({ waybill_id: '1', amount: '4910000', source_type: 'MANUAL', fund_id: 'fund-1' }),
      expect.objectContaining({ waybill_id: '1', amount: '6190000', voucher_type: 'Thu', source_type: 'CUSTOMER_OFFSET', fund_id: null }),
      expect.objectContaining({ waybill_id: '2', amount: '4914000', voucher_type: 'Chi', source_type: 'CUSTOMER_OFFSET', fund_id: null }),
      expect.objectContaining({ waybill_id: '3', amount: '1276000', voucher_type: 'Chi', source_type: 'CUSTOMER_OFFSET', fund_id: null }),
    ]);
    expect(debt).toMatchObject({ customer_payment_status: CustomerPaymentStatus.PAID });
  });

  it('rejects a retry of a partial zero-cash settlement after the debt changes', async () => {
    const debt = makeWaybill({ id: '1', waybill_code: 'DEBT', ma_kh: 'KH', freight_amount: '500' });
    const credit = makeWaybill({ id: '2', waybill_code: 'COD', ma_kh: 'KH', freight_amount: '100' });
    waybillsRepository.find.mockResolvedValue([debt, credit]);
    dataSource.query.mockImplementation(async (sql: string) => sql.includes('FROM customers') ? [{ id: '8' }] : []);
    const receipts = [{ waybill_id: '2', voucher_type: 'Thu', amount: '400', fund_id: 'fund-1' }];
    cashVouchersRepository.find.mockResolvedValue(receipts);
    const payment = {
      items: [{ waybill_id: '1', waybill_code: 'DEBT', amount: 100, expected_remaining: 500 }],
      credit_waybill_ids: ['2'], customer_code: 'KH', expected_cash_amount: 0,
    };
    const result = await service.createBulkCashPayment(payment, manager);
    expect(cashFundsRepository.findOne).not.toHaveBeenCalled();
    expect(result.items).toHaveLength(2);
    cashVouchersRepository.find.mockResolvedValue([...receipts, ...result.items]);
    await expect(service.createBulkCashPayment(payment, manager)).rejects.toThrow(ConflictException);
    expect(cashVouchersRepository.save).toHaveBeenCalledTimes(1);
  });

  it('cho phép phân giao chặng cuối không chọn tuyến và biển kiểm soát', async () => {
    hubsRepository.findOne.mockResolvedValue({ id: '2', code: 'HAN', is_active: true });
    const waybill = makeWaybill({
      current_state: WaybillStatus.AT_DEST_HUB,
      status: WaybillStatus.AT_DEST_HUB,
      dest_hub_id: '2',
      route_code: null,
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    usersRepository.findOne.mockResolvedValue({
      id: 'd1',
      full_name: 'Tài xế A',
      role_mask: Roles.DRIVER,
      hub_id: '2',
      is_active: true,
    });

    await service.updateStatus('1', {
      status: WaybillStatus.OUT_FOR_DELIVERY,
      assignment_type: 'INTERNAL',
      driver_id: 'd1',
      driver_name: 'Tài xế A',
    }, manager);

    expect(waybill).toMatchObject({
      current_state: WaybillStatus.OUT_FOR_DELIVERY,
      route_code: null,
      last_mile_driver_id: 'd1',
      last_mile_license_plate: null,
      xe_phat: null,
    });
  });

  it('lưu đối tác khi phân giao chặng cuối', async () => {
    hubsRepository.findOne.mockResolvedValue({ id: '2', code: 'HAN', is_active: true });
    const waybill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    vendorsRepository.findOne.mockResolvedValue({ id: 'v1', name: 'Đối tác HCM', status: 'ACTIVE' });

    await service.updateStatus('1', {
      status: WaybillStatus.OUT_FOR_DELIVERY,
      assignment_type: 'PARTNER',
      route_code: 'HCM-Q2',
      vendor_id: 'v1',
      driver_name: 'Tài xế đối tác',
      license_plate: '50H-67890',
    }, manager);

    expect(waybill).toMatchObject({
      delivery_assignment_type: 'PARTNER',
      last_mile_driver_id: null,
      last_mile_truck_id: null,
      last_mile_vendor_id: 'v1',
      last_mile_driver_name: 'Tài xế đối tác',
      last_mile_license_plate: '50H-67890',
      xe_phat: '50H-67890',
    });
  });

  it('lưu xe công nghệ khi phân giao chặng cuối', async () => {
    hubsRepository.findOne.mockResolvedValue({ id: '2', code: 'HAN', is_active: true });
    const waybill = makeWaybill({ current_state: WaybillStatus.AT_DEST_HUB, status: WaybillStatus.AT_DEST_HUB });
    waybillsRepository.findOne.mockResolvedValue(waybill);
    vendorsRepository.findOne.mockResolvedValue({ id: 'v2', name: 'Grab Express', status: 'ACTIVE' });

    await service.updateStatus('1', {
      status: WaybillStatus.OUT_FOR_DELIVERY,
      assignment_type: 'TECHNOLOGY',
      vendor_id: 'v2',
      license_plate: '59A-12345',
    }, manager);

    expect(waybill).toMatchObject({
      delivery_assignment_type: 'TECHNOLOGY',
      last_mile_vendor_id: 'v2',
      last_mile_driver_name: 'Grab Express',
      last_mile_license_plate: '59A-12345',
    });
  });

  it('bắt buộc và lưu lý do khi giao hàng không thành công', async () => {
    const waybill = makeWaybill({ current_state: WaybillStatus.OUT_FOR_DELIVERY, status: WaybillStatus.OUT_FOR_DELIVERY });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    await expect(service.updateStatus('1', { status: WaybillStatus.RETURNED }, manager)).rejects.toThrow(BadRequestException);
    await service.updateStatus('1', { status: WaybillStatus.RETURNED, failure_reason: 'Khách hẹn lại ngày khác' }, manager);

    expect((waybill as any).last_delivery_failure_reason).toBe('Khách hẹn lại ngày khác');
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELIVERY_FAILED' }));
  });

  it('correctStatus mở lại chuyến khi sửa nhầm đơn đã giao', async () => {
    const split = {
      id: 's1', waybill_id: '1', trip_id: 't1', package_count: 1,
      load_status: WaybillSplitLoadStatus.DELIVERED,
    };
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.DELIVERED,
      status: WaybillStatus.DELIVERED,
      manifest_id: 'm1',
      delivered_at: new Date(),
    }));
    splitsRepository.find.mockResolvedValue([split]);
    manifestWaybillsRepository.find.mockResolvedValue([]);
    tripsRepository.findOne.mockResolvedValue({ id: 't1', status: TripStatus.COMPLETED, manifest_id: 'm1', truck_id: null });
    manifestsRepository.findOne.mockResolvedValue({ id: 'm1', status: ManifestStatus.COMPLETED });

    const result = await service.correctStatus('1', { status: WaybillStatus.AT_DEST_HUB, trip_id: 't1' }, manager);

    expect(result.status).toBe(WaybillStatus.AT_DEST_HUB);
    expect(split.load_status).toBe(WaybillSplitLoadStatus.IN_TRANSIT);
    expect(tripsRepository.save).toHaveBeenCalledWith(expect.objectContaining({ status: TripStatus.ARRIVED }));
  });

  it('correctStatus giữ phần kiện chưa đi trong tồn kho', async () => {
    const split = {
      id: 's38', waybill_id: '1', trip_id: 't1', package_count: 38,
      load_status: WaybillSplitLoadStatus.DELIVERED,
    };
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      current_state: WaybillStatus.DELIVERED,
      status: WaybillStatus.DELIVERED,
      package_count: 138,
      delivered_at: new Date(),
    }));
    splitsRepository.find.mockResolvedValue([split]);
    tripsRepository.findOne.mockResolvedValue({ id: 't1', status: TripStatus.COMPLETED, manifest_id: null, truck_id: null });

    const result = await service.correctStatus('1', {
      status: WaybillStatus.AT_DEST_HUB,
      trip_id: 't1',
    }, manager);

    expect(result.status).toBe(WaybillStatus.IN_WAREHOUSE);
    expect(split.load_status).toBe(WaybillSplitLoadStatus.IN_TRANSIT);
  });

  it('softDelete only allows DIRECTOR and soft deletes mutable waybills', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    await expect(service.softDelete('1', manager)).rejects.toThrow(ForbiddenException);

    const waybill = makeWaybill();
    waybillsRepository.findOne.mockResolvedValue(waybill);
    await expect(service.softDelete('1', director)).resolves.toBeUndefined();
    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      deleted_at: expect.any(Date),
      updated_by: director.id,
    }));
  });

  it('response omits fee fields for non-manager users', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({
      cod_amount: 10,
      freight_amount: 20,
      cc_amount: 30,
      creator: {
        id: 'u2',
        username: 'kho.han',
        full_name: 'Nhân viên kho Hà Nội',
        password_hash: 'must-not-leak',
        hub_id: '1',
      },
    }));
    const result = await service.findOne('1', warehouse);
    expect(result).not.toHaveProperty('cod_amount');
    expect(result).not.toHaveProperty('freight_amount');
    expect(result).not.toHaveProperty('cc_amount');
    expect(result.creator).toEqual({
      id: 'u2',
      username: 'kho.han',
      name: 'Nhân viên kho Hà Nội',
      full_name: 'Nhân viên kho Hà Nội',
      hub_id: '1',
    });
    expect(result.creator).not.toHaveProperty('password_hash');
    expect(waybillsRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({
      relations: expect.arrayContaining(['last_mile_driver', 'creator']),
    }));
  });

  it('response exposes only COD amount to accountant for hub reconciliation', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ cod_amount: 10, cost_amount: 15, freight_amount: 20, cc_amount: 30 }));
    const result = await service.findOne('1', accountant);
    expect(result.cod_amount).toBe(10);
    expect(result.customer_payment_due_amount).toBe(20);
    expect(result).not.toHaveProperty('cost_amount');
    expect(result).not.toHaveProperty('freight_amount');
    expect(result).not.toHaveProperty('cc_amount');
  });

  it('does not expose technical key-value metadata as a load-planning item note', () => {
    const metadata = [
      'ma_kh=ATAN',
      'content=DJ807001-17 pallet',
      'loai_bp=CPN',
      'dich_vu=Tiêu chuẩn 72h',
      'billing_unit=Kg',
      'unit_price=1700',
      'giao_hang=Tận nơi',
      'phuong_thuc=Công nợ tháng',
      'volumetric_weight=14463',
      'the_tich_m3=4.2',
    ].join(' | ');
    const item = (service as any).mapLoadPlanningItem(
      makeWaybill({ note: metadata, noi_dung: 'DJ807001-17 pallet' }),
      { id: 'split-1', package_count: 17, note: null },
      0,
      manager,
    );

    expect(item.mat_hang).toBe('DJ807001-17 pallet');
    expect(item.mat_hang_note).toBeNull();
    expect(String(item.mat_hang_note || '')).not.toContain('ma_kh=');
  });

  it('includes waybill images in load-planning rows so truck printouts can render thumbnails', () => {
    const item = (service as any).mapLoadPlanningItem(
      makeWaybill({ delivery_photo_url: 'https://example.com/one.jpg|https://example.com/two.jpg' }),
      { id: 'split-1', package_count: 1, note: null },
      0,
      manager,
    );

    expect(item.delivery_photo_url).toBe('https://example.com/one.jpg|https://example.com/two.jpg');
  });

  it('uses the decoded user note or a legacy plain note for load planning', () => {
    const encodedItem = (service as any).mapLoadPlanningItem(
      makeWaybill({ note: `content=Máy móc | user_note=${encodeURIComponent('Cần xe nâng khi dỡ')}` }),
      { id: 'split-1', package_count: 1, note: null },
      0,
      manager,
    );
    const legacyItem = (service as any).mapLoadPlanningItem(
      makeWaybill({ note: 'Lô hàng dễ vỡ' }),
      { id: 'split-2', package_count: 1, note: null },
      0,
      manager,
    );

    expect(encodedItem.mat_hang_note).toBe('Cần xe nâng khi dỡ');
    expect(legacyItem.mat_hang_note).toBe('Lô hàng dễ vỡ');
  });

  it('getByCode returns accessible waybill by code', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill());
    await expect(service.getByCode('ECO1', warehouse)).resolves.toMatchObject({ waybill_code: 'ECO1' });
  });

  it('resolveProofOfDelivery distinguishes a ready waybill from an already delivered one', async () => {
    waybillsRepository.findOne
      .mockResolvedValueOnce(makeWaybill({ current_state: WaybillStatus.RETURNED, status: WaybillStatus.RETURNED }))
      .mockResolvedValueOnce(makeWaybill({ current_state: WaybillStatus.DELIVERED, status: WaybillStatus.DELIVERED }));

    await expect(service.resolveProofOfDelivery(' eco1 ', warehouse)).resolves.toMatchObject({
      outcome: 'READY',
      waybill: { id: '1', waybill_code: 'ECO1', current_state: WaybillStatus.RETURNED },
    });
    await expect(service.resolveProofOfDelivery('ECO1', warehouse)).resolves.toMatchObject({
      outcome: 'ALREADY_DELIVERED',
      waybill: { id: '1', current_state: WaybillStatus.DELIVERED },
    });
  });

  it('confirmProofOfDelivery attaches the matching signed image and delivers an old waybill directly', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.CANCELLED,
      status: WaybillStatus.CANCELLED,
      delivery_photo_url: '/uploads/waybill-images/old.jpg',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    const result = await service.confirmProofOfDelivery({
      waybill_code: 'ECO1',
      photo_url: '/uploads/waybill-images/signed.jpg',
    }, warehouse);

    expect(result).toMatchObject({ outcome: 'SUCCESS' });
    expect(waybillsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      current_state: WaybillStatus.DELIVERED,
      status: WaybillStatus.DELIVERED,
      delivery_photo_url: '/uploads/waybill-images/old.jpg|/uploads/waybill-images/signed.jpg',
      delivered_at: expect.any(Date),
      delivery_time: expect.any(Date),
      last_audit_action: 'PROOF_OF_DELIVERY',
    }));
    expect(changeLogsRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PROOF_OF_DELIVERY',
      waybill_id: '1',
    }));
  });

  it('confirmProofOfDelivery never attaches a new image when the waybill is already delivered', async () => {
    const waybill = makeWaybill({
      current_state: WaybillStatus.DELIVERED,
      status: WaybillStatus.DELIVERED,
      delivery_photo_url: '/uploads/waybill-images/original-proof.jpg',
    });
    waybillsRepository.findOne.mockResolvedValue(waybill);

    await expect(service.confirmProofOfDelivery({
      waybill_code: 'ECO1',
      photo_url: '/uploads/waybill-images/wrong.jpg',
    }, warehouse)).resolves.toMatchObject({ outcome: 'ALREADY_DELIVERED' });

    expect((waybill as any).delivery_photo_url).toBe('/uploads/waybill-images/original-proof.jpg');
    expect(waybillsRepository.save).not.toHaveBeenCalled();
  });

  it('getByCode finds a legacy hyphenated record from the contiguous printed code', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ waybill_code: 'ECO-HAN-108962' }));

    await expect(service.getByCode('ECOHAN108962', warehouse))
      .resolves.toMatchObject({ waybill_code: 'ECO-HAN-108962' });
    expect(waybillsRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.arrayContaining([
        expect.objectContaining({ waybill_code: 'ECOHAN108962' }),
        expect.objectContaining({ waybill_code: 'ECO-HAN-108962' }),
      ]),
    }));
  });

  it('getByCode preserves a legacy zero-padded sequence when building lookup candidates', async () => {
    waybillsRepository.findOne.mockResolvedValue(makeWaybill({ waybill_code: 'ECO-HAN-001' }));

    await expect(service.getByCode('ECOHAN001', warehouse))
      .resolves.toMatchObject({ waybill_code: 'ECO-HAN-001' });
    expect(waybillsRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.arrayContaining([
        expect.objectContaining({ waybill_code: 'ECO-HAN-001' }),
      ]),
    }));
  });

  it('getInventory, getIncoming and getOverdue delegate to filtered lists', async () => {
    const findAll = jest.spyOn(service, 'findAll').mockResolvedValue({ items: [], meta: {} } as any);
    await service.getInventory({}, warehouse);
    await service.getIncoming({}, warehouse);
    await service.getOverdue({}, warehouse);
    expect(findAll).toHaveBeenCalledTimes(3);
  });
});
