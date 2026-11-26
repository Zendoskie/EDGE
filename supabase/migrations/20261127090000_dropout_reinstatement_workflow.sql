-- Dropout -> guidance case -> reinstatement workflow.
--
-- Marking an enrollment inactive creates a pending 'dropout' case in
-- counseling_referrals. The instructor can ask for the student to return, but
-- the enrollment stays inactive until a guidance counselor approves the case.
-- Direct inactive -> active updates are blocked unless an approved case exists.
--
-- Existing inactive enrollments are backfilled silently: the referral
-- notification triggers are dropped for the backfill and recreated below.

-- 1) Case metadata -----------------------------------------------------------

ALTER TABLE public.counseling_referrals
  ADD COLUMN IF NOT EXISTS referral_type text NOT NULL DEFAULT 'academic_risk',
  ADD COLUMN IF NOT EXISTS enrollment_id uuid REFERENCES public.enrollments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reinstatement_requested_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'counseling_referrals_referral_type_check'
      AND conrelid = 'public.counseling_referrals'::regclass
  ) THEN
    ALTER TABLE public.counseling_referrals
      ADD CONSTRAINT counseling_referrals_referral_type_check
      CHECK (referral_type IN ('academic_risk', 'dropout'));
  END IF;
END
$$;

-- One open dropout case per student + subject. Historical approved/rejected
-- cases do not block a later dropout.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_dropout_case
  ON public.counseling_referrals (student_id, subject_id)
  WHERE referral_type = 'dropout' AND status = 'pending';

CREATE INDEX IF NOT EXISTS idx_counseling_referrals_enrollment
  ON public.counseling_referrals (enrollment_id);

-- 2) Enrollment triggers -----------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_dropout_case()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_instructor uuid;
  v_code text;
  v_name text;
BEGIN
  IF NEW.status <> 'inactive' OR OLD.status IS NOT DISTINCT FROM 'inactive' THEN
    RETURN NEW;
  END IF;

  SELECT subject.instructor_id, subject.code, subject.name
  INTO v_instructor, v_code, v_name
  FROM public.subjects subject
  WHERE subject.id = NEW.subject_id;

  v_instructor := COALESCE(v_instructor, auth.uid());
  IF v_instructor IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.counseling_referrals referral
    WHERE referral.student_id = NEW.student_id
      AND referral.subject_id = NEW.subject_id
      AND referral.referral_type = 'dropout'
      AND referral.status = 'pending'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.counseling_referrals (
    student_id,
    subject_id,
    instructor_id,
    enrollment_id,
    referral_type,
    status,
    recommendation_message
  )
  VALUES (
    NEW.student_id,
    NEW.subject_id,
    v_instructor,
    NEW.id,
    'dropout',
    'pending',
    'Student was marked inactive (dropped out) in '
      || COALESCE(NULLIF(trim(v_code), ''), NULLIF(trim(v_name), ''), 'this subject')
      || '. A face-to-face guidance meeting is required before reinstatement.'
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.create_dropout_case() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_enrollment_reinstatement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Only the latest dropout case may unlock the enrollment. An old approved
  -- case must not bypass a newer dropout.
  IF NEW.status = 'active' AND OLD.status = 'inactive' THEN
    IF COALESCE((
      SELECT referral.status
      FROM public.counseling_referrals referral
      WHERE referral.student_id = NEW.student_id
        AND referral.subject_id = NEW.subject_id
        AND referral.referral_type = 'dropout'
      ORDER BY referral.created_at DESC, referral.id DESC
      LIMIT 1
    ), '') <> 'approved' THEN
      RAISE EXCEPTION 'counselor_reinstatement_required'
        USING ERRCODE = '42501',
              HINT = 'The guidance counselor must approve the student''s reinstatement before the enrollment can become active.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_enrollment_reinstatement() FROM PUBLIC, anon, authenticated;

-- 3) Counselor decision applies to the enrollment ----------------------------

