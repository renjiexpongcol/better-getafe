SET LOCAL lock_timeout = '5s';
CREATE TABLE school_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE
);
CREATE TABLE school_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_kind text CHECK (identity_kind IN ('cms','portal')),
  identity_id text,
  entity text NOT NULL CHECK (entity IN ('administrator','staff','teacher','learner')),
  email text NOT NULL, full_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','inactive','archived')),
  access_after bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (identity_kind,identity_id), CHECK ((identity_kind IS NULL) = (identity_id IS NULL))
);
CREATE UNIQUE INDEX school_accounts_email_idx ON school_accounts (lower(email));
CREATE TABLE school_admin_profiles (
  account_id uuid PRIMARY KEY REFERENCES school_accounts(id), employee_id text UNIQUE,
  department_id uuid REFERENCES school_departments(id), contact text
);
CREATE TABLE school_staff_profiles (LIKE school_admin_profiles INCLUDING ALL);
ALTER TABLE school_staff_profiles ADD FOREIGN KEY (account_id) REFERENCES school_accounts(id),
  ADD FOREIGN KEY (department_id) REFERENCES school_departments(id);
CREATE TABLE school_teacher_profiles (
  account_id uuid PRIMARY KEY REFERENCES school_accounts(id), employee_id text UNIQUE,
  department_id uuid REFERENCES school_departments(id), employment_status text, contact text
);
CREATE TABLE school_learner_profiles (
  account_id uuid PRIMARY KEY REFERENCES school_accounts(id), student_id text NOT NULL UNIQUE,
  lrn text UNIQUE CHECK (lrn ~ '^[0-9]{12}$'), guardian text, contact text
);
CREATE TABLE school_permissions (id text PRIMARY KEY);
CREATE TABLE school_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text UNIQUE, name text NOT NULL,
  entity text NOT NULL CHECK (entity IN ('administrator','staff','teacher','learner')),
  department_id uuid REFERENCES school_departments(id), UNIQUE NULLS NOT DISTINCT (name,department_id)
);
CREATE TABLE school_role_permissions (
  role_id uuid REFERENCES school_roles(id), permission_id text REFERENCES school_permissions(id),
  PRIMARY KEY (role_id,permission_id)
);
CREATE TABLE school_user_roles (
  account_id uuid REFERENCES school_accounts(id), role_id uuid REFERENCES school_roles(id), PRIMARY KEY (account_id,role_id)
);
CREATE INDEX school_user_roles_role_idx ON school_user_roles (role_id,account_id);
CREATE TABLE school_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL UNIQUE REFERENCES school_accounts(id),
  token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, accepted_at timestamptz
);
CREATE TABLE school_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academic_year text NOT NULL, name text NOT NULL,
  starts_on date NOT NULL, ends_on date NOT NULL CHECK (ends_on >= starts_on), UNIQUE (academic_year,name)
);
CREATE TABLE school_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), department_id uuid NOT NULL REFERENCES school_departments(id),
  grade_level text NOT NULL, name text NOT NULL, UNIQUE (department_id,grade_level,name)
);
CREATE TABLE school_subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL
);
CREATE TABLE school_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), term_id uuid NOT NULL REFERENCES school_terms(id),
  section_id uuid NOT NULL REFERENCES school_sections(id), subject_id uuid NOT NULL REFERENCES school_subjects(id),
  schedule text NOT NULL, grading_policy jsonb NOT NULL, UNIQUE (term_id,section_id,subject_id)
);
CREATE TABLE school_teacher_assignments (
  class_id uuid REFERENCES school_classes(id), teacher_id uuid REFERENCES school_teacher_profiles(account_id),
  advisory boolean NOT NULL DEFAULT false, PRIMARY KEY (class_id,teacher_id)
);
CREATE INDEX school_teacher_assignments_teacher_idx ON school_teacher_assignments (teacher_id,class_id);
CREATE TABLE school_learner_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), learner_id uuid NOT NULL REFERENCES school_learner_profiles(account_id),
  term_id uuid NOT NULL REFERENCES school_terms(id), section_id uuid NOT NULL REFERENCES school_sections(id),
  status text NOT NULL CHECK (status IN ('enrolled','withdrawn','transferred','promoted','graduated')),
  UNIQUE (learner_id,term_id,section_id)
);
CREATE UNIQUE INDEX school_active_enrollment_idx ON school_learner_enrollments (learner_id,term_id) WHERE status='enrolled';
CREATE INDEX school_enrollments_class_idx ON school_learner_enrollments (term_id,section_id,learner_id);
CREATE TABLE school_grades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), class_id uuid NOT NULL REFERENCES school_classes(id),
  learner_id uuid NOT NULL REFERENCES school_learner_profiles(account_id), period text NOT NULL,
  components jsonb NOT NULL, grade numeric(5,2) NOT NULL CHECK (grade BETWEEN 0 AND 100),
  status text NOT NULL CHECK (status IN ('draft','submitted','returned','finalized','published')),
  submitted_by uuid REFERENCES school_accounts(id), remarks text,
  version integer NOT NULL DEFAULT 1, UNIQUE (class_id,learner_id,period)
);
CREATE INDEX school_grades_learner_idx ON school_grades(learner_id,status);
CREATE TABLE school_grade_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), grade_id uuid NOT NULL REFERENCES school_grades(id),
  requested_by uuid NOT NULL REFERENCES school_accounts(id), components jsonb NOT NULL,
  grade numeric(5,2) NOT NULL CHECK (grade BETWEEN 0 AND 100), reason text NOT NULL,
  decision text CHECK (decision IN ('approved','rejected')), remarks text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX school_pending_correction_idx ON school_grade_corrections(grade_id) WHERE decision IS NULL;
