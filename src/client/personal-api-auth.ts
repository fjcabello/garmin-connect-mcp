import axios from 'axios';
import type { RequestOptions } from './garmin-auth';

export const PERSONAL_API_BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_URL = `${PERSONAL_API_BASE}/personalapitoken-service/personal-api/personal-api-key/token`;
const PROFILE_PATH = '/userprofile-service/socialProfile';

const MAX_REQUEST_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 30000;
// Garmin's reference client reuses a token only while it has more than an hour left.
const TOKEN_REUSE_MIN_SECONDS = 60 * 60;

/** Thrown when the Personal API doesn't serve an endpoint (403/404), so the caller can fall back. */
export class PersonalApiUnavailableError extends Error {
  constructor(
    readonly endpoint: string,
    readonly status: number,
  ) {
    super(`Garmin Personal API does not serve ${endpoint} (HTTP ${status})`);
    this.name = 'PersonalApiUnavailableError';
  }
}

type AccessToken = { value: string; expiresAt: number };

/** Reads the `exp` claim (seconds) of a JWT without verifying it. */
export function jwtExpiry(jwt: string): number {
  const payload = jwt.split('.')[1];
  if (!payload) throw new Error('Personal API token is not a JWT');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as { exp?: unknown };
  if (typeof claims.exp !== 'number') throw new Error('Personal API token has no exp claim');
  return claims.exp;
}

/** The token endpoint is documented to return the JWT; accept a bare string or a JSON wrapper. */
export function parseTokenResponse(data: unknown): string {
  if (typeof data === 'string') {
    const text = data.trim();
    if (text.startsWith('{')) return parseTokenResponse(JSON.parse(text));
    return text.replace(/^"|"$/g, '');
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const token = obj.access_token ?? obj.accessToken ?? obj.token;
    if (typeof token === 'string') return token;
  }
  throw new Error('Unexpected response from the Personal API token endpoint');
}

/**
 * Auth for Garmin's official Personal API: a user-created API key is exchanged
 * for a 24 h access token (no refresh token; ask again with the key). Read-only.
 */
export class PersonalApiAuth {
  private token: AccessToken | null = null;
  private tokenRequest: Promise<AccessToken> | null = null;
  private profile: { displayName: string; profileId: number } | null = null;
  private profileTried = false;

  constructor(private readonly apiKey: string) {}

  get displayName(): string {
    return this.profile?.displayName ?? '';
  }

  get userProfilePk(): number {
    return this.profile?.profileId ?? 0;
  }

  async request<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    await this.ensureProfile();
    return this.send<T>(endpoint, options);
  }

  private async send<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    const url = endpoint.startsWith('http') ? endpoint : `${PERSONAL_API_BASE}${endpoint}`;
    let token = await this.getToken();

    for (let attempt = 0; attempt <= MAX_REQUEST_RETRIES; attempt++) {
      try {
        const response = await axios<T>({
          url,
          method: (options?.method ?? 'GET').toUpperCase(),
          headers: { Authorization: `Bearer ${token.value}`, ...options?.headers },
          data: options?.body,
          timeout: REQUEST_TIMEOUT_MS,
        });
        return response.data;
      } catch (error: unknown) {
        if (!axios.isAxiosError(error)) throw error;
        const status = error.response?.status;

        if (status === 401 && attempt === 0) {
          this.token = null;
          token = await this.getToken();
          continue;
        }
        if (status === 403 || status === 404) {
          throw new PersonalApiUnavailableError(endpoint.split('?')[0]!, status);
        }
        if ((status === 429 || (status && status >= 500)) && attempt < MAX_REQUEST_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, Math.pow(2, attempt) * 1000));
          continue;
        }
        throw error;
      }
    }

    throw new Error('Max retries exceeded');
  }

  private async getToken(): Promise<AccessToken> {
    const now = Math.floor(Date.now() / 1000);
    if (this.token && this.token.expiresAt - now > TOKEN_REUSE_MIN_SECONDS) return this.token;

    // Concurrent tool calls share one token request.
    this.tokenRequest ??= this.fetchToken().finally(() => {
      this.tokenRequest = null;
    });
    this.token = await this.tokenRequest;
    return this.token;
  }

  private async fetchToken(): Promise<AccessToken> {
    try {
      const response = await axios.post(TOKEN_URL, null, {
        headers: { Authorization: `ApiKey ${this.apiKey}` },
        responseType: 'text',
        timeout: REQUEST_TIMEOUT_MS,
      });
      const value = parseTokenResponse(response.data);
      return { value, expiresAt: jwtExpiry(value) };
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && (error.response?.status === 401 || error.response?.status === 403)) {
        throw new Error(
          'Garmin rejected GARMIN_PERSONAL_API_KEY (expired or deleted?). ' +
            'Create a new key in Garmin Connect and update the secret.',
        );
      }
      throw error;
    }
  }

  // Some endpoints take the display name in the path; fetch it once, best effort.
  private async ensureProfile(): Promise<void> {
    if (this.profileTried) return;
    this.profileTried = true;
    try {
      const data = await this.send<Record<string, unknown>>(PROFILE_PATH);
      const displayName = data.displayName as string | undefined;
      const profileId = (data.profileId ?? data.userProfileNumber) as number | undefined;
      if (displayName) this.profile = { displayName, profileId: profileId ?? 0 };
    } catch (error) {
      console.error('Personal API: could not read the profile:', error instanceof Error ? error.message : error);
    }
  }
}
