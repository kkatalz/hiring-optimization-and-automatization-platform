import { createBaseQueryWithReauth } from '@/app/api/baseQueryWithReauth';
import { createApi } from '@reduxjs/toolkit/query/react';

export { PUBLIC_ENDPOINT } from '@/app/api/baseQueryWithReauth';

export const baseApi = createApi({
  reducerPath: 'baseApi',
  // Adds the access token, and refreshes it on a 401.
  baseQuery: createBaseQueryWithReauth((dispatch) => {
    dispatch(baseApi.util.resetApiState()); // drop the old user's cache
  }),
  tagTypes: [
    'Vacancy',
    'Submission',
    'Question',
    'Interview',
    'CandidateProfile',
    'Billing',
  ],
  endpoints: () => ({}),
});
