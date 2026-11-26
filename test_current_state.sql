-- Test 1: Check if parent registration requests have ID paths stored
SELECT 
  id, 
  email, 
  student_id, 
  id_front_path, 
  id_back_path, 
  status,
  submitted_at
FROM public.parent_registration_requests 
ORDER BY submitted_at DESC 
LIMIT 5;

-- Test 2: Check recent parent registrations with their IDs
SELECT 
  pr.id as request_id,
  pr.full_name as parent_name,
  pr.email,
  pr.student_id,
  pr.id_front_path,
  pr.id_back_path,
  pr.status,
  pr.submitted_at,
  pr.completed_at,
  pr.id_verified_at,
  -- Check if there's a parent-student link
  (SELECT status FROM public.parent_student_links WHERE parent_user_id = pr.parent_user_id LIMIT 1) as link_status
FROM public.parent_registration_requests pr
WHERE pr.status IN ('pending_admin', 'approved', 'pending')
ORDER BY pr.submitted_at DESC
LIMIT 10;