import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { sendReferralNotification } from '@/lib/referral-notifications';
import { MessageSquare, X, Loader2 } from 'lucide-react';

type SubjectOption = {
  id: string;
  code: string;
  name: string | null;
  instructorName: string | null;
};

export function GuidanceRequestButton() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [message, setMessage] = useState('');
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);

  const fetchSubjects = async () => {
    if (!user?.id) return;
    setLoadingSubjects(true);
    try {
      const { data: enrollments, error: enrollError } = await supabase
        .from('enrollments')
        .select('subject_id')
        .eq('student_id', user.id)
        .eq('status', 'active');

      if (enrollError) throw enrollError;

      const subjectIds = (enrollments ?? []).map((e) => e.subject_id).filter(Boolean);
      if (subjectIds.length === 0) {
        setSubjects([]);
        return;
      }

      const { data: subjectsData, error: subjectsError } = await supabase
        .from('subjects')
        .select('id, code, name, instructor_id')
        .in('id', subjectIds);

      if (subjectsError) throw subjectsError;

      const instructorIds = Array.from(
        new Set(
          (subjectsData ?? [])
            .map((s) => s.instructor_id)
            .filter((id): id is string => Boolean(id)),
        ),
      );

      const instructorNameById = new Map<string, string>();
      if (instructorIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
          .from('profiles')
          .select('user_id, full_name')
          .in('user_id', instructorIds);
        if (profilesError) throw profilesError;
        for (const p of profiles ?? []) {
          if (p.user_id) instructorNameById.set(p.user_id, p.full_name ?? '');
        }
      }

      const formatted: SubjectOption[] = (subjectsData ?? []).map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        instructorName: s.instructor_id ? instructorNameById.get(s.instructor_id) || null : null,
      }));

      setSubjects(formatted);
      if (formatted.length > 0 && !selectedSubjectId) {
        setSelectedSubjectId(formatted[0].id);
      }
    } catch (e) {
      console.error('Failed to load subjects:', e);
      toast.error('Could not load your subjects');
    } finally {
      setLoadingSubjects(false);
    }
  };

  const createReferral = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error('Not signed in');
      if (!selectedSubjectId) throw new Error('Please select a subject');

      const { data, error } = await supabase.rpc('create_student_guidance_referral', {
        p_subject_id: selectedSubjectId,
        p_message: message.trim(),
      });

      if (error) throw error;

      const email = await sendReferralNotification({
        event: 'referral_created',
        referralId: data,
      });

      return { referralId: data, emailError: email.emailError };
    },
    onSuccess: (result) => {
      toast.success('Guidance request submitted. A counselor will review it soon.');
      if (result.emailError) toast.message(result.emailError);
      void queryClient.invalidateQueries({ queryKey: ['student-counseling-referrals', user?.id] });
      void queryClient.invalidateQueries({ queryKey: ['guidance-referrals'] });
      setOpen(false);
      setMessage('');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5 w-full sm:w-auto"
        onClick={() => {
          fetchSubjects();
          setOpen(true);
        }}
        disabled={loadingSubjects}
      >
        <MessageSquare className="h-4 w-4" />
        Request Guidance Assistance
      </Button>
    );
  }

  const selectedSubject = subjects.find((s) => s.id === selectedSubjectId);

  return (
    <div className="space-y-3 rounded-lg border border-border/70 p-3 bg-muted/30">
      <div className="flex items-center justify-between">
        <h4 className="font-medium">Request Guidance Assistance</h4>
        <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(false)}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="space-y-3">
        <div>
          <Label htmlFor="guidance-subject-select">Subject</Label>
          <Select
            value={selectedSubjectId}
            onValueChange={setSelectedSubjectId}
            disabled={loadingSubjects || createReferral.isPending}
          >
            <SelectTrigger id="guidance-subject-select" className="w-full">
              <SelectValue placeholder="Select a subject..." />
            </SelectTrigger>
            <SelectContent>
              {loadingSubjects ? (
                <SelectItem value="__loading__" disabled>
                  Loading subjects...
                </SelectItem>
              ) : subjects.length === 0 ? (
                <SelectItem value="__none__" disabled>
                  No active enrollments found
                </SelectItem>
              ) : (
                subjects.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.code}{s.name ? ` — ${s.name}` : ''}
                    {s.instructorName && ` (Instructor: ${s.instructorName})`}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label htmlFor="guidance-message">Message (optional)</Label>
          <Textarea
            id="guidance-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            className="text-sm"
            placeholder="What would you like guidance assistance with? (e.g., personal challenges, academic stress, career guidance...)"
            disabled={createReferral.isPending}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={createReferral.isPending || loadingSubjects || !selectedSubjectId}
            onClick={() => createReferral.mutate()}
            className="flex-1 sm:flex-none"
          >
            {createReferral.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Submitting...
              </>
            ) : (
              'Submit Request'
            )}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={createReferral.isPending}>
            Cancel
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          This creates a <strong>guidance referral</strong> (not an academic intervention).
          A guidance counselor will review your request and reach out to schedule a meeting.
          Your instructor will be notified that you requested guidance assistance for their subject.
        </p>
      </div>
    </div>
  );
}