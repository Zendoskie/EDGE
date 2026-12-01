-- Let a student revoke an already-approved parent/guardian link.
--
-- Before this, a student could approve or reject a request but had no way to withdraw
-- access afterwards. A revoked link immediately stops every parent_has_active_link and
-- parent_can_view check because both only accept status = 'approved'.

ALTER TABLE public.parent_student_links
  DROP CONSTRAINT IF EXISTS parent_student_links_status_check;
ALTER TABLE public.parent_student_links
  ADD CONSTRAINT parent_student_links_status_check
  CHECK (status IN (
    'pending', 'pending_admin', 'pending_verification',
    'approved', 'rejected', 'admin_rejected', 'revoked'
  ));

ALTER TABLE public.parent_link_request_history
  DROP CONSTRAINT IF EXISTS parent_link_request_history_status_check;
ALTER TABLE public.parent_link_request_history
  ADD CONSTRAINT parent_link_request_history_status_check
  CHECK (status IN (
    'pending', 'pending_admin', 'pending_verification',
    'approved', 'rejected', 'admin_rejected', 'revoked'
  ));

CREATE OR REPLACE FUNCTION public.log_parent_link_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_admin_stage boolean := NEW.status IN ('approved', 'admin_rejected') AND NEW.admin_decided_at IS NOT NULL;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.decided_at IS NOT DISTINCT FROM OLD.decided_at
     AND NEW.admin_decided_at IS NOT DISTINCT FROM OLD.admin_decided_at THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.parent_link_request_history (
    link_id,
    parent_user_id,
    student_user_id,
    status,
    requested_at,
    decided_at,
    decided_by,
    note
  )
  VALUES (
    NEW.id,
    NEW.parent_user_id,
    NEW.student_user_id,
    NEW.status,
    NEW.requested_at,
    CASE WHEN v_admin_stage THEN NEW.admin_decided_at ELSE NEW.decided_at END,
    CASE WHEN v_admin_stage THEN NEW.admin_decided_by ELSE NEW.decided_by END,
    CASE
      WHEN TG_OP = 'INSERT' THEN 'Request created; awaiting student approval'
      WHEN NEW.status = 'pending' THEN 'Request re-submitted; awaiting student approval'
      WHEN NEW.status = 'pending_admin' THEN 'Approved by student; awaiting administrator approval'
      WHEN NEW.status = 'rejected' THEN 'Rejected by student'
      WHEN NEW.status = 'approved' THEN 'Approved by administrator; access active'
      WHEN NEW.status = 'admin_rejected' THEN 'Rejected by administrator'
      WHEN NEW.status = 'revoked' THEN 'Access revoked by student'
      ELSE NULL
    END
  );
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.notify_parent_link_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_parent_name text;
  v_parent_email text;
  v_student_name text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(trim(p.full_name), ''), p.email), p.email
  INTO v_parent_name, v_parent_email
  FROM public.profiles p
  WHERE p.user_id = NEW.parent_user_id;

  SELECT COALESCE(NULLIF(trim(p.full_name), ''), p.email)
  INTO v_student_name
  FROM public.profiles p
  WHERE p.user_id = NEW.student_user_id;

  v_parent_name := COALESCE(v_parent_name, 'A parent/guardian');
  v_student_name := COALESCE(v_student_name, 'the student');

  IF NEW.status = 'pending' THEN
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES (
      NEW.student_user_id,
      'Parent Access Request',
      format(
        '%s (%s) is requesting parent/guardian access to your academic records. Open Parent Access Requests to approve or reject.',
        v_parent_name,
        COALESCE(v_parent_email, 'no email')
      ),
      v_parent_name
    );

  ELSIF NEW.status = 'pending_admin' THEN
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    SELECT
      ur.user_id,
      'Parent/Guardian request awaiting approval',
      format(
        '%s approved the parent/guardian request from %s (%s). Review it in Admin Approvals.',
        v_student_name,
        v_parent_name,
        COALESCE(v_parent_email, 'no email')
      ),
      v_student_name
    FROM public.user_roles ur
    WHERE ur.role = 'admin'::public.app_role;

  ELSIF NEW.status = 'approved' AND TG_OP = 'UPDATE' AND OLD.status = 'pending_admin' THEN
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES
      (
        NEW.parent_user_id,
        'Parent/Guardian access approved',
        format('An administrator approved your access to %s''s academic records. Your parent account is now active.', v_student_name),
        'EDGE Administrator'
      ),
      (
        NEW.student_user_id,
        'Parent/Guardian access activated',
        format('An administrator approved %s''s access to your academic records.', v_parent_name),
        'EDGE Administrator'
      );

  ELSIF NEW.status = 'admin_rejected' THEN
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES
      (
        NEW.parent_user_id,
        'Parent/Guardian request rejected',
        format('An administrator did not approve your request to access %s''s academic records.', v_student_name),
        'EDGE Administrator'
      ),
      (
        NEW.student_user_id,
        'Parent/Guardian request rejected by administrator',
        format('An administrator rejected %s''s request to access your academic records.', v_parent_name),
        'EDGE Administrator'
      );

  ELSIF NEW.status = 'revoked' THEN
    INSERT INTO public.user_inbox_notifications (user_id, title, body, source_name)
    VALUES
      (
        NEW.parent_user_id,
        'Parent/Guardian access revoked',
        format('%s revoked your access to their academic records. You can no longer view their dashboard data.', v_student_name),
        v_student_name
      ),
      (
        NEW.student_user_id,
        'Parent/Guardian access revoked',
        format('You revoked %s''s access to your academic records.', v_parent_name),
        v_student_name
      );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.student_revoke_parent_link(p_link_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_link public.parent_student_links%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_link
  FROM public.parent_student_links
  WHERE id = p_link_id
  FOR UPDATE;

  IF NOT FOUND OR v_link.student_user_id <> v_uid THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_link.status <> 'approved' THEN
    RAISE EXCEPTION 'link_not_active' USING ERRCODE = '55000';
  END IF;

  UPDATE public.parent_student_links
  SET status = 'revoked',
      decided_at = now(),
      decided_by = v_uid
  WHERE id = p_link_id;

  RETURN 'revoked';
END;
$function$;

REVOKE ALL ON FUNCTION public.student_revoke_parent_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_revoke_parent_link(uuid) TO authenticated;

COMMENT ON FUNCTION public.student_revoke_parent_link(uuid) IS
  'Student withdraws an approved parent/guardian link. The parent loses all linked-data access immediately.';
