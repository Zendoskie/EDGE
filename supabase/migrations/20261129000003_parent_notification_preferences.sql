-- Enhanced Parent Notification Controls: Student-preference-based notifications

-- 1) Create the parent_notification_preferences table
CREATE TABLE IF NOT EXISTS public.parent_notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_link_id uuid NOT NULL REFERENCES public.parent_student_links(id) ON DELETE CASCADE,
  notify_on_grade_posted boolean NOT NULL DEFAULT true,
  notify_on_risk_change boolean NOT NULL DEFAULT true,
  notify_on_attendance_low boolean NOT NULL DEFAULT false,
  notify_on_engagement_drop boolean NOT NULL DEFAULT false,
  notify_on_referral_created boolean NOT NULL DEFAULT true,
  notify_on_final_grade_released boolean NOT NULL DEFAULT true,
  digest_frequency text NOT NULL DEFAULT 'daily'
    CHECK (digest_frequency IN ('immediate', 'daily', 'weekly')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.parent_notification_preferences ENABLE ROW LEVEL SECURITY;

-- 2) RLS: Students can view their own preferences (via their links)
DROP POLICY IF EXISTS "Students can view own notification preferences" ON public.parent_notification_preferences;
CREATE POLICY "Students can view own notification preferences"
ON public.parent_notification_preferences
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.parent_student_links l
    WHERE l.student_user_id = auth.uid()
      AND l.id = parent_notification_preferences.parent_link_id
  )
);

-- 3) RLS: Students can update their own preferences
DROP POLICY IF EXISTS "Students can update own notification preferences" ON public.parent_notification_preferences;
CREATE POLICY "Students can update own notification preferences"
ON public.parent_notification_preferences
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.parent_student_links l
    WHERE l.student_user_id = auth.uid()
      AND l.id = parent_notification_preferences.parent_link_id
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.parent_student_links l
    WHERE l.student_user_id = auth.uid()
      AND l.id = parent_notification_preferences.parent_link_id
  )
);

-- 4) RLS: Parents can view their own preferences
DROP POLICY IF EXISTS "Parents can view own notification preferences" ON public.parent_notification_preferences;
CREATE POLICY "Parents can view own notification preferences"
ON public.parent_notification_preferences
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.parent_student_links l
    WHERE l.parent_user_id = auth.uid()
      AND l.id = parent_notification_preferences.parent_link_id
  )
);