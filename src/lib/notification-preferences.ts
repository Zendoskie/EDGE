import { supabase } from '@/integrations/supabase/client';

export type DigestFrequency = 'immediate' | 'daily' | 'weekly';

export type NotificationPreferences = {
  /** Dashboard visibility: grades, activities, and averages. */
  share_grades: boolean;
  /** Dashboard visibility: risk status and predictions. */
  share_risk: boolean;
  /** Dashboard visibility: attendance records and rate. */
  share_attendance: boolean;
  /** Dashboard visibility: platform engagement and time spent. */
  share_engagement: boolean;
  notify_on_grade_posted: boolean;
  notify_on_risk_change: boolean;
  notify_on_attendance_low: boolean;
  notify_on_engagement_drop: boolean;
  notify_on_referral_created: boolean;
  notify_on_final_grade_released: boolean;
  digest_frequency: DigestFrequency;
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  // Dashboard sharing defaults stay open so parents never lose access by accident.
  share_grades: true,
  share_risk: true,
  share_attendance: true,
  share_engagement: true,
  notify_on_grade_posted: true,
  notify_on_risk_change: true,
  notify_on_attendance_low: false,
  notify_on_engagement_drop: false,
  notify_on_referral_created: true,
  notify_on_final_grade_released: true,
  digest_frequency: 'daily',
};

export type ApprovedParentLink = { id: string; parentUserId: string };

/** Returns the student's approved parent link, or null when no parent is linked yet. */
export async function getApprovedParentLink(
  studentUserId?: string,
): Promise<ApprovedParentLink | null> {
  let studentId = studentUserId;
  if (!studentId) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    studentId = user?.id;
  }
  if (!studentId) return null;

  const { data, error } = await supabase
    .from('parent_student_links')
    .select('id, parent_user_id')
    .eq('student_user_id', studentId)
    .eq('status', 'approved')
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return { id: data.id, parentUserId: data.parent_user_id };
}

/** Reads the stored preferences for a parent link, falling back to defaults. */
export async function getNotificationPreferences(
  parentLinkId: string,
): Promise<NotificationPreferences> {
  const { data, error } = await supabase
    .from('parent_notification_preferences')
    .select('*')
    .eq('parent_link_id', parentLinkId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return DEFAULT_NOTIFICATION_PREFERENCES;

  // `?? default` keeps older rows working if a new column has not been backfilled.
  return {
    share_grades: data.share_grades ?? true,
    share_risk: data.share_risk ?? true,
    share_attendance: data.share_attendance ?? true,
    share_engagement: data.share_engagement ?? true,
    notify_on_grade_posted: data.notify_on_grade_posted ?? true,
    notify_on_risk_change: data.notify_on_risk_change ?? true,
    notify_on_attendance_low: data.notify_on_attendance_low ?? false,
    notify_on_engagement_drop: data.notify_on_engagement_drop ?? false,
    notify_on_referral_created: data.notify_on_referral_created ?? true,
    notify_on_final_grade_released: data.notify_on_final_grade_released ?? true,
    digest_frequency: (data.digest_frequency as DigestFrequency | null) ?? 'daily',
  };
}

/** Upserts the preferences for a parent link. */
export async function saveNotificationPreferences(
  parentLinkId: string,
  preferences: NotificationPreferences,
): Promise<void> {
  const { error } = await supabase.from('parent_notification_preferences').upsert(
    {
      parent_link_id: parentLinkId,
      ...preferences,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'parent_link_id' },
  );

  if (error) throw error;
}
