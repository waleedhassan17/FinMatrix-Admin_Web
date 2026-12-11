import { describe, expect, it } from 'vitest';

import { isSessionRefusal } from '@/features/auth/bootOutcome';
import { ApiError } from '@/networks/network/apiHelpers';

const failure = (status?: number, code?: string, sessionEnded?: boolean) =>
  Object.assign(new ApiError('x', code, status), sessionEnded ? { sessionEnded } : {});

describe('isSessionRefusal (the boot check signs out only on these)', () => {
  it.each([
    ['FinMatrix refused the token refresh', failure(401, 'INVALID_TOKEN', true)],
    ['no refresh token to renew with', failure(401, 'SESSION_EXPIRED', true)],
    ['signed out of all devices', failure(401, 'SESSION_REVOKED', true)],
    ['a removed user (FinMatrix 404)', failure(404, 'NOT_FOUND')],
  ])('signs out when %s', (_label, err) => {
    expect(isSessionRefusal(err)).toBe(true);
  });

  it.each([
    ['no answer', failure(undefined, 'UNREACHABLE')],
    ['a 500', failure(500, 'INTERNAL_ERROR')],
    ['a 429', failure(429, 'RATE_LIMITED')],
    ['a 408', failure(408, 'TIMEOUT')],
    ['a proxy 403 page (no FinMatrix code)', failure(403)],
    ['a captive portal', failure(undefined, 'UNREACHABLE')],
    ['something that is not an ApiError', new Error('x')],
  ])('keeps the session on %s', (_label, err) => {
    expect(isSessionRefusal(err)).toBe(false);
  });
});
