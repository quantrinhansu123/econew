import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { BotApiKeyGuard } from './bot-api-key.guard';
import { authenticateBotRequest } from './bot-auth';
import { BOT_ENDPOINTS, findBotEndpoint } from './bot.constants';
import { BotSearchController } from './bot-search.controller';
import type { BotKnowledgeService } from './bot-knowledge.service';
import type { SearchService } from '../search/search.service';

function contextWith(headers: Record<string, string>, method = 'GET', url = '/api/v1/waybills') {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers, method, originalUrl: url, url }),
    }),
  } as unknown as ExecutionContext;
}

describe('BotApiKeyGuard', () => {
  const original = process.env.BOT_SEARCH_API_KEY;
  afterEach(() => {
    if (original === undefined) delete process.env.BOT_SEARCH_API_KEY;
    else process.env.BOT_SEARCH_API_KEY = original;
  });

  it('cho qua khi x-api-key dung', () => {
    process.env.BOT_SEARCH_API_KEY = 'bot-secret-key';
    const guard = new BotApiKeyGuard();
    expect(guard.canActivate(contextWith({ 'x-api-key': 'bot-secret-key' }))).toBe(true);
  });

  it('tu choi khi thieu hoac sai key', () => {
    process.env.BOT_SEARCH_API_KEY = 'bot-secret-key';
    const guard = new BotApiKeyGuard();
    expect(() => guard.canActivate(contextWith({}))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(contextWith({ 'x-api-key': 'sai' }))).toThrow(UnauthorizedException);
  });

  it('coi nhu khong ton tai khi chua cau hinh key', () => {
    delete process.env.BOT_SEARCH_API_KEY;
    const guard = new BotApiKeyGuard();
    expect(() => guard.canActivate(contextWith({ 'x-api-key': '' }))).toThrow(NotFoundException);
  });
});

describe('Bot allowlist', () => {
  const original = process.env.BOT_SEARCH_API_KEY;
  afterEach(() => {
    if (original === undefined) delete process.env.BOT_SEARCH_API_KEY;
    else process.env.BOT_SEARCH_API_KEY = original;
  });

  it('chi cho GET cac endpoint trong catalog, khong cho POST hay duong khong co trong catalog', () => {
    process.env.BOT_SEARCH_API_KEY = 'bot-secret-key';
    const headers = { 'x-api-key': 'bot-secret-key' };
    expect(findBotEndpoint('GET', '/waybills')).toBeTruthy();
    expect(findBotEndpoint('GET', '/waybills/inventory')).toBeTruthy();
    expect(findBotEndpoint('GET', '/customers')).toBeTruthy();
    expect(findBotEndpoint('GET', '/attendance/logs')).toBeNull();
    expect(findBotEndpoint('POST', '/waybills')).toBeNull();
    expect(findBotEndpoint('GET', '/waybills/cash-vouchers')).toBeNull();

    const request = { headers, method: 'GET', originalUrl: '/api/v1/customers', url: '/api/v1/customers' };
    expect(authenticateBotRequest(request as never)).toBe(true);
    expect(request).toMatchObject({ isBotApiKey: true, user: { role_mask: 32 } });

    expect(authenticateBotRequest({ headers, method: 'POST', originalUrl: '/api/v1/customers' } as never)).toBe(false);
    expect(authenticateBotRequest({ headers, method: 'GET', originalUrl: '/api/v1/staff-members' } as never)).toBe(false);
    expect(authenticateBotRequest({ headers: { 'x-api-key': 'sai' }, method: 'GET', originalUrl: '/api/v1/customers' } as never)).toBe(false);
  });
});

describe('BotSearchController', () => {
  const originalRole = process.env.BOT_SEARCH_ROLE_MASK;
  const originalHubs = process.env.BOT_SEARCH_HUB_IDS;
  afterEach(() => {
    if (originalRole === undefined) delete process.env.BOT_SEARCH_ROLE_MASK;
    else process.env.BOT_SEARCH_ROLE_MASK = originalRole;
    if (originalHubs === undefined) delete process.env.BOT_SEARCH_HUB_IDS;
    else process.env.BOT_SEARCH_HUB_IDS = originalHubs;
  });

  it('gop ket qua waybill/trip va tri thuc, dung user dich vu', async () => {
    delete process.env.BOT_SEARCH_ROLE_MASK;
    delete process.env.BOT_SEARCH_HUB_IDS;
    const globalSearch = jest.fn().mockResolvedValue({ items: [{ type: 'WAYBILL', code: 'ECOHN123' }], meta: { total: 1 } });
    const knowledgeSearch = jest.fn().mockResolvedValue([{ id: '1', title: 'Giới thiệu', content: 'ECO Transport', tags: 'gioi-thieu', updated_at: new Date('2026-01-01') }]);
    const controller = new BotSearchController(
      { globalSearch } as unknown as SearchService,
      { search: knowledgeSearch } as unknown as BotKnowledgeService,
    );
    const result = await controller.botSearch({ keyword: 'ECOHN123', limit: 5 });
    expect(globalSearch).toHaveBeenCalledWith(
      { keyword: 'ECOHN123', limit: 5 },
      expect.objectContaining({ id: '0', role_mask: 32, hub_ids: [] }),
    );
    expect(knowledgeSearch).toHaveBeenCalledWith('ECOHN123', 5);
    expect(result).toMatchObject({ items: [{ code: 'ECOHN123' }], knowledge: [{ title: 'Giới thiệu', content: 'ECO Transport' }] });
  });

  it('doc role mask + hub ids tu env va chan keyword qua dai', async () => {
    process.env.BOT_SEARCH_ROLE_MASK = '8';
    process.env.BOT_SEARCH_HUB_IDS = '2, 3';
    const globalSearch = jest.fn().mockResolvedValue({ items: [], meta: { total: 0 } });
    const knowledgeSearch = jest.fn().mockResolvedValue([]);
    const controller = new BotSearchController(
      { globalSearch } as unknown as SearchService,
      { search: knowledgeSearch } as unknown as BotKnowledgeService,
    );
    await controller.botSearch({ keyword: 'ECOHN123' });
    expect(globalSearch).toHaveBeenCalledWith(
      { keyword: 'ECOHN123' },
      expect.objectContaining({ role_mask: 8, hub_id: '2', hub_ids: ['2', '3'] }),
    );
    await expect(controller.botSearch({ keyword: 'x'.repeat(201) })).rejects.toThrow('Keyword must be at most 200 characters');
  });
});

describe('Bot catalog', () => {
  it('moi endpoint deu la GET va co mo ta', () => {
    expect(BOT_ENDPOINTS.length).toBeGreaterThan(10);
    for (const endpoint of BOT_ENDPOINTS) {
      expect(endpoint.method).toBe('GET');
      expect(endpoint.path.startsWith('/')).toBe(true);
      expect(endpoint.description.length).toBeGreaterThan(5);
      expect(Array.isArray(endpoint.params)).toBe(true);
    }
  });
});
