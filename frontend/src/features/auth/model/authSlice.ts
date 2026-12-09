import {
  createAsyncThunk,
  createSlice,
  type PayloadAction,
} from '@reduxjs/toolkit';
import { jwtDecode } from 'jwt-decode';
import { getAxiosErrorMessage } from '@/shared/lib/errorMessage';
import type { User } from '@/types';
import api from '@/app/api/httpClient';
import { refreshAccessToken } from '@/app/api/refreshAccessToken';
import { authApi } from '@/features/auth/api/authEndpoints';
import { vacancyApi } from '@/features/vacancies/api/vacancyEndpoints';
import { sessionExpired, tokenRefreshed } from './authActions';

interface AuthState {
  user: User | null;
  status: 'authenticated' | 'unauthenticated' | 'loading' | 'checking';
  error: string | null;
}

const initialState: AuthState = {
  user: null,
  status: 'checking',
  error: null,
};

const clearSession = (state: AuthState) => {
  state.user = null;
  state.status = 'unauthenticated';
  state.error = null;
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: { sessionCleared: clearSession },

  extraReducers: (builder) => {
    // LOGIN
    builder.addCase(login.pending, (state) => {
      state.status = 'loading';
      state.error = null;
    });

    builder.addCase(login.fulfilled, (state, action) => {
      state.user = action.payload;
      state.status = 'authenticated';
    });

    builder.addCase(
      login.rejected,
      (state, action: PayloadAction<string | undefined>) => {
        state.user = null;
        state.status = 'unauthenticated';
        state.error = action.payload ?? 'Login failed';
      },
    );

    // REFRESH SESSION
    builder.addCase(refreshSession.fulfilled, (state, action) => {
      state.user = action.payload;
      state.status = 'authenticated';
    });

    builder.addCase(refreshSession.rejected, (state) => {
      state.user = null;
      state.status = 'unauthenticated';
    });

    // Silent refresh from baseApi after a 401 (see baseQueryWithReauth).
    builder.addCase(tokenRefreshed, (state, action) => {
      if (state.user) state.user.token = action.payload;
    });

    builder.addCase(sessionExpired, clearSession);

    // The signed-in user's email is shown from the session, so a successful
    // change has to land here too - otherwise the profile page keeps
    // displaying the old address until the next refresh.
    builder.addMatcher(
      authApi.endpoints.changeEmail.matchFulfilled,
      (state, action) => {
        if (state.user) state.user.email = action.payload.email;
      },
    );
  },
});

const { sessionCleared } = authSlice.actions;

export const login = createAsyncThunk<
  User,
  { email: string; password: string },
  { rejectValue: string }
>('auth/login', async (credentials, { rejectWithValue }) => {
  try {
    const response = await api.post<User>('/auth/login', credentials);
    return response.data;
  } catch (err) {
    return rejectWithValue(getAxiosErrorMessage(err, 'Login failed'));
  }
});

export const logoutSession = createAsyncThunk<void, void>(
  'auth/logout',
  async (_, { dispatch }) => {
    try {
      await api.post('/auth/logout');
    } finally {
      dispatch(sessionCleared());
      dispatch(vacancyApi.util.resetApiState());
    }
  },
);

export const refreshSession = createAsyncThunk<User>(
  'auth/refresh',
  async () => {
    // Shared with baseQueryWithReauth: one /auth/refresh call at a time.
    const accessToken = await refreshAccessToken();
    const { id } = jwtDecode<{ id: string }>(accessToken);
    const user = await api.get<User>(`/users/${id}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    return { ...user.data, token: accessToken };
  },
);

export default authSlice.reducer;
