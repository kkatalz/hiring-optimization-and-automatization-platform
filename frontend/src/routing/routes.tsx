import { createBrowserRouter, Navigate } from 'react-router-dom';
import { RestoreSession } from './RestoreSession';
import { LoginForm } from '../features/auth/components/LoginForm';
import { RequireAuth } from './RequireAuth';
import MainVacanciesPage from '../features/vacancies/pages/MainVacanciesPage';
import VacancyDetailsPage from '../features/vacancies/pages/VacancyDetailsPage';
import MainVacancySubmissionsPage from '../features/vacancySubmissions/pages/MainVacancySubmissionsPage';
import StaffVacancyOverview from '../features/vacancies/components/tabs/StaffVacancyOverview';
import VacancyOverview from '../features/vacancies/components/tabs/VacancyOverview';
import ScreeningQuestionsView from '../features/vacancies/components/tabs/ScreeningQuestionsView';
import AppLayout from '../layout/AppLayout';
import { RequireRole } from './RequireRole';
import BrowseVacancies from '../features/vacancies/pages/BrowseVacancies';
import PublicVacancy from '../features/vacancies/pages/PublicVacancy';
import SubmissionDetailPage from '@/features/vacancySubmissions/pages/SubmissionDetailPage';
import MyProfilePage from '@/features/profile/pages/MyProfilePage';
import ResetPasswordPage from '@/features/auth/pages/ResetPasswordPage';
import RegisterPage from '@/features/auth/pages/RegisterPage';
import HomePage from '@/features/home/pages/HomePage';
import BillingPage from '@/features/billing/pages/BillingPage';

const routes = createBrowserRouter([
  {
    Component: RestoreSession,
    children: [
      {
        path: '/login',
        Component: LoginForm,
      },

      {
        path: '/register',
        Component: RegisterPage,
      },

      // Where the emailed password-reset link lands. Public by necessity: the
      // visitor cannot sign in, and the token in the query string is the only
      // credential they have.
      {
        path: '/reset-password',
        Component: ResetPasswordPage,
      },

      {
        element: <AppLayout />,
        children: [
          // The landing page. Open to everyone
          { path: '/', Component: HomePage },

          // The public vacancy list
          { path: '/browse', Component: BrowseVacancies },

          {
            Component: RequireAuth,
            children: [
              {
                // Only for admin, superAdmin and recruiter
                Component: RequireRole,
                children: [
                  { path: '/vacancies', Component: MainVacanciesPage },
                  { path: '/billing', Component: BillingPage },
                ],
              },
            ],
          },
        ],
      },

      // Detail screens
      {
        element: <AppLayout />,
        children: [
          {
            path: '/browse/:vacancyId',
            Component: PublicVacancy, // public endpoint
            children: [
              {
                index: true,
                element: <Navigate to='overview' replace />,
              },
              {
                path: 'overview',
                Component: VacancyOverview,
              },
            ],
          },
          {
            Component: RequireAuth,
            children: [
              { path: '/my-profile', Component: MyProfilePage },

              {
                // Only for admin, superAdmin and recruiter
                Component: RequireRole,
                children: [
                  {
                    path: '/vacancies/:vacancyId',
                    Component: VacancyDetailsPage,
                    children: [
                      {
                        index: true,
                        element: <Navigate to='candidates' replace />,
                      },
                      {
                        path: 'candidates',
                        Component: MainVacancySubmissionsPage,
                      },
                      { path: 'overview', Component: StaffVacancyOverview },
                      {
                        path: 'screening-questions',
                        Component: ScreeningQuestionsView,
                      },
                    ],
                  },
                  {
                    path: '/vacancies/:vacancyId/vacancy-submissions/:submissionId',
                    Component: SubmissionDetailPage,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);

export default routes;
