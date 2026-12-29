import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, IsNull, Repository } from 'typeorm';
import { clampPaginationLimit } from '../common/pagination';
import { allocatedAmount, collectionDue } from '../finance/cod-collection-sql';
import { Roles, hasRole, isManager } from '../common/roles';
import { getAssignedHubIds } from '../common/user-hub-scope';
import { WaybillState, TripStatus } from '../common/enums';
import { HubEntity } from '../hubs/hub.entity';
import { TripEntity } from '../trips/trip.entity';
import { resolveTripArrivalSchedule } from '../trips/trip-arrival-schedule';
import { UserEntity } from '../users/user.entity';
import { WaybillSplitEntity } from '../waybills/waybill-split.entity';
import { WaybillEntity } from '../waybills/waybill.entity';
import { allocatedCargoDescription, isValidCargoAllocation, remainingCargo, takeCargo, type CargoAllocation } from '../waybills/cargo-items';
import { AddWaybillsToManifestDto } from './dto/add-waybills-to-manifest.dto';
import { WaybillSplitLoadStatus } from '../waybills/dto/waybill-split-load-status.enum';
import { AssignManifestTripDto } from './dto/assign-manifest-trip.dto';
import { CloseManifestDto } from './dto/close-manifest.dto';
import { CreateManifestDto } from './dto/create-manifest.dto';
import { ManifestStatus } from './dto/manifest.enums';
import { QueryManifestsDto } from './dto/query-manifests.dto';
import { UpdateManifestDto } from './dto/update-manifest.dto';
import { UpdateManifestKanbanDto } from './dto/update-manifest-kanban.dto';
import { ManifestWaybillEntity } from './manifest-waybill.entity';
import { ManifestEntity } from './manifest.entity';

type ManifestRecord = ManifestEntity & Record<string, any>;
type WaybillRecord = WaybillEntity & Record<string, any>;
type TripRecord = TripEntity & Record<string, any>;

const LOCKED_TRIP_STATUSES = [TripStatus.COMPLETED, 'CANCELLED'];

@Injectable()
export class ManifestsService {
  constructor(
    @InjectRepository(ManifestEntity) private readonly manifestsRepository: Repository<ManifestEntity>,
    @InjectRepository(ManifestWaybillEntity) private readonly manifestWaybillsRepository: Repository<ManifestWaybillEntity>,
    @InjectRepository(WaybillEntity) private readonly waybillsRepository: Repository<WaybillEntity>,
    @InjectRepository(WaybillSplitEntity) private readonly waybillSplitsRepository: Repository<WaybillSplitEntity>,
    @InjectRepository(HubEntity) private readonly hubsRepository: Repository<HubEntity>,
    @InjectRepository(TripEntity) private readonly tripsRepository: Repository<TripEntity>,
  ) {}

