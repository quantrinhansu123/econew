import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import type { BotRequest } from './bot-auth';

const SENSITIVE_KEY = /(phone|email|address|cost|price|profit|revenue|debt|balance|salary|bank|cccd|identity|passport|tax_code|payable|receivable|sender_info|receiver_info|subtitle)/i;
const PHONE_PATTERN = /(?<!\d)(?:\+?84|0)\d{8,10}(?!\d)/g;

function cleanText(value: string): string {
  return value.replace(PHONE_PATTERN, '[SĐT đã ẩn]');
}

function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return cleanText(value);
  if (typeof value !== 'object') return value;
  if (depth > 8) return undefined;
  if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1));
  if (value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key)) continue;
    out[key] = sanitize(item, depth + 1);
  }
  return out;
}

/** Voi request dung x-api-key, an cac truong nhay cam truoc khi tra JSON cho bot. */
@Injectable()
export class BotResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<BotRequest>();
    return next.handle().pipe(map((data) => (request.isBotApiKey ? sanitize(data) : data)));
  }
}
