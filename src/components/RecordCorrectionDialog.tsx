import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { submitRecordCorrection, type CorrectionType } from '@/lib/record-corrections';

type SubjectOption = {
  id: string;
  code: string;
  name: string | null;
};

type TargetOption = {
  id: string;
  label: string;
  reference: string;
  currentValue: string;
};

export function RecordCorrectionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [subjectOptions, setSubjectOptions] = useState<SubjectOption[]>([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [correctionType, setCorrectionType] = useState<CorrectionType>('grade');
  const [targetOptions, setTargetOptions] = useState<TargetOption[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [targetSubmissionId, setTargetSubmissionId] = useState('');
  const [targetAttendanceId, setTargetAttendanceId] = useState('');
  const [recordReference, setRecordReference] = useState('');
  const [currentValue, setCurrentValue] = useState('');
  const [proposedValue, setProposedValue] = useState('');
  const [evidenceNotes, setEvidenceNotes] = useState('');

  useEffect(() => {
    if (!open || !user?.id) return;
    let cancelled = false;

    const load = async () => {
      setLoadingSubjects(true);
      try {
        const { data: enrollments, error: enrollError } = await supabase
          .from('enrollments')
          .select('subject_id')
          .eq('student_id', user.id)
          .eq('status', 'active');
        if (enrollError) throw enrollError;

        const subjectIds = (enrollments ?? [])
          .map((e) => e.subject_id)
          .filter((id): id is string => Boolean(id));

        if (subjectIds.length === 0) {
          if (!cancelled) {
            setSubjectOptions([]);
            setSelectedSubjectId('');
          }
          return;
        }

        const { data: subjects, error: subjectsError } = await supabase
          .from('subjects')
          .select('id, code, name')
          .in('id', subjectIds);
        if (subjectsError) throw subjectsError;

        if (cancelled) return;
        const formatted = (subjects ?? []).map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name ?? null,
        }));
        setSubjectOptions(formatted);
        setSelectedSubjectId((prev) => prev || formatted[0]?.id || '');
      } catch (e) {
        console.error('Failed to load subjects for correction dialog:', e);
        if (!cancelled) toast.error('Could not load your subjects');
      } finally {
        if (!cancelled) setLoadingSubjects(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, user?.id]);

  const needsLinkedRecord = correctionType !== 'other';

  // Load the student's own records so the reviewer can apply the correction to the
  // exact row instead of guessing from free text.
  useEffect(() => {
    setTargetSubmissionId('');
    setTargetAttendanceId('');
    setTargetOptions([]);
    setRecordReference('');
    setCurrentValue('');
    setProposedValue('');

    if (!open || !user?.id || !selectedSubjectId || !needsLinkedRecord) return;
    let cancelled = false;

    const load = async () => {
      setLoadingTargets(true);
      try {
        if (correctionType === 'attendance') {
          const { data, error } = await supabase
            .from('attendance')
            .select('id, date, status, subject_id')
            .eq('student_id', user.id)
            .eq('subject_id', selectedSubjectId)
            .order('date', { ascending: false })
            .limit(100);
          if (error) throw error;

          if (cancelled) return;
          setTargetOptions(
            (data ?? []).map((row) => ({
              id: row.id,
              label: `${row.date} · ${row.status}`,
              reference: `Attendance ${row.date}`,
              currentValue: row.status,
            })),
          );
        } else {
          const { data, error } = await (supabase as any)
            .from('submissions')
            .select('id, score, activity_id, activities!inner(id, title, max_score, subject_id)')
            .eq('student_id', user.id)
            .eq('activities.subject_id', selectedSubjectId)
            .order('submitted_at', { ascending: false })
            .limit(100);
          if (error) throw error;

          if (cancelled) return;
          setTargetOptions(
            ((data ?? []) as Array<{
              id: string;
              score: number | null;
              activities: { title: string; max_score: number } | null;
            }>).map((row) => {
              const max = row.activities?.max_score ?? 100;
              return {
                id: row.id,
                label: `${row.activities?.title ?? 'Assessment'} · ${
                  row.score == null ? 'ungraded' : `${row.score}/${max}`
                }`,
                reference: row.activities?.title ?? 'Assessment',
                currentValue: row.score == null ? `Ungraded / ${max}` : `${row.score}/${max}`,
              };
            }),
          );
        }
      } catch (e) {
        console.error('Failed to load correction targets:', e);
        if (!cancelled) toast.error('Could not load your records for this subject');
      } finally {
        if (!cancelled) setLoadingTargets(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, user?.id, selectedSubjectId, correctionType, needsLinkedRecord]);

  const selectTarget = (targetId: string) => {
    const option = targetOptions.find((t) => t.id === targetId);
    if (!option) return;
    setRecordReference(option.reference);
    setCurrentValue(option.currentValue);
    if (correctionType === 'attendance') {
      setTargetAttendanceId(targetId);
      setTargetSubmissionId('');
    } else {
      setTargetSubmissionId(targetId);
      setTargetAttendanceId('');
    }
  };

  const canSubmit = useMemo(() => {
    if (!selectedSubjectId) return false;
    if (needsLinkedRecord && !targetSubmissionId && !targetAttendanceId) return false;
    return (
      recordReference.trim().length > 0 &&
      currentValue.trim().length > 0 &&
      proposedValue.trim().length > 0
    );
  }, [
    selectedSubjectId,
    needsLinkedRecord,
    targetSubmissionId,
    targetAttendanceId,
    recordReference,
    currentValue,
    proposedValue,
  ]);

  const submitMutation = useMutation({
    mutationFn: async () =>
      submitRecordCorrection({
        subjectId: selectedSubjectId || undefined,
        correctionType,
        recordReference: recordReference.trim(),
        currentValue: currentValue.trim(),
        proposedValue: proposedValue.trim(),
        evidenceNotes,
        targetSubmissionId: targetSubmissionId || undefined,
        targetAttendanceId: targetAttendanceId || undefined,
      }),
    onSuccess: () => {
      toast.success('Correction request submitted. An instructor or counselor will review it.');
      void queryClient.invalidateQueries({ queryKey: ['student-record-corrections', user?.id] });
      setTargetSubmissionId('');
      setTargetAttendanceId('');
      setRecordReference('');
      setCurrentValue('');
      setProposedValue('');
      setEvidenceNotes('');
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message || 'Could not submit your correction request'),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Request Academic Record Correction</DialogTitle>
          <DialogDescription>
            Choose the exact record that is wrong and enter the accurate value. A reviewer
            applies the change only after approving your request.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label>Correction type</Label>
            <Select
              value={correctionType}
              onValueChange={(v) => setCorrectionType(v as CorrectionType)}
              disabled={submitMutation.isPending}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="grade">Grade</SelectItem>
                <SelectItem value="attendance">Attendance record</SelectItem>
                <SelectItem value="score">Score / assessment</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="correction-subject">Subject</Label>
            <Select
              value={selectedSubjectId}
              onValueChange={setSelectedSubjectId}
              disabled={loadingSubjects || submitMutation.isPending || subjectOptions.length === 0}
            >
              <SelectTrigger id="correction-subject" className="w-full">
                <SelectValue
                  placeholder={loadingSubjects ? 'Loading subjects...' : 'Select a subject'}
                />
              </SelectTrigger>
              <SelectContent>
                {subjectOptions.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.code}
                    {s.name ? ` - ${s.name}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!loadingSubjects && subjectOptions.length === 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                You have no active enrollments, so there is no subject to attach this to.
              </p>
            )}
          </div>

          {needsLinkedRecord ? (
            <div>
              <Label htmlFor="correction-target">Record to correct</Label>
              <Select
                value={targetAttendanceId || targetSubmissionId}
                onValueChange={selectTarget}
                disabled={loadingTargets || submitMutation.isPending || targetOptions.length === 0}
              >
                <SelectTrigger id="correction-target" className="w-full">
                  <SelectValue
                    placeholder={loadingTargets ? 'Loading your records...' : 'Select the record'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {targetOptions.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!loadingTargets && targetOptions.length === 0 && selectedSubjectId ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  No {correctionType === 'attendance' ? 'attendance' : 'graded'} records were found
                  for this subject.
                </p>
              ) : null}
            </div>
          ) : null}

          <div>
            <Label htmlFor="correction-reference">Record reference</Label>
            <Input
              id="correction-reference"
              value={recordReference}
              onChange={(e) => setRecordReference(e.target.value)}
              placeholder='e.g. "Quiz 1 - Math 101" or "Attendance 2026-11-15"'
            />
          </div>

          <div>
            <Label htmlFor="correction-current">Current value in the system</Label>
            <Input
              id="correction-current"
              value={currentValue}
              onChange={(e) => setCurrentValue(e.target.value)}
              placeholder='e.g. "72/100", "Absent", "2.5"'
            />
          </div>

          <div>
            <Label htmlFor="correction-proposed">Correct value</Label>
            <Input
              id="correction-proposed"
              value={proposedValue}
              onChange={(e) => setProposedValue(e.target.value)}
              placeholder={
                correctionType === 'attendance'
                  ? 'present / absent / late / excused'
                  : 'e.g. "88/100", "88", "2.0"'
              }
            />
          </div>

          <div>
            <Label htmlFor="correction-evidence">Explanation (optional)</Label>
            <Textarea
              id="correction-evidence"
              value={evidenceNotes}
              onChange={(e) => setEvidenceNotes(e.target.value)}
              rows={3}
              className="text-sm"
              placeholder="Why is the current value wrong? Include anything that helps the reviewer verify it."
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-4">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={() => submitMutation.mutate()}
            disabled={!canSubmit || submitMutation.isPending}
            className="flex-1 sm:flex-none"
          >
            {submitMutation.isPending ? (
              <>
                <span className="align-middle">Submitting...</span>
                <Loader2 className="ml-2 inline h-4 w-4 animate-spin align-middle" />
              </>
            ) : (
              'Submit request'
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
