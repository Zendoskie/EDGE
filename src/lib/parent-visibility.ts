import type { NotificationPreferences } from '@/lib/notification-preferences';

/** Dashboard sections a linked parent may see, derived from the student's sharing switches. */
export type ParentVisibility = {
  grades: boolean;
  risk: boolean;
  attendance: boolean;
  engagement: boolean;
};

/** Missing or unreadable preferences must not hide a parent's access. */
export const DEFAULT_PARENT_VISIBILITY: ParentVisibility = {
  grades: true,
  risk: true,
  attendance: true,
  engagement: true,
};

export function visibilityFromPreferences(
  preferences: Partial<NotificationPreferences> | null | undefined,
): ParentVisibility {
  if (!preferences) return DEFAULT_PARENT_VISIBILITY;
  return {
    grades: preferences.share_grades ?? true,
    risk: preferences.share_risk ?? true,
    attendance: preferences.share_attendance ?? true,
    engagement: preferences.share_engagement ?? true,
  };
}

export function hasAnySharedSection(visibility: ParentVisibility): boolean {
  return (
    visibility.grades || visibility.risk || visibility.attendance || visibility.engagement
  );
}

export type ParentTabValue = 'predictions' | 'attendance' | 'grades';

/** Tabs that should render, in display order, for the given visibility. */
export function visibleParentTabs(
  visibility: ParentVisibility,
): Array<{ value: ParentTabValue; label: string }> {
  const tabs: Array<{ value: ParentTabValue; label: string }> = [];
  if (visibility.risk) tabs.push({ value: 'predictions', label: 'Predictions' });
  if (visibility.attendance) tabs.push({ value: 'attendance', label: 'Attendance' });
  if (visibility.grades) tabs.push({ value: 'grades', label: 'Grades' });
  return tabs;
}

/** Static class names so Tailwind keeps them in the build. */
export function tabGridClass(tabCount: number): string {
  if (tabCount <= 1) return 'grid-cols-1';
  if (tabCount === 2) return 'grid-cols-2';
  return 'grid-cols-3';
}