-- A dropout case can only be approved after the instructor asked for the
-- student to return. Closing a case (rejected) is allowed at any time.
CREATE OR REPLACE FUNCTION public.guard_dropout_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.referral_type = 'dropout'
     AND NEW.status = 'approved'
     AND OLD.status IS DISTINCT FROM 'approved'
     AND NEW.reinstatement_requested_at IS NULL THEN
    RAISE EXCEPTION 'reinstatement_not_requested'
      USING ERRCODE = '42501',
            HINT = 'The instructor must request reinstatement before the guidance counselor can approve it.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_dropout_approval() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.apply_dropout_decision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.referral_type = 'dropout'
     AND NEW.status = 'approved'
     AND OLD.status IS DISTINCT FROM 'approved'
     AND NOT EXISTS (
       SELECT 1
       FROM public.counseling_referrals newer
       WHERE newer.student_id = NEW.student_id
         AND newer.subject_id = NEW.subject_id
         AND newer.referral_type = 'dropout'
         AND (newer.created_at, newer.id) > (NEW.created_at, NEW.id)
     ) THEN
    UPDATE public.enrollments
    SET status = 'active'
    WHERE student_id = NEW.student_id
      AND subject_id = NEW.subject_id
      AND status = 'inactive';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_dropout_decision() FROM PUBLIC, anon, authenticated;

-- 4) Instructor reinstatement request ---------------------------------------

CREATE OR REPLACE FUNCTION public.request_student_reinstatement(p_enrollment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_enrollment public.enrollments%ROWTYPE;
  v_subject public.subjects%ROWTYPE;
  v_referral_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'instructor'::public.app_role) THEN
    RAISE EXCEPTION 'Only instructors can request reinstatement' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_enrollment
  FROM public.enrollments
  WHERE id = p_enrollment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment not found';
  END IF;

  SELECT * INTO v_subject
  FROM public.subjects
  WHERE id = v_enrollment.subject_id;

  IF v_subject.instructor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the subject instructor can request reinstatement' USING ERRCODE = '42501';
  END IF;

  IF v_enrollment.status <> 'inactive' THEN
    RAISE EXCEPTION 'Only inactive students can be reinstated';
  END IF;

  SELECT referral.id INTO v_referral_id
  FROM public.counseling_referrals referral
  WHERE referral.student_id = v_enrollment.student_id
    AND referral.subject_id = v_enrollment.subject_id
    AND referral.referral_type = 'dropout'
    AND referral.status = 'pending'
  ORDER BY referral.created_at DESC
  LIMIT 1;

  IF v_referral_id IS NULL THEN
    INSERT INTO public.counseling_referrals (
      student_id,
      subject_id,
      instructor_id,
      enrollment_id,
      referral_type,
      status,
      recommendation_message
    )
    VALUES (
      v_enrollment.student_id,
      v_enrollment.subject_id,
      COALESCE(v_subject.instructor_id, auth.uid()),
      v_enrollment.id,
      'dropout',
      'pending',
      'Student requested reinstatement in '
        || COALESCE(NULLIF(trim(v_subject.code), ''), NULLIF(trim(v_subject.name), ''), 'this subject')
        || '. A face-to-face guidance meeting is required.'
    )
    RETURNING id INTO v_referral_id;
  END IF;

  UPDATE public.counseling_referrals
  SET reinstatement_requested_at = COALESCE(reinstatement_requested_at, now())
  WHERE id = v_referral_id;

  RETURN v_referral_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_student_reinstatement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_student_reinstatement(uuid) TO authenticated;

-- 5) Inbox wording -----------------------------------------------------------

CREATE OR REPLACE FUNCTION public.notify_student_counseling_referral()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_name text;
  v_body text;
  v_title text;
  v_event text;
  v_subject text;
