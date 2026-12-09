import api from '@/app/api/httpClient';

// One refresh at a time, for the whole app. The page refresh(refreshSession)
// and the refresh after a 401 (baseQueryWithReauth) both
// come here, so when they happen together, or when a page fires 3 queries
// right after the token expired, /auth/refresh is called only once and
// everyone waits for the same answer.
let refreshInFlight: Promise<string> | null = null;

/**
 * Trades the httpOnly refresh_token cookie for a new access token.
 * Rejects when the cookie is missing, expired or invalid.
 */
export const refreshAccessToken = (): Promise<string> => {
  refreshInFlight ??= api
    .post<{ accessToken: string }>('/auth/refresh')
    .then(({ data }) => data.accessToken)
    .finally(() => {
      refreshInFlight = null;
    });

  return refreshInFlight;
};
