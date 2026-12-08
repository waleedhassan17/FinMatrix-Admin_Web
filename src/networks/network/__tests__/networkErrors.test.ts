import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';

import { ApiError, extractErrorMessage, toApiError } from '@/networks/network/apiHelpers';
import {
  isConnectivityError,
  isNotFound,
  isSaveInProgress,
  KEY_REUSED_MESSAGE,
  OFFLINE_CODE,
  offlineRequestError,
  SAVE_IN_PROGRESS_MESSAGE,
  TIMEOUT_MESSAGE,
  UNREACHABLE_CODE,
  UNREACHABLE_MESSAGE,
} from '@/networks/network/networkErrors';

const answered = (status: number, data: unknown = {}) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  });

describe('isConnectivityError', () => {
  it('is true when FinMatrix never answered', () => {
    expect(isConnectivityError(new AxiosError('Network Error', 'ERR_NETWORK'))).toBe(true);
    expect(isConnectivityError(new AxiosError('timeout', 'ECONNABORTED'))).toBe(true);
    expect(isConnectivityError(offlineRequestError({}))).toBe(true);
    expect(isConnectivityError(new ApiError('x', OFFLINE_CODE))).toBe(true);
    for (const status of [502, 503, 504]) expect(isConnectivityError(answered(status))).toBe(true);
  });

  it('is false for an answer, and for a request the page cancelled', () => {
    for (const status of [400, 401, 404, 409, 429, 500]) expect(isConnectivityError(answered(status))).toBe(false);
    expect(isConnectivityError(new AxiosError('canceled', 'ERR_CANCELED'))).toBe(false);
    expect(isConnectivityError(new Error('boom'))).toBe(false);
    expect(isConnectivityError(null)).toBe(false);
  });
});

describe('messages and codes', () => {
  it('words an unanswered request by what the user can do', () => {
    expect(toApiError(new AxiosError('Network Error', 'ERR_NETWORK'))).toMatchObject({
      code: UNREACHABLE_CODE,
      message: UNREACHABLE_MESSAGE,
    });
    expect(extractErrorMessage(new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED'))).toBe(TIMEOUT_MESSAGE);
    expect(toApiError(answered(503, '<!DOCTYPE html>'))).toMatchObject({ code: UNREACHABLE_CODE, message: UNREACHABLE_MESSAGE });
  });

  it('explains the two idempotency answers instead of naming a header', () => {
    expect(extractErrorMessage(answered(409, { error: { code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Idempotency-Key …' } }))).toBe(
      SAVE_IN_PROGRESS_MESSAGE,
    );
    expect(extractErrorMessage(answered(422, { error: { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Idempotency-Key …' } }))).toBe(
      KEY_REUSED_MESSAGE,
    );
    expect(isSaveInProgress(toApiError(answered(409, { error: { code: 'IDEMPOTENCY_IN_PROGRESS' } })))).toBe(true);
  });

  it('keeps an ApiError as it is, status included', () => {
    const original = new ApiError('Gone', 'COMPANY_NOT_FOUND', 404);
    expect(toApiError(original)).toBe(original);
    expect(isNotFound(toApiError(answered(404)))).toBe(true);
    expect(isNotFound(toApiError(new AxiosError('Network Error', 'ERR_NETWORK')))).toBe(false);
  });
});
