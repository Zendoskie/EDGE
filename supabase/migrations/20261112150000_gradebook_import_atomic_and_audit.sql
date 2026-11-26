-- Atomic gradebook Excel import plus an audit trail that supports undo.
--
-- 1. grade_import_batches  one row per successful Excel import
-- 2. grade_import_changes  previous/new score per student + assessment
-- 3. grade_import_max_score_changes  previous/new max score per assessment
-- 4. import_gradebook(...)  validates and applies grades + totals in one transaction
-- 5. undo_grade_import(...) restores the values recorded by the batch
--
-- Client table access is read-only; writes happen through the SECURITY DEFINER RPCs.

CREATE TABLE IF NOT EXISTS public.grade_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  imported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  file_name text,
  grades_count integer NOT NULL DEFAULT 0,
  max_scores_count integer NOT NULL DEFAULT 0,
  undone_at timestamptz,
  undone_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS grade_import_batches_subject_created_idx
  ON public.grade_import_batches (subject_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.grade_import_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.grade_import_batches(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES public.activities(id) ON DELETE CASCADE,
  had_previous boolean NOT NULL DEFAULT false,
  previous_score numeric,
  new_score numeric NOT NULL,
  previous_assessment_type text,
  new_assessment_type text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, student_id, activity_id)
);

CREATE INDEX IF NOT EXISTS grade_import_changes_batch_idx
  ON public.grade_import_changes (batch_id);

CREATE TABLE IF NOT EXISTS public.grade_import_max_score_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.grade_import_batches(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES public.activities(id) ON DELETE CASCADE,
  previous_max_score numeric NOT NULL,
  new_max_score numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, activity_id)
);

CREATE INDEX IF NOT EXISTS grade_import_max_score_changes_batch_idx
  ON public.grade_import_max_score_changes (batch_id);

ALTER TABLE public.grade_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grade_import_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grade_import_max_score_changes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can view grade import batches" ON public.grade_import_batches;
CREATE POLICY "Staff can view grade import batches"
  ON public.grade_import_batches
  FOR SELECT
  TO authenticated
  USING (
    imported_by = auth.uid()
    OR public.instructor_owns_subject(subject_id)
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );

DROP POLICY IF EXISTS "Staff can view grade import changes" ON public.grade_import_changes;
CREATE POLICY "Staff can view grade import changes"
  ON public.grade_import_changes
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.grade_import_batches b
      WHERE b.id = grade_import_changes.batch_id
        AND (
          b.imported_by = auth.uid()
          OR public.instructor_owns_subject(b.subject_id)
          OR public.has_role(auth.uid(), 'admin'::public.app_role)
        )
    )
  );

DROP POLICY IF EXISTS "Staff can view grade import max score changes" ON public.grade_import_max_score_changes;
CREATE POLICY "Staff can view grade import max score changes"
  ON public.grade_import_max_score_changes
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.grade_import_batches b
      WHERE b.id = grade_import_max_score_changes.batch_id
        AND (
          b.imported_by = auth.uid()
          OR public.instructor_owns_subject(b.subject_id)
          OR public.has_role(auth.uid(), 'admin'::public.app_role)
        )
    )
  );

