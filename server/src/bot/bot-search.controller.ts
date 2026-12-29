import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GlobalSearchDto } from '../search/dto/global-search.dto';
import { SearchService } from '../search/search.service';
import { BotApiKeyGuard } from './bot-api-key.guard';
import { botServiceUser } from './bot-auth';
import { BotKnowledgeService } from './bot-knowledge.service';

/**
 * Endpoint doc-only cho bot Zalo:
 * - GET /api/v1/bot/search?keyword=... : waybill/trip + tri thuc bot theo tu khoa
 * Bao ve bang x-api-key (BOT_SEARCH_API_KEY), khong dung JWT cua nguoi dung.
 */
@ApiTags('Bot')
@UseGuards(BotApiKeyGuard)
@Controller('bot')
export class BotSearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly knowledgeService: BotKnowledgeService,
  ) {}

  @Get('search')
  @ApiOperation({ summary: 'Read-only search (waybills/trips + knowledge) for Zalo bot' })
  @ApiHeader({ name: 'x-api-key', required: true, description: 'BOT_SEARCH_API_KEY cua backend' })
  async botSearch(@Query() query: GlobalSearchDto) {
    if (query.keyword && query.keyword.length > 200) {
      throw new BadRequestException('Keyword must be at most 200 characters');
    }
    const [live, knowledge] = await Promise.all([
      this.searchService.globalSearch(query, botServiceUser()),
      this.knowledgeService.search(query.keyword, 5),
    ]);
    return {
      ...live,
      knowledge: knowledge.map((item) => ({
        id: item.id,
        title: item.title,
        content: item.content,
        tags: item.tags,
        updated_at: item.updated_at,
      })),
    };
  }

  @Get('knowledge/search')
  @ApiOperation({ summary: 'Read-only knowledge search for Zalo bot' })
  @ApiHeader({ name: 'x-api-key', required: true, description: 'BOT_SEARCH_API_KEY cua backend' })
  knowledgeSearch(@Query('keyword') keyword?: string, @Query('limit') limit?: string) {
    const text = String(keyword ?? '').trim();
    if (text.length > 200) throw new BadRequestException('Keyword must be at most 200 characters');
    return this.knowledgeService.search(text, Number(limit) || 5).then((items) => ({
      items: items.map((item) => ({
        id: item.id,
        title: item.title,
        content: item.content,
        tags: item.tags,
        updated_at: item.updated_at,
      })),
    }));
  }
}
