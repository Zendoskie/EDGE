import { supabase } from '@/integrations/supabase/client';

export type CorrectionStatus = 'pending' | 'under_review' | 'resolved' | 'rejected';

export type CorrectionReviewRow = {
  id: string;
  student_id: string;
  subject_id: string | null;
  correction_type: 'grade' | 'attendance' | 'score' | 'other' | string;
  record_reference: string;
  current_value: string;
  proposed_value: string;
  evidence_notes: string | null;
  status: CorrectionStatus | string;
  review_notes: string | null;
  reviewed_at: string | null;
  created_at: string | null;
  student?: {
    full_name: string | null;
    email: string | null;
    student_id: string | null;
  } | null;
  subject?: { code: string | null; name: string | null } | null;
};

const CORRECTION_SELECT =
  'id, student_id, subject_id, correction_type, record_reference, current_value, proposed_value, evidence_notes, status, review_notes, reviewed_at, created_at, subjects(code, name)';

/**
 * Lists correction requests visible to the signed-in reviewer.
 * RLS scopes instructors to their own subjects and counselors to all rows.
 */
export async function listCorrectionsForReview(): Promise<CorrectionReviewRow[]> {
  const { data, error } = await supabase
    .from('academic_record_corrections')
    .select(CORRECTION_SELECT)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) throw error;

  const rows = (data ?? []) as unknown as CorrectionReviewRow[];
  const studentIds = Array.from(new Set(rows.map((r) => r.student_id).filter(Boolean)));
  const studentMap = new Map<string, NonNullable<CorrectionReviewRow['student']>>();

  if (studentIds.length > 0) {
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('user_id, full_name, email, student_id')
      .in('user_id', studentIds);
    if (profilesError) throw profilesError;
    for (const p of profiles ?? []) {
      if (p.user_id) {
        studentMap.set(p.user_id, {
          full_name: p.full_name ?? null,
          email: p.email ?? null,
          student_id: p.student_id ?? null,
        });
      }
    }
  }

  return rows.map((r) => ({
    ...r,
    student: studentMap.get(r.student_id) ?? null,
  }));
}

/** Records a review decision. RLS restricts this to instructors/counselors. */
export async function reviewRecordCorrection({
  correctionId,
  status,
  reviewNotes,
}: {
  correctionId: string;
  status: Exclude<CorrectionStatus, 'pending'>;
  reviewNotes: string;
}): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.id) throw new Error('Authentication required');

  const { error } = await supabase
    .from('academic_record_corrections')
    .update({
      status,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      review_notes: reviewNotes.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', correctionId);

  if (error) throw error;
}
