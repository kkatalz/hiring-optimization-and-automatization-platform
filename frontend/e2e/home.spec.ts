import { expect, test } from '@playwright/test';
import { API_BASE } from './helpers/mockApi';

test('landing page renders hero content and navigates to public job board (/browse) ', async ({
  page,
}) => {
  await page.route(`${API_BASE}/auth/refresh`, async (route) => {
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Unauthorized' }),
    });
  });

  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'Hiring Platform', level: 1 }),
  ).toBeVisible();

  await page
    .getByRole('main')
    .getByRole('link', { name: 'Browse vacancies' })
    .first()
    .click();

  await expect(page).toHaveURL(/\/browse$/);
});
