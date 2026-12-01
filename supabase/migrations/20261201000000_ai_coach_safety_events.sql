-- AI Coach safety escalation.
--
-- The chat itself is still browser-local, but a deterministic crisis signal must not
-- disappear with the tab. This table records the minimum needed for a counselor to
-- follow up, and the SECURITY DEFINER RPC notifies counselors/admins in-app.

CREATE TABLE IF NOT EXISTS public.ai_coach_safety_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('crisis', 'personal_crisis', 'motivation')),
  message_excerpt text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged')),
  acknowledged_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_coach_safety_events_open
  ON public.ai_coach_safety_events (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_coach_safety_events_student
  ON public.ai_coach_safety_events (student_id, created_at DESC);

ALTER TABLE public.ai_coach_safety_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students can view own AI Coach safety events" ON public.ai_coach_safety_events;
CREATE POLICY "Students can view own AI Coach safety events"
ON public.ai_coach_safety_events
FOR SELECT
TO authenticated
USING (student_id = auth.uid());

DROP POLICY IF EXISTS "Counselors can view AI Coach safety events" ON public.ai_coach_safety_events;
CREATE POLICY "Counselors can view AI Coach safety events"
ON public.ai_coach_safety_events
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'guidance_counselor'::app_role));

DROP POLICY IF EXISTS "Admins can view AI Coach safety events" ON public.ai_coach_safety_events;
CREATE POLICY "Admins can view AI Coach safety events"
ON public.ai_coach_safety_events
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Counselors can acknowledge AI Coach safety events" ON public.ai_coach_safety_events;
CREATE POLICY "Counselors can acknowledge AI Coach safety events"
ON public.ai_coach_safety_events
FOR UPDATE
TO authenticated
USING (public.has_role(auth.uid(), 'guidance_counselor'::app_role))
WITH CHECK (
  public.has_role(auth.uid(), 'guidance_counselor'::app_role)
  AND status IN ('open', 'acknowledged')
);

REVOKE ALL ON public.ai_coach_safety_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_coach_safety_events TO authenticated;
GRANT UPDATE (status, acknowledged_by, acknowledged_at) ON public.ai_coach_safety_events TO authenticated;

CREATE OR REPLACE FUNCTION public.record_ai_coach_safety_event(
  p_category text,
  p_message text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id uuid := auth.uid();
  v_event_id uuid;
  v_recipient record;
BEGIN
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_category NOT IN ('crisis', 'personal_crisis', 'motivation') THEN
    RAISE EXCEPTION 'invalid_safety_category' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ai_coach_safety_events (student_id, category, message_excerpt)
  VALUES (v_student_id, p_category, left(coalesce(p_message, ''), 500))
  RETURNING id INTO v_event_id;

  -- Notify every counselor and administrator. The in-app notice deliberately does not
  -- repeat the transcript; authorized staff can open the safety-event row instead.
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
      'AI Coach safety concern',
      'A student disclosed a safety concern in AI Coach. Review the safety events queue for follow-up.',
      'AI Coach safety'
    );
  END LOOP;

  RETURN v_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_coach_safety_event(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_ai_coach_safety_event(text, text) TO authenticated;

COMMENT ON TABLE public.ai_coach_safety_events IS
  'Deterministic AI Coach safety signals. Transcripts stay browser-local; this stores a short excerpt for counselor follow-up.';