BEGIN
  IF NEW.student_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- The instructor asked for the student to return.
  IF TG_OP = 'UPDATE'
     AND NEW.reinstatement_requested_at IS DISTINCT FROM OLD.reinstatement_requested_at
     AND NEW.reinstatement_requested_at IS NOT NULL
     AND NEW.status = 'pending' THEN
    SELECT COALESCE(NULLIF(trim(subject.code), ''), NULLIF(trim(subject.name), ''), 'your subject')
    INTO v_subject
    FROM public.subjects subject
    WHERE subject.id = NEW.subject_id;
    v_subject := COALESCE(v_subject, 'your subject');

    SELECT COALESCE(NULLIF(trim(profile.full_name), ''), NULLIF(trim(profile.email), ''), 'your instructor')
    INTO v_name
    FROM public.profiles profile
    WHERE profile.user_id = COALESCE(auth.uid(), NEW.instructor_id);
    v_name := COALESCE(v_name, 'your instructor');

    v_title := 'Reinstatement requested';
    v_body := 'Your instructor requested your return to ' || v_subject
      || '. Please meet your guidance counselor before classes resume.';

    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name, dedupe_key)
    VALUES (
      NEW.student_id,
      v_title,
      v_body,
      v_name,
      'counseling-referral:' || NEW.id::text || ':reinstatement_requested'
    )
    ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;

    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_actor := COALESCE(auth.uid(), NEW.instructor_id);
    v_event := 'created';
  ELSIF TG_OP = 'UPDATE'
        AND NEW.status IN ('approved', 'rejected')
        AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_actor := COALESCE(NEW.reviewed_by, auth.uid(), NEW.instructor_id);
    v_event := NEW.status;
  ELSE
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(trim(profile.full_name), ''), NULLIF(trim(profile.email), ''), 'your counselor')
  INTO v_name
  FROM public.profiles profile
  WHERE profile.user_id = v_actor;
  v_name := COALESCE(v_name, 'your counselor');

  IF NEW.referral_type = 'dropout' THEN
    SELECT COALESCE(NULLIF(trim(subject.code), ''), NULLIF(trim(subject.name), ''), 'your subject')
    INTO v_subject
    FROM public.subjects subject
    WHERE subject.id = NEW.subject_id;
    v_subject := COALESCE(v_subject, 'your subject');

    IF v_event = 'created' THEN
      v_title := 'Dropout guidance meeting required';
      v_body := 'You were marked inactive in ' || v_subject
        || '. Please meet your guidance counselor before returning to class.';
    ELSIF v_event = 'approved' THEN
      v_title := 'Reinstatement approved';
      v_body := 'Your guidance counselor approved your return to ' || v_subject
        || '. You may resume classes.';
    ELSIF NEW.reinstatement_requested_at IS NULL THEN
      v_title := 'Dropout case closed';
      v_body := 'Your guidance counselor closed the dropout case for ' || v_subject || '.';
    ELSE
      v_title := 'Reinstatement not approved';
      v_body := 'Your guidance counselor did not approve your return to ' || v_subject
        || '. Please contact the guidance office.';
    END IF;
  ELSE
    v_title := 'Academic intervention';
    IF v_event = 'rejected' THEN
      v_body := 'Your academic intervention from ' || v_name || ' was not approved.';
    ELSIF v_event = 'approved' THEN
      v_body := 'Your academic intervention from ' || v_name || ' was approved.';
    ELSE
      v_body := 'You received an academic intervention from ' || v_name || '. Status: Pending.';
    END IF;
  END IF;

  INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name, dedupe_key)
  VALUES (
    NEW.student_id,
    v_title,
    v_body,
    v_name,
    'counseling-referral:' || NEW.id::text || ':' || v_event
  )
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_student_counseling_referral() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_instructor_counseling_referral()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event text;
  v_student text;
  v_subject text;
  v_counselor text;
  v_when text;
  v_body text;
  v_source text;
  v_title text;
