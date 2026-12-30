import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DeliveryRunEditTime1849000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    // No historical edit timestamp can be inferred from the planned departure.
    await runner.query('ALTER TABLE delivery_runs ADD COLUMN IF NOT EXISTS updated_at timestamptz');
    await runner.query(`
      CREATE OR REPLACE FUNCTION stamp_delivery_run_edit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_TABLE_NAME = 'delivery_runs' THEN
          NEW.updated_at := clock_timestamp();
          RETURN NEW;
        END IF;
        -- The initial load is part of creation. Only later manifest changes count as edits.
        IF TG_TABLE_NAME = 'delivery_run_expenses' THEN
          IF TG_OP = 'UPDATE' AND NEW.amount IS NOT DISTINCT FROM OLD.amount THEN RETURN NULL; END IF;
          IF (CASE WHEN TG_OP='DELETE' THEN OLD.kind ELSE NEW.kind END) <> 'FREIGHT' THEN RETURN NULL; END IF;
        END IF;
        UPDATE delivery_runs SET updated_at=clock_timestamp()
          WHERE id=(CASE WHEN TG_OP='DELETE' THEN OLD.run_id ELSE NEW.run_id END)
            AND created_at < transaction_timestamp();
        RETURN NULL;
      END $$`);
    await runner.query(`CREATE TRIGGER stamp_run_fields BEFORE UPDATE ON delivery_runs FOR EACH ROW
      WHEN ((OLD.driver_id,OLD.driver_name,OLD.planned_departure_at,OLD.license_plate,OLD.truck_id,
             OLD.vendor_id,OLD.assignment_type,OLD.manifest_note,OLD.departed_at,OLD.loading_started_at)
        IS DISTINCT FROM
            (NEW.driver_id,NEW.driver_name,NEW.planned_departure_at,NEW.license_plate,NEW.truck_id,
             NEW.vendor_id,NEW.assignment_type,NEW.manifest_note,NEW.departed_at,NEW.loading_started_at))
      EXECUTE FUNCTION stamp_delivery_run_edit()`);
    await runner.query(`CREATE TRIGGER stamp_run_load AFTER INSERT OR DELETE ON delivery_run_tasks
      FOR EACH ROW EXECUTE FUNCTION stamp_delivery_run_edit()`);
    await runner.query(`CREATE TRIGGER stamp_run_quantity AFTER UPDATE ON delivery_run_tasks FOR EACH ROW
      WHEN ((OLD.package_count,OLD.released_at) IS DISTINCT FROM (NEW.package_count,NEW.released_at))
      EXECUTE FUNCTION stamp_delivery_run_edit()`);
    await runner.query(`CREATE TRIGGER stamp_run_freight AFTER INSERT OR DELETE OR UPDATE OF amount ON delivery_run_expenses
      FOR EACH ROW EXECUTE FUNCTION stamp_delivery_run_edit()`);
  }

  async down(runner: QueryRunner) {
    await runner.query('DROP TRIGGER IF EXISTS stamp_run_freight ON delivery_run_expenses');
    await runner.query('DROP TRIGGER IF EXISTS stamp_run_quantity ON delivery_run_tasks');
    await runner.query('DROP TRIGGER IF EXISTS stamp_run_load ON delivery_run_tasks');
    await runner.query('DROP TRIGGER IF EXISTS stamp_run_fields ON delivery_runs');
    await runner.query('DROP FUNCTION IF EXISTS stamp_delivery_run_edit()');
    await runner.query('ALTER TABLE delivery_runs DROP COLUMN IF EXISTS updated_at');
  }
}
