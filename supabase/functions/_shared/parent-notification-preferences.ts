import type { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { LinkedParentRecipient } from "./linked-parent-recipients.ts";

/** Student-controlled switches stored on parent_notification_preferences. */
export type ParentNotificationKey =
  | "notify_on_grade_posted"
  | "notify_on_risk_change"
  | "notify_on_attendance_low"
  | "notify_on_engagement_drop"
  | "notify_on_referral_created"
  | "notify_on_final_grade_released";

/** Mirrors the column defaults in parent_notification_preferences. */
export const PARENT_NOTIFICATION_DEFAULTS: Record<ParentNotificationKey, boolean> = {
  notify_on_grade_posted: true,
  notify_on_risk_change: true,
  notify_on_attendance_low: false,
  notify_on_engagement_drop: false,
  notify_on_referral_created: true,
  notify_on_final_grade_released: true,
};

type LinkRow = { id: string; parent_user_id: string };

async function approvedLinksForStudent(
  supabase: ReturnType<typeof createClient>,
  studentUserId: string,
): Promise<LinkRow[]> {
  const { data, error } = await supabase
    .from("parent_student_links")
    .select("id, parent_user_id")
    .eq("student_user_id", studentUserId)
    .eq("status", "approved");
  if (error) throw error;
  return (data ?? []) as LinkRow[];
}

/**
 * Reads the parent link ids for a set of students and returns a map of
 * `${studentUserId}:${parentUserId}` -> preference value for the given key.
 */
async function preferenceValues(
  supabase: ReturnType<typeof createClient>,
  studentUserIds: readonly string[],
  key: ParentNotificationKey,
): Promise<Map<string, boolean>> {
  const values = new Map<string, boolean>();
  const uniqueStudents = [...new Set(studentUserIds.filter(Boolean))];
  if (uniqueStudents.length === 0) return values;

  const { data: links, error: linkError } = await supabase
    .from("parent_student_links")
    .select("id, parent_user_id, student_user_id")
    .in("student_user_id", uniqueStudents)
    .eq("status", "approved");
  if (linkError) throw linkError;

  const rows = (links ?? []) as Array<LinkRow & { student_user_id: string }>;
  if (rows.length === 0) return values;

  const linkToStudent = new Map(rows.map((row) => [row.id, row.student_user_id]));
  const linkIds = rows.map((row) => row.id);

  const { data: preferences, error: prefError } = await supabase
    .from("parent_notification_preferences")
    .select(`parent_link_id, ${key}`)
    .in("parent_link_id", linkIds);
  if (prefError) throw prefError;

  for (const row of (preferences ?? []) as Array<Record<string, unknown>>) {
    const linkId = typeof row.parent_link_id === "string" ? row.parent_link_id : "";
    const studentId = linkToStudent.get(linkId);
    if (!studentId) continue;
    const parentId = rows.find((link) => link.id === linkId)?.parent_user_id;
    if (!parentId) continue;
    const raw = row[key];
    values.set(
      `${studentId}:${parentId}`,
      typeof raw === "boolean" ? raw : PARENT_NOTIFICATION_DEFAULTS[key],
    );
  }

  return values;
}

/** Drops parents who turned this notification off. Missing rows use the column default. */
export async function filterParentsByPreference(
  supabase: ReturnType<typeof createClient>,
  studentUserId: string,
  parents: readonly LinkedParentRecipient[],
  key: ParentNotificationKey,
): Promise<LinkedParentRecipient[]> {
  if (parents.length === 0) return [];
  const values = await preferenceValues(supabase, [studentUserId], key);
  return parents.filter((parent) => {
    const value = values.get(`${studentUserId}:${parent.parentUserId}`);
    return (value ?? PARENT_NOTIFICATION_DEFAULTS[key]) === true;
  });
}

/** Batch variant used by risk transitions across many students. */
export async function filterParentsByPreferenceBatch(
  supabase: ReturnType<typeof createClient>,
  parentsByStudent: ReadonlyMap<string, LinkedParentRecipient[]>,
  key: ParentNotificationKey,
): Promise<Map<string, LinkedParentRecipient[]>> {
  const out = new Map<string, LinkedParentRecipient[]>();
  const studentIds = [...parentsByStudent.keys()];
  if (studentIds.length === 0) return out;

  const values = await preferenceValues(supabase, studentIds, key);
  for (const [studentId, parents] of parentsByStudent) {
    const allowed = parents.filter((parent) => {
      const value = values.get(`${studentId}:${parent.parentUserId}`);
      return (value ?? PARENT_NOTIFICATION_DEFAULTS[key]) === true;
    });
    if (allowed.length > 0) out.set(studentId, allowed);
  }
  return out;
}
