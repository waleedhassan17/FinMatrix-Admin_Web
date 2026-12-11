/**
 * One place the account is signed in: a browser, a phone running the app, an
 * admin console. The server's GET /auth/sessions, as "Signed-in devices" in Settings
 * shows it. Same shape as the app's models/sessionModel.
 */
export type SessionClient = 'app' | 'web' | 'admin-app' | 'admin-web' | 'unknown';
export type SessionPlatform = 'android' | 'ios' | 'web';

export interface SignedInDevice {
  id: string;
  /** The browser asking: "This browser". */
  current: boolean;
  client: SessionClient;
  platform: SessionPlatform | null;
  /** "Chrome on Windows", "Samsung SM-A515F", "Android phone". */
  deviceName: string;
  appVersion: string | null;
  /** ISO timestamp of the sign-in. */
  signedInAt: string;
  /** ISO timestamp of its last sign-in or token refresh. */
  lastActiveAt: string;
}

const CLIENTS: readonly SessionClient[] = ['app', 'web', 'admin-app', 'admin-web'];
const PLATFORMS: readonly SessionPlatform[] = ['android', 'ios', 'web'];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** One row, or null when it cannot be read. */
export function toSignedInDevice(raw: unknown): SignedInDevice | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  if (!id) return null;
  return {
    id,
    current: raw.current === true,
    client: CLIENTS.find((c) => c === raw.client) ?? 'unknown',
    platform: PLATFORMS.find((p) => p === raw.platform) ?? null,
    deviceName: str(raw.deviceName).trim() || 'Unknown device',
    appVersion: str(raw.appVersion).trim() || null,
    signedInAt: str(raw.signedInAt),
    lastActiveAt: str(raw.lastActiveAt),
  };
}

/** The list, this browser first (the server already orders it so). */
export function toSignedInDevices(rows: unknown): SignedInDevice[] {
  const list = (Array.isArray(rows) ? rows : [])
    .map(toSignedInDevice)
    .filter((s): s is SignedInDevice => s !== null);
  return [...list.filter((s) => s.current), ...list.filter((s) => !s.current)];
}
