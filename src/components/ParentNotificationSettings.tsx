import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Bell, Eye, Loader2, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getApprovedParentLink,
  getNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferences,
} from '@/lib/notification-preferences';

type VisibilityKey = 'share_grades' | 'share_risk' | 'share_attendance' | 'share_engagement';
type EmailKey =
  | 'notify_on_grade_posted'
  | 'notify_on_risk_change'
  | 'notify_on_attendance_low'
  | 'notify_on_referral_created'
  | 'notify_on_final_grade_released';

const VISIBILITY_TOGGLES: Array<{
  key: VisibilityKey;
  label: string;
  description: string;
}> = [
  {
    key: 'share_grades',
    label: 'Grades and activities',
    description: 'Scores, activities, and subject averages.',
  },
  {
    key: 'share_risk',
    label: 'Risk status',
    description: 'Risk classification and predictions.',
  },
  {
    key: 'share_attendance',
    label: 'Attendance',
    description: 'Attendance records and attendance rate.',
  },
  {
    key: 'share_engagement',
    label: 'Engagement',
    description: 'Platform engagement score and time spent.',
  },
];

const EMAIL_TOGGLES: Array<{ key: EmailKey; label: string; description: string }> = [
  {
    key: 'notify_on_grade_posted',
    label: 'Grade posted',
    description: 'When a new grade is recorded for you.',
  },
  {
    key: 'notify_on_risk_change',
    label: 'Risk status change',
    description: 'When your risk classification changes.',
  },
  {
    key: 'notify_on_attendance_low',
    label: 'Low attendance',
    description: 'When you are marked absent.',
  },
  {
    key: 'notify_on_referral_created',
    label: 'Referral created',
    description: 'When an instructor or counselor referral is opened.',
  },
  {
    key: 'notify_on_final_grade_released',
    label: 'Final grade released',
    description: 'When an official final grade is released.',
  },
];

export function ParentNotificationSettings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);

  const linkQuery = useQuery({
    queryKey: ['approved-parent-link', user?.id],
    enabled: !!user?.id,
    queryFn: () => getApprovedParentLink(user?.id),
  });

  const linkId = linkQuery.data?.id;

  const prefsQuery = useQuery({
    queryKey: ['parent-notification-preferences', linkId],
    enabled: !!linkId,
    queryFn: () => getNotificationPreferences(linkId!),
  });

  useEffect(() => {
    if (prefsQuery.data) setDraft(prefsQuery.data);
  }, [prefsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!linkId) throw new Error('No approved parent link found');
      await saveNotificationPreferences(linkId, draft);
    },
    onSuccess: () => {
      toast.success('Parent notification preferences saved.');
      void queryClient.invalidateQueries({ queryKey: ['parent-notification-preferences', linkId] });
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || 'Could not save preferences'),
  });

  if (!user?.id) return null;

  if (linkQuery.isLoading) {
    return (
      <Card className="bg-card/90">
        <CardContent className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Checking parent link...
        </CardContent>
      </Card>
    );
  }

  if (!linkQuery.data) {
    return (
      <Card className="bg-card/90">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="text-base">Parent notifications</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <p className="text-sm text-muted-foreground">
            No parent or guardian is linked to your account yet. Once a parent link is approved,
            you can choose which updates they receive here.
          </p>
        </CardContent>
      </Card>
    );
  }

  const setToggle = (key: VisibilityKey | EmailKey, value: boolean) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <Card className="bg-card/90">
      <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2 pt-3 px-4">
        <CardTitle className="text-base">Parent notifications</CardTitle>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() => setOpen(true)}
          disabled={prefsQuery.isLoading}
        >
          <Bell className="h-4 w-4" />
          Manage
        </Button>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        <p className="text-sm text-muted-foreground">
          Control what your linked parent can see on their dashboard and which email alerts they
          receive.
        </p>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Parent notification preferences</DialogTitle>
            <DialogDescription>
              Choose what your parent can see and which emails they receive. Changes apply to the
              approved parent link on your account.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <section className="space-y-3">
              <div className="flex items-start gap-2">
                <Eye className="mt-0.5 h-4 w-4 text-primary" />
                <div>
                  <h3 className="text-sm font-semibold">What your parent can view</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Turning a section off removes it from your parent&apos;s dashboard.
                  </p>
                </div>
              </div>
              {VISIBILITY_TOGGLES.map((t) => (
                <div key={t.key} className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <Label htmlFor={`share-${t.key}`} className="font-medium">
                      {t.label}
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t.description}</p>
                  </div>
                  <Switch
                    id={`share-${t.key}`}
                    checked={draft[t.key]}
                    onCheckedChange={(v) => setToggle(t.key, v)}
                    disabled={saveMutation.isPending}
                  />
                </div>
              ))}
            </section>

            <section className="space-y-3 border-t pt-4">
              <div className="flex items-start gap-2">
                <Mail className="mt-0.5 h-4 w-4 text-primary" />
                <div>
                  <h3 className="text-sm font-semibold">Email notifications</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    These only control emails. They do not change dashboard access.
                  </p>
                </div>
              </div>
              {EMAIL_TOGGLES.map((t) => (
                <div key={t.key} className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <Label htmlFor={`notify-${t.key}`} className="font-medium">
                      {t.label}
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t.description}</p>
                  </div>
                  <Switch
                    id={`notify-${t.key}`}
                    checked={draft[t.key]}
                    onCheckedChange={(v) => setToggle(t.key, v)}
                    disabled={saveMutation.isPending}
                  />
                </div>
              ))}
            </section>
          </div>

          <DialogFooter className="gap-3 pt-4">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saveMutation.isPending}>
              Cancel
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save preferences'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
