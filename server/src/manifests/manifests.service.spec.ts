import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Roles } from '../common/roles';
import { TripStatus, WaybillState } from '../common/enums';
import { HubEntity } from '../hubs/hub.entity';
import { TripEntity } from '../trips/trip.entity';
import { WaybillEntity } from '../waybills/waybill.entity';
import { WaybillSplitEntity } from '../waybills/waybill-split.entity';
import { WaybillSplitLoadStatus } from '../waybills/dto/waybill-split-load-status.enum';
import { ManifestStatus } from './dto/manifest.enums';
import { ManifestWaybillEntity } from './manifest-waybill.entity';
import { ManifestEntity } from './manifest.entity';
import { ManifestsService } from './manifests.service';

const makeRepo = () => ({
  create: jest.fn((value) => ({ ...value })),
  save: jest.fn(async (value) => value),
  update: jest.fn(async () => undefined),
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn(),
  delete: jest.fn(),
  createQueryBuilder: jest.fn(),
});

const dispatcher = { id: 'u1', role_mask: Roles.DISPATCHER, hub_id: '1' } as any;
const manager = { id: 'm1', role_mask: Roles.MANAGER, hub_id: null } as any;

const draftManifest = (overrides: Record<string, any> = {}) => ({
  id: '10',
  manifest_code: 'MF-20260526-001',
  origin_hub_id: '1',
  dest_hub_id: '2',
  seal_code: '',
  status: ManifestStatus.DRAFT,
  manifest_waybills: [],
  created_by: 'u1',
  ...overrides,
});

const waybill = (overrides: Record<string, any> = {}) => ({
  id: '100',
  waybill_code: 'WB100',
  origin_hub_id: '1',
  dest_hub_id: '2',
  current_hub_id: '1',
  current_state: WaybillState.IN_WAREHOUSE,
  status: WaybillState.IN_WAREHOUSE,
  weight: 5,
  cod_amount: 10,
  manifest_id: null,
  ...overrides,
});