BEGIN
  IF NEW.instructor_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_event := 'created';
    v_when := to_char(COALESCE(NEW.created_at, now()) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI');
  ELSIF TG_OP = 'UPDATE'
        AND NEW.status IN ('approved', 'rejected')
        AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_event := NEW.status;
    v_when := to_char(COALESCE(NEW.reviewed_at, now()) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI');
  ELSE
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(trim(profile.full_name), ''), NULLIF(trim(profile.email), ''), 'the student')
  INTO v_student
  FROM public.profiles profile
  WHERE profile.user_id = NEW.student_id;
  v_student := COALESCE(v_student, 'the student');

  SELECT COALESCE(NULLIF(trim(subject.code), ''), NULLIF(trim(subject.name), ''), 'the subject')
  INTO v_subject
  FROM public.subjects subject
  WHERE subject.id = NEW.subject_id;
  v_subject := COALESCE(v_subject, 'the subject');

  IF NEW.referral_type = 'dropout' THEN
    IF v_event = 'created' THEN
      v_title := 'Dropout case';
      v_source := v_student;
      v_body := v_student || ' was marked inactive in ' || v_subject
        || '. A guidance case is pending; the student must meet the counselor before reinstatement. Submitted '
        || v_when || ' UTC.';
    ELSE
      SELECT COALESCE(NULLIF(trim(profile.full_name), ''), NULLIF(trim(profile.email), ''), 'the guidance counselor')
      INTO v_counselor
      FROM public.profiles profile
      WHERE profile.user_id = COALESCE(NEW.reviewed_by, auth.uid());
      v_counselor := COALESCE(v_counselor, 'the guidance counselor');
      v_source := v_counselor;

      IF v_event = 'approved' THEN
        v_title := 'Reinstatement approved';
        v_body := v_student || ' may return to ' || v_subject || '. Approved by ' || v_counselor
          || '. Decided ' || v_when || ' UTC.';
      ELSIF NEW.reinstatement_requested_at IS NULL THEN
        v_title := 'Dropout case closed';
        v_body := 'The dropout case for ' || v_student || ' in ' || v_subject || ' was closed by ' || v_counselor
          || '. Decided ' || v_when || ' UTC.';
      ELSE
        v_title := 'Reinstatement not approved';
        v_body := 'The reinstatement request for ' || v_student || ' in ' || v_subject
          || ' was not approved by ' || v_counselor || '. Decided ' || v_when || ' UTC.';
      END IF;
    END IF;
  ELSE
    IF v_event = 'created' THEN
      v_title := 'Academic intervention';
      v_source := v_student;
      v_body := 'An academic intervention for ' || v_student || ' in ' || v_subject
        || ' was sent. Status: Pending. Submitted ' || v_when || ' UTC.';
    ELSE
      SELECT COALESCE(NULLIF(trim(profile.full_name), ''), NULLIF(trim(profile.email), ''), 'the guidance counselor')
      INTO v_counselor
      FROM public.profiles profile
      WHERE profile.user_id = COALESCE(NEW.reviewed_by, auth.uid());
      v_counselor := COALESCE(v_counselor, 'the guidance counselor');
      v_source := v_counselor;
      v_title := 'Academic intervention';

      IF v_event = 'approved' THEN
        v_body := 'An academic intervention for ' || v_student || ' in ' || v_subject
          || ' was approved by ' || v_counselor || '. Status: Approved. Decided ' || v_when || ' UTC.';
      ELSE
        v_body := 'An academic intervention for ' || v_student || ' in ' || v_subject
          || ' was not approved by ' || v_counselor || '. Status: Rejected. Decided ' || v_when || ' UTC.';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name, dedupe_key)
  VALUES (
    NEW.instructor_id,
    v_title,
    v_body,
    v_source,
    'counseling-referral-instructor:' || NEW.id::text || ':' || v_event
  )
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_instructor_counseling_referral() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_counselor_counseling_referral()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_student text;
  v_subject text;
  v_instructor text;
  v_when text;
  v_body text;
  v_title text;
  v_event text;
  v_counselor uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_event := 'created';
  ELSIF TG_OP = 'UPDATE'
        AND NEW.reinstatement_requested_at IS DISTINCT FROM OLD.reinstatement_requested_at
        AND NEW.reinstatement_requested_at IS NOT NULL THEN
    v_event := 'reinstatement_requested';
  ELSE
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(trim(profile.full_name), ''), NULLIF(trim(profile.email), ''), 'the student')
  INTO v_student
  FROM public.profiles profile
  WHERE profile.user_id = NEW.student_id;
  v_student := COALESCE(v_student, 'the student');

  SELECT COALESCE(NULLIF(trim(subject.code), ''), NULLIF(trim(subject.name), ''), 'the subject')
  INTO v_subject
  FROM public.subjects subject
  WHERE subject.id = NEW.subject_id;
  v_subject := COALESCE(v_subject, 'the subject');

  SELECT COALESCE(NULLIF(trim(profile.full_name), ''), NULLIF(trim(profile.email), ''), 'the instructor')
  INTO v_instructor
  FROM public.profiles profile
  WHERE profile.user_id = NEW.instructor_id;
  v_instructor := COALESCE(v_instructor, 'the instructor');

  v_when := to_char(COALESCE(NEW.created_at, now()) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI');

  IF NEW.referral_type = 'dropout' THEN
    IF v_event = 'created' THEN
      v_title := 'Dropout case';
      v_body := v_student || ' was marked inactive in ' || v_subject || ' by ' || v_instructor
        || '. A face-to-face guidance meeting is required before reinstatement. Submitted '
        || v_when || ' UTC.';
    ELSE
      v_title := 'Reinstatement request';
      v_body := v_instructor || ' requested reinstatement for ' || v_student || ' in ' || v_subject
        || '. Please meet the student before approving the return.';
    END IF;
  ELSE
    v_title := 'Academic intervention';
    v_body := 'A new academic intervention for ' || v_student || ' in ' || v_subject
      || ' from ' || v_instructor || '. Status: Pending. Submitted ' || v_when || ' UTC.';
  END IF;

  FOR v_counselor IN
    SELECT role_row.user_id
    FROM public.user_roles role_row
    WHERE role_row.role = 'guidance_counselor'::public.app_role
  LOOP
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name, dedupe_key)
    VALUES (
      v_counselor,
      v_title,
      v_body,
      v_instructor,
      'counseling-referral-counselor:' || NEW.id::text || ':' || v_event
    )
    ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_counselor_counseling_referral() FROM PUBLIC, anon, authenticated;

