import { Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Body, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireRoles } from '../auth/decorators/require-roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../common/roles';
import { BotKnowledgeService } from './bot-knowledge.service';
import { CreateBotKnowledgeDto } from './dto/create-bot-knowledge.dto';
import { UpdateBotKnowledgeDto } from './dto/update-bot-knowledge.dto';

@ApiTags('Bot Knowledge')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@RequireRoles(Roles.MANAGER, Roles.DIRECTOR)
@Controller('bot-knowledge')
export class BotKnowledgeController {
  constructor(private readonly knowledgeService: BotKnowledgeService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách tri thức cho bot Zalo' })
  list(@Query('keyword') keyword?: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.knowledgeService.list(keyword, Number(page) || 1, Number(limit) || 20);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết một tri thức bot' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.knowledgeService.findOne(String(id));
  }

  @Post()
  @ApiOperation({ summary: 'Thêm tri thức cho bot Zalo' })
  create(@Body() dto: CreateBotKnowledgeDto) {
    return this.knowledgeService.create(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Sửa tri thức bot' })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateBotKnowledgeDto) {
    return this.knowledgeService.update(String(id), dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xoá tri thức bot' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.knowledgeService.remove(String(id));
  }
}
