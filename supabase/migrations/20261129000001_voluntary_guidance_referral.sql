-- Voluntary Guidance Referral: Allow students to request guidance assistance
-- Adds initiated_by tracking and guidance_request referral type

-- 1) Add initiated_by column to track referral origin
ALTER TABLE public.counseling_referrals
  ADD COLUMN IF NOT EXISTS initiated_by text NOT NULL DEFAULT 'instructor'
  CHECK (initiated_by IN ('instructor', 'student'));

-- 2) Extend referral_type to include guidance_request
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'counseling_referrals_referral_type_check'
      AND conrelid = 'public.counseling_referrals'::regclass
  ) THEN
    ALTER TABLE public.counseling_referrals
      DROP CONSTRAINT counseling_referrals_referral_type_check;
  END IF;
  ALTER TABLE public.counseling_referrals
    ADD CONSTRAINT counseling_referrals_referral_type_check
    CHECK (referral_type IN ('academic_risk', 'dropout', 'guidance_request'));
END
$$;

-- 3) Index for student-initiated guidance requests
CREATE INDEX IF NOT EXISTS idx_counseling_referrals_initiated_by
  ON public.counseling_referrals (initiated_by);

-- 4) RLS Policy: Students can create their own guidance_request referrals
DROP POLICY IF EXISTS "Students can create guidance referrals" ON public.counseling_referrals;
CREATE POLICY "Students can create guidance referrals"
ON public.counseling_referrals
FOR INSERT
TO authenticated
WITH CHECK (
  student_id = auth.uid()
  AND initiated_by = 'student'
  AND referral_type = 'guidance_request'
  AND instructor_id IS NOT NULL
  AND subject_id IS NOT NULL
);

-- 5) RPC: Student creates a voluntary guidance referral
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
BEGIN
  -- Validate student is authenticated
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Validate subject exists and get instructor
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

  -- Validate student is actively enrolled in this subject
  SELECT * INTO v_enrollment
  FROM public.enrollments
  WHERE student_id = v_student_id
    AND subject_id = p_subject_id
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You are not actively enrolled in this subject' USING ERRCODE = '42501';
  END IF;

  -- Check for existing pending guidance_request for same student+subject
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

  -- Create the referral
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
    COALESCE(NULLIF(trim(p_message), ''), 'Student requested guidance assistance.'),
    'pending'
  )
  RETURNING id INTO v_referral_id;

  RETURN v_referral_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_student_guidance_referral(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_student_guidance_referral(uuid, text) TO authenticated;

-- 6) Grant counselors UPDATE permission on guidance_request referrals (same as others)
-- The existing "Guidance counselors can review referrals" policy already covers this
-- since it allows UPDATE for guidance_counselor role with status in ('approved', 'rejected')
-- No change needed - guidance_request follows same review flow.