CREATE TABLE school_attendance (
  class_id uuid REFERENCES school_classes(id), learner_id uuid REFERENCES school_learner_profiles(account_id),
  attended_on date NOT NULL, status text NOT NULL CHECK (status IN ('present','absent','late','excused')),
  PRIMARY KEY (class_id,learner_id,attended_on)
);
CREATE INDEX school_attendance_learner_idx ON school_attendance (learner_id,attended_on);
CREATE TABLE school_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), class_id uuid REFERENCES school_classes(id),
  department_id uuid REFERENCES school_departments(id),
  author_id uuid NOT NULL REFERENCES school_accounts(id),
  kind text NOT NULL CHECK (kind IN ('announcement','learning_material','calendar')),
  title text NOT NULL, body text NOT NULL, event_on date, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE school_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), learner_id uuid NOT NULL REFERENCES school_learner_profiles(account_id),
  department_id uuid REFERENCES school_departments(id),
  kind text NOT NULL CHECK (kind IN ('document','support','admission')),
  subject text NOT NULL, details text NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','in_progress','completed','declined')),
  response text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX school_requests_learner_idx ON school_requests(learner_id,created_at);
CREATE TABLE school_staff_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL REFERENCES school_learner_profiles(account_id),
  department_id uuid NOT NULL REFERENCES school_departments(id),
  author_id uuid NOT NULL REFERENCES school_accounts(id),
  kind text NOT NULL CHECK (kind IN ('accounting','guidance','library','health','operations')),
  title text NOT NULL, details text NOT NULL,
  amount numeric(12,2) CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX school_staff_records_access_idx ON school_staff_records(department_id,kind,created_at DESC);
CREATE TABLE school_settings (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE school_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL REFERENCES school_accounts(id),
  role_id uuid REFERENCES school_roles(id), action text NOT NULL, record_id text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX school_audit_time_idx ON school_audit(created_at DESC);

INSERT INTO school_permissions(id)
SELECT unnest(ARRAY[
  'accounts.manage','roles.manage','academic.delegate','departments.manage','audit.read',
  'system.manage','system.health','school.publish','records.read','records.manage','catalog.manage','enrollment.manage',
  'grades.review','grades.publish','grades.correct','attendance.read','documents.manage',
  'classes.assigned','grades.encode','grades.submit','grades.request_correction','attendance.record',
  'class.publish','learner.own','requests.own','requests.document','requests.support','requests.admission',
  'staff.accounting','staff.guidance','staff.library','staff.health','staff.operations'
]);
INSERT INTO school_roles(key,name,entity) VALUES
 ('super-administrator','Super Administrator','administrator'), ('it-administrator','IT Administrator','administrator'),
 ('it-support','IT Support','administrator'), ('registrar','Registrar','staff'), ('admissions','Admissions Staff','staff'),
 ('accounting','Accounting Staff','staff'), ('guidance','Guidance Staff','staff'), ('library','Library Staff','staff'),
 ('administrative','Administrative Staff','staff'), ('nurse','School Nurse','staff'), ('other','Other Staff','staff'),
 ('teacher','Teacher','teacher'), ('learner','Learner','learner');
INSERT INTO school_role_permissions(role_id,permission_id)
SELECT r.id, unnest(grants.permissions)
FROM (VALUES
 ('super-administrator',ARRAY['accounts.manage','roles.manage','academic.delegate','departments.manage','audit.read','system.manage','system.health','school.publish']),
 ('it-administrator',ARRAY['accounts.manage','roles.manage','departments.manage','audit.read','system.manage','system.health']),
 ('it-support',ARRAY['system.health','requests.support']),
 ('registrar',ARRAY['records.read','records.manage','catalog.manage','enrollment.manage','grades.review','grades.publish','grades.correct','attendance.read','documents.manage','requests.document']),
 ('admissions',ARRAY['requests.admission']),
 ('accounting',ARRAY['staff.accounting']), ('guidance',ARRAY['staff.guidance']),
 ('library',ARRAY['staff.library']), ('nurse',ARRAY['staff.health']),
 ('administrative',ARRAY['requests.support','school.publish','staff.operations']),
 ('teacher',ARRAY['classes.assigned','grades.encode','grades.submit','grades.request_correction','attendance.record','class.publish']),
 ('learner',ARRAY['learner.own','requests.own'])
) AS grants(role_key,permissions)
JOIN school_roles r ON r.key=grants.role_key;

DO $school$
DECLARE tab text; role_name text; backend_role text;
BEGIN
  IF to_regclass('public.getafe_database_identity') IS NOT NULL THEN
    SELECT 'getafe_app_' || left(replace(id::text,'-',''),10)
    INTO backend_role FROM public.getafe_database_identity WHERE singleton=TRUE;
  END IF;
  FOR tab IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND starts_with(tablename,'school_') LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',tab);
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I',tab,role_name);
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=backend_role) THEN
      EXECUTE format('CREATE POLICY getafe_backend ON public.%I TO %I USING (true) WITH CHECK (true)',tab,backend_role);
      EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO %I',tab,backend_role);
      IF tab='school_audit' THEN
        EXECUTE format('REVOKE UPDATE,DELETE ON public.school_audit FROM %I',backend_role);
      END IF;
    END IF;
  END LOOP;
END
$school$;
