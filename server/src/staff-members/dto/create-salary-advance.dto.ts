import { Transform, Type } from 'class-transformer';
import { OmitType, PartialType, PickType, IntersectionType } from '@nestjs/swagger';
import { IsDateString, IsNotEmpty, IsNumber, IsOptional, IsString, IsUrl, Matches, MaxLength, Min } from 'class-validator';

export class CreateSalaryAdvanceDto {
  @Transform(({ value }) => String(value)) @IsString() @IsNotEmpty() staff_member_id: string;
  @IsDateString() advance_date: string;
  @Type(() => Number) @IsNumber() @Min(1) amount: number;
  @Transform(({ value }) => String(value)) @IsString() @IsNotEmpty() fund_id: string;
  @IsOptional() @Transform(({ value }) => value == null || value === '' ? undefined : String(value)) @IsString() hub_id?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class ProposeSalaryAdvanceDto extends IntersectionType(
  OmitType(CreateSalaryAdvanceDto, ['fund_id'] as const),
  PartialType(PickType(CreateSalaryAdvanceDto, ['fund_id'] as const)),
) {
  @IsOptional() @IsString() @MaxLength(34) @Matches(/^\d+$/) bank_account_number?: string;
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(2048) qr_image_url?: string;
}