-- Shared parent inbox. Only the counseling_referrals branch changes; the
-- submissions, attendance and predictions branches keep their existing text.
CREATE OR REPLACE FUNCTION public.notify_linked_parents_inbox()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_student uuid;
  v_parent uuid;
  v_title text;
  v_body text;
  v_source text;
  v_subject text;
BEGIN
  IF TG_TABLE_NAME = 'submissions' THEN
    IF NEW.student_id IS NULL OR NEW.score IS NULL THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.score IS NOT NULL THEN
      RETURN NEW;
    END IF;
    v_student := NEW.student_id;
    SELECT activity.title || ' in ' || COALESCE(subject.code, 'a course'),
           COALESCE(NULLIF(trim(profile.full_name), ''), 'the instructor')
    INTO v_body, v_source
    FROM public.activities activity
    LEFT JOIN public.subjects subject ON subject.id = activity.subject_id
    LEFT JOIN public.profiles profile ON profile.user_id = COALESCE(NEW.graded_by, subject.instructor_id)
    WHERE activity.id = NEW.activity_id;
    v_title := 'Grade update for your student';
    v_body := COALESCE(v_body, 'An activity') || ' was graded ' || NEW.score::text || '.';
  ELSIF TG_TABLE_NAME = 'attendance' THEN
    v_student := NEW.student_id;
    SELECT 'Attendance update for your student',
           COALESCE(subject.code, 'A course') || ' on ' || NEW.date::text || ': ' || COALESCE(NEW.status, 'recorded'),
           'EDGE'
    INTO v_title, v_body, v_source
    FROM public.subjects subject
    WHERE subject.id = NEW.subject_id;
  ELSIF TG_TABLE_NAME = 'predictions' THEN
    v_student := NEW.student_id;
    v_title := 'Risk status update for your student';
    v_body := 'Risk classification is now ' || COALESCE(NEW.risk_level, 'updated') || '.';
    v_source := 'EDGE';
    IF TG_OP = 'UPDATE' AND OLD.risk_level IS NOT DISTINCT FROM NEW.risk_level THEN
      RETURN NEW;
    END IF;
  ELSIF TG_TABLE_NAME = 'counseling_referrals' THEN
    v_student := NEW.student_id;

    IF NEW.referral_type = 'dropout' THEN
      SELECT COALESCE(NULLIF(trim(subject.code), ''), NULLIF(trim(subject.name), ''), 'a course')
      INTO v_subject
      FROM public.subjects subject
      WHERE subject.id = NEW.subject_id;
      v_subject := COALESCE(v_subject, 'a course');

      IF TG_OP = 'INSERT' THEN
        v_title := 'Dropout update for your student';
        v_body := 'Your student was marked inactive in ' || v_subject
          || '. A guidance meeting is required before they can return.';
      ELSIF NEW.reinstatement_requested_at IS DISTINCT FROM OLD.reinstatement_requested_at
            AND NEW.reinstatement_requested_at IS NOT NULL THEN
        v_title := 'Reinstatement requested for your student';
        v_body := 'Your student requested to return to ' || v_subject
          || '. The guidance counselor will review after a face-to-face meeting.';
      ELSE
        v_title := 'Reinstatement update for your student';
        v_body := 'Your student''s reinstatement case was '
          || CASE WHEN NEW.status = 'approved' THEN 'approved' ELSE 'not approved' END
          || '.';
      END IF;
    ELSE
      v_title := 'Academic intervention update';
      v_body := 'An academic intervention was ' || COALESCE(NEW.status, 'updated') || ' for your student.';
    END IF;

    v_source := 'EDGE';
  ELSE
    RETURN NEW;
  END IF;

  FOR v_parent IN
    SELECT link.parent_user_id
    FROM public.parent_student_links link
    WHERE link.student_user_id = v_student
      AND link.status = 'approved'
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.user_inbox_notifications notification
      WHERE notification.user_id = v_parent
        AND notification.title = v_title
        AND notification.body = v_body
    ) THEN
      INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
      VALUES (v_parent, v_title, v_body, v_source);
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_linked_parents_inbox() FROM PUBLIC, anon, authenticated;

