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
  target_submission_id: string | null;
  target_attendance_id: string | null;
  applied_at: string | null;
  applied_before: Record<string, unknown> | null;
  applied_after: Record<string, unknown> | null;
  student?: {
    full_name: string | null;
    email: string | null;
    student_id: string | null;
  } | null;
  subject?: { code: string | null; name: string | null } | null;
};

const CORRECTION_SELECT =
  'id, student_id, subject_id, correction_type, record_reference, current_value, proposed_value, evidence_notes, status, review_notes, reviewed_at, created_at, target_submission_id, target_attendance_id, applied_at, applied_before, applied_after, subjects(code, name)';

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

/**
 * Records a review decision through the write-back RPC. Resolving applies the
 * proposed value to the linked submission/attendance row before the status changes.
 */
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

  const { error } = await supabase.rpc('review_record_correction', {
    p_correction_id: correctionId,
    p_status: status,
    p_review_notes: reviewNotes.trim() || undefined,
  });

  if (error) {
    if (error.message.includes('correction_target_required')) {
      throw new Error(
        'This request is not linked to a specific record yet, so it cannot be resolved. Ask the student to resubmit using the record picker.',
      );
    }
    if (error.message.includes('correction_value_invalid')) {
      throw new Error('The proposed value is not a valid score or attendance status.');
    }
    if (error.message.includes('correction_value_out_of_range')) {
      throw new Error('The proposed score is outside the range allowed for this assessment.');
    }
    if (error.message.includes('correction_target_subject_mismatch')) {
      throw new Error('The linked record does not belong to the subject on this request.');
    }
    throw error;
  }
}
