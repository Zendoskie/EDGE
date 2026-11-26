-- FIX: Allow admin to see parent uploaded IDs
-- Copy and paste this ENTIRE block into Supabase SQL Editor and Run it

-- 1. First, drop the old function that doesn't accept ID paths
DROP FUNCTION IF EXISTS public.submit_parent_registration_request(text, text, text);

-- 2. Create the new function that accepts and stores ID paths
CREATE OR REPLACE FUNCTION public.submit_parent_registration_request(
  p_full_name    text,
  p_email        text,
  p_student_id   text,
  p_id_front_path text DEFAULT NULL,
  p_id_back_path  text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_name text;
  v_email text;
  v_student_id text;
  v_student_user_id uuid;
  v_student_name text;
  v_front text;
  v_back text;
  v_id uuid;
BEGIN
  v_name := NULLIF(trim(p_full_name), '');
  v_email := lower(NULLIF(trim(p_email), ''));
  v_student_id := NULLIF(trim(p_student_id), '');
  v_front := NULLIF(trim(COALESCE(p_id_front_path, '')), '');
  v_back := NULLIF(trim(COALESCE(p_id_back_path, '')), '');

  -- Basic validation
  IF v_name IS NULL THEN RAISE EXCEPTION 'full_name_required' USING ERRCODE = '22023'; END IF;
  IF v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'email_invalid' USING ERRCODE = '22023'; END IF;
  IF v_student_id IS NULL THEN RAISE EXCEPTION 'student_id_required' USING ERRCODE = '22023'; END IF;

  -- Find the student
  SELECT p.user_id, COALESCE(NULLIF(trim(p.full_name), ''), 'Student')
  INTO v_student_user_id, v_student_name
  FROM public.profiles p
  JOIN public.user_roles ur ON ur.user_id = p.user_id AND ur.role = 'student'::public.app_role
  WHERE lower(trim(p.student_id)) = lower(v_student_id)
    AND p.account_status = 'approved'
  LIMIT 1;

  IF v_student_user_id IS NULL THEN
    RAISE EXCEPTION 'student_not_found_for_guardian_link' USING ERRCODE = 'P0002';
  END IF;

  -- Check parent email matches
  PERFORM public.assert_registered_parent_email(v_student_user_id, v_email);

  -- Store the request WITH ID paths
  INSERT INTO public.parent_registration_requests (
    full_name, email, student_id, student_user_id, student_name,
    status, id_front_path, id_back_path
  )
  VALUES (
    v_name, v_email, v_student_id, v_student_user_id, v_student_name,
    'pending', v_front, v_back
  )
  RETURNING id INTO v_id;

  -- Notify student
  INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
  VALUES (
    v_student_user_id,
    'Parent Access Request',
    format('%s (%s) is requesting parent/guardian access. Open Parent Access Requests to approve or reject.', v_name, v_email),
    v_name
  );

  RETURN v_id;
END;
$function$;

-- 3. Set permissions
REVOKE ALL ON FUNCTION public.submit_parent_registration_request(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_parent_registration_request(text, text, text, text, text) TO anon, authenticated;

-- 4. Tell PostgREST to reload the schema
NOTIFY pgrst, 'reload schema';