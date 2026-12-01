-- Enforce the student's dashboard sharing switches in RLS.
--
-- The switches already existed in parent_notification_preferences and were applied only
-- by the parent dashboard frontend. A parent could still read hidden data directly
-- through the API. This migration makes the same switches decide row visibility for
-- grades, risk, attendance, and engagement.

CREATE OR REPLACE FUNCTION public.parent_can_view(p_student_id uuid, p_scope text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.parent_student_links l
    JOIN public.profiles pp ON pp.user_id = l.parent_user_id
    LEFT JOIN public.parent_notification_preferences pref
      ON pref.parent_link_id = l.id
    WHERE l.parent_user_id = auth.uid()
      AND l.student_user_id = p_student_id
      AND l.status = 'approved'
      AND pp.account_status = 'approved'
      AND CASE lower(COALESCE(p_scope, ''))
        WHEN 'grades' THEN COALESCE(pref.share_grades, true)
        WHEN 'risk' THEN COALESCE(pref.share_risk, true)
        WHEN 'attendance' THEN COALESCE(pref.share_attendance, true)
        WHEN 'engagement' THEN COALESCE(pref.share_engagement, true)
        ELSE false
      END
  );
$function$;

REVOKE ALL ON FUNCTION public.parent_can_view(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.parent_can_view(uuid, text)
  TO authenticated, anon, authenticator;

-- Attendance -----------------------------------------------------------------
DROP POLICY IF EXISTS "Parents can view approved student attendance" ON public.attendance;
CREATE POLICY "Parents can view approved student attendance"
  ON public.attendance FOR SELECT TO authenticated
  USING (public.parent_can_view(attendance.student_id, 'attendance'));

-- Grades ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Parents can view approved student submissions" ON public.submissions;
CREATE POLICY "Parents can view approved student submissions"
  ON public.submissions FOR SELECT TO authenticated
  USING (public.parent_can_view(submissions.student_id, 'grades'));

DROP POLICY IF EXISTS "Parents can view linked student final grades" ON public.final_grade_releases;
CREATE POLICY "Parents can view linked student final grades"
  ON public.final_grade_releases FOR SELECT TO authenticated
  USING (public.parent_can_view(final_grade_releases.student_id, 'grades'));

-- Risk -----------------------------------------------------------------------
DROP POLICY IF EXISTS "Parents can view approved student predictions" ON public.predictions;
CREATE POLICY "Parents can view approved student predictions"
  ON public.predictions FOR SELECT TO authenticated
  USING (public.parent_can_view(predictions.student_id, 'risk'));

-- Engagement -----------------------------------------------------------------
DROP POLICY IF EXISTS "Parents view linked student engagement summary" ON public.student_engagement_summary;
CREATE POLICY "Parents view linked student engagement summary"
  ON public.student_engagement_summary FOR SELECT TO authenticated
  USING (public.parent_can_view(student_engagement_summary.student_id, 'engagement'));

DROP POLICY IF EXISTS "Parents view linked student engagement alerts" ON public.engagement_alerts;
CREATE POLICY "Parents view linked student engagement alerts"
  ON public.engagement_alerts FOR SELECT TO authenticated
  USING (public.parent_can_view(engagement_alerts.student_id, 'engagement'));

DROP POLICY IF EXISTS "Parents view linked student daily time" ON public.student_daily_time;
CREATE POLICY "Parents view linked student daily time"
  ON public.student_daily_time FOR SELECT TO authenticated
  USING (public.parent_can_view(student_daily_time.student_id, 'engagement'));

COMMENT ON FUNCTION public.parent_can_view(uuid, text) IS
  'True when the caller is an active parent of the student and the student still shares the requested scope (grades, risk, attendance, engagement).';
