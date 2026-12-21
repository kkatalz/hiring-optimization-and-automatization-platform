import { expect, test } from '@playwright/test';
import {
  API_BASE,
  createFakeJwt,
  fulfilledJsonResponse,
  mockSignedOutSession,
  paginate,
  registerApiFallback,
} from './helpers/mockApi';
import { LoginPage } from './pages/LoginPage';
import { CANDIDATE_USER, RECRUITER_USER } from './fixtures/mockedEntities';

test.describe('Authentication and route guards', () => {
  test.beforeEach(async ({ page }) => {
    await registerApiFallback(page);
    await mockSignedOutSession(page);
  });

  test('redirects an unauthenticated visitor from /vacancies to /login', async ({
    page,
  }) => {
    await page.goto('/vacancies');

    await expect(page).toHaveURL(/\/login$/);

    // exact: true - makes string case-sensitive
    await expect(page.getByText('Sign in', { exact: true })).toBeVisible();
  });

  test('shows backend error message on invalid login and toggles password visibility', async ({
    page,
  }) => {
    await page.route(`${API_BASE}/auth/login`, (route) =>
      fulfilledJsonResponse(
        route,
        { message: 'Invalid email or password' },
        401,
      ),
    );

    const loginPage = new LoginPage(page);
    await loginPage.goto();

    // Verify PasswordField's eye button switches <input type="password"> to <input type="text">
    await loginPage.passwordInput.fill('WrongPass123!');
    await expect(loginPage.passwordInput).toHaveAttribute('type', 'password');

    await loginPage.showPasswordButton.click();
    await expect(loginPage.passwordInput).toHaveAttribute('type', 'text');

    await loginPage.signIn('recruiter@acme.com', 'WrongPass123!');

    await expect(loginPage.errorAlert).toContainText(
      'Invalid email or password',
    );
    await expect(page).toHaveURL(/\/login$/);
  });

  test('redirects a recruiter to /vacancies after login and shows staff navigation', async ({
    page,
  }) => {
    await page.route(`${API_BASE}/auth/login`, (route) =>
      fulfilledJsonResponse(route, {
        ...RECRUITER_USER,
        token: createFakeJwt(RECRUITER_USER.id),
      }),
    );

    await page.route(`${API_BASE}/vacancies/search`, (route) =>
      fulfilledJsonResponse(route, paginate([])),
    );

    await page.route(`${API_BASE}/vacancies/existing-tags`, (route) =>
      fulfilledJsonResponse(route, []),
    );

    await page.route(
      `${API_BASE}/vacancies/existing-languages-codes`,
      (route) => fulfilledJsonResponse(route, []),
    );

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.signIn(RECRUITER_USER.email, 'ValidPass123!');

    await expect(page).toHaveURL(/\/vacancies$/);

    await expect(
      page.getByRole('button', { name: '+ New Vacancy' }),
    ).toBeVisible();

    await expect(page.getByRole('link', { name: 'Billing' })).toBeVisible();
  });

  test('redirects a candidate to /browse and blocks /vacancies via RequireRole', async ({
    page,
  }) => {
    await page.route(`${API_BASE}/auth/login`, (route) =>
      fulfilledJsonResponse(route, {
        ...CANDIDATE_USER,
        token: createFakeJwt(CANDIDATE_USER.id),
      }),
    );

    await page.route(`${API_BASE}/vacancies/public/search`, (route) =>
      fulfilledJsonResponse(route, paginate([])),
    );

    await page.route(`${API_BASE}/vacancies/public/existing-tags`, (route) =>
      fulfilledJsonResponse(route, []),
    );

    await page.route(
      `${API_BASE}/vacancies/public/existing-languages-codes`,
      (route) => fulfilledJsonResponse(route, []),
    );

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.signIn(CANDIDATE_USER.email, 'ValidPass123!');

    await expect(page).toHaveURL(/\/browse$/);

    // PermanentDrawer only renders the Billing link for staff roles
    await expect(page.getByRole('link', { name: 'Billing' })).toBeHidden();

    await page.route(`${API_BASE}/auth/refresh`, (route) =>
      fulfilledJsonResponse(route, {
        accessToken: createFakeJwt(CANDIDATE_USER.id),
      }),
    );
    await page.route(`${API_BASE}/users/${CANDIDATE_USER.id}`, (route) =>
      fulfilledJsonResponse(route, CANDIDATE_USER),
    );

    await page.goto('/vacancies');

    await expect(
      page.getByText('Sorry, this page is not accessible for candidates.'),
    ).toBeVisible();
  });
});
