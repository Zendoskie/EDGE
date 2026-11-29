-- Fixes for parent_notification_preferences:
--   1) upserts need a unique key on parent_link_id
--   2) students need an INSERT policy so the first save works

ALTER TABLE public.parent_notification_preferences
  DROP CONSTRAINT IF EXISTS parent_notification_preferences_parent_link_id_key;

ALTER TABLE public.parent_notification_preferences
  ADD CONSTRAINT parent_notification_preferences_parent_link_id_key UNIQUE (parent_link_id);

DROP POLICY IF EXISTS "Students can insert own notification preferences" ON public.parent_notification_preferences;
CREATE POLICY "Students can insert own notification preferences"
ON public.parent_notification_preferences
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.parent_student_links l
    WHERE l.student_user_id = auth.uid()
      AND l.id = parent_notification_preferences.parent_link_id
  )
);
