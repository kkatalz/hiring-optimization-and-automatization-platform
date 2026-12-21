import { test as base, type Page } from '@playwright/test';
import {
  API_BASE,
  fulfilledJsonResponse,
  mockAuthenticatedSession,
  registerApiFallback,
} from '../helpers/mockApi';
import { LoginPage } from '../pages/LoginPage';
import { RECRUITER_USER } from './mockedEntities';

type HiringFixtures = {
  loginPage: LoginPage;
  recruiterPage: Page;
};

/** Function that automatically runs the fixtures (e.g. loginPage, recruiterPage) a test asks for */
export const test = base.extend<HiringFixtures>({
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },

  recruiterPage: async ({ page }, use) => {
    // Setup: everything BEFORE await use(page) runs before the test starts
    await registerApiFallback(page);
    await mockAuthenticatedSession(page, RECRUITER_USER);

    await page.route(`${API_BASE}/vacancies/existing-tags`, (route) =>
      fulfilledJsonResponse(route, ['React', 'NestJS', 'Playwright']),
    );
    await page.route(
      `${API_BASE}/vacancies/existing-languages-codes`,
      (route) => fulfilledJsonResponse(route, ['en', 'uk']),
    );

    await use(page); // Hand the configured page to the test
  },
});

// Re-export expect so spec files can import our extended test
export { expect } from '@playwright/test';
