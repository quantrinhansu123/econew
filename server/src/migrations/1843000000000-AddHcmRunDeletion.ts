import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHcmRunDeletion1843000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE delivery_runs ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
      ADD COLUMN IF NOT EXISTS deleted_by bigint REFERENCES users(id), ADD COLUMN IF NOT EXISTS loading_started_at timestamptz`);
    await queryRunner.query(`UPDATE delivery_runs r SET loading_started_at = r.created_at WHERE departed_at IS NULL
      AND EXISTS (SELECT 1 FROM delivery_run_tasks a WHERE a.run_id = r.id AND a.released_at IS NULL)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE delivery_runs DROP COLUMN IF EXISTS loading_started_at, DROP COLUMN IF EXISTS deleted_by, DROP COLUMN IF EXISTS deleted_at');
  }
}
