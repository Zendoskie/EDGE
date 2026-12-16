-- A new inactive event must own a fresh dropout case.
--
-- create_dropout_case() used to return early whenever any pending dropout case
-- existed for the same student + subject. Because the trigger only runs on the
-- transition into 'inactive', a pending case present at that moment can only be
-- left over from an earlier inactive period (for example after the enrollment
-- was removed and re-added, or reactivated out of band). That early return kept
-- showing the old case, its old timestamp, remarks and reinstatement request.
--
-- The open case is now reopened for the new event (same row, reset lifecycle
-- fields and a fresh timestamp) instead of being reused as-is. Completed
-- (approved/rejected) cases are never touched, so case history is preserved.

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
  v_message text;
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

  v_message := 'Student was marked inactive (dropped out) in '
    || COALESCE(NULLIF(trim(v_code), ''), NULLIF(trim(v_name), ''), 'this subject')
    || '. A face-to-face guidance meeting is required before reinstatement.';

  -- Reopen the one open case for this new inactive event and clear every piece
  -- of state that belonged to the previous cycle.
  UPDATE public.counseling_referrals
  SET enrollment_id = NEW.id,
      instructor_id = v_instructor,
      created_at = now(),
      reviewed_at = NULL,
      reviewed_by = NULL,
      counselor_remarks = NULL,
      reinstatement_requested_at = NULL,
      recommendation_message = v_message
  WHERE id = (
    SELECT referral.id
    FROM public.counseling_referrals referral
    WHERE referral.student_id = NEW.student_id
      AND referral.subject_id = NEW.subject_id
      AND referral.referral_type = 'dropout'
      AND referral.status = 'pending'
    ORDER BY referral.created_at DESC, referral.id DESC
    LIMIT 1
  );

  IF FOUND THEN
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
    v_message
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.create_dropout_case() FROM PUBLIC, anon, authenticated;

-- Reopening the open case clears reinstatement_requested_at, which fires the
-- parent inbox trigger. Only a real status change is a decision; without this
-- guard parents would be told the case was "not approved" when nothing was
-- decided. Body copied from 20261127090000_dropout_reinstatement_workflow.sql;
-- only the dropout branch of counseling_referrals changes.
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
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        v_title := 'Reinstatement update for your student';
        v_body := 'Your student''s reinstatement case was '
          || CASE WHEN NEW.status = 'approved' THEN 'approved' ELSE 'not approved' END
          || '.';
      ELSE
        RETURN NEW;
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
