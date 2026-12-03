import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWaybillCargoItems1844000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE waybills ADD COLUMN IF NOT EXISTS cargo_items jsonb');
    await queryRunner.query('ALTER TABLE waybill_splits ADD COLUMN IF NOT EXISTS cargo_items jsonb');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE waybill_splits DROP COLUMN IF EXISTS cargo_items');
    await queryRunner.query('ALTER TABLE waybills DROP COLUMN IF EXISTS cargo_items');
  }
}
