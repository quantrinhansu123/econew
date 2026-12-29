import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDeliveryRunManifestNote1847000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query('CREATE INDEX IF NOT EXISTS delivery_run_tasks_bill_active ON delivery_run_tasks (waybill_id, id) WHERE released_at IS NULL');
    await queryRunner.query('ALTER TABLE delivery_runs ADD COLUMN IF NOT EXISTS manifest_note varchar(500)');
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query('DROP INDEX IF EXISTS delivery_run_tasks_bill_active');
    await queryRunner.query('ALTER TABLE delivery_runs DROP COLUMN IF EXISTS manifest_note');
  }
}
