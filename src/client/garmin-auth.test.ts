import { describe, it, expect } from 'vitest';
import axios from 'axios';
import { describeError } from './garmin-auth';

describe('describeError', () => {
  const config = { url: 'https://connectapi.garmin.com/oauth-service/oauth/exchange/user/2.0?oauth_token=SECRET&oauth_signature=SIG' };

  it('keeps only the status of an axios error, never the URL', () => {
    const error = new axios.AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config as never, undefined, {
      status: 401, data: 'body', statusText: '', headers: {}, config: config as never,
    });
    expect(describeError(error)).toBe('HTTP 401');
  });

  it('describes network errors by code', () => {
    const error = new axios.AxiosError('timeout', 'ECONNABORTED', config as never);
    expect(describeError(error)).toBe('network error (ECONNABORTED)');
    expect(describeError(error)).not.toContain('SECRET');
  });

  it('uses the message of other errors', () => {
    expect(describeError(new Error('boom'))).toBe('boom');
    expect(describeError('x')).toBe('x');
  });
});
