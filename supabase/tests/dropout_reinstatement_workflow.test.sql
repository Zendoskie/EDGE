-- Dropout reinstatement workflow: repeated inactive events must reopen the one
-- open dropout case as a fresh case for the new event, never reuse stale state.
--
-- Run as the `postgres` role on a DISPOSABLE database restored from the
-- production-derived schema, AFTER 20261127090000_dropout_reinstatement_workflow.sql
-- and 20261216090000_dropout_case_reopen_on_new_inactive_event.sql are applied.
-- Never run on production. The block always ends with RAISE EXCEPTION, so every
-- user, role, subject, enrollment, case and notification it creates is rolled back.
-- Requests are simulated the way PostgREST runs them: SET LOCAL ROLE plus
-- request.jwt.claims. Results are in the error message: one PASS/FAIL line per check.

CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT E'\n' || CASE WHEN COALESCE(p_ok, false) THEN 'PASS ' ELSE 'FAIL ' END || p_name
         || CASE WHEN p_detail IS NOT NULL AND NOT COALESCE(p_ok, false) THEN ' [' || p_detail || ']' ELSE '' END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.signup(p_id uuid, p_email text, p_meta jsonb)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
  VALUES (p_id, p_email, p_meta, 'authenticated', 'authenticated');
$$;

