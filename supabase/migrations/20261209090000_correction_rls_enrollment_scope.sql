-- Academic record corrections: make the policies actually enforce.
--
-- Verified on the live project: relrowsecurity was FALSE on
-- public.academic_record_corrections even though the four policies existed and the
-- table was recorded as migrated. With RLS off, every authenticated user (and anon,
-- which also holds SELECT/INSERT/UPDATE/DELETE grants) could read, edit and delete
-- every correction request, so every instructor saw every student's request.
--
-- This migration re-enables RLS, re-asserts the policies, and narrows instructor
-- visibility to requests from students actively enrolled in a subject the instructor
-- owns. Review decisions still go through public.review_record_correction(), which is
-- SECURITY DEFINER and re-checks authorization itself.

ALTER TABLE public.academic_record_corrections ENABLE ROW LEVEL SECURITY;

-- Students: their own rows only.
DROP POLICY IF EXISTS "Students can view own record corrections" ON public.academic_record_corrections;
CREATE POLICY "Students can view own record corrections"
ON public.academic_record_corrections
FOR SELECT
TO authenticated
USING (student_id = auth.uid());

-- Students: may only submit a pending request, and only for a subject they are
-- actively enrolled in. The dialog already limits the choices; this is the backstop.
DROP POLICY IF EXISTS "Students can submit record corrections" ON public.academic_record_corrections;
CREATE POLICY "Students can submit record corrections"
ON public.academic_record_corrections
FOR INSERT
TO authenticated
WITH CHECK (
  student_id = auth.uid()
  AND status = 'pending'
  AND reviewed_by IS NULL
  AND reviewed_at IS NULL
  AND applied_at IS NULL
  AND (
    subject_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.enrollments e
      WHERE e.subject_id = academic_record_corrections.subject_id
        AND e.student_id = auth.uid()
        AND e.status = 'active'
    )
  )
);

-- Instructors: only the owner of the subject, and only while the student is actively
-- enrolled in that subject.
DROP POLICY IF EXISTS "Instructors can view corrections for their subjects" ON public.academic_record_corrections;
CREATE POLICY "Instructors can view corrections for enrolled students in their subjects"
ON public.academic_record_corrections
FOR SELECT
TO authenticated
USING (
  public.instructor_owns_subject(subject_id)
  AND EXISTS (
    SELECT 1
    FROM public.enrollments e
    WHERE e.subject_id = academic_record_corrections.subject_id
      AND e.student_id = academic_record_corrections.student_id
      AND e.status = 'active'
  )
);

-- Guidance counselors: all requests (used by the reviewer panel on their dashboard).
DROP POLICY IF EXISTS "Guidance counselors can view all record corrections" ON public.academic_record_corrections;
CREATE POLICY "Guidance counselors can view all record corrections"
ON public.academic_record_corrections
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'guidance_counselor'::app_role));

-- Defense in depth: no direct writes. Decisions must use review_record_correction().
REVOKE ALL ON public.academic_record_corrections FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.academic_record_corrections FROM authenticated;
GRANT SELECT, INSERT ON public.academic_record_corrections TO authenticated;

-- Fail loudly during migration if RLS is somehow still disabled.
DO $check$
BEGIN
  IF NOT (
    SELECT c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'academic_record_corrections'
  ) THEN
    RAISE EXCEPTION 'RLS is still disabled on public.academic_record_corrections';
  END IF;
END
$check$;
