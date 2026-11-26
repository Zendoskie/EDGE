-- Rename user-facing wording from "Counseling referral" to "Academic intervention"
-- in database-generated inbox notifications, and backfill existing inbox rows.
--
-- Scope: display text only. No tables, columns, policies, identifiers, routes,
-- dedupe keys, or workflow behavior are changed.

-- 1) Update the notification function bodies that generate inbox text.
--    Replacing on the live definition keeps each function's original signature,
--    security settings, and search_path intact.
DO $$
DECLARE
  r record;
  v_def text;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'notify_student_counseling_referral',
        'notify_instructor_counseling_referral',
        'notify_counselor_counseling_referral',
        'notify_linked_parents_inbox'
      )
  LOOP
    v_def := pg_get_functiondef(r.oid);
    -- Order matters: fix the "a"/"A" article first so it becomes "an"/"An".
    v_def := replace(v_def, 'A counseling referral', 'An academic intervention');
    v_def := replace(v_def, 'a counseling referral', 'an academic intervention');
    v_def := replace(v_def, 'Counseling referral', 'Academic intervention');
    v_def := replace(v_def, 'counseling referral', 'academic intervention');
    EXECUTE v_def;
  END LOOP;
END
$$;

-- 2) Backfill existing inbox notifications so historical rows use the new wording.
UPDATE public.user_inbox_notifications
SET
  title = replace(replace(replace(replace(
    title,
    'A counseling referral', 'An academic intervention'),
    'a counseling referral', 'an academic intervention'),
    'Counseling referral', 'Academic intervention'),
    'counseling referral', 'academic intervention'),
  body = replace(replace(replace(replace(
    body,
    'A counseling referral', 'An academic intervention'),
    'a counseling referral', 'an academic intervention'),
    'Counseling referral', 'Academic intervention'),
    'counseling referral', 'academic intervention')
WHERE title ILIKE '%counseling referral%'
   OR body ILIKE '%counseling referral%';
