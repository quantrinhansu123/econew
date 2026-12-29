import { CanActivate, ExecutionContext, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { configuredBotApiKey, isValidBotApiKey, type BotRequest } from './bot-auth';

/**
 * Xac thuc cac endpoint danh rieng cho bot (/api/v1/bot/*) bang header x-api-key.
 * Neu chua dat BOT_SEARCH_API_KEY thi endpoint coi nhu khong ton tai.
 */
@Injectable()
export class BotApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!configuredBotApiKey()) throw new NotFoundException();
    const request = context.switchToHttp().getRequest<BotRequest>();
    if (!isValidBotApiKey(request as Request)) {
      throw new UnauthorizedException('Invalid bot API key');
    }
    request.isBotApiKey = true;
    return true;
  }
}