  async create(dto: CreateManifestDto, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR]);
    await this.assertHubAccess(dto.origin_hub_id, currentUser);
    await this.assertActiveHub(dto.origin_hub_id);
    await this.assertActiveHub(dto.dest_hub_id);

    const manifest = this.manifestsRepository.create({
      manifest_code: await this.generateUniqueCode(),
      origin_hub_id: dto.origin_hub_id,
      dest_hub_id: dto.dest_hub_id,
      seal_code: dto.seal_code ?? '',
      status: ManifestStatus.DRAFT,
    } as any) as unknown as ManifestRecord;

    Object.assign(manifest, {
      trip_id: null,
      total_waybills: 0,
      total_weight: 0,
      total_cod_amount: 0,
      note: dto.note ?? null,
      closed_at: null,
      closed_by: null,
      assigned_trip_at: null,
      created_by: currentUser.id,
      updated_by: null,
      deleted_at: null,
    });

    try {
      return await this.manifestsRepository.save(manifest) as ManifestRecord;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new ConflictException('Manifest code already exists');
      throw error;
    }
  }

  async findAll(query: QueryManifestsDto, currentUser: UserEntity) {
    await this.processScheduledArrivals();
    const page = query.page ?? 1;
    const limit = clampPaginationLimit(query.limit, 20);
    const qb = this.manifestsRepository.createQueryBuilder('manifest')
      .leftJoinAndSelect('manifest.origin_hub', 'origin_hub')
      .leftJoinAndSelect('manifest.dest_hub', 'dest_hub')
      .leftJoinAndSelect('manifest.trips', 'trip')
      .leftJoinAndSelect('trip.start_hub', 'trip_start_hub')
      .leftJoinAndSelect('trip.end_hub', 'trip_end_hub')
      .leftJoinAndSelect('trip.truck', 'truck')
      .leftJoinAndSelect('truck.driver', 'driver')
      .leftJoinAndSelect('truck.vendor', 'truck_vendor')
      .leftJoinAndSelect('trip.vendor', 'trip_vendor')
      .distinct(true);
    this.applyFilters(qb, query);
    this.applyHubScope(qb, currentUser);
    const [items, total] = await qb.orderBy('manifest.created_at', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    await this.enrichTransportSummaries(items as ManifestRecord[]);
    await this.enrichCargoSummaries(items as ManifestRecord[]);
    return { items, meta: { total, page, limit, total_pages: Math.ceil(total / limit) } };
  }

  async findOne(id: string, currentUser: UserEntity): Promise<ManifestRecord> {
    const manifest = await this.loadManifest(id);
    this.assertManifestAccess(manifest, currentUser);
    await this.enrichTransportSummaries([manifest]);
    await this.enrichCargoSummaries([manifest]);
    const collections = isManager(currentUser.role_mask) || hasRole(currentUser.role_mask, Roles.ACCOUNTANT);
    for (const link of manifest.manifest_waybills ?? []) {
      const bill = link.waybill as WaybillRecord;
      if (!bill) continue;
      const packages = Math.max(1, Number(bill.package_count) || 1);
      const count = Number(link.dispatch_fields?.so_luong) || packages;
      const prior = Number(bill.prior_packages) || 0;
      delete bill.prior_packages;
      bill.allocated_cod = allocatedAmount(Number(bill.cod_amount) || 0, count, packages, prior);
      if (collections) bill.allocated_collect = allocatedAmount(collectionDue(bill), count, packages, prior);
      if (!isManager(currentUser.role_mask)) {
        Reflect.deleteProperty(bill, 'cost_amount');
        Reflect.deleteProperty(bill, 'freight_amount');
        Reflect.deleteProperty(bill, 'cc_amount');
      }
    }
    return manifest;
  }

  async update(id: string, dto: UpdateManifestDto, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    this.assertDraft(manifest);
    let destHub: HubEntity | null = null;
    if (dto.dest_hub_id) {
      destHub = await this.assertActiveHub(dto.dest_hub_id);
    }
    Object.assign(manifest, {
      dest_hub_id: dto.dest_hub_id ?? manifest.dest_hub_id,
      seal_code: dto.seal_code ?? manifest.seal_code,
      note: dto.note ?? manifest.note,
      updated_by: currentUser.id,
    });
    if (destHub) manifest.dest_hub = destHub;
    return await this.manifestsRepository.save(manifest) as ManifestRecord;
  }

  async updateKanban(id: string, dto: UpdateManifestKanbanDto, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.WAREHOUSE, Roles.PACKER, Roles.DISPATCHER, Roles.DRIVER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    let changed = false;

    if (dto.seal_code !== undefined) {
      manifest.seal_code = dto.seal_code;
      changed = true;
    }
    if (dto.note !== undefined) {
      manifest.note = dto.note;
      changed = true;
    }
    if (changed) {
      manifest.updated_by = currentUser.id;
      await this.manifestsRepository.save(manifest);
    }

    if (!dto.status) return this.findOne(id, currentUser);

    const tripId = manifest.trip_id ?? manifest.trip?.id;
    if (!tripId) {
      if (dto.status === 'ARRIVED') {
        throw new BadRequestException('Bảng kê chưa gán chuyến xe, không thể chuyển sang Đã tới');
      }
      return this.findOne(id, currentUser);
    }

    let trip = await this.tripsRepository.findOne({ where: { id: String(tripId) } as any }) as TripRecord | null;
    if (!trip) throw new NotFoundException('Trip not found');

    if (dto.status === 'ARRIVED') {
      await this.assertTripReadyForArrival(trip);
      trip = await this.ensureTripInTransit(trip, manifest);
      await this.ensureTripArrived(trip);
    } else {
      await this.ensureTripRunning(trip);
    }

    return this.findOne(id, currentUser);
  }

  async updateExpectedArrival(id: string, dto: { expected_arrival_time?: Date | string | null }, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    const expectedArrivalTime = dto.expected_arrival_time ? new Date(dto.expected_arrival_time) : null;
    if (dto.expected_arrival_time && Number.isNaN(expectedArrivalTime?.getTime())) throw new BadRequestException('expected_arrival_time must be a valid date-time');

    const tripId = manifest.trip_id ?? manifest.trip?.id;
    if (tripId && /^\d+$/.test(String(tripId))) {
      const trip = await this.tripsRepository.findOne({ where: { id: String(tripId) } as any }) as TripRecord | null;
      if (!trip) throw new NotFoundException('Trip not found');
      trip.expected_arrival_time = expectedArrivalTime;
      await this.tripsRepository.save(trip);
      return this.findOne(id, currentUser);
    }

    const links = await this.manifestWaybillsRepository.find({ where: { manifest_id: String(manifest.id) } });
    const waybillIds = links.map((link) => String(link.waybill_id)).filter(Boolean);
    if (!waybillIds.length) throw new BadRequestException('Manifest has no waybill split to update expected arrival');
    const splits = await this.waybillSplitsRepository.find({ where: { waybill_id: In(waybillIds) }, order: { loading_position: 'ASC', id: 'ASC' } });
    if (!splits.length) throw new BadRequestException('Manifest has no transport split to update expected arrival');
    splits.forEach((split) => { split.expected_arrival_at = expectedArrivalTime; });
    await this.waybillSplitsRepository.save(splits);
    return this.findOne(id, currentUser);
  }

  async addWaybills(id: string, dto: AddWaybillsToManifestDto, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.PACKER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    const manifestTrip = await this.assertCanAddWaybills(manifest);
    const trip = manifestTrip && /^\d+$/.test(String(manifestTrip.id)) ? manifestTrip : null;

    type ManifestAddLine = {
      waybill_id: string;
      package_count?: number;
      loading_position?: number;
      cargo_items?: CargoAllocation[];
    };
    const rawLines: ManifestAddLine[] = dto.items?.length
      ? dto.items.map((line) => ({ ...line, waybill_id: String(line.waybill_id) }))
      : (dto.waybill_ids ?? []).map((waybillId) => ({ waybill_id: String(waybillId) }));
    if (!rawLines.length) throw new BadRequestException('Chưa chọn vận đơn để thêm vào bảng kê');

    const lines = [...rawLines.reduce((map, line) => map.set(line.waybill_id, line), new Map<string, ManifestAddLine>()).values()];
    await this.runInTransaction(async (manager) => {
      const linksRepository = manager?.getRepository(ManifestWaybillEntity) ?? this.manifestWaybillsRepository;
      const splitsRepository = manager?.getRepository(WaybillSplitEntity) ?? this.waybillSplitsRepository;
      const waybillsRepository = manager?.getRepository(WaybillEntity) ?? this.waybillsRepository;
      const waybills = await waybillsRepository.find({
        where: { id: In(lines.map((line) => line.waybill_id)), deleted_at: IsNull() },
        relations: ['order', 'dest_hub'],
        // Load relations separately so PostgreSQL can lock only the waybill rows.
        relationLoadStrategy: 'query',
        order: { id: 'ASC' },
        ...(manager ? { lock: { mode: 'pessimistic_write' as const } } : {}),
      }) as WaybillRecord[];
      if (waybills.length !== lines.length) throw new NotFoundException('One or more waybills not found');
      const currentManifest = manager ? await manager.getRepository(ManifestEntity).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      }) : manifest;
      if (!currentManifest) throw new NotFoundException('Manifest not found');
      this.assertManifestAccess(currentManifest, currentUser);
      if (currentManifest.status !== manifest.status) {
        throw new ConflictException('Trạng thái bảng kê đã thay đổi. Tải lại bảng kê trước khi thêm đơn');
      }
      const waybillById = new Map(waybills.map((waybill) => [String(waybill.id), waybill]));
      for (const waybill of waybills) this.assertWaybillCanBeAdded(manifest, waybill);

      const existingLinks = await linksRepository.find({ where: { manifest_id: id } });
      const existingByWaybill = new Map(existingLinks.map((link) => [String(link.waybill_id), link]));
      const orderedLines = [
        ...lines.filter((line) => !existingByWaybill.has(line.waybill_id)),
        ...lines.filter((line) => existingByWaybill.has(line.waybill_id)),
      ];
      const isTransportManifest = manifest.status !== ManifestStatus.DRAFT;
      const now = new Date();
      let nextPosition = existingLinks.reduce((max, link) => Math.max(max, Number(link.loading_position ?? 0)), 0);
      const links: ManifestWaybillEntity[] = [];
      const splitsToSave: WaybillSplitEntity[] = [];
      const updatedLinks: ManifestWaybillEntity[] = [];
      const updatedWaybills: WaybillRecord[] = [];

      for (const line of orderedLines) {
        const waybill = waybillById.get(line.waybill_id)!;
        const splits = await splitsRepository.find({ where: { waybill_id: line.waybill_id } });
        const allocated = splits.reduce((sum, row) => sum + Number(row.package_count ?? 0), 0);
        const remainingPackages = this.resolveTotalPackages(waybill) - allocated;
        const packageCount = line.package_count ?? remainingPackages;
        if (!Number.isInteger(packageCount) || packageCount <= 0) {
          throw new BadRequestException(`Vận đơn ${waybill.waybill_code} không còn kiện để thêm vào bảng kê`);
        }
        if (packageCount > remainingPackages) {
          throw new BadRequestException(`Vận đơn ${waybill.waybill_code}: số kiện vượt quá còn lại (${remainingPackages})`);
        }

        let cargoItems: CargoAllocation[] | null = null;
        if (waybill.cargo_items?.length) {
          const remaining = remainingCargo(waybill.cargo_items, splits);
          cargoItems = line.cargo_items ?? takeCargo(remaining, packageCount);
          if (!isValidCargoAllocation(cargoItems, remaining, packageCount)) {
            throw new ConflictException(`Mã hàng hoặc số kiện của ${waybill.waybill_code} đã thay đổi. Tải lại danh sách và kiểm tra số kiện xếp`);
          }
        } else if (line.cargo_items) {
          throw new ConflictException(`Vận đơn ${waybill.waybill_code} không còn chi tiết mã hàng`);
        }

        const loadingPosition = line.loading_position ?? (isTransportManifest ? ++nextPosition : null);
        const isFullyAllocated = packageCount >= remainingPackages;
        const existingLink = existingByWaybill.get(line.waybill_id);
        if (existingLink) {
          const currentQty = Number((existingLink.dispatch_fields as Record<string, unknown> | null)?.so_luong ?? 0);
          existingLink.dispatch_fields = {
            ...(existingLink.dispatch_fields ?? {}),
            so_luong: String(currentQty + packageCount),
          };
          updatedLinks.push(existingLink);
        } else {
          links.push(linksRepository.create({
            manifest_id: id,
            waybill_id: line.waybill_id,
            loading_position: loadingPosition,
            loaded_at: trip || (isTransportManifest && isFullyAllocated) ? now : null,
            dispatch_fields: this.buildInitialDispatchFields(waybill, packageCount),
          }));
        }

        splitsToSave.push(splitsRepository.create({
          waybill_id: line.waybill_id,
          trip_id: trip ? String(trip.id) : null,
          truck_id: trip?.truck_id ? String(trip.truck_id) : null,
          package_count: packageCount,
          cargo_items: cargoItems,
          loading_position: loadingPosition,
          load_status: this.resolveAddedSplitStatus(trip, isTransportManifest, isFullyAllocated),
          expected_arrival_at: trip?.expected_arrival_time ?? trip?.arrival_time ?? this.computeExpectedArrivalAt(waybill),
          created_by: currentUser.id,
        }));

        if (isFullyAllocated) {
          waybill.manifest_id = id;
          updatedWaybills.push(waybill);
          if (isTransportManifest) {
            const waybillState = this.resolveAddedWaybillState(trip);
            waybill.current_state = waybillState;
            waybill.status = waybillState;
            waybill.loaded_at = waybill.loaded_at ?? now;
            waybill.updated_by = currentUser.id;
            waybill.last_audit_action = 'MANIFEST_ADD_WAYBILL';
            waybill.last_audit_user_id = currentUser.id;
            waybill.last_audit_at = now;
          }
        }
      }

      if (links.length) await linksRepository.save(links as any);
      if (splitsToSave.length) await splitsRepository.save(splitsToSave);
      if (updatedLinks.length) await linksRepository.save(updatedLinks);
      if (updatedWaybills.length) await waybillsRepository.save(updatedWaybills as any);
      await this.refreshTotals(manifest, waybills, currentUser.id, manager);
    });
    return this.findOne(id, currentUser);
  }

  async removeWaybill(id: string, waybillId: string, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    this.assertRemovableManifest(manifest);
    const trip = await this.resolveManifestTrip(manifest);
    const waybill = await this.waybillsRepository.findOne({ where: { id: waybillId, deleted_at: IsNull() } as any }) as WaybillRecord | null;
    if (!waybill) throw new NotFoundException('Waybill not found');
    await this.runInTransaction(async (manager) => {
      const linksRepository = manager?.getRepository(ManifestWaybillEntity) ?? this.manifestWaybillsRepository;
      const splitsRepository = manager?.getRepository(WaybillSplitEntity) ?? this.waybillSplitsRepository;
      const waybillsRepository = manager?.getRepository(WaybillEntity) ?? this.waybillsRepository;
      if (trip) {
        await splitsRepository.delete({ waybill_id: waybillId, trip_id: String(trip.id) });
      }
      await linksRepository.delete({ manifest_id: id, waybill_id: waybillId });
      await this.compactPersistedLoadingPositions(id, trip?.id, manager);
      if (waybill.manifest_id === id) {
        waybill.manifest_id = null;
      }
      const remainingSplits = await splitsRepository.find({ where: { waybill_id: waybillId } });
      const allocatedPackages = remainingSplits.reduce((sum, row) => sum + Number(row.package_count ?? 0), 0);
      if (allocatedPackages < this.resolveTotalPackages(waybill)) {
        waybill.current_state = WaybillState.IN_WAREHOUSE;
        waybill.status = WaybillState.IN_WAREHOUSE;
        waybill.current_hub_id = String(manifest.origin_hub_id ?? trip?.start_hub_id ?? waybill.origin_hub_id);
        if (allocatedPackages === 0) waybill.loaded_at = null;
      }
      waybill.updated_by = currentUser.id;
      waybill.last_audit_action = 'MANIFEST_REMOVE_WAYBILL';
      waybill.last_audit_user_id = currentUser.id;
      waybill.last_audit_at = new Date();
      await waybillsRepository.save(waybill as any);
      await this.refreshTotals(manifest, undefined, currentUser.id, manager);
    });
    return this.findOne(id, currentUser);
  }

  async closeManifest(id: string, dto: CloseManifestDto, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    this.assertDraft(manifest);
    const waybills = this.extractWaybills(manifest);
    if (!waybills.length) throw new BadRequestException('Manifest must have at least one waybill');
    if (waybills.some((waybill) => this.getWaybillStatus(waybill) !== WaybillState.IN_WAREHOUSE)) throw new BadRequestException('All waybills must be IN_WAREHOUSE');

    const closedAt = new Date();
    waybills.forEach((waybill) => {
      waybill.current_state = WaybillState.MANIFEST_CLOSED;
      waybill.status = WaybillState.MANIFEST_CLOSED;
      waybill.manifest_id = id;
      waybill.updated_by = currentUser.id;
      waybill.last_audit_action = 'MANIFEST_CLOSE';
      waybill.last_audit_user_id = currentUser.id;
      waybill.last_audit_at = closedAt;
    });
    Object.assign(manifest, {
      status: ManifestStatus.CLOSED,
      seal_code: dto.seal_code,
      note: dto.note ?? manifest.note,
      closed_at: closedAt,
      closed_by: currentUser.id,
      updated_by: currentUser.id,
    });
    await this.runInTransaction(async (manager) => {
      const waybillsRepository = manager?.getRepository(WaybillEntity) ?? this.waybillsRepository;
      const manifestsRepository = manager?.getRepository(ManifestEntity) ?? this.manifestsRepository;
      await waybillsRepository.save(waybills as any);
      await this.refreshTotals(manifest, waybills, currentUser.id, manager);
      await manifestsRepository.save(manifest);
    });
    return manifest;
  }

  async assignTrip(id: string, dto: AssignManifestTripDto, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    if (manifest.status !== ManifestStatus.CLOSED) throw new BadRequestException('Only CLOSED manifests can be assigned to a trip');
    const trip = await this.tripsRepository.findOne({ where: { id: dto.trip_id } as any }) as TripRecord | null;
    if (!trip) throw new NotFoundException('Trip not found');
    if (LOCKED_TRIP_STATUSES.includes(trip.status)) throw new BadRequestException('Trip is completed or cancelled');
    if (String(trip.start_hub_id) !== String(manifest.origin_hub_id)) {
      throw new BadRequestException('Trip origin hub must match manifest origin hub');
    }
    if (String(trip.end_hub_id) !== String(manifest.dest_hub_id)) {
      throw new BadRequestException('Trip destination hub must match manifest destination hub');
    }
    Object.assign(manifest, { trip_id: dto.trip_id, status: ManifestStatus.ASSIGNED_TO_TRIP, assigned_trip_at: new Date(), updated_by: currentUser.id });
    const savedManifest = await this.runInTransaction(async (manager) => {
      const tripsRepository = manager?.getRepository(TripEntity) ?? this.tripsRepository;
      const linksRepository = manager?.getRepository(ManifestWaybillEntity) ?? this.manifestWaybillsRepository;
      const splitsRepository = manager?.getRepository(WaybillSplitEntity) ?? this.waybillSplitsRepository;
      const manifestsRepository = manager?.getRepository(ManifestEntity) ?? this.manifestsRepository;
      trip.manifest_id = id;
      await tripsRepository.save(trip as TripEntity);
      const manifestLinks = await linksRepository.find({ where: { manifest_id: id } });
      const manifestWaybillIds = manifestLinks.map((link) => String(link.waybill_id)).filter(Boolean);
      if (manifestWaybillIds.length) {
        const unassignedSplits = await splitsRepository.find({
          where: { waybill_id: In(manifestWaybillIds), trip_id: IsNull() } as any,
        });
        unassignedSplits.forEach((split) => {
          split.trip_id = String(trip.id);
          split.truck_id = trip.truck_id ? String(trip.truck_id) : split.truck_id;
        });
        if (unassignedSplits.length) await splitsRepository.save(unassignedSplits);
      }
      return await manifestsRepository.save(manifest) as ManifestRecord;
    });
    await this.enrichTransportSummaries([savedManifest]);
    return savedManifest;
  }

  async updateDispatchRows(id: string, dto: { rows?: Array<{ waybill_id?: string | number; fields?: Record<string, unknown> }> }, currentUser: UserEntity): Promise<ManifestRecord> {
    this.assertRole(currentUser, [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    const rowMap = new Map((dto.rows ?? []).map((row) => [String(row.waybill_id ?? ''), row.fields ?? {}]));
    const links = manifest.manifest_waybills ?? [];

    for (const link of links as Array<ManifestWaybillEntity & Record<string, any>>) {
      const fields = rowMap.get(String(link.waybill_id));
      if (!fields) continue;
      link.dispatch_fields = this.sanitizeDispatchFields(fields);
    }

    await this.manifestWaybillsRepository.save(links as ManifestWaybillEntity[]);
    return this.findOne(id, currentUser);
  }

  private parseContactName(info?: string | null): string {
    return (info || '').split('|')[0]?.trim() || '';
  }

  private parseContactPhone(info?: string | null): string {
    if (!info) return '';
    return info.split('|').map((part) => part.trim())[1] || '';
  }

  private parseContactAddress(info?: string | null): string {
    if (!info) return '';
    const parts = info.split('|').map((part) => part.trim());
    return parts.slice(2).join(' | ').trim() || parts[0] || '';
  }

  private parseWaybillNoteField(note: string | null | undefined, key: string): string {
    const match = String(note || '').match(new RegExp(`${key}=([^|]+)`, 'i'));
    return match?.[1]?.trim() || '';
  }

  private dispatchServiceCode(note: string | null | undefined): string {
    const service = this.parseWaybillNoteField(note, 'dich_vu');
    const normalized = service.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!service || normalized.includes('tieu chuan')) return 'TC';
    if (normalized.includes('nhanh 48')) return 'N48';
    if (normalized.includes('cham 4-6')) return 'C4-6';
    return service;
  }

  private dispatchDeliveryInstruction(note: string | null | undefined): string {
    const method = this.parseWaybillNoteField(note, 'giao_hang');
    const normalized = method.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/^(lay|nhan) tai (kho|van phong)/.test(normalized)) return 'Nhận tại kho ECO';
    return method || 'Tận nơi';
  }

  private buildInitialDispatchFields(waybill: WaybillRecord, packageCount: number) {
    const address = waybill.receiver_address?.trim() || this.parseContactAddress(waybill.receiver_info);
    const phone = waybill.receiver_phone?.trim() || this.parseContactPhone(waybill.receiver_info);
    const diaChi = phone ? (address ? `${address} · SĐT: ${phone}` : `SĐT: ${phone}`) : address;
    return this.sanitizeDispatchFields({
      ngay_boc: waybill.sent_date,
      ma_tinh: waybill.dest_hub?.code || waybill.dest_hub?.name || waybill.noi_den,
      ten_cty: this.parseContactName(waybill.sender_info),
      dv: this.dispatchServiceCode(waybill.note),
      mat_hang: waybill.noi_dung || '',
      noi_tra: this.dispatchDeliveryInstruction(waybill.note),
      so_luong: String(packageCount),
      loai: 'kiện',
      dia_chi: diaChi,
      ma_bill: waybill.waybill_code,
      ghi_chu_bill: waybill.note,
      cod: waybill.cod_amount,
      kg: waybill.weight,
      m3: waybill.the_tich_m3 ?? waybill.volumetric_weight,
    });
  }

  private sanitizeDispatchFields(fields: Record<string, unknown>) {
    const allowed = ['ngay_boc', 'ma_tinh', 'ten_cty', 'dv', 'mat_hang', 'noi_tra', 'so_luong', 'loai', 'dia_chi', 'ghi_chu_1', 'ghi_chu_2', 'ke_hoach', 'lai_xe_thu_ho', 'bc_thu_ho', 'ma_bill', 'ghi_chu_bill', 'kg', 'm3', 'qd', 'du_kien_toi_hcm', 'trang_thai_giao', 'ngay_hoan_thanh', 'cod'];
    return allowed.reduce<Record<string, unknown>>((result, key) => {
      const value = fields[key];
      if (value !== undefined && value !== null) result[key] = typeof value === 'string' ? value.slice(0, 500) : value;
      return result;
    }, {});
  }

  async getPrintableManifest(id: string, currentUser: UserEntity) {
    const manifest = await this.findOne(id, currentUser);
    const waybills = this.extractWaybills(manifest).map((waybill) => ({
      id: waybill.id,
      waybill_code: waybill.waybill_code,
      sender_info: waybill.sender_info,
      receiver_info: waybill.receiver_info,
      weight: waybill.weight,
      payment_type: waybill.payment_type,
      cod_amount: waybill.allocated_cod ?? waybill.cod_amount ?? 0,
      collect_amount: waybill.allocated_collect,
      package_count: waybill.package_count ?? 1,
    }));
    return {
      id: manifest.id,
      manifest_code: manifest.manifest_code,
      seal_code: manifest.seal_code,
      status: manifest.status,
      route: { origin_hub_id: manifest.origin_hub_id, dest_hub_id: manifest.dest_hub_id, origin_hub: manifest.origin_hub, dest_hub: manifest.dest_hub },
      waybills,
      created_by: manifest.created_by,
      closed_by: manifest.closed_by,
      closed_at: manifest.closed_at,
      total_waybills: manifest.total_waybills ?? waybills.length,
      total_weight: manifest.total_weight ?? waybills.reduce((sum, waybill) => sum + Number(waybill.weight ?? 0), 0),
      total_cod_amount: waybills.reduce((sum, waybill) => sum + Number(waybill.cod_amount ?? 0), 0),
    };
  }

  async softDelete(id: string, currentUser: UserEntity): Promise<void> {
    this.assertRole(currentUser, [Roles.MANAGER, Roles.DIRECTOR]);
    const manifest = await this.findOne(id, currentUser);
    if (manifest.status !== ManifestStatus.DRAFT) throw new BadRequestException('Only DRAFT manifests can be deleted');
    await this.manifestWaybillsRepository.delete({ manifest_id: id });
    await this.manifestsRepository.delete({ id } as any);
  }

  private async loadManifest(id: string): Promise<ManifestRecord> {
    if (!/^\d+$/.test(id)) throw new BadRequestException('Manifest id must be a numeric bigint');

    const manifest = await this.manifestsRepository.findOne({
      where: { id } as any,
      relations: ['origin_hub', 'dest_hub', 'trips', 'trips.truck', 'trips.truck.driver', 'manifest_waybills', 'manifest_waybills.waybill', 'manifest_waybills.waybill.dest_hub'],
    }) as ManifestRecord | null;
    if (!manifest) throw new NotFoundException('Manifest not found');
    await this.enrichManifestTripPackageCounts(manifest);
    this.sortManifestWaybills(manifest);
    return manifest;
  }

  private async enrichManifestTripPackageCounts(manifest: ManifestRecord): Promise<void> {
    const tripId = manifest.trips?.[0]?.id ?? manifest.trip?.id ?? manifest.trip_id;
    const links = manifest.manifest_waybills ?? [];
    const waybillIds = links.map((link: ManifestWaybillEntity) => String(link.waybill_id)).filter(Boolean);
    if (!tripId || !waybillIds.length) return;

    const siblings = await this.waybillSplitsRepository.find({
      select: { id: true, waybill_id: true, trip_id: true, package_count: true, expected_arrival_at: true, cargo_items: true },
      where: { waybill_id: In(waybillIds) },
      order: { trip_id: 'ASC', id: 'ASC' },
    });
    // Include earlier trips for rounding even when only one manifest is printed.
    const priorPackages = new Map<string, number>();
    for (const split of siblings) {
      if (String(split.trip_id) === String(tripId)) break;
      if (split.trip_id == null) continue;
      const id = String(split.waybill_id);
      priorPackages.set(id, (priorPackages.get(id) ?? 0) + Number(split.package_count));
    }
    const tripSplits = siblings.filter(split => String(split.trip_id) === String(tripId));
    const splitsByWaybill = new Map<string, WaybillSplitEntity[]>();
    const packageCounts = tripSplits.reduce((map, split) => {
      const waybillId = String(split.waybill_id);
      const splits = splitsByWaybill.get(waybillId) ?? [];
      splits.push(split);
      splitsByWaybill.set(waybillId, splits);
      map.set(waybillId, (map.get(waybillId) ?? 0) + Number(split.package_count ?? 0));
      return map;
    }, new Map<string, number>());
    const expectedArrivalByWaybill = tripSplits.reduce((map, split) => {
      if (!split.expected_arrival_at) return map;
      const waybillId = String(split.waybill_id);
      const expectedArrival = new Date(split.expected_arrival_at);
      if (Number.isNaN(expectedArrival.getTime())) return map;
      const current = map.get(waybillId);
      if (!current || expectedArrival > current) map.set(waybillId, expectedArrival);
      return map;
    }, new Map<string, Date>());

    links.forEach((link: ManifestWaybillEntity) => {
      const packageCount = packageCounts.get(String(link.waybill_id));
      const expectedArrival = expectedArrivalByWaybill.get(String(link.waybill_id));
      if (packageCount == null && !expectedArrival) return;
      const waybill = (link as ManifestWaybillEntity & { waybill?: WaybillRecord }).waybill;
      if (waybill) waybill.prior_packages = priorPackages.get(String(link.waybill_id)) ?? 0;
      const totalPackages = Math.max(1, Number(waybill?.package_count ?? packageCount ?? 1));
      const ratio = Math.min(1, Number(packageCount ?? totalPackages) / totalPackages);
      const prorate = (value: unknown, precision = 2) => {
        const numeric = Number(value ?? 0);
        return Number.isFinite(numeric) ? Number((numeric * ratio).toFixed(precision)) : '';
      };
      link.dispatch_fields = {
        ...(link.dispatch_fields ?? {}),
        ...(waybill?.cargo_items?.length ? { loaded_cargo_description: allocatedCargoDescription(splitsByWaybill.get(String(link.waybill_id)) ?? []) } : {}),
        ...(packageCount == null ? {} : {
          so_luong: String(packageCount),
          kg: prorate(waybill?.weight),
          m3: prorate(waybill?.the_tich_m3, 3),
          qd: prorate(waybill?.volumetric_weight),
        }),
        ...(expectedArrival ? { expected_arrival_at: expectedArrival.toISOString() } : {}),
      };
    });
  }

  private sortManifestWaybills(manifest: ManifestRecord) {
    const compareLinks = (
      a: ManifestWaybillEntity & Record<string, any>,
      b: ManifestWaybillEntity & Record<string, any>,
    ) => {
      const posA = Number(a.loading_position);
      const posB = Number(b.loading_position);
      const aValid = Number.isFinite(posA) && posA > 0;
      const bValid = Number.isFinite(posB) && posB > 0;
      if (!aValid && !bValid) {
        return String(a.waybill?.waybill_code || a.waybill_id || '').localeCompare(
          String(b.waybill?.waybill_code || b.waybill_id || ''),
          'vi',
        );
      }
      if (!aValid) return 1;
      if (!bValid) return -1;
      if (posA !== posB) return posA - posB;
      return String(a.waybill?.waybill_code || a.waybill_id || '').localeCompare(
        String(b.waybill?.waybill_code || b.waybill_id || ''),
        'vi',
      );
    };

    if (manifest.manifest_waybills?.length) {
      manifest.manifest_waybills.sort(compareLinks);
      manifest.manifest_waybills.forEach((link: ManifestWaybillEntity & Record<string, any>, index: number) => {
        const loadingPosition = index + 1;
        link.loading_position = loadingPosition;
        if (link.waybill) (link.waybill as WaybillRecord).loading_position = loadingPosition;
      });
    }
  }

  private async compactPersistedLoadingPositions(manifestId: string, tripId?: string | number | null, manager?: EntityManager): Promise<void> {
    const linksRepository = manager?.getRepository(ManifestWaybillEntity) ?? this.manifestWaybillsRepository;
    const splitsRepository = manager?.getRepository(WaybillSplitEntity) ?? this.waybillSplitsRepository;
    const links = await linksRepository.find({
      where: { manifest_id: manifestId },
      order: { loading_position: 'ASC', waybill_id: 'ASC' },
    });
    const changedLinks: ManifestWaybillEntity[] = [];
    const positionByWaybill = new Map<string, number>();

    links.forEach((link, index) => {
      const loadingPosition = index + 1;
      positionByWaybill.set(String(link.waybill_id), loadingPosition);
      if (Number(link.loading_position) === loadingPosition) return;
      link.loading_position = loadingPosition;
      changedLinks.push(link);
    });
    if (changedLinks.length) await linksRepository.save(changedLinks);

    const waybillIds = [...positionByWaybill.keys()];
    if (!tripId || !waybillIds.length) return;
    const splits = await splitsRepository.find({
      where: { trip_id: String(tripId), waybill_id: In(waybillIds) },
    });
    const changedSplits = splits.filter((split) => {
      const loadingPosition = positionByWaybill.get(String(split.waybill_id));
      if (loadingPosition == null || Number(split.loading_position) === loadingPosition) return false;
      split.loading_position = loadingPosition;
      return true;
    });
    if (changedSplits.length) await splitsRepository.save(changedSplits);
  }

  private async enrichTransportSummaries(manifests: ManifestRecord[]): Promise<void> {
    const manifestIds = manifests.map((manifest) => String(manifest.id)).filter(Boolean);
    if (!manifestIds.length) return;

    manifests.forEach((manifest) => {
      const trips = (manifest.trips ?? []) as TripRecord[];
      const primaryTrip = trips[0] ?? null;
      if (primaryTrip) manifest.trip = this.mapTripSummary(primaryTrip);
    });

    const needsSplitFallback = manifests.filter((manifest) => !manifest.trip);
    if (!needsSplitFallback.length) return;

    const links = await this.manifestWaybillsRepository.find({ where: { manifest_id: In(needsSplitFallback.map((manifest) => String(manifest.id))) } });
    const manifestByWaybill = new Map<string, ManifestRecord>();
    const manifestById = new Map(needsSplitFallback.map((manifest) => [String(manifest.id), manifest]));
    links.forEach((link) => {
      const manifest = manifestById.get(String(link.manifest_id));
      if (manifest) manifestByWaybill.set(String(link.waybill_id), manifest);
    });

    const waybillIds = [...manifestByWaybill.keys()];
    if (!waybillIds.length) return;

    const splits = await this.waybillSplitsRepository.find({
      where: { waybill_id: In(waybillIds) },
      relations: ['truck', 'truck.driver', 'trip', 'trip.truck'],
      order: { loading_position: 'ASC', id: 'ASC' },
    });

    for (const split of splits as Array<WaybillSplitEntity & Record<string, any>>) {
      const manifest = manifestByWaybill.get(String(split.waybill_id));
      if (!manifest || manifest.trip) continue;
      const trip = split.trip as TripRecord | null;
      const rawTruck = split.truck ?? trip?.truck ?? null;
      const plate = rawTruck?.bks ?? rawTruck?.license_plate ?? split.carrier_label ?? null;
      const truck = rawTruck
        ? { ...rawTruck, bks: rawTruck.bks ?? rawTruck.license_plate ?? plate, license_plate: rawTruck.license_plate ?? rawTruck.bks ?? plate }
        : plate
          ? { bks: plate, license_plate: plate }
          : null;
      manifest.trip = {
        id: trip?.id ?? split.trip_id ?? `split-${split.id}`,
        trip_code: trip?.trip_code ?? trip?.code ?? null,
        code: trip?.code ?? null,
        status: trip?.status ?? split.load_status ?? null,
        arrival_time: trip?.arrival_time ?? split.expected_arrival_at ?? null,
        expected_arrival_time: trip?.expected_arrival_time ?? split.expected_arrival_at ?? null,
        truck,
        driver_name: trip?.driver_name ?? rawTruck?.ten_lai_xe ?? rawTruck?.driver?.full_name ?? rawTruck?.driver?.username ?? null,
        driver_phone: trip?.driver_phone ?? rawTruck?.driver?.phone ?? null,
        carrier_label: split.carrier_label ?? plate ?? rawTruck?.nha_xe ?? rawTruck?.vendor?.name ?? null,
      };
    }
  }

  private async enrichCargoSummaries(manifests: ManifestRecord[]): Promise<void> {
    const manifestIds = manifests.map((manifest) => String(manifest.id)).filter(Boolean);
    if (!manifestIds.length) return;

    const manifestIdByTripId = new Map<string, string>();
    manifests.forEach((manifest) => {
      const trips = [manifest.trip, ...(manifest.trips ?? [])].filter(Boolean) as TripRecord[];
      trips.forEach((trip) => manifestIdByTripId.set(String(trip.id), String(manifest.id)));
    });
    const tripIds = [...manifestIdByTripId.keys()];
    const [links, tripSplits] = await Promise.all([
      this.manifestWaybillsRepository.find({
        where: { manifest_id: In(manifestIds) },
        relations: ['waybill'],
      }),
      tripIds.length
        ? this.waybillSplitsRepository.find({
          where: { trip_id: In(tripIds) } as any,
          relations: ['waybill'],
        })
        : Promise.resolve([] as WaybillSplitEntity[]),
    ]);
    const linksByManifest = links.reduce((map, link) => {
      const manifestId = String(link.manifest_id);
      const current = map.get(manifestId) ?? [];
      current.push(link as ManifestWaybillEntity & { waybill?: WaybillRecord | null });
      map.set(manifestId, current);
      return map;
    }, new Map<string, Array<ManifestWaybillEntity & { waybill?: WaybillRecord | null }>>());
    const splitsByManifest = tripSplits.reduce((map, split) => {
      const manifestId = manifestIdByTripId.get(String(split.trip_id));
      if (!manifestId) return map;
      const current = map.get(manifestId) ?? [];
      current.push(split);
      map.set(manifestId, current);
      return map;
    }, new Map<string, WaybillSplitEntity[]>());

    manifests.forEach((manifest) => {
      const manifestLinks = linksByManifest.get(String(manifest.id)) ?? [];
      const waybillIds = new Set<string>();
      const waybillsById = new Map<string, WaybillRecord>();
      let totalPackages = 0;
      let totalWeight = 0;

      const addCargo = (waybill: WaybillRecord, requestedPackages?: number, requestedWeight?: number) => {
        const waybillId = String(waybill.id);
        if (waybillIds.has(waybillId)) return;
        waybillIds.add(waybillId);
        waybillsById.set(waybillId, waybill);
        const fullPackages = Math.max(1, Number(waybill.package_count ?? 1));
        const packageCount = requestedPackages != null && requestedPackages > 0
          ? requestedPackages
          : fullPackages;
        totalPackages += packageCount;
        totalWeight += requestedWeight != null && requestedWeight > 0
          ? requestedWeight
          : Number(waybill.weight ?? 0) * Math.min(1, packageCount / fullPackages);
      };

      manifestLinks.forEach((link) => {
        const waybill = link.waybill;
        if (!waybill) return;
        const dispatchedPackages = Number(link.dispatch_fields?.so_luong);
        const packageCount = Number.isFinite(dispatchedPackages) && dispatchedPackages > 0
          ? dispatchedPackages
          : Math.max(1, Number(waybill.package_count ?? 1));

        const dispatchedWeight = Number(link.dispatch_fields?.kg);
        if (Number.isFinite(dispatchedWeight) && dispatchedWeight > 0) {
          addCargo(waybill, packageCount, dispatchedWeight);
          return;
        }
        addCargo(waybill, packageCount);
      });

      const splitCargoByWaybill = (splitsByManifest.get(String(manifest.id)) ?? []).reduce((map, split) => {
        const waybill = split.waybill as WaybillRecord | null | undefined;
        if (!waybill) return map;
        const waybillId = String(waybill.id);
        const current = map.get(waybillId) ?? { waybill, packages: 0 };
        current.packages += Number(split.package_count ?? 0);
        map.set(waybillId, current);
        return map;
      }, new Map<string, { waybill: WaybillRecord; packages: number }>());
      splitCargoByWaybill.forEach(({ waybill, packages }) => addCargo(waybill, packages));

      manifest.waybill_count = waybillIds.size;
      manifest.total_waybills = waybillIds.size;
      manifest.total_packages = totalPackages;
      manifest.total_weight = Math.round(totalWeight * 100) / 100;
      const uniqueWaybills = [...waybillsById.values()];
      manifest.delivered_waybills = uniqueWaybills.filter((waybill) => String(waybill.current_state || waybill.status || '').toUpperCase() === WaybillState.DELIVERED).length;
      manifest.processed_waybills = uniqueWaybills.filter((waybill) => {
        const state = String(waybill.current_state || waybill.status || '').toUpperCase();
        const preparationStatus = String(waybill.delivery_preparation_status || '').toUpperCase();
        return [WaybillState.OUT_FOR_DELIVERY, WaybillState.DELIVERED, WaybillState.RETURNED].includes(state as WaybillState)
          || (Boolean(preparationStatus) && preparationStatus !== 'PENDING_CONFIRMATION');
      }).length;
      manifest.pending_delivery_waybills = Math.max(0, uniqueWaybills.length - manifest.delivered_waybills);
    });
  }

  private mapTripSummary(trip: TripRecord) {
    const truck = trip.truck as Record<string, any> | null | undefined;
    return {
      ...trip,
      driver_name: trip.driver_name ?? truck?.ten_lai_xe ?? truck?.driver?.full_name ?? truck?.driver?.username ?? null,
      driver_phone: trip.driver_phone ?? truck?.driver?.phone ?? null,
      expected_arrival_time: trip.expected_arrival_time ?? trip.arrival_time ?? null,
    };
  }

  private applyFilters(qb: any, query: QueryManifestsDto) {
    if (query.keyword?.trim()) {
      const keyword = `%${query.keyword.trim()}%`;
      qb.andWhere(new Brackets((builder) => builder.where('manifest.manifest_code ILIKE :keyword', { keyword }).orWhere('manifest.seal_code ILIKE :keyword', { keyword })));
    }
    const statuses = this.parseQueryList(query.status);
    const tripStatuses = this.parseQueryList(query.trip_status);
    const originHubIds = this.parseQueryList(query.origin_hub_id);
    const destHubIds = this.parseQueryList(query.dest_hub_id);
    const tripIds = this.parseQueryList(query.trip_id);
    if (statuses.length) qb.andWhere('manifest.status IN (:...statuses)', { statuses });
    if (tripStatuses.length) qb.andWhere('trip.status IN (:...tripStatuses)', { tripStatuses });
    if (originHubIds.length) qb.andWhere('manifest.origin_hub_id IN (:...originHubIds)', { originHubIds });
    if (destHubIds.length) qb.andWhere('manifest.dest_hub_id IN (:...destHubIds)', { destHubIds });
    if (tripIds.length) qb.andWhere('trip.id IN (:...tripIds)', { tripIds });
    const fromDate = query.from_date ?? query.date_from;
    const toDate = query.to_date ?? query.date_to;
    if (fromDate) qb.andWhere('manifest.created_at >= :fromDate', { fromDate });
    if (toDate) qb.andWhere('manifest.created_at <= :toDate', { toDate });
  }

  private parseQueryList(value?: string | string[]) {
    if (!value) return [];
    const values = Array.isArray(value) ? value : value.split(',');
    return values.map((item) => String(item).trim()).filter(Boolean);
  }

  private applyHubScope(qb: any, currentUser: UserEntity) {
    if (isManager(currentUser.role_mask)) return;
    const assignedHubIds = getAssignedHubIds(currentUser);
    if (!assignedHubIds.length) {
      qb.andWhere('1 = 0');
      return;
    }
    qb.andWhere(new Brackets((builder) => builder
      .where('manifest.origin_hub_id IN (:...assignedHubIds)', { assignedHubIds })
      .orWhere('manifest.dest_hub_id IN (:...assignedHubIds)', { assignedHubIds })));
  }

  private assertManifestAccess(manifest: ManifestRecord, currentUser: UserEntity) {
    if (isManager(currentUser.role_mask)) return;
    const assignedHubIds = getAssignedHubIds(currentUser);
    if (!assignedHubIds.length) throw new ForbiddenException('User is not assigned to a hub');
    const allowedHubIds = [manifest.origin_hub_id, manifest.dest_hub_id].map((id) => String(id ?? ''));
    if (!allowedHubIds.some((hubId) => assignedHubIds.includes(hubId))) {
      throw new ForbiddenException('User cannot access this manifest outside assigned hub');
    }
  }

  private async assertHubAccess(hubId: string, currentUser: UserEntity) {
    if (isManager(currentUser.role_mask)) return;
    if (!getAssignedHubIds(currentUser).includes(String(hubId))) {
      throw new ForbiddenException('User is not assigned to this hub');
    }
  }

  private async assertActiveHub(hubId: string): Promise<HubEntity> {
    const hub = await this.hubsRepository.findOne({ where: { id: hubId, is_active: true, deleted_at: IsNull() } });
    if (!hub) throw new BadRequestException('Hub is missing or inactive');
    return hub;
  }

  private assertDraft(manifest: ManifestRecord) {
    if (manifest.status !== ManifestStatus.DRAFT) throw new ConflictException('Manifest is already closed or locked');
  }

  private assertRemovableManifest(manifest: ManifestRecord) {
    if (manifest.status === ManifestStatus.CANCELLED) {
      throw new ConflictException('Không thể sửa bảng kê đã hủy');
    }
  }

  private async ensureTripInTransit(trip: TripRecord, manifest: ManifestRecord): Promise<TripRecord> {
    if (trip.status !== TripStatus.PLANNED) return trip;
    trip.status = TripStatus.IN_TRANSIT;
    trip.departure_time = trip.departure_time ?? new Date();
    manifest.status = ManifestStatus.IN_TRANSIT;
    await this.manifestsRepository.save(manifest);
    await this.tripsRepository.save(trip);
    if (trip.manifest_id) {
      await this.moveManifestWaybills(String(trip.manifest_id), WaybillState.LOADED, WaybillState.IN_TRANSIT);
      await this.moveManifestWaybills(String(trip.manifest_id), WaybillState.MANIFEST_CLOSED, WaybillState.IN_TRANSIT);
    }
    return trip;
  }

  private async ensureTripArrived(trip: TripRecord): Promise<TripRecord> {
    if (trip.status === TripStatus.ARRIVED || trip.status === TripStatus.COMPLETED) return trip;
    if (trip.status !== TripStatus.IN_TRANSIT) {
      throw new BadRequestException('Chỉ chuyển sang Đã tới khi chuyến đang chạy');
    }
    trip.status = TripStatus.ARRIVED;
    trip.arrival_time = trip.arrival_time ?? new Date();
    await this.tripsRepository.save(trip);
    if (trip.manifest_id) {
      await this.moveManifestWaybills(String(trip.manifest_id), WaybillState.IN_TRANSIT, WaybillState.AT_DEST_HUB);
    }
    return trip;
  }

  private async assertTripReadyForArrival(trip: TripRecord): Promise<void> {
    const splits = (await this.waybillSplitsRepository.find({
      where: { trip_id: String(trip.id) } as any,
      relations: ['waybill'],
    })) ?? [];
    const schedule = resolveTripArrivalSchedule(splits, trip.expected_arrival_time);
    if (!schedule.isMultiHub) return;
    if (!schedule.hasCompleteHubSchedule || !schedule.finalExpectedArrival) {
      throw new BadRequestException('Cần nhập ngày dự kiến đến cho tất cả HUB trước khi xác nhận Xe đã đến');
    }
    if (new Date() < schedule.finalExpectedArrival) {
      throw new BadRequestException('Chuyến nhiều HUB chỉ được xác nhận Xe đã đến tại bưu cục cuối cùng');
    }
  }

  private async ensureTripRunning(trip: TripRecord): Promise<TripRecord> {
    if (trip.status === TripStatus.COMPLETED) {
      throw new BadRequestException('Chuyến đã hoàn tất, không thể chuyển về Đang chạy');
    }
    if (trip.status !== TripStatus.ARRIVED) return trip;
    trip.status = TripStatus.IN_TRANSIT;
    trip.arrival_time = null;
    await this.tripsRepository.save(trip);
    if (trip.manifest_id) {
      await this.moveManifestWaybills(String(trip.manifest_id), WaybillState.AT_DEST_HUB, WaybillState.IN_TRANSIT);
    }
    return trip;
  }

  /** Tự động chuyển chuyến sang ARRIVED sau mốc dự kiến của HUB cuối cùng. */
  private async processScheduledArrivals(): Promise<void> {
    const now = new Date();
    const trips = (await this.tripsRepository.find({
      where: { status: In([TripStatus.IN_TRANSIT, TripStatus.ARRIVED]) } as any,
    })) ?? [];
    if (!trips.length) return;

    const splits = (await this.waybillSplitsRepository.find({
      where: { trip_id: In(trips.map((trip) => String(trip.id))) } as any,
      relations: ['waybill'],
    })) ?? [];
    const splitsByTrip = splits.reduce<Map<string, WaybillSplitEntity[]>>((map, split) => {
      const tripId = String(split.trip_id || '');
      const tripSplits = map.get(tripId) ?? [];
      tripSplits.push(split);
      map.set(tripId, tripSplits);
      return map;
    }, new Map());

    for (const trip of trips) {
      const schedule = resolveTripArrivalSchedule(
        splitsByTrip.get(String(trip.id)) ?? [],
        trip.expected_arrival_time,
      );
      const expected = schedule.finalExpectedArrival;
      const storedExpected = trip.expected_arrival_time ? new Date(trip.expected_arrival_time) : null;
      const shouldSyncFinalStop = Boolean(schedule.splitExpectedArrival)
        && schedule.hasCompleteHubSchedule
        && (!storedExpected || Number.isNaN(storedExpected.getTime()) || storedExpected.getTime() !== expected?.getTime());
      if (shouldSyncFinalStop && expected) trip.expected_arrival_time = expected;

      const mustRemainInTransit = schedule.isMultiHub
        && (!schedule.hasCompleteHubSchedule || !expected || expected > now);
      if (mustRemainInTransit) {
        if (trip.status === TripStatus.ARRIVED) {
          trip.status = TripStatus.IN_TRANSIT;
          trip.arrival_time = null;
          if (trip.manifest_id) {
            await this.moveManifestWaybills(String(trip.manifest_id), WaybillState.AT_DEST_HUB, WaybillState.IN_TRANSIT);
          }
          await this.waybillSplitsRepository.update(
            { trip_id: String(trip.id), load_status: WaybillSplitLoadStatus.ARRIVED } as any,
            { load_status: WaybillSplitLoadStatus.IN_TRANSIT },
          );
          await this.tripsRepository.save(trip);
        } else if (shouldSyncFinalStop) {
          await this.tripsRepository.save(trip);
        }
        continue;
      }

      if (!expected || Number.isNaN(expected.getTime()) || expected > now) {
        if (shouldSyncFinalStop) await this.tripsRepository.save(trip);
        continue;
      }
      if (trip.status === TripStatus.ARRIVED) {
        if (shouldSyncFinalStop) await this.tripsRepository.save(trip);
        continue;
      }
      trip.status = TripStatus.ARRIVED;
      trip.arrival_time = trip.arrival_time ?? now;
      if (trip.manifest_id) {
        await this.moveManifestWaybills(String(trip.manifest_id), WaybillState.IN_TRANSIT, WaybillState.AT_DEST_HUB);
      }
      await this.waybillSplitsRepository.update(
        {
          trip_id: String(trip.id),
          load_status: In([
            WaybillSplitLoadStatus.LOADED,
            WaybillSplitLoadStatus.DEPARTED,
            WaybillSplitLoadStatus.IN_TRANSIT,
          ]),
        } as any,
        { load_status: WaybillSplitLoadStatus.ARRIVED },
      );
      await this.tripsRepository.save(trip);
    }
  }

  private async moveManifestWaybills(manifestId: string, from: WaybillState, to: WaybillState): Promise<void> {
    const links = await this.manifestWaybillsRepository.find({ where: { manifest_id: manifestId }, relations: ['waybill'] });
    const changed = links
      .map((link) => link.waybill)
      .filter((waybill): waybill is WaybillRecord => Boolean(waybill))
      .filter((waybill) => this.getWaybillStatus(waybill) === from);
    changed.forEach((waybill) => {
      waybill.current_state = to;
      waybill.status = to;
    });
    if (changed.length) await this.waybillsRepository.save(changed as any);
  }

  private async assertCanAddWaybills(manifest: ManifestRecord): Promise<TripRecord | null> {
    const trip = await this.resolveManifestTrip(manifest);
    if (trip && String(trip.status) === 'CANCELLED') {
      throw new ConflictException('Không thể thêm đơn vào chuyến đã hủy');
    }

    const status = manifest.status as ManifestStatus;
    if ([ManifestStatus.DRAFT, ManifestStatus.CLOSED, ManifestStatus.ASSIGNED_TO_TRIP, ManifestStatus.IN_TRANSIT, ManifestStatus.COMPLETED].includes(status)) return trip;

    throw new ConflictException('Không thể thêm đơn cho bảng kê ở trạng thái này');
  }

  private async resolveManifestTrip(manifest: ManifestRecord): Promise<TripRecord | null> {
    const embeddedTrip = manifest.trip ?? manifest.trips?.[0];
    if (embeddedTrip?.id) return embeddedTrip as TripRecord;
    const tripId = manifest.trip_id;
    if (!tripId) return null;
    return await this.tripsRepository.findOne({ where: { id: String(tripId) } as any }) as TripRecord | null;
  }

  private resolveAddedSplitStatus(
    trip: TripRecord | null,
    isTransportManifest: boolean,
    isFullyAllocated: boolean,
  ): WaybillSplitLoadStatus {
    if (trip?.status === TripStatus.IN_TRANSIT) return WaybillSplitLoadStatus.IN_TRANSIT;
    if (trip?.status === TripStatus.ARRIVED || trip?.status === TripStatus.COMPLETED) return WaybillSplitLoadStatus.ARRIVED;
    if (trip || (isTransportManifest && isFullyAllocated)) return WaybillSplitLoadStatus.LOADED;
    return WaybillSplitLoadStatus.WAITING_LOAD;
  }

  private resolveAddedWaybillState(trip: TripRecord | null): WaybillState {
    if (trip?.status === TripStatus.IN_TRANSIT) return WaybillState.IN_TRANSIT;
    if (trip?.status === TripStatus.ARRIVED || trip?.status === TripStatus.COMPLETED) return WaybillState.AT_DEST_HUB;
    return WaybillState.MANIFEST_CLOSED;
  }

  private assertWaybillCanBeAdded(manifest: ManifestRecord, waybill: WaybillRecord) {
    const status = this.getWaybillStatus(waybill);
    const allowedStatuses = [
      WaybillState.IN_WAREHOUSE,
      WaybillState.MANIFEST_CLOSED,
      WaybillState.LOADED,
      WaybillState.IN_TRANSIT,
      WaybillState.AT_DEST_HUB,
    ];
    if (!allowedStatuses.includes(status)) {
      throw new BadRequestException('Trạng thái vận đơn không cho phép thêm phần kiện còn lại');
    }
    if (waybill.manifest_id && String(waybill.manifest_id) !== String(manifest.id)) {
      throw new ConflictException('Waybill already belongs to another manifest');
    }
  }

  private extractWaybills(manifest: ManifestRecord): WaybillRecord[] {
    return (manifest.manifest_waybills ?? []).map((link: ManifestWaybillEntity & Record<string, any>) => link.waybill).filter(Boolean) as WaybillRecord[];
  }

  private async refreshTotals(manifest: ManifestRecord, _knownWaybills?: WaybillRecord[], userId?: string, manager?: EntityManager) {
    const manifestsRepository = manager?.getRepository(ManifestEntity) ?? this.manifestsRepository;
    let waybills: WaybillRecord[];
    if (manager) {
      const links = await manager.getRepository(ManifestWaybillEntity).find({
        where: { manifest_id: String(manifest.id) },
        relations: ['waybill'],
      });
      waybills = links.map((link) => link.waybill).filter(Boolean) as WaybillRecord[];
    } else {
      const loaded = await this.loadManifest(manifest.id);
      waybills = this.extractWaybills(loaded);
    }
    const totals = {
      total_waybills: waybills.length,
      total_weight: waybills.reduce((sum, waybill) => sum + Number(waybill.weight ?? 0), 0),
      total_cod_amount: waybills.reduce((sum, waybill) => sum + Number(waybill.cod_amount ?? 0), 0),
      updated_by: userId ?? manifest.updated_by,
    };
    await manifestsRepository.save({ id: manifest.id, ...totals } as any);
    Object.assign(manifest, totals);
  }

  private getWaybillStatus(waybill: WaybillRecord) {
    return waybill.status ?? waybill.current_state;
  }

  private async generateUniqueCode(): Promise<string> {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    for (let sequence = 1; sequence <= 999; sequence += 1) {
      const code = `MF-${datePart}-${String(sequence).padStart(3, '0')}`;
      const existing = await this.manifestsRepository.findOne({ where: { manifest_code: code } });
      if (!existing) return code;
    }
    throw new ConflictException('Unable to generate unique manifest code');
  }

  private async runInTransaction<T>(work: (manager?: EntityManager) => Promise<T>): Promise<T> {
    const repositoryManager = this.manifestsRepository.manager;
    if (!repositoryManager?.transaction) return work(undefined);
    return repositoryManager.transaction((manager) => work(manager));
  }

  private assertRole(currentUser: UserEntity, roles: number[]) {
    if (!roles.some((role) => (currentUser.role_mask & role) !== 0)) throw new ForbiddenException('Insufficient role permissions');
  }

  private resolveTotalPackages(waybill: WaybillRecord): number {
    const fromWaybill = Number(waybill.package_count ?? 0);
    const fromOrder = Number(waybill.order?.package_count ?? 0);
    return Math.max(1, fromWaybill, fromOrder);
  }

  private computeExpectedArrivalAt(waybill: WaybillRecord): Date {
    const base = waybill.created_at ? new Date(waybill.created_at) : new Date();
    const next = new Date(Number.isNaN(base.getTime()) ? Date.now() : base.getTime());
    next.setDate(next.getDate() + 3);
    return next;
  }
}