describe('ManifestsService', () => {
  let service: ManifestsService;
  let manifestsRepo: ReturnType<typeof makeRepo>;
  let linksRepo: ReturnType<typeof makeRepo>;
  let waybillsRepo: ReturnType<typeof makeRepo>;
  let splitsRepo: ReturnType<typeof makeRepo>;
  let hubsRepo: ReturnType<typeof makeRepo>;
  let tripsRepo: ReturnType<typeof makeRepo>;

  beforeEach(async () => {
    manifestsRepo = makeRepo();
    linksRepo = makeRepo();
    waybillsRepo = makeRepo();
    splitsRepo = makeRepo();
    hubsRepo = makeRepo();
    tripsRepo = makeRepo();
    tripsRepo.findOne.mockResolvedValue(null);
    hubsRepo.findOne.mockResolvedValue({ id: '1', is_active: true });
    manifestsRepo.findOne.mockImplementation(async (options: any) => {
      if (options?.where?.manifest_code) return null;
      return draftManifest();
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        ManifestsService,
        { provide: getRepositoryToken(ManifestEntity), useValue: manifestsRepo },
        { provide: getRepositoryToken(ManifestWaybillEntity), useValue: linksRepo },
        { provide: getRepositoryToken(WaybillEntity), useValue: waybillsRepo },
        { provide: getRepositoryToken(WaybillSplitEntity), useValue: splitsRepo },
        { provide: getRepositoryToken(HubEntity), useValue: hubsRepo },
        { provide: getRepositoryToken(TripEntity), useValue: tripsRepo },
      ],
    }).compile();

    service = moduleRef.get(ManifestsService);
  });

  it('create manifest thành công và sinh manifest_code unique', async () => {
    manifestsRepo.findOne.mockResolvedValue(null);
    const result = await service.create({ origin_hub_id: '1', dest_hub_id: '2', note: 'N' }, dispatcher);
    expect(result.manifest_code).toMatch(/^MF-\d{8}-001$/);
    expect(result.status).toBe(ManifestStatus.DRAFT);
    expect(manifestsRepo.save).toHaveBeenCalled();
  });

  it('create với hub inactive phải bị chặn', async () => {
    hubsRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.create({ origin_hub_id: '1', dest_hub_id: '2' }, dispatcher)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('findAll filter keyword/status/hub/trip/date range', async () => {
    const qb = mockQb();
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[draftManifest()], 1]);
    await service.findAll({ keyword: 'MF', status: ManifestStatus.DRAFT, trip_status: `${TripStatus.IN_TRANSIT},${TripStatus.ARRIVED}`, origin_hub_id: '1', dest_hub_id: '2', trip_id: '9', from_date: '2026-05-01', to_date: '2026-05-26', page: 1, limit: 10 }, manager);
    const whereSql = qb.andWhere.mock.calls.map((call: any[]) => String(call[0])).join(' ');
    expect(whereSql).toContain('manifest.status');
    expect(whereSql).toContain('trip.status');
    expect(whereSql).toContain('manifest.origin_hub_id');
    expect(whereSql).toContain('manifest.dest_hub_id');
    expect(whereSql).toContain('trip.id');
    expect(whereSql).toContain('manifest.created_at >=');
    expect(whereSql).toContain('manifest.created_at <=');
  });

  it('findAll không chuyển chuyến nhiều HUB sang Đã tới tại mốc HUB đầu', async () => {
    const intermediateArrival = new Date(Date.now() - 60_000);
    const finalArrival = new Date(Date.now() + 60_000);
    const trip = {
      id: '5',
      status: TripStatus.IN_TRANSIT,
      expected_arrival_time: intermediateArrival,
      arrival_time: intermediateArrival,
      manifest_id: '10',
    };
    const qb = mockQb();
    tripsRepo.find.mockResolvedValue([trip]);
    splitsRepo.find.mockResolvedValue([
      { trip_id: '5', expected_arrival_at: intermediateArrival, waybill: { dest_hub_id: '2' } },
      { trip_id: '5', expected_arrival_at: finalArrival, waybill: { dest_hub_id: '3' } },
    ]);
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[], 0]);

    await service.findAll({}, manager);

    expect(trip).toMatchObject({
      status: TripStatus.IN_TRANSIT,
      expected_arrival_time: finalArrival,
    });
    expect(tripsRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      id: '5',
      status: TripStatus.IN_TRANSIT,
      expected_arrival_time: finalArrival,
    }));
    expect(splitsRepo.update).not.toHaveBeenCalled();
  });

  it('findAll sửa chuyến cũ đã nhảy Đã tới ở HUB trung gian về Đang chạy', async () => {
    const intermediateArrival = new Date(Date.now() - 60_000);
    const finalArrival = new Date(Date.now() + 60_000);
    const trip = {
      id: '6',
      status: TripStatus.ARRIVED,
      expected_arrival_time: intermediateArrival,
      arrival_time: intermediateArrival,
      manifest_id: '10',
    };
    const qb = mockQb();
    tripsRepo.find.mockResolvedValue([trip]);
    splitsRepo.find.mockResolvedValue([
      { trip_id: '6', expected_arrival_at: intermediateArrival, waybill: { dest_hub_id: '2' } },
      { trip_id: '6', expected_arrival_at: finalArrival, waybill: { dest_hub_id: '3' } },
    ]);
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[], 0]);
    linksRepo.find.mockResolvedValue([]);

    await service.findAll({}, manager);

    expect(trip).toMatchObject({ status: TripStatus.IN_TRANSIT, arrival_time: null });
    expect(splitsRepo.update).toHaveBeenCalledWith(
      { trip_id: '6', load_status: WaybillSplitLoadStatus.ARRIVED },
      { load_status: WaybillSplitLoadStatus.IN_TRANSIT },
    );
  });

  it('findAll calculates order, package and weight totals from manifest waybills', async () => {
    const qb = mockQb();
    const manifest = draftManifest({ trips: [{ id: '5', status: TripStatus.IN_TRANSIT }] });
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[manifest], 1]);
    linksRepo.find.mockResolvedValue([
      { manifest_id: '10', waybill_id: '100', dispatch_fields: { so_luong: '2', kg: '12.5' }, waybill: waybill({ id: '100', package_count: 4, weight: 25, current_state: WaybillState.DELIVERED, status: WaybillState.DELIVERED }) },
      { manifest_id: '10', waybill_id: '101', dispatch_fields: null, waybill: waybill({ id: '101', package_count: 3, weight: 15, delivery_preparation_status: 'SCHEDULED' }) },
    ]);

    const result = await service.findAll({}, manager);

    expect(result.items[0]).toMatchObject({
      waybill_count: 2,
      total_waybills: 2,
      total_packages: 5,
      total_weight: 27.5,
      processed_waybills: 2,
      delivered_waybills: 1,
      pending_delivery_waybills: 1,
    });
  });

  it('findAll falls back to waybill weight when legacy dispatch weight is zero', async () => {
    const qb = mockQb();
    const manifest = draftManifest({ trips: [{ id: '5', status: TripStatus.COMPLETED }] });
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[manifest], 1]);
    linksRepo.find.mockResolvedValue([{
      manifest_id: '10',
      waybill_id: '100',
      dispatch_fields: { so_luong: '2', kg: '0' },
      waybill: waybill({ id: '100', package_count: 4, weight: 30 }),
    }]);

    const result = await service.findAll({}, manager);

    expect(result.items[0]).toMatchObject({
      waybill_count: 1,
      total_packages: 2,
      total_weight: 15,
    });
  });

  it('findAll recovers legacy cargo from trip splits without duplicating split waybills', async () => {
    const qb = mockQb();
    const manifest = draftManifest({ trips: [{ id: '5', status: TripStatus.ARRIVED }] });
    const splitWaybill = waybill({ id: '100', package_count: 4, weight: 30 });
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[manifest], 1]);
    linksRepo.find.mockResolvedValue([]);
    splitsRepo.find.mockResolvedValue([
      { trip_id: '5', waybill_id: '100', package_count: 2, waybill: splitWaybill },
      { trip_id: '5', waybill_id: '100', package_count: 1, waybill: splitWaybill },
    ]);

    const result = await service.findAll({}, manager);

    expect(result.items[0]).toMatchObject({
      waybill_count: 1,
      total_packages: 3,
      total_weight: 22.5,
    });
  });

  it('user hub chỉ thấy manifest thuộc hub mình', async () => {
    const qb = mockQb();
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[], 0]);
    await service.findAll({}, dispatcher);
    expect(qb.andWhere).toHaveBeenCalledWith(expect.any(Object));
  });

  it('user không có hub không thấy manifest nào', async () => {
    const qb = mockQb();
    manifestsRepo.createQueryBuilder.mockReturnValue(qb);
    qb.getManyAndCount.mockResolvedValue([[], 0]);
    await service.findAll({}, { ...dispatcher, hub_id: null });
    expect(qb.andWhere).toHaveBeenCalledWith('1 = 0');
  });

  it('uses the bill and all its trips for amounts, including the rounding remainder', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({
      trips: [{ id: '5', status: TripStatus.ARRIVED }],
      manifest_waybills: [{ manifest_id: '10', waybill_id: '100', dispatch_fields: { cod: '9000' },
        waybill: waybill({ package_count: 3, cod_amount: '100', cc_amount: '51', payment_type: 'CC' }) }],
    }));
    splitsRepo.find.mockResolvedValue(['4', '5', '6'].map(id => ({
      id, waybill_id: '100', trip_id: id, package_count: 1,
    })));
    const result = await service.findOne('10', manager);
    expect(result.manifest_waybills[0].waybill).toMatchObject({ allocated_cod: 34, allocated_collect: 51 });
  });

  it('findOne hiển thị đúng số kiện thực nằm trên chuyến cũ', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({
      trips: [{ id: '5', status: TripStatus.ARRIVED }],
      manifest_waybills: [{
        manifest_id: '10',
        waybill_id: '100',
        loading_position: 1,
        dispatch_fields: null,
        waybill: waybill({ package_count: 138, weight: 2760, the_tich_m3: 13.8, volumetric_weight: 6900,
          noi_dung: 'A · 100 kiện\nB · 38 kiện', cargo_items: [{ code: 'A', package_count: 100 }, { code: 'B', package_count: 38 }],
        }),
      }],
    }));
    splitsRepo.find.mockResolvedValue([
      { id: 's1', waybill_id: '100', trip_id: '5', package_count: 30, cargo_items: [{ code: 'B', package_count: 30 }] },
      { id: 's2', waybill_id: '100', trip_id: '5', package_count: 8, cargo_items: [{ code: 'B', package_count: 8 }] },
    ]);

    const result = await service.findOne('10', manager);

    expect(result.manifest_waybills[0].dispatch_fields).toMatchObject({
      so_luong: '38',
      loaded_cargo_description: 'B · 38 kiện',
      kg: 760,
      m3: 3.8,
      qd: 1900,
    });
    expect(result.manifest_waybills[0].waybill.noi_dung).toBe('A · 100 kiện\nB · 38 kiện');
  });

  it('findOne dùng giờ dự kiến mới trên split khi in lại bảng kê', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({
      trips: [{ id: '5', status: TripStatus.IN_TRANSIT }],
      manifest_waybills: [{
        manifest_id: '10',
        waybill_id: '100',
        loading_position: 1,
        dispatch_fields: { expected_arrival_at: '2026-08-21T16:28:00.000Z' },
        waybill: waybill(),
      }],
    }));
    splitsRepo.find.mockResolvedValue([{
      id: 's1',
      waybill_id: '100',
      trip_id: '5',
      package_count: 1,
      expected_arrival_at: new Date('2026-08-21T03:28:00.000Z'),
    }]);

    const result = await service.findOne('10', manager);

    expect(result.manifest_waybills[0].dispatch_fields?.expected_arrival_at)
      .toBe('2026-08-21T03:28:00.000Z');
  });

  it('findOne hiển thị vị trí liên tục khi dữ liệu cũ bị khuyết số', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({
      manifest_waybills: [
        { manifest_id: '10', waybill_id: '101', loading_position: 14, waybill: waybill({ id: '101' }) },
        { manifest_id: '10', waybill_id: '102', loading_position: 16, waybill: waybill({ id: '102' }) },
      ],
    }));

    const result = await service.findOne('10', manager);

    expect(result.manifest_waybills.map((link: any) => link.loading_position)).toEqual([1, 2]);
  });

  it('addWaybills thành công', async () => {
    const manifest = draftManifest();
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([]);
    splitsRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ package_count: 1 })]);
    linksRepo.create.mockImplementation((value) => value);
    await service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher);
    expect(linksRepo.save).toHaveBeenCalledWith([expect.objectContaining({
      manifest_id: '10',
      waybill_id: '100',
      dispatch_fields: expect.objectContaining({ so_luong: '1' }),
    })]);
    expect(splitsRepo.save).toHaveBeenCalled();
    expect(waybillsRepo.save).toHaveBeenCalledWith([expect.objectContaining({ manifest_id: '10' })]);
  });

  it('addWaybills chỉ phân bổ đúng số kiện khi thêm một phần', async () => {
    const manifest = draftManifest({ status: ManifestStatus.CLOSED });
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([]);
    splitsRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ id: '100', package_count: 10 })]);
    linksRepo.create.mockImplementation((value) => value);
    await service.addWaybills('10', { items: [{ waybill_id: '100', package_count: 5 }] }, dispatcher);
    expect(linksRepo.save).toHaveBeenCalledWith([expect.objectContaining({
      manifest_id: '10',
      waybill_id: '100',
      dispatch_fields: expect.objectContaining({ so_luong: '5' }),
      loaded_at: null,
    })]);
    expect(splitsRepo.save).toHaveBeenCalledWith([expect.objectContaining({ waybill_id: '100', package_count: 5 })]);
    expect(waybillsRepo.save).not.toHaveBeenCalled();
  });

  it('addWaybills vào manifest CLOSED sau xếp hàng thành công', async () => {
    const manifest = draftManifest({ status: ManifestStatus.CLOSED });
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([{ manifest_id: '10', waybill_id: '99', loading_position: 2 }]);
    splitsRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ id: '100', package_count: 1 })]);
    linksRepo.create.mockImplementation((value) => value);
    await service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher);
    expect(linksRepo.save).toHaveBeenCalledWith([expect.objectContaining({ manifest_id: '10', waybill_id: '100', loading_position: 3, loaded_at: expect.any(Date) })]);
    expect(waybillsRepo.save).toHaveBeenCalledWith([expect.objectContaining({ manifest_id: '10', status: WaybillState.MANIFEST_CLOSED, current_state: WaybillState.MANIFEST_CLOSED })]);
  });

  it('lưu mã hàng được chọn và giữ nguyên tồn của các mã khác khi thêm vào chuyến', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.CLOSED, trip_id: '5' }));
    tripsRepo.findOne.mockResolvedValue({ id: '5', status: TripStatus.PLANNED });
    waybillsRepo.find.mockResolvedValue([waybill({ package_count: 8, cargo_items: [
      { code: 'A', package_count: 5 }, { code: 'B', package_count: 3 },
    ] })]);
    splitsRepo.find.mockResolvedValue([{ package_count: 2, cargo_items: [{ code: 'B', package_count: 2 }] }]);

    await service.addWaybills('10', { items: [{
      waybill_id: '100', package_count: 1, cargo_items: [{ code: 'B', package_count: 1 }],
    }] }, dispatcher);

    expect(splitsRepo.save).toHaveBeenCalledWith([expect.objectContaining({
      waybill_id: '100', trip_id: '5', package_count: 1, cargo_items: [{ code: 'B', package_count: 1 }],
    })]);
    expect(waybillsRepo.save).not.toHaveBeenCalled();
  });

  it.each([
    { cargoItems: [{ code: 'B', package_count: 2 }] },
    { cargoItems: [{ code: 'A', package_count: 1 }, { code: 'A', package_count: 1 }] },
    { cargoItems: [{ code: 'A', package_count: 1 }] },
  ])('chặn phân bổ mã hàng sai trước khi lưu: $cargoItems', async ({ cargoItems }) => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.CLOSED }));
    waybillsRepo.find.mockResolvedValue([waybill({ package_count: 8, cargo_items: [
      { code: 'A', package_count: 5 }, { code: 'B', package_count: 3 },
    ] })]);
    splitsRepo.find.mockResolvedValue([{ package_count: 2, cargo_items: [{ code: 'B', package_count: 2 }] }]);

    await expect(service.addWaybills('10', { items: [{
      waybill_id: '100', package_count: 2, cargo_items: cargoItems,
    }] }, dispatcher)).rejects.toBeInstanceOf(ConflictException);
    expect(linksRepo.save).not.toHaveBeenCalled();
    expect(splitsRepo.save).not.toHaveBeenCalled();
  });

  it('addWaybills sau khi chuyến IN_TRANSIT gắn đúng chuyến và xe', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.ASSIGNED_TO_TRIP, trip_id: '5' }));
    tripsRepo.findOne.mockResolvedValue({ id: '5', truck_id: '7', status: TripStatus.IN_TRANSIT });
    linksRepo.find.mockResolvedValue([]);
    splitsRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ package_count: 1 })]);
    linksRepo.create.mockImplementation((value) => value);

    await service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher);

    expect(splitsRepo.save).toHaveBeenCalledWith([expect.objectContaining({
      waybill_id: '100',
      trip_id: '5',
      truck_id: '7',
      load_status: WaybillSplitLoadStatus.IN_TRANSIT,
    })]);
    expect(waybillsRepo.save).toHaveBeenCalledWith([expect.objectContaining({
      current_state: WaybillState.IN_TRANSIT,
    })]);
  });

  it('addWaybills khi chuyến PLANNED vẫn được phép', async () => {
    const manifest = draftManifest({ status: ManifestStatus.ASSIGNED_TO_TRIP, trip_id: '5' });
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    tripsRepo.findOne.mockResolvedValue({ id: '5', status: TripStatus.PLANNED });
    linksRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ status: WaybillState.IN_WAREHOUSE, current_state: WaybillState.IN_WAREHOUSE })]);
    linksRepo.create.mockImplementation((value) => value);
    await service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher);
    expect(linksRepo.save).toHaveBeenCalled();
  });

  it('không cho thêm waybill chưa nhập kho vào manifest DRAFT', async () => {
    const manifest = draftManifest();
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ status: WaybillState.RECEIVED, current_state: WaybillState.RECEIVED })]);
    linksRepo.create.mockImplementation((value) => value);
    await expect(service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('không cho thêm waybill chưa nhập kho vào manifest CLOSED', async () => {
    const manifest = draftManifest({ status: ManifestStatus.CLOSED });
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ status: WaybillState.RECEIVED, current_state: WaybillState.RECEIVED })]);
    linksRepo.create.mockImplementation((value) => value);
    await expect(service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('add waybill đã thuộc manifest khác phải bị chặn', async () => {
    waybillsRepo.find.mockResolvedValue([waybill({ manifest_id: '99' })]);
    await expect(service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher)).rejects.toBeInstanceOf(ConflictException);
  });

  it('add waybill khác hub vẫn được nếu đúng trạng thái tồn', async () => {
    const manifest = draftManifest();
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ origin_hub_id: '3', current_hub_id: '3', dest_hub_id: '2' })]);
    linksRepo.create.mockImplementation((value) => value);
    await service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher);
    expect(linksRepo.save).toHaveBeenCalled();
  });

  it('add waybill khớp hub dù id kiểu number/string khác nhau', async () => {
    const manifest = draftManifest({ origin_hub_id: 1, dest_hub_id: 2 });
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ origin_hub_id: '1', dest_hub_id: '2', current_hub_id: '1' })]);
    linksRepo.create.mockImplementation((value) => value);
    await service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher);
    expect(linksRepo.save).toHaveBeenCalled();
  });

  it('add waybill khác hub đến vẫn được nếu đang ở kho khởi hành', async () => {
    const manifest = draftManifest({ origin_hub_id: '1', dest_hub_id: '2' });
    manifestsRepo.findOne.mockImplementation(async (options: any) => options?.where?.manifest_code ? null : manifest);
    linksRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ origin_hub_id: '9', dest_hub_id: '2', current_hub_id: '1' })]);
    linksRepo.create.mockImplementation((value) => value);
    await service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher);
    expect(linksRepo.save).toHaveBeenCalled();
  });

  it('addWaybills allows a waybill for another destination hub', async () => {
    const manifest = draftManifest({ dest_hub_id: '2' });
    manifestsRepo.findOne.mockImplementation(async (options: any) => (
      options?.where?.manifest_code ? null : manifest
    ));
    linksRepo.find.mockResolvedValue([]);
    waybillsRepo.find.mockResolvedValue([waybill({ dest_hub_id: '3' })]);

    linksRepo.create.mockImplementation((value) => value);
    await expect(service.addWaybills('10', { waybill_ids: ['100'] }, dispatcher))
      .resolves.toBeDefined();
    expect(linksRepo.save).toHaveBeenCalled();
  });

  it('update allows changing the primary destination when rows contain other destinations', async () => {
    const manifest = draftManifest({
      dest_hub_id: '2',
      manifest_waybills: [{ waybill: waybill({ dest_hub_id: '2' }) }],
    });
    manifestsRepo.findOne.mockResolvedValue(manifest);
    hubsRepo.findOne.mockResolvedValue({ id: '3', code: 'DAN', is_active: true });

    manifestsRepo.save.mockImplementation(async (value) => value);
    await expect(service.update('10', { dest_hub_id: '3' }, dispatcher))
      .resolves.toMatchObject({ dest_hub_id: '3' });
    expect(manifestsRepo.save).toHaveBeenCalled();
  });

  it('remove waybill khỏi manifest DRAFT thành công', async () => {
    waybillsRepo.findOne.mockResolvedValue(waybill({ manifest_id: '10' }));
    await service.removeWaybill('10', '100', dispatcher);
    expect(linksRepo.delete).toHaveBeenCalledWith({ manifest_id: '10', waybill_id: '100' });
    expect(waybillsRepo.save).toHaveBeenCalledWith(expect.objectContaining({ manifest_id: null }));
  });

  it('remove waybill khỏi manifest đã gán chuyến trả đơn về tồn', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.ASSIGNED_TO_TRIP, trip_id: '5' }));
    tripsRepo.findOne.mockResolvedValue({ id: '5', start_hub_id: '1', status: TripStatus.IN_TRANSIT });
    waybillsRepo.findOne.mockResolvedValue(waybill({ manifest_id: '10', current_state: WaybillState.IN_TRANSIT }));
    splitsRepo.find.mockResolvedValue([]);

    await service.removeWaybill('10', '100', dispatcher);

    expect(splitsRepo.delete).toHaveBeenCalledWith({ waybill_id: '100', trip_id: '5' });
    expect(linksRepo.delete).toHaveBeenCalledWith({ manifest_id: '10', waybill_id: '100' });
    expect(waybillsRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      manifest_id: null,
      current_state: WaybillState.IN_WAREHOUSE,
      status: WaybillState.IN_WAREHOUSE,
    }));
  });

  it('remove waybill dồn lại vị trí trên manifest và split của chuyến', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.ASSIGNED_TO_TRIP, trip_id: '5' }));
    tripsRepo.findOne.mockResolvedValue({ id: '5', start_hub_id: '1', status: TripStatus.IN_TRANSIT });
    waybillsRepo.findOne.mockResolvedValue(waybill({ manifest_id: '10', current_state: WaybillState.IN_TRANSIT }));
    const remainingLinks = [
      { manifest_id: '10', waybill_id: '101', loading_position: 1 },
      { manifest_id: '10', waybill_id: '102', loading_position: 3 },
    ];
    const remainingSplit = { id: 's102', waybill_id: '102', trip_id: '5', loading_position: 3 };
    linksRepo.find.mockResolvedValue(remainingLinks);
    splitsRepo.find
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([remainingSplit])
      .mockResolvedValueOnce([]);

    await service.removeWaybill('10', '100', dispatcher);

    expect(linksRepo.save).toHaveBeenCalledWith([expect.objectContaining({ waybill_id: '102', loading_position: 2 })]);
    expect(splitsRepo.save).toHaveBeenCalledWith([expect.objectContaining({ waybill_id: '102', loading_position: 2 })]);
  });

  it('close manifest không có vận đơn phải bị chặn', async () => {
    await expect(service.closeManifest('10', { seal_code: 'S1' }, dispatcher)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('close manifest chuyển toàn bộ waybill IN_WAREHOUSE → MANIFEST_CLOSED', async () => {
    const wb = waybill();
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ manifest_waybills: [{ waybill: wb }] }));
    const result = await service.closeManifest('10', { seal_code: 'S1' }, dispatcher);
    expect(result.status).toBe(ManifestStatus.CLOSED);
    expect(waybillsRepo.save).toHaveBeenCalledWith([expect.objectContaining({ current_state: WaybillState.MANIFEST_CLOSED, manifest_id: '10' })]);
  });

  it('close manifest lần hai phải bị chặn', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.CLOSED, manifest_waybills: [{ waybill: waybill() }] }));
    await expect(service.closeManifest('10', { seal_code: 'S1' }, dispatcher)).rejects.toBeInstanceOf(ConflictException);
  });

  it('assignTrip với trip không khớp origin_hub phải bị chặn', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.CLOSED }));
    tripsRepo.findOne.mockResolvedValue({ id: '9', start_hub_id: '3', status: TripStatus.PLANNED });
    await expect(service.assignTrip('10', { trip_id: '9' }, dispatcher)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('assignTrip với trip không khớp destination hub phải bị chặn', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({
      status: ManifestStatus.CLOSED,
      origin_hub_id: '1',
      dest_hub_id: '2',
    }));
    tripsRepo.findOne.mockResolvedValue({
      id: '9',
      start_hub_id: '1',
      end_hub_id: '3',
      status: TripStatus.PLANNED,
    });

    await expect(service.assignTrip('10', { trip_id: '9' }, dispatcher))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(tripsRepo.save).not.toHaveBeenCalled();
  });

  it('getPrintableManifest không trả cost_amount/profit/tính năng ẩn', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ manifest_waybills: [{ waybill: waybill({ cost_amount: '999', freight_amount: 999, profit: 99 }) }] }));
    const result = await service.getPrintableManifest('10', manager);
    expect(JSON.stringify(result)).not.toContain('cost_amount');
    expect(JSON.stringify(result)).not.toContain('freight_amount');
    expect(JSON.stringify(result)).not.toContain('profit');
  });

  it('delete manifest CLOSED phải bị chặn', async () => {
    manifestsRepo.findOne.mockResolvedValue(draftManifest({ status: ManifestStatus.CLOSED }));
    await expect(service.softDelete('10', manager)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('forbidden khi role_mask không đủ quyền', async () => {
    await expect(service.create({ origin_hub_id: '1', dest_hub_id: '2' }, { ...dispatcher, role_mask: Roles.WAREHOUSE })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

function mockQb() {
  const qb: any = {
    where: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    distinct: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn(),
  };
  return qb;
}
