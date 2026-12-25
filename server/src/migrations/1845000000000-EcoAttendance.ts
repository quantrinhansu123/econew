import { MigrationInterface, QueryRunner } from 'typeorm';

// Shared DB contract with the face service. Never insert placeholder biometrics.
export class EcoAttendance1845000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
      CREATE TABLE eco_clock_links (
        staff_member_id bigint PRIMARY KEY REFERENCES staff_members(id),
        employee_id text UNIQUE NOT NULL,
        linked_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO eco_clock_links(staff_member_id,employee_id)
        SELECT id, CASE WHEN employee_code ~ '^[a-zA-Z0-9_-]+$' THEN employee_code ELSE 'eco_'||id END FROM staff_members;
      CREATE FUNCTION eco_clock_add() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
      DECLARE code text := NEW.employee_code; taken boolean := false;
      BEGIN
        IF to_regclass('public.employees') IS NOT NULL THEN
          SELECT EXISTS(SELECT 1 FROM employees WHERE employee_id=code) INTO taken;
        END IF;
        IF taken OR code !~ '^[a-zA-Z0-9_-]+$' OR EXISTS (SELECT 1 FROM eco_clock_links WHERE employee_id=code)
          THEN code := 'eco_'||NEW.id||'_'||replace(gen_random_uuid()::text,'-',''); END IF;
        INSERT INTO eco_clock_links VALUES (NEW.id,code,now());
        RETURN NEW;
      END $$;
      CREATE TRIGGER eco_clock_new AFTER INSERT ON staff_members FOR EACH ROW EXECUTE FUNCTION eco_clock_add();

      CREATE TABLE eco_face_tickets (
        digest text PRIMARY KEY, staff_member_id bigint NOT NULL REFERENCES eco_clock_links(staff_member_id),
        actor_id bigint NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '2 minutes'
      );
      CREATE TABLE eco_clock_devices (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, label text NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 80),
        digest text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
      );
      CREATE TABLE eco_clock_reviews (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, staff_member_id bigint NOT NULL REFERENCES eco_clock_links(staff_member_id),
        payroll_month text NOT NULL CHECK(payroll_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
        work_days numeric(5,2) NOT NULL CHECK(work_days BETWEEN 0 AND 31),
        overtime_hours numeric(6,2) NOT NULL CHECK(overtime_hours BETWEEN 0 AND 744),
        late_minutes int NOT NULL CHECK(late_minutes BETWEEN 0 AND 44640),
        early_leave_minutes int NOT NULL CHECK(early_leave_minutes BETWEEN 0 AND 44640),
        leave_days numeric(5,2) NOT NULL CHECK(leave_days BETWEEN 0 AND 31),
        note varchar(500) NOT NULL, approved boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX eco_review_month ON eco_clock_reviews(staff_member_id,payroll_month,id DESC);
      ALTER TABLE eco_clock_links ENABLE ROW LEVEL SECURITY;
      ALTER TABLE eco_face_tickets ENABLE ROW LEVEL SECURITY;
      ALTER TABLE eco_clock_devices ENABLE ROW LEVEL SECURITY;
      ALTER TABLE eco_clock_reviews ENABLE ROW LEVEL SECURITY;

      CREATE FUNCTION eco_save_review(p_employee text, p_month text, p_revision bigint, p_values jsonb)
      RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
      DECLARE sid bigint; latest bigint; saved eco_clock_reviews;
      BEGIN
        SELECT staff_member_id INTO sid FROM eco_clock_links WHERE employee_id=p_employee FOR UPDATE;
        IF sid IS NULL THEN RETURN '{"error":{"code":"unlinked","message":"Chưa liên kết hồ sơ ECO."}}'; END IF;
        SELECT max(id) INTO latest FROM eco_clock_reviews WHERE staff_member_id=sid AND payroll_month=p_month;
        IF coalesce(latest,0) IS DISTINCT FROM p_revision THEN
          RETURN '{"error":{"code":"stale","message":"Bảng công vừa thay đổi. Hãy tải lại trước khi lưu."}}'; END IF;
        IF EXISTS (SELECT 1 FROM staff_salary_payments WHERE staff_member_id=sid AND payroll_month>=p_month) THEN
          RETURN '{"error":{"code":"paid","message":"Đã chi lương tháng này hoặc tháng sau, không thể sửa công."}}'; END IF;
        INSERT INTO eco_clock_reviews(staff_member_id,payroll_month,work_days,overtime_hours,late_minutes,early_leave_minutes,leave_days,note,approved)
          VALUES(sid,p_month,(p_values->>'work_days')::numeric,(p_values->>'overtime_hours')::numeric,
            (p_values->>'late_minutes')::int,(p_values->>'early_leave_minutes')::int,
            (p_values->>'leave_days')::numeric,trim(p_values->>'note'),(p_values->>'approved')::boolean) RETURNING * INTO saved;
        RETURN to_jsonb(saved);
      END $$;

      CREATE VIEW eco_latest_reviews WITH (security_invoker=true) AS
        SELECT DISTINCT ON (r.staff_member_id,r.payroll_month) r.*,l.employee_id
        FROM eco_clock_reviews r JOIN eco_clock_links l USING(staff_member_id)
        ORDER BY r.staff_member_id,r.payroll_month,r.id DESC;
      CREATE VIEW eco_approved_reviews WITH (security_invoker=true) AS
        SELECT DISTINCT ON (staff_member_id,payroll_month) * FROM eco_clock_reviews
        WHERE approved ORDER BY staff_member_id,payroll_month,id DESC;
      REVOKE ALL ON FUNCTION eco_save_review FROM PUBLIC;

      DO $setup$
      BEGIN
        IF to_regclass('public.employees') IS NOT NULL AND to_regclass('public.attendance') IS NOT NULL THEN
          CREATE VIEW eco_clock_directory WITH (security_invoker=true) AS
            SELECT coalesce(l.employee_id,e.employee_id) AS employee_id,coalesce(s.full_name,e.name) AS name,
              s.employee_code AS eco_code, s.hire_date,s.termination_date,
              s.id IS NULL OR (s.employment_status='ACTIVE'
                AND (s.hire_date IS NULL OR s.hire_date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                AND (s.termination_date IS NULL OR s.termination_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)) AS active,
              e.employee_id IS NOT NULL AS enrolled,e.image_filename,coalesce(e.created_at,s.created_at) AS created_at,
              e.face_encoding,e.face_templates,e.face_profiles,e.face_model,e.face_updated_at,e.consented_at
            FROM eco_clock_links l FULL JOIN employees e USING(employee_id)
            LEFT JOIN staff_members s ON s.id=l.staff_member_id;
          CREATE VIEW eco_face_status WITH (security_invoker=true) AS
            SELECT l.staff_member_id,d.enrolled FROM eco_clock_links l JOIN eco_clock_directory d USING(employee_id);
          CREATE FUNCTION eco_claim_face(p_digest text) RETURNS jsonb LANGUAGE sql SET search_path=public,pg_temp AS $claim$
            WITH t AS (DELETE FROM eco_face_tickets WHERE digest=p_digest AND expires_at>now() RETURNING staff_member_id)
            SELECT jsonb_build_object('employee_id',d.employee_id,'name',d.name,'enrolled',d.enrolled)
            FROM t JOIN eco_clock_links USING(staff_member_id) JOIN eco_clock_directory d USING(employee_id)
            WHERE d.active
          $claim$;
          REVOKE ALL ON FUNCTION eco_claim_face FROM PUBLIC;
          CREATE FUNCTION eco_guard_punch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $guard$
          BEGIN
            IF EXISTS (SELECT 1 FROM eco_clock_directory WHERE employee_id=NEW.employee_id AND NOT active) THEN
              RAISE EXCEPTION 'eco_staff_inactive'; END IF;
            RETURN NEW;
          END $guard$;
          CREATE TRIGGER eco_active_punch BEFORE INSERT OR UPDATE OF arrived_at,departed_at ON attendance
            FOR EACH ROW EXECUTE FUNCTION eco_guard_punch();
        ELSE
          CREATE VIEW eco_face_status WITH (security_invoker=true) AS SELECT staff_member_id,false AS enrolled FROM eco_clock_links;
        END IF;
        IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
          GRANT SELECT ON eco_clock_links,eco_latest_reviews,eco_clock_reviews,eco_clock_devices TO service_role;
          GRANT INSERT,UPDATE ON eco_clock_devices TO service_role;
          GRANT INSERT ON eco_clock_reviews TO service_role;
          GRANT UPDATE ON eco_clock_links TO service_role;
          GRANT DELETE, SELECT ON eco_face_tickets TO service_role;
          GRANT EXECUTE ON FUNCTION eco_save_review TO service_role;
          IF to_regclass('public.eco_clock_directory') IS NOT NULL THEN
            GRANT SELECT ON eco_clock_directory TO service_role;
            GRANT EXECUTE ON FUNCTION eco_claim_face TO service_role;
          END IF;
        END IF;
        IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
          REVOKE ALL ON FUNCTION eco_save_review FROM anon,authenticated;
          IF to_regclass('public.eco_clock_directory') IS NOT NULL THEN
            REVOKE ALL ON FUNCTION eco_claim_face FROM anon,authenticated;
            REVOKE ALL ON eco_clock_directory FROM anon,authenticated;
          END IF;
          REVOKE ALL ON eco_face_status,eco_clock_links,eco_latest_reviews,eco_approved_reviews,eco_clock_reviews,eco_face_tickets,eco_clock_devices FROM anon,authenticated;
        END IF;
      END $setup$;
      NOTIFY pgrst, 'reload schema';
    `);
  }

  async down() {
    throw new Error('Archive reviewed timesheets and device registrations before manual rollback.');
  }
}
