-- Academic record correction visibility: database scenario tests.
--
-- Guard for supabase/migrations/20261209090000_correction_rls_enrollment_scope.sql.
-- Run as the `postgres` role on a DISPOSABLE database restored from the
-- production-derived schema, AFTER that migration is applied. Never run on production.
-- The block always ends with RAISE EXCEPTION, so every user, role, subject, enrollment
-- and correction it creates is rolled back.
-- Requests are simulated the way PostgREST runs them: SET LOCAL ROLE plus
-- request.jwt.claims. Results are in the error message: one PASS/FAIL line per check.

CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT E'\n' || CASE WHEN COALESCE(p_ok, false) THEN 'PASS ' ELSE 'FAIL ' END || p_name
         || CASE WHEN p_detail IS NOT NULL AND NOT COALESCE(p_ok, false) THEN ' [' || p_detail || ']' ELSE '' END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.signup(p_id uuid, p_email text, p_meta jsonb)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
  VALUES (p_id, p_email, p_meta, '{}', 'authenticated', 'authenticated');
$$;

DO $test$
DECLARE
  v_out text := '';
  tag text := left(gen_random_uuid()::text, 8);
  insa uuid := gen_random_uuid();   -- owns subjA
  insb uuid := gen_random_uuid();   -- owns subjB
  coun uuid := gen_random_uuid();   -- guidance counselor
  s1 uuid := gen_random_uuid();     -- actively enrolled in subjA
  s2 uuid := gen_random_uuid();     -- actively enrolled in subjB
  s3 uuid := gen_random_uuid();     -- enrolled nowhere
  s4 uuid := gen_random_uuid();     -- pending enrollment in subjA
  subjA uuid := gen_random_uuid();
  subjB uuid := gen_random_uuid();
  c1 uuid := gen_random_uuid();     -- s1/subjA grade      -> visible to insa
  c2 uuid := gen_random_uuid();     -- s2/subjB grade      -> visible to insb only
  c3 uuid := gen_random_uuid();     -- s3/subjA grade      -> nobody: not enrolled
  c4 uuid := gen_random_uuid();     -- s4/subjA grade      -> nobody: pending enrollment
  c5 uuid := gen_random_uuid();     -- s1/subjA attendance -> visible to insa
  c6 uuid := gen_random_uuid();     -- s1/no subject       -> counselors only
  c7 uuid := gen_random_uuid();     -- s1/subjA other      -> visible to insa
  v_scope uuid[];                   -- the four fixture students; keeps counts stable on a non-empty DB
  v_int int;
  v_bool boolean;
  v_txt text;
  v_err text;
