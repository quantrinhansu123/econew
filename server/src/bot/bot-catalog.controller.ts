import { Controller, Get, UseGuards } from '@nestjs/common';
import { BotApiKeyGuard } from './bot-api-key.guard';
import { BOT_ENDPOINTS } from './bot.constants';

/** Danh sach endpoint GET an toan cho bot biet cach tra cuu (cache phia bot). */
@Controller('bot')
@UseGuards(BotApiKeyGuard)
export class BotCatalogController {
  @Get('catalog')
  catalog() {
    return {
      endpoints: BOT_ENDPOINTS,
      generated_at: new Date().toISOString(),
    };
  }
}
