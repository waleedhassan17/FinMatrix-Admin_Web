import { Monitor, Smartphone, Tablet, type LucideIcon } from 'lucide-react';

import type { SignedInDevice } from '@/models/session';

/**
 * The words and icon for one row of "Signed-in devices" in Settings. Pure, so the
 * rules are tested without a page. The web's features/account/sessionDisplay and the app's
 * screens/Settings/Devices/sessionDisplay say the same things.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/**
 * A device refreshes its session about every 15 minutes while it is in use,
 * so one heard from within 20 minutes is in use now.
 */
const ACTIVE_NOW_MS = 20 * MINUTE;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

const shortDate = (then: Date, now: Date) =>
  then.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(then.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });

/** Which FinMatrix it is: "FinMatrix app 1.0.3", "FinMatrix on the web". */
export function appLabel(s: Pick<SignedInDevice, 'client' | 'appVersion'>): string {
  switch (s.client) {
    case 'app':
      return s.appVersion ? `FinMatrix app ${s.appVersion}` : 'FinMatrix app';
    case 'web':
      return 'FinMatrix on the web';
    case 'admin-app':
      return s.appVersion ? `FinMatrix Admin app ${s.appVersion}` : 'FinMatrix Admin app';
    case 'admin-web':
      return 'FinMatrix Admin on the web';
    default:
      return 'FinMatrix';
  }
}

/** "Active now", "Last active 45m ago", "Last active 3h ago", "Last active yesterday", "Last active Dec 4". */
export function activityLabel(
  s: Pick<SignedInDevice, 'current' | 'lastActiveAt'>,
  now: Date = new Date(),
): string {
  if (s.current) return 'Active now';
  const then = new Date(s.lastActiveAt);
  const t = then.getTime();
  if (!s.lastActiveAt || Number.isNaN(t)) return '';
  const diff = now.getTime() - t;
  if (diff < ACTIVE_NOW_MS) return 'Active now';
  if (diff < HOUR) return `Last active ${Math.floor(diff / MINUTE)}m ago`;
  const today = startOfDay(now);
  if (t >= today) return `Last active ${Math.floor(diff / HOUR)}h ago`;
  if (t >= today - DAY) return 'Last active yesterday';
  return `Last active ${shortDate(then, now)}`;
}

/** "Signed in today", "Signed in yesterday", "Signed in Dec 4". */
export function signedInLabel(s: Pick<SignedInDevice, 'signedInAt'>, now: Date = new Date()): string {
  const then = new Date(s.signedInAt);
  const t = then.getTime();
  if (!s.signedInAt || Number.isNaN(t)) return '';
  const today = startOfDay(now);
  if (t >= today) return 'Signed in today';
  if (t >= today - DAY) return 'Signed in yesterday';
  return `Signed in ${shortDate(then, now)}`;
}

/** One line under the device's name: "FinMatrix app 1.0.3 · Active now". */
export function detailLine(s: SignedInDevice, now: Date = new Date()): string {
  return [appLabel(s), activityLabel(s, now)].filter(Boolean).join(' · ');
}

export function deviceIcon(s: Pick<SignedInDevice, 'platform' | 'deviceName'>): LucideIcon {
  if (/^ipad\b/i.test(s.deviceName)) return Tablet;
  if (s.platform === 'web') return Monitor;
  return Smartphone;
}