BEGIN
  v_scope := ARRAY[s1, s2, s3, s4];
  PERFORM set_config('request.jwt.claims', '', true);

  -- ---------------- RLS must actually be enforced ----------------
  SELECT c.relrowsecurity INTO v_bool
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'academic_record_corrections';
  v_out := v_out || pg_temp.chk('C0 row level security is enabled on academic_record_corrections', v_bool, v_bool::text);

  -- ---------------- setup (as postgres, bypasses RLS) ----------------
  PERFORM pg_temp.signup(insa, 'corr.insa.' || tag || '@test.invalid', jsonb_build_object('full_name', 'Corr InsA', 'role', 'instructor'));
  PERFORM pg_temp.signup(insb, 'corr.insb.' || tag || '@test.invalid', jsonb_build_object('full_name', 'Corr InsB', 'role', 'instructor'));
  PERFORM pg_temp.signup(coun, 'corr.coun.' || tag || '@test.invalid', jsonb_build_object('full_name', 'Corr Counselor', 'role', 'guidance_counselor'));
  PERFORM pg_temp.signup(s1, 'corr.s1.' || tag || '@test.invalid', jsonb_build_object('full_name', 'Corr S1', 'role', 'student'));
  PERFORM pg_temp.signup(s2, 'corr.s2.' || tag || '@test.invalid', jsonb_build_object('full_name', 'Corr S2', 'role', 'student'));
  PERFORM pg_temp.signup(s3, 'corr.s3.' || tag || '@test.invalid', jsonb_build_object('full_name', 'Corr S3', 'role', 'student'));
  PERFORM pg_temp.signup(s4, 'corr.s4.' || tag || '@test.invalid', jsonb_build_object('full_name', 'Corr S4', 'role', 'student'));

  DELETE FROM public.user_roles WHERE user_id IN (insa, insb, coun);
  INSERT INTO public.user_roles (user_id, role) VALUES
    (insa, 'instructor'), (insb, 'instructor'), (coun, 'guidance_counselor');
  UPDATE public.profiles SET account_status = 'approved'
  WHERE user_id IN (insa, insb, coun, s1, s2, s3, s4);

  INSERT INTO public.subjects (id, name, code, instructor_id) VALUES
    (subjA, 'Corr Subject A', 'CA-' || tag, insa),
    (subjB, 'Corr Subject B', 'CB-' || tag, insb);

  INSERT INTO public.enrollments (student_id, subject_id, status) VALUES
    (s1, subjA, 'active'),
    (s2, subjB, 'active'),
    (s4, subjA, 'pending');

  INSERT INTO public.academic_record_corrections
    (id, student_id, subject_id, correction_type, record_reference, current_value, proposed_value, status)
  VALUES
    (c1, s1, subjA, 'grade',      'Quiz 1',             '70/100', '80/100', 'pending'),
    (c2, s2, subjB, 'grade',      'Quiz 1',             '60/100', '75/100', 'pending'),
    (c3, s3, subjA, 'grade',      'Quiz 1',             '50/100', '65/100', 'pending'),
    (c4, s4, subjA, 'grade',      'Quiz 1',             '55/100', '70/100', 'pending'),
    (c5, s1, subjA, 'attendance', 'Attendance 2026-12-01', 'absent', 'present', 'pending'),
    (c6, s1, NULL,  'other',      'Name spelling',      'Ana',    'Anna',   'pending'),
    (c7, s1, subjA, 'other',      'Program label',      'BSIT',   'BSCS',   'pending');

  -- ---------------- instructor A: only its own subject + enrolled student ----------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', insa, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_int FROM public.academic_record_corrections WHERE student_id = ANY(v_scope);
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C1 instructor A sees exactly its enrolled student''s 3 requests', v_int = 3, 'rows=' || v_int);

  v_bool := FALSE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', insa, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT EXISTS (SELECT 1 FROM public.academic_record_corrections WHERE id = c3) INTO v_bool;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C2 instructor A cannot see a request from a student not enrolled in the subject', NOT v_bool, v_bool::text);

  v_bool := FALSE;
  SET LOCAL ROLE authenticated;
  SELECT EXISTS (SELECT 1 FROM public.academic_record_corrections WHERE id = c4) INTO v_bool;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C3 instructor A cannot see a request whose enrollment is still pending', NOT v_bool, v_bool::text);

  v_bool := FALSE;
  SET LOCAL ROLE authenticated;
  SELECT EXISTS (SELECT 1 FROM public.academic_record_corrections WHERE id = c6) INTO v_bool;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C4 instructor A cannot see a subject-less request (counselor only)', NOT v_bool, v_bool::text);

  -- ---------------- instructor B: strictly its own subject ----------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', insb, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_int FROM public.academic_record_corrections WHERE student_id = ANY(v_scope);
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C5 instructor B sees only its own subject''s request', v_int = 1, 'rows=' || v_int);

  -- ---------------- students keep their own rows ----------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', s1, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_int FROM public.academic_record_corrections;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C6 a student sees only their own 4 requests', v_int = 4, 'rows=' || v_int);

  -- ---------------- counselors review everything ----------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', coun, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_int FROM public.academic_record_corrections WHERE student_id = ANY(v_scope);
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C7 a guidance counselor sees all 7 requests', v_int = 7, 'rows=' || v_int);

  -- ---------------- anon has no access at all ----------------
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  SET LOCAL ROLE anon;
  BEGIN
    SELECT count(*) INTO v_int FROM public.academic_record_corrections;
    v_err := 'rows=' || v_int;
  EXCEPTION WHEN OTHERS THEN v_err := SQLSTATE;
  END;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C8 anon cannot read correction requests', v_err = '42501', v_err);

  -- ---------------- student may only attach a request to an enrollment they hold ----------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', s1, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.academic_record_corrections
      (student_id, subject_id, correction_type, record_reference, current_value, proposed_value)
    VALUES (s1, subjB, 'grade', 'Quiz 9', '10/100', '90/100');
    v_err := 'ok';
  EXCEPTION WHEN OTHERS THEN v_err := SQLSTATE;
  END;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C9 a student cannot submit a request for a subject they are not enrolled in', v_err = '42501', v_err);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', s1, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.academic_record_corrections
      (student_id, subject_id, correction_type, record_reference, current_value, proposed_value)
    VALUES (s1, subjA, 'grade', 'Quiz 2', '10/100', '90/100');
    v_err := 'ok';
  EXCEPTION WHEN OTHERS THEN v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C10 a student can submit a request for an enrolled subject', v_err = 'ok', v_err);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', insa, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_int FROM public.academic_record_corrections WHERE student_id = ANY(v_scope);
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C11 the new request appears for the subject''s instructor', v_int = 4, 'rows=' || v_int);

  -- ---------------- no direct status edits or cross-subject decisions ----------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', insa, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    UPDATE public.academic_record_corrections SET status = 'resolved' WHERE id = c2;
    GET DIAGNOSTICS v_int = ROW_COUNT;
    v_err := 'rows=' || v_int;
  EXCEPTION WHEN OTHERS THEN v_err := SQLSTATE;
  END;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C12 an instructor cannot update another subject''s request directly',
    v_err IN ('42501', 'rows=0') AND (SELECT status FROM public.academic_record_corrections WHERE id = c2) = 'pending', v_err);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', insa, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.review_record_correction(c2, 'resolved', NULL);
    v_err := 'ok';
  EXCEPTION WHEN OTHERS THEN v_err := SQLSTATE;
  END;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C13 the review RPC refuses another subject''s request', v_err = '42501', v_err);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', insa, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    v_txt := public.review_record_correction(c7, 'resolved', 'Verified with the registrar');
    v_err := 'ok';
  EXCEPTION WHEN OTHERS THEN v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('C14 the subject instructor can still resolve their own request',
    v_err = 'ok' AND v_txt = 'resolved' AND (SELECT status FROM public.academic_record_corrections WHERE id = c7) = 'resolved',
    v_err || ' result=' || COALESCE(v_txt, 'null'));

  RAISE EXCEPTION 'CORRECTION_VISIBILITY_RESULTS (rolled back):%', v_out;
END
$test$;
