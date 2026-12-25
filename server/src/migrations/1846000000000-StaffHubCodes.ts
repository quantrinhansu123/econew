import type { MigrationInterface, QueryRunner } from 'typeorm';

export class StaffHubCodes1846000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      LOCK TABLE staff_members IN SHARE ROW EXCLUSIVE MODE;

      CREATE FUNCTION staff_code_prefix(hub_code text) RETURNS text
      LANGUAGE sql IMMUTABLE AS $$
        SELECT CASE upper(trim(hub_code)) WHEN 'HAN' THEN 'HN' WHEN 'HN' THEN 'HN' WHEN 'HCM' THEN 'HCM' END
      $$;
      CREATE FUNCTION staff_code_format(prefix text, seq bigint) RETURNS text
      LANGUAGE sql IMMUTABLE STRICT AS $$
        SELECT prefix || lpad(seq::text, greatest(3, length(seq::text)), '0')
      $$;

      CREATE TABLE staff_code_counters (
        prefix text PRIMARY KEY CHECK (prefix IN ('HN', 'HCM')),
        last_number bigint NOT NULL CHECK (last_number >= 0)
      );
      CREATE TABLE staff_code_history (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_member_id bigint NOT NULL REFERENCES staff_members(id),
        old_code varchar(32), new_code varchar(32) UNIQUE NOT NULL,
        hub_id bigint NOT NULL REFERENCES hubs(id),
        reason text NOT NULL CHECK (reason IN ('INITIAL','CREATE','TRANSFER')),
        assigned_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX staff_code_history_member ON staff_code_history(staff_member_id, id DESC);
      ALTER TABLE staff_code_counters ENABLE ROW LEVEL SECURITY;
      ALTER TABLE staff_code_history ENABLE ROW LEVEL SECURITY;
      DO $restrict$
      BEGIN
        IF EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN
          REVOKE ALL ON staff_code_history, staff_code_counters FROM anon, authenticated;
        END IF;
      END $restrict$;

      -- Fail the migration as a unit if a historical hub cannot be identified.
      INSERT INTO staff_code_history (staff_member_id, old_code, new_code, hub_id, reason)
      SELECT s.id, s.employee_code,
             staff_code_format(staff_code_prefix(h.code), row_number() OVER (
               PARTITION BY staff_code_prefix(h.code) ORDER BY s.created_at, s.id)),
             s.hub_id, 'INITIAL'
      FROM staff_members s LEFT JOIN hubs h ON h.id=s.hub_id;
      INSERT INTO staff_code_counters(prefix, last_number)
      SELECT prefix, count(h.id)
      FROM (VALUES ('HN'), ('HCM')) p(prefix)
      LEFT JOIN staff_code_history h ON h.new_code LIKE p.prefix || '%'
      GROUP BY prefix;

      -- Keep both the unique index and the employee ids throughout code swaps.
      UPDATE staff_members s SET employee_code='~eco~'||s.id
      FROM staff_code_history h WHERE s.id=h.staff_member_id AND h.old_code<>h.new_code;
      UPDATE staff_members s SET employee_code=h.new_code
      FROM staff_code_history h WHERE s.id=h.staff_member_id AND h.old_code<>h.new_code;

      CREATE FUNCTION staff_assign_code() RETURNS trigger LANGUAGE plpgsql
      SET search_path=public,pg_temp AS $$
      DECLARE branch text; seq bigint;
      BEGIN
        IF TG_OP='UPDATE' AND NEW.hub_id IS NOT DISTINCT FROM OLD.hub_id THEN
          NEW.employee_code := OLD.employee_code;
          RETURN NEW;
        END IF;
        SELECT staff_code_prefix(code) INTO branch FROM hubs WHERE id=NEW.hub_id AND is_active AND deleted_at IS NULL;
        IF branch IS NULL THEN
          RAISE EXCEPTION 'Choose an active HN/HCM staff hub' USING ERRCODE='23514';
        END IF;
        -- One locked counter per branch. Canceled or failed transactions consume no number.
        UPDATE staff_code_counters SET last_number=last_number+1 WHERE prefix=branch
          RETURNING last_number INTO STRICT seq;
        NEW.employee_code := staff_code_format(branch,seq);
        RETURN NEW;
      END $$;
      CREATE TRIGGER staff_generate_code BEFORE INSERT OR UPDATE OF hub_id, employee_code ON staff_members
        FOR EACH ROW EXECUTE FUNCTION staff_assign_code();

      CREATE FUNCTION staff_record_code() RETURNS trigger LANGUAGE plpgsql
      SET search_path=public,pg_temp AS $$
      BEGIN
        IF TG_OP='INSERT' OR NEW.employee_code IS DISTINCT FROM OLD.employee_code THEN
          INSERT INTO staff_code_history (staff_member_id, old_code, new_code, hub_id, reason)
          VALUES (NEW.id, OLD.employee_code, NEW.employee_code, NEW.hub_id,
            CASE WHEN TG_OP='INSERT' THEN 'CREATE' ELSE 'TRANSFER' END);
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER staff_log_code AFTER INSERT OR UPDATE OF hub_id ON staff_members
        FOR EACH ROW EXECUTE FUNCTION staff_record_code();

      -- An unregistered directory slot can follow the new code. Never rename a face,
      -- a punch, a manually linked identity, or a pending enrollment.
      DO $sync$
      BEGIN
        IF to_regclass('public.employees') IS NOT NULL THEN
          UPDATE eco_clock_links l SET employee_id=h.new_code
          FROM staff_code_history h
          WHERE h.staff_member_id=l.staff_member_id AND l.employee_id=h.old_code
            AND h.new_code<>h.old_code
            AND NOT EXISTS (SELECT FROM employees e WHERE e.employee_id IN (h.old_code,h.new_code))
            AND NOT EXISTS (SELECT FROM eco_clock_links other WHERE other.employee_id=h.new_code)
            AND NOT EXISTS (SELECT FROM eco_face_tickets f WHERE f.staff_member_id=l.staff_member_id AND expires_at>now())
            AND NOT EXISTS (SELECT FROM eco_clock_reviews r WHERE r.staff_member_id=l.staff_member_id);
        END IF;
      END $sync$;
    `);
  }

  async down() {
    throw new Error('Restore staff codes from staff_code_history only after reconciling later hires and transfers.');
  }
}
