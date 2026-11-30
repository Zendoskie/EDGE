-- Student-controlled dashboard visibility for linked parents.
-- These are separate from the notify_on_* email switches so that:
--   1) existing parents keep full dashboard access (columns default true), and
--   2) the two email switches that default to false never hide dashboard data.

ALTER TABLE public.parent_notification_preferences
  ADD COLUMN IF NOT EXISTS share_grades boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS share_risk boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS share_attendance boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS share_engagement boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.parent_notification_preferences.share_grades IS
  'When false, the linked parent dashboard hides grades, activities, and averages.';
COMMENT ON COLUMN public.parent_notification_preferences.share_risk IS
  'When false, the linked parent dashboard hides risk status and predictions.';
COMMENT ON COLUMN public.parent_notification_preferences.share_attendance IS
  'When false, the linked parent dashboard hides attendance records and rate.';
COMMENT ON COLUMN public.parent_notification_preferences.share_engagement IS
  'When false, the linked parent dashboard hides platform engagement and time spent.';
