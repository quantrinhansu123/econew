import { IsInt, Max, Min } from 'class-validator';
import { MAX_ROLE_MASK } from '../../common/roles';

export class AssignRoleDto {
  @IsInt()
  @Min(1)
  @Max(MAX_ROLE_MASK)
  role_mask: number;
}