DO $test$
DECLARE
  v_out text := '';
  tag text := left(gen_random_uuid()::text, 8);
  ins uuid := gen_random_uuid();
  cou uuid := gen_random_uuid();
  s1 uuid := gen_random_uuid();
  par uuid := gen_random_uuid();
  subj uuid := gen_random_uuid();
  e1 uuid;
  e2 uuid;
  c1 uuid;
  c2 uuid;
  v_id uuid;
  v_int int;
  v_int2 int;
  v_count int;
  v_before int;
  v_created1 timestamptz;
  v_created2 timestamptz;
  v_bool boolean;
  v_err text;
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);

  -- ---------------- setup (as postgres) ----------------
  PERFORM pg_temp.signup(ins, 'dw.ins.' || tag || '@test.invalid', jsonb_build_object('full_name', 'DW Instructor', 'role', 'instructor'));
  PERFORM pg_temp.signup(cou, 'dw.cou.' || tag || '@test.invalid', jsonb_build_object('full_name', 'DW Counselor', 'role', 'guidance_counselor'));
  PERFORM pg_temp.signup(s1, 'dw.s1.' || tag || '@test.invalid', jsonb_build_object('full_name', 'DW Student', 'role', 'student'));
  PERFORM pg_temp.signup(par, 'dw.par.' || tag || '@test.invalid', jsonb_build_object('full_name', 'DW Parent', 'role', 'parent', 'parent_invite', '1'));

  DELETE FROM public.user_roles WHERE user_id IN (ins, cou, s1, par);
  INSERT INTO public.user_roles (user_id, role) VALUES
    (ins, 'instructor'), (cou, 'guidance_counselor'), (s1, 'student'), (par, 'parent');
  UPDATE public.profiles SET account_status = 'approved' WHERE user_id IN (ins, cou, s1, par);

  PERFORM set_config('edge.allow_parent_email_write', '1', true);
  UPDATE public.profiles SET parent_email = (SELECT p.email FROM public.profiles p WHERE p.user_id = par)
  WHERE user_id = s1;
  PERFORM set_config('edge.allow_parent_email_write', '', true);
  INSERT INTO public.parent_student_links (parent_user_id, student_user_id, student_id_no, status)
  VALUES (par, s1, 'DW-' || tag, 'approved');

  INSERT INTO public.subjects (id, name, code, instructor_id)
  VALUES (subj, 'DW Subject', 'DW-' || tag, ins);
  INSERT INTO public.enrollments (student_id, subject_id, status)
  VALUES (s1, subj, 'active')
  RETURNING id INTO e1;

  -- ---------------- T1: first inactive event creates one pending case -------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ins, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.enrollments SET status = 'inactive' WHERE id = e1;
  RESET ROLE;

  SELECT count(*) INTO v_count FROM public.counseling_referrals
  WHERE student_id = s1 AND subject_id = subj AND referral_type = 'dropout';
  SELECT id, created_at INTO c1, v_created1 FROM public.counseling_referrals
  WHERE student_id = s1 AND subject_id = subj AND referral_type = 'dropout' AND status = 'pending';
  v_out := v_out || pg_temp.chk('T1 first inactive creates exactly one pending dropout case linked to the enrollment',
    v_count = 1 AND c1 IS NOT NULL
      AND (SELECT enrollment_id = e1 AND instructor_id = ins AND reinstatement_requested_at IS NULL
           FROM public.counseling_referrals WHERE id = c1),
    'cases=' || v_count || ' id=' || COALESCE(c1::text, 'null'));

  -- ---------------- T2: re-saving inactive does not create duplicates ------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ins, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.enrollments SET status = 'inactive' WHERE id = e1;
  UPDATE public.enrollments SET status = 'inactive' WHERE id = e1;
  RESET ROLE;
  SELECT count(*) INTO v_count FROM public.counseling_referrals
  WHERE student_id = s1 AND subject_id = subj AND referral_type = 'dropout';
  v_out := v_out || pg_temp.chk('T2 re-saving an already-inactive enrollment leaves the case untouched',
    v_count = 1 AND (SELECT created_at = v_created1 FROM public.counseling_referrals WHERE id = c1),
    'cases=' || v_count);

  -- ---------------- T3: instructor requests reinstatement ------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ins, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT public.request_student_reinstatement(e1) INTO v_id;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('T3 request_student_reinstatement requests the open case',
    v_id = c1 AND (SELECT reinstatement_requested_at IS NOT NULL FROM public.counseling_referrals WHERE id = c1));

  -- ---------------- T4: counselor approves, enrollment becomes active ------
  v_before := (SELECT count(*) FROM public.user_inbox_notifications
               WHERE user_id = par AND body LIKE '%not approved%');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', cou, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.counseling_referrals
  SET status = 'approved', reviewed_at = now(), reviewed_by = cou
  WHERE id = c1;
  RESET ROLE;
  v_out := v_out || pg_temp.chk('T4 counselor approval activates the enrollment and keeps the approved case',
    (SELECT status = 'active' FROM public.enrollments WHERE id = e1)
      AND (SELECT status = 'approved' AND reviewed_at IS NOT NULL FROM public.counseling_referrals WHERE id = c1));

  -- ---------------- T5: second inactive event opens a fresh case -----------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ins, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.enrollments SET status = 'inactive' WHERE id = e1;
  RESET ROLE;

  SELECT count(*) INTO v_count FROM public.counseling_referrals
  WHERE student_id = s1 AND subject_id = subj AND referral_type = 'dropout';
  SELECT id, created_at INTO c2, v_created2 FROM public.counseling_referrals
  WHERE student_id = s1 AND subject_id = subj AND referral_type = 'dropout' AND status = 'pending';
  v_out := v_out || pg_temp.chk('T5 second inactive event creates a new pending case and preserves the approved one',
    v_count = 2 AND c2 IS NOT NULL AND c2 <> c1
      AND v_created2 = now()
      AND (SELECT enrollment_id = e1 AND reinstatement_requested_at IS NULL AND reviewed_at IS NULL
                AND reviewed_by IS NULL AND counselor_remarks IS NULL
           FROM public.counseling_referrals WHERE id = c2)
      AND (SELECT status = 'approved' AND reviewed_at IS NOT NULL FROM public.counseling_referrals WHERE id = c1),
    'cases=' || v_count || ' c1=' || c1::text || ' c2=' || COALESCE(c2::text, 'null'));

  -- ---------------- T6: stale pending case is reopened for the new event ----
  -- Remove and re-add the enrollment (the path that used to leave the old case
  -- pending while the student was active again).
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ins, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  DELETE FROM public.enrollments WHERE id = e1;
  INSERT INTO public.enrollments (student_id, subject_id) VALUES (s1, subj)
  RETURNING id INTO e2;
  RESET ROLE;

  v_out := v_out || pg_temp.chk('T6a deleting the enrollment leaves the old case pending and unlinked',
    (SELECT status = 'pending' AND enrollment_id IS NULL FROM public.counseling_referrals WHERE id = c2)
      AND (SELECT status = 'active' FROM public.enrollments WHERE id = e2),
    'len=' || COALESCE(e2::text, 'null'));

  -- Emulate leftover state from the earlier cycle on the still-open case.
  UPDATE public.counseling_referrals
  SET reinstatement_requested_at = now() - interval '2 days',
      counselor_remarks = 'stale remark from previous cycle',
      reviewed_at = now() - interval '2 days',
      reviewed_by = cou,
      created_at = now() - interval '3 days'
  WHERE id = c2;

  v_before := (SELECT count(*) FROM public.user_inbox_notifications
               WHERE user_id = par AND body LIKE '%not approved%');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ins, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.enrollments SET status = 'inactive' WHERE id = e2;
  RESET ROLE;

  SELECT count(*) INTO v_count FROM public.counseling_referrals
  WHERE student_id = s1 AND subject_id = subj AND referral_type = 'dropout';
  SELECT count(*) INTO v_int FROM public.counseling_referrals
  WHERE student_id = s1 AND subject_id = subj AND referral_type = 'dropout' AND status = 'pending';
  v_out := v_out || pg_temp.chk('T6b new inactive event reopens the stale case for the new enrollment and clears old state',
    v_count = 2 AND v_int = 1
      AND (SELECT enrollment_id = e2 AND reinstatement_requested_at IS NULL
                AND reviewed_at IS NULL AND reviewed_by IS NULL AND counselor_remarks IS NULL
                AND status = 'pending' AND created_at = now()
           FROM public.counseling_referrals WHERE id = c2)
      AND (SELECT status = 'approved' AND reviewed_at IS NOT NULL FROM public.counseling_referrals WHERE id = c1),
    'cases=' || v_count || ' pending=' || v_int
      || ' created=' || COALESCE((SELECT created_at::text FROM public.counseling_referrals WHERE id = c2), 'null'));

  v_out := v_out || pg_temp.chk('T6c reopening the pending case does not send parents a false "not approved" notice',
    (SELECT count(*) FROM public.user_inbox_notifications
     WHERE user_id = par AND body LIKE '%not approved%') = v_before,
    'before=' || v_before);

  v_out := v_out || pg_temp.chk('T6d stale state is gone: no old request visible on the refreshed case',
    NOT EXISTS (
      SELECT 1 FROM public.counseling_referrals
      WHERE id = c2 AND (reinstatement_requested_at IS NOT NULL OR counselor_remarks IS NOT NULL)
    ));

  RAISE EXCEPTION 'dropout_reinstatement_workflow_test:%', v_out;
END;
$test$;
