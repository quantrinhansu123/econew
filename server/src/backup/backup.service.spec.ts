import { json } from 'node:stream/consumers';
import { DataSource } from 'typeorm';
import { BackupService } from './backup.service';
import type { SupabaseTableBackup } from './backup.types';

function setup() {
  const runner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    query: jest.fn(),
    isTransactionActive: true,
    commitTransaction: jest.fn(async () => { runner.isTransactionActive = false; }),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
  };
  const source = {
    createQueryRunner: () => runner,
    query: jest.fn().mockResolvedValue([]),
  };
  const service = new BackupService(source as unknown as DataSource);
  jest.spyOn(service, 'listTables').mockResolvedValue([{ name: 'hubs', primary_key: ['id'], row_count: 201 }]);
  return { service, runner };
}

it('exports the same JSON format using successive cursor batches', async () => {
  const { service, runner } = setup();
  const date = new Date('2026-11-01T00:00:00Z');
  const batches = [Array.from({ length: 200 }, (_, index) => ({ id: index + 1, date })), [{ id: 201, date }]];
  runner.query.mockImplementation(async (sql: string) => {
    if (sql.includes('information_schema.columns')) return [{ column_name: 'id' }, { column_name: 'date' }];
    if (sql.startsWith('FETCH')) return batches.shift();
  });
  const stream = await service.exportTables(['hubs']);
  const exportFile = await json(stream) as SupabaseTableBackup;

  expect(exportFile).toMatchObject({ format: 'supabase-table-backup', version: 1, schema: 'public' });
  expect(exportFile.tables[0]).toMatchObject({ name: 'hubs', primary_key: ['id'], columns: ['id', 'date'] });
  expect(exportFile.tables[0].rows).toHaveLength(201);
  expect(exportFile.tables[0].rows.at(-1)).toEqual({ id: 201, date: date.toISOString() });
  expect(runner.query).toHaveBeenCalledWith('SET TRANSACTION READ ONLY');
  expect(runner.query).toHaveBeenCalledWith('CLOSE eco_backup');
  expect(runner.commitTransaction).toHaveBeenCalledTimes(1);
  expect(runner.release).toHaveBeenCalledTimes(1);
});

it('releases the read-only transaction when the export fails mid-file', async () => {
  const { service, runner } = setup();
  const failure = new Error('cursor failed');
  runner.query.mockImplementation(async (sql: string) => {
    if (sql.includes('information_schema.columns')) return [];
    if (sql.startsWith('FETCH')) throw failure;
  });

  await expect(service.exportTables(['hubs'])).rejects.toBe(failure);
  expect(runner.commitTransaction).not.toHaveBeenCalled();
  expect(runner.rollbackTransaction).toHaveBeenCalledTimes(1);
  expect(runner.release).toHaveBeenCalledTimes(1);
});