-- Do not reuse the generic "enrollment approved" inbox for a counselor
-- reinstatement; the dropout notification already covers that event.
CREATE OR REPLACE FUNCTION public.notify_enrollment_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text;
  v_instructor uuid;
  v_student_name text;
  v_instructor_name text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = 'active' AND OLD.status = 'inactive' THEN
    RETURN NEW;
  END IF;

  SELECT subject.code, subject.instructor_id
  INTO v_code, v_instructor
  FROM public.subjects subject
  WHERE subject.id = NEW.subject_id;

  IF NEW.status = 'pending'
     AND v_instructor IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'pending') THEN
    SELECT COALESCE(NULLIF(trim(profile.full_name), ''), 'A student')
    INTO v_student_name
    FROM public.profiles profile
    WHERE profile.user_id = NEW.student_id;

    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES (
      v_instructor,
      'Enrollment request',
      v_student_name || ' requested to enroll in ' || COALESCE(v_code, 'a subject') || '.',
      v_student_name
    );
  ELSIF TG_OP = 'UPDATE'
        AND NEW.status = 'active'
        AND OLD.status IS DISTINCT FROM 'active' THEN
    SELECT COALESCE(NULLIF(trim(profile.full_name), ''), 'the instructor')
    INTO v_instructor_name
    FROM public.profiles profile
    WHERE profile.user_id = v_instructor;

    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES (
      NEW.student_id,
      'Enrollment approved',
      'Your enrollment request for ' || COALESCE(v_code, 'a subject')
        || ' was approved by ' || COALESCE(v_instructor_name, 'the instructor') || '.',
      COALESCE(v_instructor_name, 'the instructor')
    );
  ELSIF TG_OP = 'UPDATE'
        AND NEW.status = 'rejected'
        AND OLD.status IS DISTINCT FROM 'rejected' THEN
    SELECT COALESCE(NULLIF(trim(profile.full_name), ''), 'the instructor')
    INTO v_instructor_name
    FROM public.profiles profile
    WHERE profile.user_id = v_instructor;

    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES (
      NEW.student_id,
      'Enrollment request rejected',
      'Your enrollment request for ' || COALESCE(v_code, 'a subject')
        || ' was rejected by ' || COALESCE(v_instructor_name, 'the instructor') || '.',
      COALESCE(v_instructor_name, 'the instructor')
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_enrollment_status() FROM PUBLIC, anon, authenticated;

-- 6) Backfill existing inactive enrollments without sending notifications ----

