# Test: Parent ID Flow Verification

## Step 1: Check if ID paths are being stored

1. **Register a new parent account** with ID upload
2. **Check the database**:
   ```sql
   SELECT id, email, student_id, id_front_path, id_back_path, status 
   FROM public.parent_registration_requests 
   ORDER BY submitted_at DESC 
   LIMIT 1;
   ```

Expected result: `id_front_path` and `id_back_path` should be NULL (if migration not applied) or have paths (if migration applied).

## Step 2: What the admin sees

The admin interface (`ParentGuardianRequestsCard.tsx`) shows IDs when:
- Request has `id_front_path` or `id_back_path`
- AND request is `completed` (parent finished 2nd registration)
- AND ID is not yet verified (`id_verified_at IS NULL`)

## Step 3: Immediate Workaround

Since the SQL migration isn't applied yet, the current workflow is:

1. Parent registers (ID uploaded to storage but not linked in database)
2. Student approves
3. Admin approves WITHOUT seeing ID
4. Parent completes 2nd registration
5. **NOW ID paths are stored**
6. Admin can verify ID

## Step 4: Fix (Apply Migration)

Apply the SQL migration `fix_parent_id_upload.sql` to:
- Store ID paths immediately when parent first registers
- Allow admin to see IDs BEFORE approving invitation

## Current Blockers:

1. ✅ Frontend: Uploads ID images
2. ✅ Storage: Stores images in bucket
3. ❌ Database: Doesn't store paths (migration not applied)
4. ❌ Admin: Can't see IDs

## Quick Test:

After applying the migration, register a parent and check:
```sql
SELECT id_front_path, id_back_path FROM parent_registration_requests WHERE email = 'parent@example.com';
```

Should return: `id_front_path: 'parent/UUID/front.jpg'`, `id_back_path: 'parent/UUID/back.jpg'`