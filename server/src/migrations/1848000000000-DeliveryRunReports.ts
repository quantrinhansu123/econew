import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DeliveryRunReports1848000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE delivery_run_tasks
      ADD COLUMN IF NOT EXISTS report_status text CHECK (report_status IN ('DELIVERED','RETURNED')),
      ADD COLUMN IF NOT EXISTS reported_at timestamptz,
      ADD COLUMN IF NOT EXISTS reported_by bigint,
      ADD COLUMN IF NOT EXISTS report_photos text,
      ADD COLUMN IF NOT EXISTS report_reason text,
      ADD COLUMN IF NOT EXISTS report_log_id bigint`);
    await runner.query(`CREATE OR REPLACE FUNCTION protect_delivery_run_split() RETURNS trigger LANGUAGE plpgsql AS $guard$
      BEGIN
        IF EXISTS (SELECT 1 FROM delivery_run_tasks a WHERE a.waybill_id=OLD.waybill_id
          AND a.split_id=OLD.id AND a.released_at IS NULL AND (TG_OP='DELETE' OR
            (a.handed_over_at IS NOT NULL AND (NEW.waybill_id IS DISTINCT FROM OLD.waybill_id OR
             NEW.trip_id IS DISTINCT FROM OLD.trip_id OR NEW.package_count IS DISTINCT FROM a.package_count)))) THEN
          RAISE EXCEPTION 'Cannot change a split assigned to a delivery run' USING ERRCODE='23503';
        END IF;
        IF TG_OP='DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END; $guard$`);
    await runner.query('CREATE TRIGGER protect_delivery_split_delete BEFORE DELETE ON waybill_splits FOR EACH ROW EXECUTE FUNCTION protect_delivery_run_split()');
    await runner.query(`CREATE TRIGGER protect_delivery_split_update BEFORE UPDATE ON waybill_splits FOR EACH ROW
      WHEN ((OLD.package_count, OLD.trip_id, OLD.waybill_id) IS DISTINCT FROM (NEW.package_count, NEW.trip_id, NEW.waybill_id))
      EXECUTE FUNCTION protect_delivery_run_split()`);
    await runner.query('CREATE UNIQUE INDEX IF NOT EXISTS delivery_task_report_log ON delivery_run_tasks(report_log_id) WHERE report_log_id IS NOT NULL');
  }

  async down(runner: QueryRunner) {
    await runner.query('DROP TRIGGER IF EXISTS protect_delivery_split_delete ON waybill_splits');
    await runner.query('DROP TRIGGER IF EXISTS protect_delivery_split_update ON waybill_splits');
    await runner.query('DROP FUNCTION IF EXISTS protect_delivery_run_split()');
    await runner.query(`ALTER TABLE delivery_run_tasks DROP COLUMN IF EXISTS report_status,
      DROP COLUMN IF EXISTS reported_at, DROP COLUMN IF EXISTS reported_by,
      DROP COLUMN IF EXISTS report_photos, DROP COLUMN IF EXISTS report_reason,
      DROP COLUMN IF EXISTS report_log_id`);
  }
}
