import { Body, Controller, DefaultValuePipe, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireRoles } from '../auth/decorators/require-roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../common/roles';
import type { UserEntity } from '../users/user.entity';
import { CreateDeliveryRunDto, CreateDeliveryRunExpenseDto, DeliveryRunTasksDto, ProposeDeliveryRunExpenseDto, ProposeDeliveryRunFreightDto, UpdateDeliveryRunDto } from './delivery-runs.dto';
import { DeliveryRunsService } from './delivery-runs.service';

const dispatch = [Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR];
const loading = [Roles.WAREHOUSE, Roles.PACKER, ...dispatch];
const read = [...loading, Roles.ACCOUNTANT, Roles.TREASURER];

@Controller('delivery-runs')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DeliveryRunsController {
  constructor(private readonly runs: DeliveryRunsService) {}

  @Get('ready')
  @RequireRoles(...loading)
  ready(@CurrentUser() user: UserEntity, @Query('q') q?: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1, @Query('status') status?: string) {
    return this.runs.ready(user, q, page, status);
  }

  @Get()
  @RequireRoles(...read)
  list(@CurrentUser() user: UserEntity, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number, @Query() filters: Record<string, unknown>) {
    return this.runs.list(user, page, filters);
  }

  @Get('open')
  @RequireRoles(...loading)
  open(@CurrentUser() user: UserEntity) { return this.runs.open(user); }

  @Get('options')
  @RequireRoles(...dispatch)
  options(@CurrentUser() user: UserEntity) { return this.runs.options(user); }

  @Get(':id')
  @RequireRoles(...read)
  detail(@Param('id') id: string, @CurrentUser() user: UserEntity) { return this.runs.detail(id, user); }

  @Post()
  @RequireRoles(...dispatch)
  create(@Body() dto: CreateDeliveryRunDto, @CurrentUser() user: UserEntity) { return this.runs.create(dto, user); }

  @Patch(':id')
  @RequireRoles(...dispatch, Roles.ACCOUNTANT)
  update(@Param('id') id: string, @Body() dto: UpdateDeliveryRunDto, @CurrentUser() user: UserEntity) { return this.runs.update(id, dto, user); }

  @Delete(':id')
  @RequireRoles(Roles.DIRECTOR)
  remove(@Param('id') id: string, @CurrentUser() user: UserEntity) { return this.runs.remove(id, user); }

  @Post(':id/tasks')
  @RequireRoles(...loading)
  load(@Param('id') id: string, @Body() dto: DeliveryRunTasksDto, @CurrentUser() user: UserEntity) { return this.runs.load(id, dto.task_keys, user, dto.quantities); }

  @Patch(':id/tasks/release')
  @RequireRoles(...loading)
  release(@Param('id') id: string, @Body() dto: DeliveryRunTasksDto, @CurrentUser() user: UserEntity) { return this.runs.release(id, dto.task_keys, user); }

  @Patch(':id/handover')
  @RequireRoles(...dispatch)
  handover(@Param('id') id: string, @CurrentUser() user: UserEntity) { return this.runs.handover(id, user); }

  @Post(':id/expenses')
  @RequireRoles(...dispatch, Roles.ACCOUNTANT)
  expense(@Param('id') id: string, @Body() dto: CreateDeliveryRunExpenseDto, @CurrentUser() user: UserEntity) { return this.runs.addExpense(id, dto, user); }

  @Patch(':id/expenses/:expenseId')
  @RequireRoles(...dispatch, Roles.ACCOUNTANT)
  updateExpense(@Param('id') id: string, @Param('expenseId') expenseId: string, @Body() dto: CreateDeliveryRunExpenseDto, @CurrentUser() user: UserEntity) {
    return this.runs.changeExpense(id, expenseId, dto, user);
  }

  @Delete(':id/expenses/:expenseId')
  @RequireRoles(...dispatch, Roles.ACCOUNTANT)
  removeExpense(@Param('id') id: string, @Param('expenseId') expenseId: string, @CurrentUser() user: UserEntity) {
    return this.runs.changeExpense(id, expenseId, null, user);
  }

  @Post(':id/expenses/:expenseId/proposal')
  @RequireRoles(Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR)
  proposal(@Param('id') id: string, @Param('expenseId') expenseId: string, @Body() dto: ProposeDeliveryRunExpenseDto, @CurrentUser() user: UserEntity) {
    return this.runs.proposeExpense(id, expenseId, dto, user);
  }

  @Post(':id/freight/proposal')
  @RequireRoles(Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR)
  freightProposal(@Param('id') id: string, @Body() dto: ProposeDeliveryRunFreightDto, @CurrentUser() user: UserEntity) {
    return this.runs.proposeFreight(id, dto, user);
  }
}
