import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { PersonalApiAuth, PersonalApiUnavailableError, jwtExpiry, parseTokenResponse } from './personal-api-auth';
import { GarminClient } from './garmin.client';
import { GarminAuth } from './garmin-auth';

vi.mock('axios', async (importOriginal) => {
  const actual = (await importOriginal<typeof import('axios')>()).default;
  const fn = Object.assign(vi.fn(), {
    post: vi.fn(),
    isAxiosError: actual.isAxiosError,
    AxiosError: actual.AxiosError,
  });
  return { default: fn };
});

const mockedAxios = axios as unknown as ReturnType<typeof vi.fn> & { post: ReturnType<typeof vi.fn> };

function makeJwt(exp: number): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'RS256' })}.${b64({ exp })}.sig`;
}

function httpError(status: number) {
  return new axios.AxiosError('fail', 'ERR', undefined, undefined, {
    status, data: '', statusText: '', headers: {}, config: {} as never,
  });
}

const inOneDay = () => Math.floor(Date.now() / 1000) + 24 * 3600;

describe('parseTokenResponse / jwtExpiry', () => {
  it('accepts a bare JWT, a quoted JWT and JSON wrappers', () => {
    const jwt = makeJwt(123);
    expect(parseTokenResponse(jwt)).toBe(jwt);
    expect(parseTokenResponse(` "${jwt}"\n`)).toBe(jwt);
    expect(parseTokenResponse(JSON.stringify({ access_token: jwt }))).toBe(jwt);
    expect(parseTokenResponse({ accessToken: jwt })).toBe(jwt);
    expect(() => parseTokenResponse({ foo: 1 })).toThrow();
  });

  it('reads exp and rejects tokens without it', () => {
    expect(jwtExpiry(makeJwt(1767225600))).toBe(1767225600);
    expect(() => jwtExpiry('not-a-jwt')).toThrow();
  });
});

describe('PersonalApiAuth', () => {
  beforeEach(() => {
    mockedAxios.mockReset();
    mockedAxios.post.mockReset();
  });

  it('exchanges the key once and reuses the token', async () => {
    mockedAxios.post.mockResolvedValue({ data: makeJwt(inOneDay()) });
    mockedAxios.mockResolvedValue({ data: {} });

    const auth = new PersonalApiAuth('key123');
    await auth.request('/a');
    await auth.request('/b');

    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(mockedAxios.post.mock.calls[0]![2].headers.Authorization).toBe('ApiKey key123');
    expect(mockedAxios.mock.calls.at(-1)![0].url).toBe('https://personal.connectapi.garmin.com/b');
  });

  it('requests a new token when the cached one has under an hour left', async () => {
    mockedAxios.post
      .mockResolvedValueOnce({ data: makeJwt(Math.floor(Date.now() / 1000) + 600) })
      .mockResolvedValueOnce({ data: makeJwt(inOneDay()) });
    mockedAxios.mockResolvedValue({ data: {} });

    const auth = new PersonalApiAuth('k');
    await auth.request('/a');
    await auth.request('/b');
    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
  });

  it('raises PersonalApiUnavailableError on 404', async () => {
    mockedAxios.post.mockResolvedValue({ data: makeJwt(inOneDay()) });
    mockedAxios.mockRejectedValueOnce(httpError(404));

    const auth = new PersonalApiAuth('k');
    await expect(auth.request('/missing?x=1')).rejects.toBeInstanceOf(PersonalApiUnavailableError);
  });

  it('gives a clear error when the key is rejected', async () => {
    mockedAxios.post.mockRejectedValue(httpError(401));
    await expect(new PersonalApiAuth('k').request('/a')).rejects.toThrow(/GARMIN_PERSONAL_API_KEY/);
  });
});

describe('GarminClient routing', () => {
  beforeEach(() => {
    mockedAxios.mockReset();
    mockedAxios.post.mockReset();
    vi.restoreAllMocks();
  });

  it('falls back to connectapi for endpoints the Personal API lacks, and remembers it', async () => {
    const legacy = vi.spyOn(GarminAuth.prototype, 'request').mockResolvedValue({ legacy: true });
    vi.spyOn(PersonalApiAuth.prototype, 'request').mockRejectedValue(
      new PersonalApiUnavailableError('/x', 404),
    );

    const client = new GarminClient('', '', { personalApiKey: 'k' });
    const call = (c: GarminClient) => (c as unknown as { request: (e: string) => Promise<unknown> }).request('/x?d=1');

    expect(await call(client)).toEqual({ legacy: true });
    expect(await call(client)).toEqual({ legacy: true });
    expect(PersonalApiAuth.prototype.request).toHaveBeenCalledTimes(1);
    expect(legacy).toHaveBeenCalledTimes(2);
  });

  it('without legacy auth, reports the unsupported endpoint', async () => {
    vi.spyOn(PersonalApiAuth.prototype, 'request').mockRejectedValue(
      new PersonalApiUnavailableError('/x', 404),
    );
    const client = new GarminClient('', '', { personalApiKey: 'k', legacyAuth: false });
    const req = (client as unknown as { request: (e: string, o?: object) => Promise<unknown> }).request.bind(client);

    await expect(req('/x')).rejects.toThrow(/does not serve \/x/);
    await expect(req('/w', { method: 'POST' })).rejects.toThrow(/read-only/);
  });

  it('drops the display name from paths sent to the Personal API', async () => {
    vi.spyOn(GarminAuth.prototype, 'displayName', 'get').mockReturnValue('uuid-1');
    const personal = vi.spyOn(PersonalApiAuth.prototype, 'request').mockResolvedValue({ ok: 1 });

    const client = new GarminClient('', '', { personalApiKey: 'k' });
    await client.getHeartRate('2026-12-24');
    expect(personal.mock.calls[0]![0]).toBe('/wellness-service/wellness/dailyHeartRate/?date=2026-12-24');
  });
});
