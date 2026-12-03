-- Make an approved correction actually correct the record.
--
-- Before this, "Resolve" only changed academic_record_corrections.status. The grade or
-- attendance row stayed wrong, so the student saw the same error after approval. The
-- reviewer now links the request to the exact student-owned row and one SECURITY DEFINER
-- RPC applies the change, stores a before/after audit snapshot, and leaves status-only
-- decisions untouched.

ALTER TABLE public.academic_record_corrections
  ADD COLUMN IF NOT EXISTS target_submission_id uuid REFERENCES public.submissions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS target_attendance_id uuid REFERENCES public.attendance(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS applied_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS applied_before jsonb,
  ADD COLUMN IF NOT EXISTS applied_after jsonb;

CREATE INDEX IF NOT EXISTS idx_academic_record_corrections_target_submission
  ON public.academic_record_corrections (target_submission_id);
CREATE INDEX IF NOT EXISTS idx_academic_record_corrections_target_attendance
  ON public.academic_record_corrections (target_attendance_id);

-- A student may only point a correction at their own record.
CREATE OR REPLACE FUNCTION public.validate_correction_target()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.target_submission_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.id = NEW.target_submission_id
        AND s.student_id = NEW.student_id
    ) THEN
      RAISE EXCEPTION 'correction_target_not_owned' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.target_attendance_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.attendance a
      WHERE a.id = NEW.target_attendance_id
        AND a.student_id = NEW.student_id
    ) THEN
      RAISE EXCEPTION 'correction_target_not_owned' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validate_correction_target ON public.academic_record_corrections;
CREATE TRIGGER trg_validate_correction_target
BEFORE INSERT OR UPDATE OF target_submission_id, target_attendance_id, student_id
ON public.academic_record_corrections
FOR EACH ROW
EXECUTE FUNCTION public.validate_correction_target();

-- Students can submit a pending request only. A submitted request cannot claim a
-- decision that a reviewer has not made.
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
);

-- Decisions now go through review_record_correction(), which applies the record change.
-- Remove the direct update policies so a status change cannot skip the write-back.
DROP POLICY IF EXISTS "Instructors can update correction status" ON public.academic_record_corrections;
DROP POLICY IF EXISTS "Guidance counselors can fully update corrections" ON public.academic_record_corrections;

CREATE OR REPLACE FUNCTION public.parse_correction_score(p_value text)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
AS $function$
DECLARE
  v text := lower(trim(COALESCE(p_value, '')));
  v_num text;
