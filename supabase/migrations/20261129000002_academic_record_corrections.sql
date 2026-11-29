-- Academic Record Correction: Allow students to flag inaccurate grades/attendance

-- 1) Create the academic_record_corrections table
CREATE TABLE IF NOT EXISTS public.academic_record_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject_id uuid REFERENCES public.subjects(id) ON DELETE SET NULL,
  correction_type text NOT NULL CHECK (correction_type IN ('grade', 'attendance', 'score', 'other')),
  record_reference text NOT NULL,
  current_value text NOT NULL,
  proposed_value text NOT NULL,
  evidence_notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'under_review', 'resolved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.academic_record_corrections ENABLE ROW LEVEL SECURITY;

-- 2) RLS: Students can SELECT/INSERT their own corrections
DROP POLICY IF EXISTS "Students can view own record corrections" ON public.academic_record_corrections;
CREATE POLICY "Students can view own record corrections"
ON public.academic_record_corrections
FOR SELECT
TO authenticated
USING (student_id = auth.uid());

DROP POLICY IF EXISTS "Students can submit record corrections" ON public.academic_record_corrections;
CREATE POLICY "Students can submit record corrections"
ON public.academic_record_corrections
FOR INSERT
TO authenticated
WITH CHECK (student_id = auth.uid());

-- 3) RLS: Instructors can view corrections for their subjects
DROP POLICY IF EXISTS "Instructors can view corrections for their subjects" ON public.academic_record_corrections;
CREATE POLICY "Instructors can view corrections for their subjects"
ON public.academic_record_corrections
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.subjects s
    WHERE s.id = academic_record_corrections.subject_id
      AND s.instructor_id = auth.uid()
  )
);

-- 4) RLS: Counselors can view all corrections
DROP POLICY IF EXISTS "Guidance counselors can view all record corrections" ON public.academic_record_corrections;
CREATE POLICY "Guidance counselors can view all record corrections"
ON public.academic_record_corrections
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'guidance_counselor'::app_role));

-- 5) RLS: Instructors/Counselors can UPDATE status and review fields
DROP POLICY IF EXISTS "Instructors can update correction status" ON public.academic_record_corrections;
CREATE POLICY "Instructors can update correction status"
ON public.academic_record_corrections
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.subjects s
    WHERE s.id = academic_record_corrections.subject_id
      AND s.instructor_id = auth.uid()
  )
)
WITH CHECK (
  status IN ('pending', 'under_review', 'resolved', 'rejected')
  OR reviewed_by IS NOT NULL
  OR reviewed_at IS NOT NULL
  OR review_notes IS NOT NULL
);

-- 6) RLS: Counselors can fully update any correction
DROP POLICY IF EXISTS "Guidance counselors can fully update corrections" ON public.academic_record_corrections;
CREATE POLICY "Guidance counselors can fully update corrections"
ON public.academic_record_corrections
FOR UPDATE
TO authenticated
USING (public.has_role(auth.uid(), 'guidance_counselor'::app_role))
WITH CHECK (
  status IN ('pending', 'under_review', 'resolved', 'rejected')
  OR reviewed_by IS NOT NULL
  OR reviewed_at IS NOT NULL
  OR review_notes IS NOT NULL
);