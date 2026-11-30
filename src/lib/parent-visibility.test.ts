import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARENT_VISIBILITY,
  hasAnySharedSection,
  tabGridClass,
  visibilityFromPreferences,
  visibleParentTabs,
} from '@/lib/parent-visibility';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@/lib/notification-preferences';

describe('parent-visibility', () => {
  it('maps the sharing switches to dashboard sections', () => {
    expect(
      visibilityFromPreferences({
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        share_grades: false,
        share_risk: false,
        share_attendance: true,
        share_engagement: false,
      }),
    ).toEqual({ grades: false, risk: false, attendance: true, engagement: false });
  });

  it('keeps every section visible when the row or new columns are missing', () => {
    expect(visibilityFromPreferences(null)).toEqual(DEFAULT_PARENT_VISIBILITY);
    expect(visibilityFromPreferences({})).toEqual(DEFAULT_PARENT_VISIBILITY);

    const oldRow = { ...DEFAULT_NOTIFICATION_PREFERENCES } as Record<string, unknown>;
    delete oldRow.share_grades;
    delete oldRow.share_risk;
    delete oldRow.share_attendance;
    delete oldRow.share_engagement;

    expect(visibilityFromPreferences(oldRow)).toEqual(DEFAULT_PARENT_VISIBILITY);
  });

  it('reports whether anything is still shared', () => {
    expect(hasAnySharedSection(DEFAULT_PARENT_VISIBILITY)).toBe(true);
    expect(
      hasAnySharedSection({
        grades: false,
        risk: false,
        attendance: false,
        engagement: false,
      }),
    ).toBe(false);
  });

  it('lists only the permitted tabs in stable order', () => {
    expect(visibleParentTabs({ grades: true, risk: true, attendance: true, engagement: true })).toEqual([
      { value: 'predictions', label: 'Predictions' },
      { value: 'attendance', label: 'Attendance' },
      { value: 'grades', label: 'Grades' },
    ]);
    expect(visibleParentTabs({ grades: true, risk: false, attendance: false, engagement: true })).toEqual([
      { value: 'grades', label: 'Grades' },
    ]);
    expect(visibleParentTabs({ grades: false, risk: false, attendance: false, engagement: false })).toEqual(
      [],
    );
  });

  it('uses static grid classes for one, two, or three tabs', () => {
    expect(tabGridClass(0)).toBe('grid-cols-1');
    expect(tabGridClass(1)).toBe('grid-cols-1');
    expect(tabGridClass(2)).toBe('grid-cols-2');
    expect(tabGridClass(3)).toBe('grid-cols-3');
  });
});
