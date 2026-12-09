import { baseURL } from '@/app/config';
import type { RootState } from '@/app/store';
import { refreshAccessToken } from '@/app/api/refreshAccessToken';
import {
  sessionExpired,
  tokenRefreshed,
} from '@/features/auth/model/authActions';
import {
  fetchBaseQuery,
  type BaseQueryApi,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';

/** Pass as an endpoint's extraOptions: the request goes out without a token. */
export const PUBLIC_ENDPOINT = { isPublic: true };

const isPublicRequest = (extraOptions: unknown) =>
  !!(extraOptions as typeof PUBLIC_ENDPOINT | undefined)?.isPublic;

const getToken = (state: unknown) => (state as RootState).auth.user?.token;

const rawBaseQuery = fetchBaseQuery({
  baseUrl: baseURL,
  credentials: 'include', // sends the httpOnly refresh_token cookie
  prepareHeaders: (headers, { getState, extraOptions }) => {
    if (isPublicRequest(extraOptions)) return headers;

    const token = getToken(getState());
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  },
});

const tryRefresh = async (): Promise<string | null> => {
  try {
    return await refreshAccessToken();
  } catch {
    return null; // no valid refresh cookie: the session is over
  }
};

/**
 * Builds the baseQuery for baseApi: fetchBaseQuery plus "refresh on 401".
 *
 * On a 401 for a logged-in user, it gets a new access token from the refresh
 * cookie and retries the request once. If the refresh fails, it ends the
 * session (RequireAuth then sends the user to the login page) and calls
 * onSessionExpired, which baseApi uses to drop the old user's cache.
 *
 * It's a factory because the cache reset needs baseApi, and baseApi needs
 * this baseQuery first: passing a callback avoids an import cycle.
 */
export const createBaseQueryWithReauth =
  (
    onSessionExpired: (dispatch: BaseQueryApi['dispatch']) => void,
  ): BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> =>
  async (args, api, extraOptions = {}) => {
    const tokenUsed = getToken(api.getState());
    let result = await rawBaseQuery(args, api, extraOptions);

    // No token was sent, so a 401 here is not "token expired" (a public
    // endpoint, or a wrong password). Nothing to refresh.
    if (
      result.error?.status !== 401 ||
      isPublicRequest(extraOptions) ||
      !tokenUsed
    )
      return result;

    // Another request may have refreshed while this one was on the way.
    // Then the token in the store is already new: just retry with it.
    const currentToken = getToken(api.getState());
    const freshToken =
      currentToken && currentToken !== tokenUsed
        ? currentToken
        : await tryRefresh();

    if (!freshToken) {
      // Only end the session if it is still the one this request belonged to
      if (getToken(api.getState()) === tokenUsed) {
        api.dispatch(sessionExpired());
        onSessionExpired(api.dispatch);
      }
      return result;
    }

    if (freshToken !== getToken(api.getState()))
      api.dispatch(tokenRefreshed(freshToken));

    result = await rawBaseQuery(args, api, extraOptions);
    return result;
  };
