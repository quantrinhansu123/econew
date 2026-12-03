import { ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, Matches } from 'class-validator';

export class UpdateWaybillVatDto {
  @IsArray() @ArrayNotEmpty() @ArrayUnique() @Matches(/^\d+$/, { each: true })
  waybill_ids: string[];

  @IsBoolean()
  enabled: boolean;
}
