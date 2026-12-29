import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SearchModule } from '../search/search.module';
import { BotApiKeyGuard } from './bot-api-key.guard';
import { BotCatalogController } from './bot-catalog.controller';
import { BotKnowledgeController } from './bot-knowledge.controller';
import { BotKnowledgeEntity } from './bot-knowledge.entity';
import { BotKnowledgeService } from './bot-knowledge.service';
import { BotResponseInterceptor } from './bot-response.interceptor';
import { BotSearchController } from './bot-search.controller';

@Module({
  imports: [TypeOrmModule.forFeature([BotKnowledgeEntity]), SearchModule],
  controllers: [BotCatalogController, BotSearchController, BotKnowledgeController],
  providers: [
    BotKnowledgeService,
    BotApiKeyGuard,
    { provide: APP_INTERCEPTOR, useClass: BotResponseInterceptor },
  ],
})
export class BotModule {}