BEGIN
  v := replace(v, '%', '');
  v := replace(v, ' ', '');

  IF v ~ '^[0-9]+([.][0-9]+)?$' THEN
    RETURN v::numeric;
  END IF;

  IF v ~ '^[0-9]+([.][0-9]+)?/[0-9]+([.][0-9]+)?$' THEN
    v_num := split_part(v, '/', 1);
    RETURN v_num::numeric;
  END IF;

  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.parse_correction_attendance(p_value text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $function$
DECLARE
  v text := lower(trim(COALESCE(p_value, '')));
BEGIN
  IF v LIKE 'present%' THEN RETURN 'present'; END IF;
  IF v LIKE 'absent%' THEN RETURN 'absent'; END IF;
  IF v LIKE 'late%' THEN RETURN 'late'; END IF;
  IF v LIKE 'excused%' THEN RETURN 'excused'; END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.review_record_correction(
  p_correction_id uuid,
  p_status text,
  p_review_notes text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_status text := lower(trim(COALESCE(p_status, '')));
  v_row public.academic_record_corrections%ROWTYPE;
  v_subject_id uuid;
  v_activity_max numeric;
  v_old_score numeric;
  v_new_score numeric;
  v_old_status text;
  v_new_attendance_status text;
  v_before jsonb;
  v_after jsonb;
  v_instructor_id uuid;
  v_subject_code text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('under_review', 'rejected', 'resolved') THEN
    RAISE EXCEPTION 'invalid_correction_status' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.academic_record_corrections
  WHERE id = p_correction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'correction_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.status = 'resolved' AND v_status = 'resolved' THEN
    RETURN 'resolved';
  END IF;
  IF v_row.status = 'resolved' THEN
    RAISE EXCEPTION 'correction_already_resolved' USING ERRCODE = '55000';
  END IF;

  IF NOT (
    public.has_role(v_uid, 'guidance_counselor'::app_role)
    OR public.has_role(v_uid, 'admin'::app_role)
    OR EXISTS (
      SELECT 1 FROM public.subjects s
      WHERE s.id = v_row.subject_id
        AND s.instructor_id = v_uid
    )
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_status = 'resolved' THEN
    IF v_row.correction_type IN ('grade', 'score') THEN
      IF v_row.target_submission_id IS NULL THEN
        RAISE EXCEPTION 'correction_target_required' USING ERRCODE = '22023';
      END IF;

      SELECT sub.score, act.max_score, act.subject_id
      INTO v_old_score, v_activity_max, v_subject_id
      FROM public.submissions sub
      JOIN public.activities act ON act.id = sub.activity_id
      WHERE sub.id = v_row.target_submission_id
        AND sub.student_id = v_row.student_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'correction_target_not_found' USING ERRCODE = 'P0002';
      END IF;

      IF v_row.subject_id IS NOT NULL AND v_subject_id IS DISTINCT FROM v_row.subject_id THEN
        RAISE EXCEPTION 'correction_target_subject_mismatch' USING ERRCODE = '22023';
      END IF;

      v_new_score := public.parse_correction_score(v_row.proposed_value);
      IF v_new_score IS NULL THEN
        RAISE EXCEPTION 'correction_value_invalid' USING ERRCODE = '22023';
      END IF;
      IF v_new_score < 0 OR (v_activity_max IS NOT NULL AND v_new_score > v_activity_max) THEN
        RAISE EXCEPTION 'correction_value_out_of_range' USING ERRCODE = '22023';
      END IF;

      v_before := jsonb_build_object('submission_id', v_row.target_submission_id, 'score', v_old_score);
      v_after := jsonb_build_object('submission_id', v_row.target_submission_id, 'score', v_new_score);

      UPDATE public.submissions
      SET score = v_new_score,
          graded_at = now(),
          graded_by = v_uid
      WHERE id = v_row.target_submission_id;

    ELSIF v_row.correction_type = 'attendance' THEN
      IF v_row.target_attendance_id IS NULL THEN
        RAISE EXCEPTION 'correction_target_required' USING ERRCODE = '22023';
      END IF;

      SELECT att.status, att.subject_id
      INTO v_old_status, v_subject_id
      FROM public.attendance att
      WHERE att.id = v_row.target_attendance_id
        AND att.student_id = v_row.student_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'correction_target_not_found' USING ERRCODE = 'P0002';
      END IF;

      IF v_row.subject_id IS NOT NULL AND v_subject_id IS DISTINCT FROM v_row.subject_id THEN
        RAISE EXCEPTION 'correction_target_subject_mismatch' USING ERRCODE = '22023';
      END IF;

      v_new_attendance_status := public.parse_correction_attendance(v_row.proposed_value);
      IF v_new_attendance_status IS NULL THEN
        RAISE EXCEPTION 'correction_value_invalid' USING ERRCODE = '22023';
      END IF;

      v_before := jsonb_build_object('attendance_id', v_row.target_attendance_id, 'status', v_old_status);
      v_after := jsonb_build_object('attendance_id', v_row.target_attendance_id, 'status', v_new_attendance_status);

      UPDATE public.attendance
      SET status = v_new_attendance_status,
          recorded_by = v_uid
      WHERE id = v_row.target_attendance_id;

    ELSE
      v_before := NULL;
      v_after := NULL;
    END IF;

    UPDATE public.academic_record_corrections
    SET status = 'resolved',
        reviewed_by = v_uid,
        reviewed_at = now(),
        review_notes = NULLIF(trim(COALESCE(p_review_notes, '')), ''),
        updated_at = now(),
        applied_at = now(),
        applied_by = v_uid,
        applied_before = v_before,
        applied_after = v_after
    WHERE id = p_correction_id;

    -- Nudge the owner so the corrected grade or attendance
    -- feeds the next recalculation even when a counselor made the decision.
    IF v_subject_id IS NOT NULL THEN
      SELECT s.instructor_id, s.code
      INTO v_instructor_id, v_subject_code
      FROM public.subjects s
      WHERE s.id = v_subject_id;

      IF v_instructor_id IS NOT NULL AND v_instructor_id <> v_uid THEN
        INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
        VALUES (
          v_instructor_id,
          'Academic record corrected',
          format(
            'A correction was applied to a student record in %s. Recalculate risk analysis for the subject so predictions reflect the corrected record.',
            COALESCE(v_subject_code, 'your subject')
          ),
          'EDGE Correction Review'
        );
      END IF;
    END IF;

    -- Notify student
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES (
      v_row.student_id,
      'Correction request approved',
      format(
        'Your correction request for %s has been approved. %s',
        COALESCE(v_row.correction_type, 'record'),
        COALESCE(NULLIF(trim(p_review_notes), ''), '')
      ),
      'EDGE Correction Review'
    );

    RETURN 'resolved';
  END IF;

  UPDATE public.academic_record_corrections
  SET status = v_status,
      reviewed_by = v_uid,
      reviewed_at = now(),
      review_notes = NULLIF(trim(COALESCE(p_review_notes, '')), ''),
      updated_at = now()
  WHERE id = p_correction_id;

  IF v_status = 'rejected' THEN
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES (
      v_row.student_id,
      'Correction request rejected',
      format(
        'Your correction request for %s has been rejected. %s',
        COALESCE(v_row.correction_type, 'record'),
        COALESCE(NULLIF(trim(p_review_notes), ''), '')
      ),
      'EDGE Correction Review'
    );
  END IF;

  RETURN v_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.parse_correction_score(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.parse_correction_attendance(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_record_correction(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.parse_correction_score(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.parse_correction_attendance(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_record_correction(uuid, text, text) TO authenticated;

COMMENT ON FUNCTION public.review_record_correction(uuid, text, text) IS
  'Records a reviewer decision. Resolving applies the proposed value to the linked submission/attendance row and stores applied_before/applied_after.';
