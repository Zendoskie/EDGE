-- Automatic academic-risk referral when a student becomes Crucial.
--
-- Manual instructor referrals remain the default. This trigger closes the audit gap
-- where a critical risk result produced no counselor follow-up at all.

CREATE OR REPLACE FUNCTION public.auto_create_critical_referral()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_instructor_id uuid;
  v_subject_code text;
  v_referral_id uuid;
  v_recipient record;
BEGIN
  IF NEW.risk_level <> 'critical' THEN
    RETURN NEW;
  END IF;

  -- Only create on the transition into critical, not on every recalculation.
  IF TG_OP = 'UPDATE' AND OLD.risk_level = 'critical' THEN
    RETURN NEW;
  END IF;

  SELECT s.instructor_id, s.code
  INTO v_instructor_id, v_subject_code
  FROM public.subjects s
  WHERE s.id = NEW.subject_id;

  IF v_instructor_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- One open referral per student+subject is enough.
  IF EXISTS (
    SELECT 1
    FROM public.counseling_referrals r
    WHERE r.student_id = NEW.student_id
      AND r.subject_id = NEW.subject_id
      AND r.status = 'pending'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.counseling_referrals (
    student_id,
    subject_id,
    instructor_id,
    prediction_id,
    referral_type,
    initiated_by,
    recommendation_message,
    status
  )
  VALUES (
    NEW.student_id,
    NEW.subject_id,
    v_instructor_id,
    NEW.id,
    'academic_risk',
    'instructor',
    'Automatic referral: risk analysis classified this student as Crucial.',
    'pending'
  )
  RETURNING id INTO v_referral_id;

  FOR v_recipient IN
    SELECT ur.user_id
    FROM public.user_roles ur
    WHERE ur.role IN ('guidance_counselor'::app_role, 'admin'::app_role)
  LOOP
    INSERT INTO public.user_inbox_notifications (
      user_id,
      title,
      body,
      source_name
    )
    VALUES (
      v_recipient.user_id,
      'Automatic Crucial referral',
      'A student in ' || COALESCE(v_subject_code, 'a subject') ||
        ' was classified Crucial. A counseling referral is waiting for review.',
      'EDGE Risk Analysis'
    );
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_create_critical_referral ON public.predictions;
CREATE TRIGGER trg_auto_create_critical_referral
AFTER INSERT OR UPDATE OF risk_level ON public.predictions
FOR EACH ROW
EXECUTE FUNCTION public.auto_create_critical_referral();

COMMENT ON FUNCTION public.auto_create_critical_referral() IS
  'Creates one pending academic-risk referral when a prediction first becomes critical.';
