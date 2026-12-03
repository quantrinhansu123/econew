import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class WaybillCargoAllocationDto {
  @IsString() @MaxLength(120)
  code: string;

  @IsInt() @Min(1) @Max(2147483647)
  package_count: number;
}

export class WaybillCargoItemDto extends WaybillCargoAllocationDto {
  @IsOptional() @IsNumber() @Min(0)
  weight?: number;

  @IsOptional() @IsNumber() @Min(0)
  volume_m3?: number;
}
