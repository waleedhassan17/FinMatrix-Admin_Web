import { Monitor, Smartphone, Tablet } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { activityLabel, appLabel, deviceIcon, signedInLabel } from '@/features/auth/sessionDisplay';
import { toSignedInDevices } from '@/models/session';

const now = new Date(2026, 11, 11, 15, 0, 0);
const MIN = 60_000;
const at = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();

describe('sessionDisplay', () => {
  it('names which FinMatrix it is', () => {
    expect(appLabel({ client: 'app', appVersion: '1.0.3' })).toBe('FinMatrix app 1.0.3');
    expect(appLabel({ client: 'web', appVersion: null })).toBe('FinMatrix on the web');
    expect(appLabel({ client: 'admin-app', appVersion: null })).toBe('FinMatrix Admin app');
    expect(appLabel({ client: 'unknown', appVersion: null })).toBe('FinMatrix');
  });

  it('says how recently a device was used', () => {
    expect(activityLabel({ current: true, lastActiveAt: at(600 * MIN) }, now)).toBe('Active now');
    expect(activityLabel({ current: false, lastActiveAt: at(19 * MIN) }, now)).toBe('Active now');
    expect(activityLabel({ current: false, lastActiveAt: at(45 * MIN) }, now)).toBe('Last active 45m ago');
    expect(activityLabel({ current: false, lastActiveAt: at(180 * MIN) }, now)).toBe('Last active 3h ago');
    expect(activityLabel({ current: false, lastActiveAt: at(20 * 60 * MIN) }, now)).toBe('Last active yesterday');
    expect(activityLabel({ current: false, lastActiveAt: new Date(2026, 11, 4, 10).toISOString() }, now)).toBe(
      'Last active Dec 4',
    );
    expect(activityLabel({ current: false, lastActiveAt: 'nonsense' }, now)).toBe('');
  });

  it('says when it signed in', () => {
    expect(signedInLabel({ signedInAt: at(60 * MIN) }, now)).toBe('Signed in today');
    expect(signedInLabel({ signedInAt: new Date(2026, 11, 10, 9).toISOString() }, now)).toBe('Signed in yesterday');
    expect(signedInLabel({ signedInAt: new Date(2025, 10, 2, 9).toISOString() }, now)).toBe('Signed in Nov 2, 2025');
  });

  it('picks a phone, tablet or monitor', () => {
    expect(deviceIcon({ platform: 'web', deviceName: 'Chrome on Windows' })).toBe(Monitor);
    expect(deviceIcon({ platform: 'ios', deviceName: 'iPad' })).toBe(Tablet);
    expect(deviceIcon({ platform: 'android', deviceName: 'Samsung SM-A515F' })).toBe(Smartphone);
  });

  it('reads the list, this browser first, dropping rows it cannot read', () => {
    const list = toSignedInDevices([
      { id: 'b', current: false, client: 'app', platform: 'android', deviceName: 'Phone' },
      { id: 'a', current: true, client: 'web', platform: 'web', deviceName: '' },
      { current: true },
      7,
    ]);
    expect(list.map((s) => s.id)).toEqual(['a', 'b']);
    expect(list[0].deviceName).toBe('Unknown device');
    expect(toSignedInDevices({ not: 'a list' })).toEqual([]);
  });
});
