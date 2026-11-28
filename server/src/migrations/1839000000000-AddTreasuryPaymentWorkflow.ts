import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTreasuryPaymentWorkflow1839000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE payment_requests
      ADD COLUMN IF NOT EXISTS source_type varchar(32),
      ADD COLUMN IF NOT EXISTS source_ref varchar(120),
      ADD COLUMN IF NOT EXISTS source_data jsonb,
      ADD COLUMN IF NOT EXISTS source_result_id bigint,
      ALTER COLUMN status SET DEFAULT 'PENDING_TREASURY'`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_payment_requests_source_workflow
      ON payment_requests (source_type, source_ref, status) WHERE source_type IS NOT NULL`);
  }

  async down(): Promise<void> {
    // Preserve submitted requests and their source links on rollback.
  }
}
