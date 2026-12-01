import { supabase } from '@/integrations/supabase/client';

export type CorrectionType = 'grade' | 'attendance' | 'score' | 'other';

export type SubmitRecordCorrectionInput = {
  subjectId?: string;
  correctionType: CorrectionType;
  recordReference: string;
  currentValue: string;
  proposedValue: string;
  evidenceNotes?: string;
  targetSubmissionId?: string;
  targetAttendanceId?: string;
};

/**
 * Submits an academic record correction request for the signed-in student.
 * RLS on academic_record_corrections enforces student_id = auth.uid().
 */
export async function submitRecordCorrection({
  subjectId,
  correctionType,
  recordReference,
  currentValue,
  proposedValue,
  evidenceNotes,
  targetSubmissionId,
  targetAttendanceId,
}: SubmitRecordCorrectionInput): Promise<{ id: string; status: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.id) throw new Error('Authentication required');

  const { data, error } = await supabase
    .from('academic_record_corrections')
    .insert({
      student_id: user.id,
      subject_id: subjectId || null,
      correction_type: correctionType,
      record_reference: recordReference,
      current_value: currentValue,
      proposed_value: proposedValue,
      evidence_notes: evidenceNotes?.trim() || 'Student-submitted correction request.',
      status: 'pending',
      target_submission_id: targetSubmissionId || null,
      target_attendance_id: targetAttendanceId || null,
    })
    .select('id, status')
    .single();

  if (error) throw error;
  return { id: data.id, status: data.status };
}
