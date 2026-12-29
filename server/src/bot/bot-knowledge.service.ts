import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BotKnowledgeEntity } from './bot-knowledge.entity';
import type { CreateBotKnowledgeDto } from './dto/create-bot-knowledge.dto';
import type { UpdateBotKnowledgeDto } from './dto/update-bot-knowledge.dto';

const MAX_SEARCH_TOKENS = 6;

function searchTokens(keyword?: string): string[] {
  const tokens = String(keyword ?? '')
    .split(/\s+/)
    .map((token) => token.replace(/[%_]/g, '').trim())
    .filter((token) => token.length >= 2);
  return [...new Set(tokens)].slice(0, MAX_SEARCH_TOKENS);
}

@Injectable()
export class BotKnowledgeService {
  constructor(
    @InjectRepository(BotKnowledgeEntity)
    private readonly repository: Repository<BotKnowledgeEntity>,
  ) {}

  async search(keyword?: string, limit = 5): Promise<BotKnowledgeEntity[]> {
    const tokens = searchTokens(keyword);
    if (!tokens.length) return [];
    const qb = this.repository.createQueryBuilder('knowledge')
      .where('knowledge.is_active = true');
    tokens.forEach((token, index) => {
      const param = `token${index}`;
      qb.andWhere(
        `(knowledge.title ILIKE :${param} OR knowledge.content ILIKE :${param} OR knowledge.tags ILIKE :${param})`,
        { [param]: `%${token}%` },
      );
    });
    return qb.orderBy('knowledge.updated_at', 'DESC').take(Math.min(Math.max(limit, 1), 10)).getMany();
  }

  async list(keyword?: string, page = 1, limit = 20) {
    const safePage = Math.max(1, Math.floor(page || 1));
    const safeLimit = Math.min(Math.max(1, Math.floor(limit || 20)), 100);
    const qb = this.repository.createQueryBuilder('knowledge');
    const tokens = searchTokens(keyword);
    tokens.forEach((token, index) => {
      const param = `token${index}`;
      qb.andWhere(
        `(knowledge.title ILIKE :${param} OR knowledge.content ILIKE :${param} OR knowledge.tags ILIKE :${param})`,
        { [param]: `%${token}%` },
      );
    });
    qb.orderBy('knowledge.is_active', 'DESC')
      .addOrderBy('knowledge.updated_at', 'DESC')
      .skip((safePage - 1) * safeLimit)
      .take(safeLimit);
    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: {
        total,
        page: safePage,
        limit: safeLimit,
        total_pages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async findOne(id: string): Promise<BotKnowledgeEntity> {
    const entity = await this.repository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('Không tìm thấy tri thức bot');
    return entity;
  }

  async create(dto: CreateBotKnowledgeDto): Promise<BotKnowledgeEntity> {
    const entity = this.repository.create({
      title: dto.title.trim(),
      content: dto.content.trim(),
      tags: (dto.tags ?? '').trim(),
      is_active: dto.is_active ?? true,
    });
    return this.repository.save(entity);
  }

  async update(id: string, dto: UpdateBotKnowledgeDto): Promise<BotKnowledgeEntity> {
    const entity = await this.findOne(id);
    if (dto.title !== undefined) entity.title = dto.title.trim();
    if (dto.content !== undefined) entity.content = dto.content.trim();
    if (dto.tags !== undefined) entity.tags = dto.tags.trim();
    if (dto.is_active !== undefined) entity.is_active = dto.is_active;
    return this.repository.save(entity);
  }

  async remove(id: string): Promise<{ ok: true; id: string }> {
    const entity = await this.findOne(id);
    await this.repository.remove(entity);
    return { ok: true, id };
  }
}
