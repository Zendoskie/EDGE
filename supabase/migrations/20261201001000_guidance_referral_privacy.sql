-- Keep a student's voluntary guidance message out of the instructor's referral row.
--
-- The instructor is notified that a guidance request exists, but must not read the
-- student's free-text disclosure. The message is stored separately and is visible to
-- the student and guidance counselors only.

CREATE TABLE IF NOT EXISTS public.counseling_referral_student_messages (
  referral_id uuid PRIMARY KEY REFERENCES public.counseling_referrals(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.counseling_referral_student_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students can view own guidance messages" ON public.counseling_referral_student_messages;
CREATE POLICY "Students can view own guidance messages"
ON public.counseling_referral_student_messages
FOR SELECT
TO authenticated
USING (student_id = auth.uid());

DROP POLICY IF EXISTS "Counselors can view guidance messages" ON public.counseling_referral_student_messages;
CREATE POLICY "Counselors can view guidance messages"
ON public.counseling_referral_student_messages
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'guidance_counselor'::app_role));

DROP POLICY IF EXISTS "Admins can view guidance messages" ON public.counseling_referral_student_messages;
CREATE POLICY "Admins can view guidance messages"
ON public.counseling_referral_student_messages
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));

REVOKE ALL ON public.counseling_referral_student_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.counseling_referral_student_messages TO authenticated;

-- Move existing student-authored text out of the instructor-visible column.
INSERT INTO public.counseling_referral_student_messages (referral_id, student_id, message)
SELECT id, student_id, recommendation_message
FROM public.counseling_referrals
WHERE initiated_by = 'student'
  AND referral_type = 'guidance_request'
  AND recommendation_message IS NOT NULL
  AND btrim(recommendation_message) <> ''
ON CONFLICT (referral_id) DO NOTHING;

UPDATE public.counseling_referrals
SET recommendation_message = 'Student requested guidance assistance.'
WHERE initiated_by = 'student'
  AND referral_type = 'guidance_request';

CREATE OR REPLACE FUNCTION public.create_student_guidance_referral(
  p_subject_id uuid,
  p_message text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id uuid := auth.uid();
  v_enrollment public.enrollments%ROWTYPE;
  v_subject public.subjects%ROWTYPE;
  v_instructor_id uuid;
  v_referral_id uuid;
  v_message text;
BEGIN
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_subject
  FROM public.subjects
  WHERE id = p_subject_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subject not found' USING ERRCODE = 'P0001';
  END IF;

  v_instructor_id := v_subject.instructor_id;
  IF v_instructor_id IS NULL THEN
    RAISE EXCEPTION 'Subject has no assigned instructor' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_enrollment
  FROM public.enrollments
  WHERE student_id = v_student_id
    AND subject_id = p_subject_id
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You are not actively enrolled in this subject' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.counseling_referrals r
    WHERE r.student_id = v_student_id
      AND r.subject_id = p_subject_id
      AND r.referral_type = 'guidance_request'
      AND r.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'A pending guidance request already exists for this subject' USING ERRCODE = '42501';
  END IF;

  v_message := COALESCE(NULLIF(btrim(p_message), ''), 'Student requested guidance assistance.');

  INSERT INTO public.counseling_referrals (
    student_id,
    subject_id,
    instructor_id,
    enrollment_id,
    referral_type,
    initiated_by,
    recommendation_message,
    status
  )
  VALUES (
    v_student_id,
    p_subject_id,
    v_instructor_id,
    v_enrollment.id,
    'guidance_request',
    'student',
    'Student requested guidance assistance.',
    'pending'
  )
  RETURNING id INTO v_referral_id;

  INSERT INTO public.counseling_referral_student_messages (referral_id, student_id, message)
  VALUES (v_referral_id, v_student_id, v_message)
  ON CONFLICT (referral_id) DO UPDATE SET message = EXCLUDED.message;

  RETURN v_referral_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_student_guidance_referral(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_student_guidance_referral(uuid, text) TO authenticated;

COMMENT ON TABLE public.counseling_referral_student_messages IS
  'Free-text student guidance messages. Visible to the student and counselors, never to the subject instructor.';
