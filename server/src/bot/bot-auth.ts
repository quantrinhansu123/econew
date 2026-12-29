import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { Roles } from '../common/roles';
import type { UserEntity } from '../users/user.entity';
import { findBotEndpoint } from './bot.constants';

export const BOT_API_KEY_HEADER = 'x-api-key';

export type BotRequest = Request & { user?: UserEntity; isBotApiKey?: boolean };

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function configuredBotApiKey(): string {
  return process.env.BOT_SEARCH_API_KEY?.trim() ?? '';
}

export function isValidBotApiKey(request: Request): boolean {
  const expected = configuredBotApiKey();
  if (!expected) return false;
  const raw = request.headers[BOT_API_KEY_HEADER];
  const provided = Array.isArray(raw) ? raw[0] : raw;
  return Boolean(provided) && safeEqual(String(provided).trim(), expected);
}

export function requestPathWithoutPrefix(request: Request): string {
  const url = String(request.originalUrl || request.url || '');
  const pathname = url.split('?')[0].replace(/\/+$/, '') || '/';
  return pathname.replace(/^\/api\/v1(?=\/|$)/, '') || '/';
}

export function isBotAllowedRequest(request: Request): boolean {
  if (!isValidBotApiKey(request)) return false;
  return Boolean(findBotEndpoint(request.method, requestPathWithoutPrefix(request)));
}

export function botServiceUser(): UserEntity {
  const rawRole = Number(process.env.BOT_SEARCH_ROLE_MASK);
  const roleMask = Number.isInteger(rawRole) && rawRole > 0 ? rawRole : Roles.MANAGER;
  const hubIds = (process.env.BOT_SEARCH_HUB_IDS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const rawId = String(process.env.BOT_SERVICE_USER_ID ?? '').trim();
  const id = /^\d+$/.test(rawId) ? rawId : '0';
  return {
    id,
    username: 'bot-search',
    email: 'bot-search@internal.local',
    full_name: 'Bot tra cứu',
    role_mask: roleMask,
    is_active: true,
    hub_id: hubIds[0] ?? null,
    hub_ids: hubIds,
    user_hubs: [],
    hubs: [],
  } as unknown as UserEntity;
}

/** Cho phep API key voi cac GET trong allowlist; tra ve true neu da xu ly. */
export function authenticateBotRequest(request: BotRequest): boolean {
  if (!isBotAllowedRequest(request)) return false;
  request.user = botServiceUser();
  request.isBotApiKey = true;
  return true;
}
