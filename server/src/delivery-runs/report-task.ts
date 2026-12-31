import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Roles } from '../common/roles';
import { normalizeWaybillPhotos } from '../common/waybill-photos';
import { WaybillStatus } from '../waybills/dto/waybill.enums';
import type { UpdateWaybillStatusDto } from '../waybills/dto/update-waybill-status.dto';
import type { UserEntity } from '../users/user.entity';

interface AssignedTask {
  id: string;
  run_id: string;
  task_key: string;
  trip_id: string | null;
  package_count: number;
  quantity: number;
  handed_over_at: Date | null;
  driver_id: string | null;
  report_status: string | null;
  state: string;
}

// Called under the bill lock. A failed status transition rolls the report back too.
export async function reportTask(manager: EntityManager, id: string, dto: UpdateWaybillStatusDto, user: UserEntity) {
  if (dto.status !== WaybillStatus.DELIVERED && dto.status !== WaybillStatus.RETURNED) return;
  const key = dto.split_id ? 'split:' + dto.split_id : 'waybill:' + id;
  const rows = await manager.query<AssignedTask[]>(`
    SELECT a.id,a.run_id,a.task_key,a.trip_id,a.package_count,a.handed_over_at,a.report_status,r.driver_id,
      coalesce(s.package_count,w.package_count,1) AS quantity,
      coalesce(s.load_status::text,w.current_state::text) AS state
    FROM delivery_run_tasks a JOIN delivery_runs r ON r.id=a.run_id AND r.deleted_at IS NULL
    JOIN waybills w ON w.id=a.waybill_id
    LEFT JOIN waybill_splits s ON s.id=a.split_id AND s.waybill_id=w.id
    WHERE a.waybill_id=$1 AND a.released_at IS NULL AND (a.task_key=$2 OR $3::boolean)
    FOR UPDATE OF a`, [id, key, !dto.split_id]);
  if (!rows.length && !dto.delivery_run_id) return;
  const task = rows[0];
  if (rows.length !== 1 || task.task_key !== key || (dto.delivery_run_id && dto.delivery_run_id !== task.run_id)
    || (dto.trip_id || null) !== task.trip_id || !task.handed_over_at || task.report_status
    || task.state !== 'OUT_FOR_DELIVERY' || task.quantity !== task.package_count) {
    throw new ConflictException('Phần hàng chưa được bàn giao, đã báo phát hoặc đã thay đổi. Vui lòng tải lại chuyến.');
  }
  if (!(user.role_mask & (Roles.MANAGER | Roles.DIRECTOR | Roles.DISPATCHER))
    && (!(user.role_mask & Roles.DRIVER) || String(user.id) !== task.driver_id)) {
    throw new ForbiddenException('Bạn không phụ trách chuyến giao này.');
  }
  const photos = normalizeWaybillPhotos(dto.delivery_photo_url);
  if (dto.status === WaybillStatus.DELIVERED && !photos) throw new BadRequestException('Cần ảnh giao hàng của lần phát này.');
  await manager.query(`UPDATE delivery_run_tasks SET report_status=$2,reported_at=now(),reported_by=$3,
    report_photos=$4,report_reason=$5 WHERE id=$1`,
    [task.id, dto.status, user.id, photos, dto.status === WaybillStatus.RETURNED ? dto.failure_reason?.trim() : null]);
  dto.delivery_run_id = task.run_id;
}
