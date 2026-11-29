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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Bell, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getApprovedParentLink,
  getNotificationPreferences,
  saveNotificationPreferences,
  type DigestFrequency,
  type NotificationPreferences,
} from '@/lib/notification-preferences';

type ToggleKey = Exclude<keyof NotificationPreferences, 'digest_frequency'>;

const TOGGLES: Array<{ key: ToggleKey; label: string; description: string }> = [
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
    description: 'When attendance drops below the school threshold.',
  },
  {
    key: 'notify_on_engagement_drop',
    label: 'Engagement drop',
    description: 'When your engagement score drops noticeably.',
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

  const setToggle = (key: ToggleKey, value: boolean) => {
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
          Control which updates your linked parent receives and how often they are batched.
        </p>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Parent notification preferences</DialogTitle>
            <DialogDescription>
              Choose what your parent is notified about. Changes apply to the approved parent link
              on your account.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {TOGGLES.map((t) => (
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

            <div>
              <Label>Digest frequency</Label>
              <Select
                value={draft.digest_frequency}
                onValueChange={(v) => setDraft((prev) => ({ ...prev, digest_frequency: v as DigestFrequency }))}
                disabled={saveMutation.isPending}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="immediate">Immediate</SelectItem>
                  <SelectItem value="daily">Daily digest</SelectItem>
                  <SelectItem value="weekly">Weekly digest</SelectItem>
                </SelectContent>
              </Select>
            </div>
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
