import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class DeliveryRunQuantityDto {
  @Matches(/^(waybill|split):\d+$/) task_key: string;
  @IsInt() @Min(1) @Max(2147483647) package_count: number;
}

export class CreateDeliveryRunDto {
  @IsIn(['INTERNAL', 'PARTNER']) assignment_type: 'INTERNAL' | 'PARTNER';
  @IsOptional() @Matches(/^\d+$/) truck_id?: string;
  @IsOptional() @Matches(/^\d+$/) vendor_id?: string;
  @IsOptional() @Matches(/^\d+$/) driver_id?: string;
  @IsOptional() @IsString() @MaxLength(255) driver_name?: string;
  @IsOptional() @IsString() @MaxLength(32) license_plate?: string;
  @IsDateString() planned_departure_at: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999_999_999_999) freight?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @Matches(/^(waybill|split):\d+$/, { each: true }) task_keys?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => DeliveryRunQuantityDto) quantities?: DeliveryRunQuantityDto[];
}

export class DeliveryRunTasksDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(100) @Matches(/^(waybill|split):\d+$/, { each: true }) task_keys: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => DeliveryRunQuantityDto) quantities?: DeliveryRunQuantityDto[];
}

export class UpdateDeliveryRunDto {
  @IsOptional() @IsString() @MaxLength(500) manifest_note?: string;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/)
  planned_departure_at?: string;
  @IsOptional() @IsString() @MaxLength(255) driver_name?: string;
  @IsOptional() @Matches(/^\d+$/) driver_id?: string | null;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999_999_999_999) freight?: number;
}

export const DELIVERY_EXPENSE_LABELS = { FREIGHT: 'Cước chuyến', FUEL: 'Nhiên liệu', ROAD: 'Vé đường', VETC: 'VETC', OTHER: 'Chi phí khác' };

export class CreateDeliveryRunExpenseDto {
  @IsIn(['FUEL', 'ROAD', 'VETC', 'OTHER']) kind: Exclude<keyof typeof DELIVERY_EXPENSE_LABELS, 'FREIGHT'>;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(999_999_999_999) amount: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class ProposeDeliveryRunExpenseDto {
  @IsString() @MaxLength(255) cost_category: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class ProposeDeliveryRunFreightDto extends ProposeDeliveryRunExpenseDto {
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(999_999_999_999) amount?: number;
}
