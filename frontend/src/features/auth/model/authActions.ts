import { createAction } from '@reduxjs/toolkit';

// These live outside authSlice on purpose: baseApi dispatches them, and
// authSlice imports endpoints that are injected into baseApi. Importing
// authSlice from baseApi would create an import cycle.

/** The refresh cookie gave us a new access token; the user stays the same. */
export const tokenRefreshed = createAction<string>('auth/tokenRefreshed');

/** The refresh cookie is missing, expired or invalid: the session is over. */
export const sessionExpired = createAction('auth/sessionExpired');
