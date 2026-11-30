import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.order = () => chain;
  chain.limit = () => chain;
  chain.maybeSingle = vi.fn();
  chain.upsert = vi.fn();
  return {
    chain,
    from: vi.fn(() => chain),
    maybeSingle: chain.maybeSingle as ReturnType<typeof vi.fn>,
    upsert: chain.upsert as ReturnType<typeof vi.fn>,
  };
});

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: mocks.from,
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'student-1' } } })) },
  },
}));

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getApprovedParentLink,
  getNotificationPreferences,
  saveNotificationPreferences,
} from '@/lib/notification-preferences';

describe('notification-preferences', () => {
  beforeEach(() => {
    mocks.maybeSingle.mockReset();
    mocks.upsert.mockReset();
  });

  it('defaults every dashboard section to shared', () => {
    expect(DEFAULT_NOTIFICATION_PREFERENCES.share_grades).toBe(true);
    expect(DEFAULT_NOTIFICATION_PREFERENCES.share_risk).toBe(true);
    expect(DEFAULT_NOTIFICATION_PREFERENCES.share_attendance).toBe(true);
    expect(DEFAULT_NOTIFICATION_PREFERENCES.share_engagement).toBe(true);
  });

  it('reads the sharing switches and falls back to the default when a column is absent', async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: {
        share_grades: false,
        share_risk: true,
        share_attendance: false,
        // share_engagement missing on pre-migration rows
        notify_on_grade_posted: false,
        notify_on_risk_change: true,
        notify_on_attendance_low: true,
        notify_on_engagement_drop: false,
        notify_on_referral_created: true,
        notify_on_final_grade_released: false,
        digest_frequency: 'weekly',
      },
      error: null,
    });

    await expect(getNotificationPreferences('link-1')).resolves.toEqual({
      share_grades: false,
      share_risk: true,
      share_attendance: false,
      share_engagement: true,
      notify_on_grade_posted: false,
      notify_on_risk_change: true,
      notify_on_attendance_low: true,
      notify_on_engagement_drop: false,
      notify_on_referral_created: true,
      notify_on_final_grade_released: false,
      digest_frequency: 'weekly',
    });
  });

  it('returns all defaults when no preference row exists yet', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(getNotificationPreferences('link-1')).resolves.toEqual(
      DEFAULT_NOTIFICATION_PREFERENCES,
    );
  });

  it('persists the sharing switches alongside the email switches', async () => {
    mocks.upsert.mockResolvedValue({ error: null });

    await saveNotificationPreferences('link-1', {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      share_attendance: false,
      share_engagement: false,
    });

    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        parent_link_id: 'link-1',
        share_grades: true,
        share_risk: true,
        share_attendance: false,
        share_engagement: false,
      }),
      { onConflict: 'parent_link_id' },
    );
  });

  it('picks one approved link when a student has more than one', async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { id: 'link-2', parent_user_id: 'parent-2' },
      error: null,
    });

    await expect(getApprovedParentLink('student-1')).resolves.toEqual({
      id: 'link-2',
      parentUserId: 'parent-2',
    });
  });
});