DROP TRIGGER IF EXISTS trg_notify_student_counseling_referral ON public.counseling_referrals;
DROP TRIGGER IF EXISTS trg_notify_instructor_counseling_referral ON public.counseling_referrals;
DROP TRIGGER IF EXISTS trg_notify_counselor_counseling_referral ON public.counseling_referrals;
DROP TRIGGER IF EXISTS trg_notify_linked_parents_referrals ON public.counseling_referrals;

INSERT INTO public.counseling_referrals (
  student_id,
  subject_id,
  instructor_id,
  enrollment_id,
  referral_type,
  status,
  recommendation_message
)
SELECT
  enrollment.student_id,
  enrollment.subject_id,
  subject.instructor_id,
  enrollment.id,
  'dropout',
  'pending',
  'Student was marked inactive (dropped out) in '
    || COALESCE(NULLIF(trim(subject.code), ''), NULLIF(trim(subject.name), ''), 'this subject')
    || '. A face-to-face guidance meeting is required before reinstatement.'
FROM public.enrollments enrollment
JOIN public.subjects subject
  ON subject.id = enrollment.subject_id
 AND subject.instructor_id IS NOT NULL
WHERE enrollment.status = 'inactive'
  AND NOT EXISTS (
    SELECT 1
    FROM public.counseling_referrals referral
    WHERE referral.student_id = enrollment.student_id
      AND referral.subject_id = enrollment.subject_id
      AND referral.referral_type = 'dropout'
      AND referral.status = 'pending'
  );

-- 7) Triggers -----------------------------------------------------------------

CREATE TRIGGER trg_notify_student_counseling_referral
AFTER INSERT OR UPDATE OF status, reviewed_by, reinstatement_requested_at
ON public.counseling_referrals
FOR EACH ROW
EXECUTE FUNCTION public.notify_student_counseling_referral();

CREATE TRIGGER trg_notify_instructor_counseling_referral
AFTER INSERT OR UPDATE OF status, reviewed_by
ON public.counseling_referrals
FOR EACH ROW
EXECUTE FUNCTION public.notify_instructor_counseling_referral();

CREATE TRIGGER trg_notify_counselor_counseling_referral
AFTER INSERT OR UPDATE OF reinstatement_requested_at
ON public.counseling_referrals
FOR EACH ROW
EXECUTE FUNCTION public.notify_counselor_counseling_referral();

CREATE TRIGGER trg_notify_linked_parents_referrals
AFTER INSERT OR UPDATE OF status, reinstatement_requested_at
ON public.counseling_referrals
FOR EACH ROW
EXECUTE FUNCTION public.notify_linked_parents_inbox();

DROP TRIGGER IF EXISTS trg_create_dropout_case ON public.enrollments;
CREATE TRIGGER trg_create_dropout_case
AFTER UPDATE OF status ON public.enrollments
FOR EACH ROW
EXECUTE FUNCTION public.create_dropout_case();

DROP TRIGGER IF EXISTS trg_guard_enrollment_reinstatement ON public.enrollments;
CREATE TRIGGER trg_guard_enrollment_reinstatement
BEFORE UPDATE OF status ON public.enrollments
FOR EACH ROW
EXECUTE FUNCTION public.guard_enrollment_reinstatement();

DROP TRIGGER IF EXISTS trg_guard_dropout_approval ON public.counseling_referrals;
CREATE TRIGGER trg_guard_dropout_approval
BEFORE UPDATE OF status ON public.counseling_referrals
FOR EACH ROW
EXECUTE FUNCTION public.guard_dropout_approval();

DROP TRIGGER IF EXISTS trg_apply_dropout_decision ON public.counseling_referrals;
CREATE TRIGGER trg_apply_dropout_decision
AFTER UPDATE OF status ON public.counseling_referrals
FOR EACH ROW
EXECUTE FUNCTION public.apply_dropout_decision();

-- 8) Counselor read access to the linked enrollment --------------------------

DROP POLICY IF EXISTS "Guidance counselors can view referred enrollments" ON public.enrollments;
CREATE POLICY "Guidance counselors can view referred enrollments"
ON public.enrollments
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'guidance_counselor'::public.app_role)
  AND EXISTS (
    SELECT 1
    FROM public.counseling_referrals referral
    WHERE referral.student_id = enrollments.student_id
      AND referral.subject_id = enrollments.subject_id
  )
);