-- ---------------------------------------------------------------------------
-- Atomic import
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.import_gradebook(
  p_subject_id uuid,
  p_file_name text,
  p_grades jsonb,
  p_max_scores jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_grades jsonb := COALESCE(p_grades, '[]'::jsonb);
  v_max_scores jsonb := COALESCE(p_max_scores, '[]'::jsonb);
  v_batch_id uuid;
  v_item jsonb;
  v_activity record;
  v_previous record;
  v_student_id uuid;
  v_activity_id uuid;
  v_score numeric;
  v_assessment_type text;
  v_max_score numeric;
  v_had_previous boolean;
  v_grades_count integer := 0;
  v_max_scores_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.has_role(v_uid, 'instructor'::public.app_role)
    OR public.has_role(v_uid, 'admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.instructor_owns_subject(p_subject_id)
    OR public.has_role(v_uid, 'admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'subject_not_owned' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(v_grades) <> 'array' OR jsonb_typeof(v_max_scores) <> 'array' THEN
    RAISE EXCEPTION 'invalid_payload' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_grades) = 0 AND jsonb_array_length(v_max_scores) = 0 THEN
    RAISE EXCEPTION 'no_changes' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.grade_import_batches (subject_id, imported_by, file_name)
  VALUES (p_subject_id, v_uid, NULLIF(left(btrim(COALESCE(p_file_name, '')), 200), ''))
  RETURNING id INTO v_batch_id;

  -- Assessment totals first so the score range check below uses the new maximum.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_max_scores) LOOP
    v_activity_id := (v_item ->> 'activity_id')::uuid;
    v_max_score := (v_item ->> 'max_score')::numeric;

    SELECT id, title, max_score
      INTO v_activity
      FROM public.activities
      WHERE id = v_activity_id AND subject_id = p_subject_id
      FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'assessment_not_in_subject' USING ERRCODE = '22023';
    END IF;
    IF v_max_score IS NULL OR NOT (v_max_score > 0) THEN
      RAISE EXCEPTION 'invalid_max_score' USING ERRCODE = '22023';
    END IF;
    IF v_max_score < v_activity.max_score
       AND EXISTS (
         SELECT 1 FROM public.submissions s
         WHERE s.activity_id = v_activity_id AND s.score > v_max_score
       ) THEN
      RAISE EXCEPTION 'max_score_below_saved_score' USING ERRCODE = '22023';
    END IF;

    IF v_max_score <> v_activity.max_score THEN
      UPDATE public.activities SET max_score = v_max_score WHERE id = v_activity_id;

      INSERT INTO public.grade_import_max_score_changes (
        batch_id, activity_id, previous_max_score, new_max_score
      )
      VALUES (v_batch_id, v_activity_id, v_activity.max_score, v_max_score)
      ON CONFLICT (batch_id, activity_id) DO NOTHING;

      v_max_scores_count := v_max_scores_count + 1;
    END IF;
  END LOOP;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_grades) LOOP
    v_student_id := (v_item ->> 'student_id')::uuid;
    v_activity_id := (v_item ->> 'activity_id')::uuid;
    v_score := (v_item ->> 'score')::numeric;
    v_assessment_type := NULLIF(btrim(COALESCE(v_item ->> 'assessment_type', '')), '');

    SELECT id, type, max_score
      INTO v_activity
      FROM public.activities
      WHERE id = v_activity_id AND subject_id = p_subject_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'assessment_not_in_subject' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.enrollments e
      WHERE e.student_id = v_student_id
        AND e.subject_id = p_subject_id
        AND e.status = 'active'
    ) THEN
      RAISE EXCEPTION 'student_not_enrolled' USING ERRCODE = '22023';
    END IF;
    IF v_score IS NULL OR v_score < 0 OR v_score > v_activity.max_score THEN
      RAISE EXCEPTION 'score_out_of_range' USING ERRCODE = '22023';
    END IF;

    IF v_assessment_type IS NULL THEN
      v_assessment_type := v_activity.type;
    END IF;
    IF v_assessment_type NOT IN (
      'activity', 'assignment', 'quiz', 'laboratory_exam',
      'midterm_exam', 'final_exam', 'project', 'exam'
    ) THEN
      RAISE EXCEPTION 'invalid_assessment_type' USING ERRCODE = '22023';
    END IF;

    -- Duplicate rows for the same cell are applied once.
    IF EXISTS (
      SELECT 1 FROM public.grade_import_changes c
      WHERE c.batch_id = v_batch_id
        AND c.student_id = v_student_id
        AND c.activity_id = v_activity_id
    ) THEN
      CONTINUE;
    END IF;

    SELECT s.score, s.assessment_type
      INTO v_previous
      FROM public.submissions s
      WHERE s.activity_id = v_activity_id AND s.student_id = v_student_id
      FOR UPDATE;
    v_had_previous := FOUND;

    IF v_had_previous AND v_previous.score IS NOT DISTINCT FROM v_score
       AND COALESCE(v_previous.assessment_type, v_activity.type) IS NOT DISTINCT FROM v_assessment_type THEN
      CONTINUE;
    END IF;

    INSERT INTO public.submissions (
      activity_id, student_id, score, assessment_type, graded_by, graded_at
    )
    VALUES (
      v_activity_id, v_student_id, v_score, v_assessment_type, v_uid, now()
    )
    ON CONFLICT (activity_id, student_id) DO UPDATE
      SET score = EXCLUDED.score,
          assessment_type = EXCLUDED.assessment_type,
          graded_by = EXCLUDED.graded_by,
          graded_at = EXCLUDED.graded_at;

    INSERT INTO public.grade_import_changes (
      batch_id, student_id, activity_id, had_previous,
      previous_score, new_score, previous_assessment_type, new_assessment_type
    )
    VALUES (
      v_batch_id, v_student_id, v_activity_id, v_had_previous,
      v_previous.score, v_score, v_previous.assessment_type, v_assessment_type
    )
    ON CONFLICT (batch_id, student_id, activity_id) DO NOTHING;

    v_grades_count := v_grades_count + 1;
  END LOOP;

  IF v_grades_count = 0 AND v_max_scores_count = 0 THEN
    DELETE FROM public.grade_import_batches WHERE id = v_batch_id;
    RETURN jsonb_build_object('batch_id', NULL::uuid, 'grades', 0, 'max_scores', 0);
  END IF;

  UPDATE public.grade_import_batches
    SET grades_count = v_grades_count, max_scores_count = v_max_scores_count
    WHERE id = v_batch_id;

  RETURN jsonb_build_object(
    'batch_id', v_batch_id,
    'grades', v_grades_count,
    'max_scores', v_max_scores_count
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Undo: newest batch first, and only cells still holding the imported value.
-- Later manual edits are left untouched and reported as skipped.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.undo_grade_import(p_batch_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_batch record;
  v_change record;
  v_max_change record;
  v_activity_type text;
  v_restored integer := 0;
  v_removed integer := 0;
  v_skipped integer := 0;
  v_max_restored integer := 0;
  v_max_skipped integer := 0;
  v_rows integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch
    FROM public.grade_import_batches
    WHERE id = p_batch_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'batch_not_found' USING ERRCODE = '22023';
  END IF;
  IF v_batch.undone_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_undone' USING ERRCODE = '22023';
  END IF;
  IF NOT (
    v_batch.imported_by = v_uid
    OR public.instructor_owns_subject(v_batch.subject_id)
    OR public.has_role(v_uid, 'admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.grade_import_batches b
    WHERE b.subject_id = v_batch.subject_id
      AND b.undone_at IS NULL
      AND b.created_at > v_batch.created_at
  ) THEN
    RAISE EXCEPTION 'undo_out_of_order' USING ERRCODE = '22023';
  END IF;

  FOR v_change IN
    SELECT * FROM public.grade_import_changes WHERE batch_id = p_batch_id
  LOOP
    SELECT a.type INTO v_activity_type
      FROM public.activities a
      WHERE a.id = v_change.activity_id;

    IF v_change.had_previous THEN
      UPDATE public.submissions s
        SET score = v_change.previous_score,
            assessment_type = v_change.previous_assessment_type,
            graded_by = v_uid,
            graded_at = now()
        WHERE s.activity_id = v_change.activity_id
          AND s.student_id = v_change.student_id
          AND s.score IS NOT DISTINCT FROM v_change.new_score
          AND COALESCE(s.assessment_type, v_activity_type)
              IS NOT DISTINCT FROM v_change.new_assessment_type;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows > 0 THEN
        v_restored := v_restored + 1;
      ELSE
        v_skipped := v_skipped + 1;
      END IF;
    ELSE
      DELETE FROM public.submissions s
        WHERE s.activity_id = v_change.activity_id
          AND s.student_id = v_change.student_id
          AND s.score IS NOT DISTINCT FROM v_change.new_score
          AND COALESCE(s.assessment_type, v_activity_type)
              IS NOT DISTINCT FROM v_change.new_assessment_type;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows > 0 THEN
        v_removed := v_removed + 1;
      ELSE
        v_skipped := v_skipped + 1;
      END IF;
    END IF;
  END LOOP;

  FOR v_max_change IN
    SELECT * FROM public.grade_import_max_score_changes WHERE batch_id = p_batch_id
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.activity_id = v_max_change.activity_id
        AND s.score > v_max_change.previous_max_score
    ) THEN
      v_max_skipped := v_max_skipped + 1;
      CONTINUE;
    END IF;

    UPDATE public.activities a
      SET max_score = v_max_change.previous_max_score
      WHERE a.id = v_max_change.activity_id
        AND a.max_score = v_max_change.new_max_score;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows > 0 THEN
      v_max_restored := v_max_restored + 1;
    ELSE
      v_max_skipped := v_max_skipped + 1;
    END IF;
  END LOOP;

  UPDATE public.grade_import_batches
    SET undone_at = now(), undone_by = v_uid
    WHERE id = p_batch_id;

  RETURN jsonb_build_object(
    'restored', v_restored,
    'removed', v_removed,
    'skipped', v_skipped,
    'max_scores_restored', v_max_restored,
    'max_scores_skipped', v_max_skipped
  );
END;
$$;

REVOKE ALL ON FUNCTION public.import_gradebook(uuid, text, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.undo_grade_import(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_gradebook(uuid, text, jsonb, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.undo_grade_import(uuid) TO authenticated, service_role;

COMMENT ON TABLE public.grade_import_batches IS
  'One row per applied gradebook Excel import; supports audit and undo.';
COMMENT ON FUNCTION public.import_gradebook(uuid, text, jsonb, jsonb) IS
  'Applies Excel gradebook changes atomically after re-validating ownership, enrollment, and score bounds.';
COMMENT ON FUNCTION public.undo_grade_import(uuid) IS
  'Restores the previous scores recorded by an import batch; later manual edits are skipped.';
