import { expect, test } from '@playwright/test';
import {
  API_BASE,
  fulfilledJsonResponse,
  mockSignedOutSession,
  paginate,
  registerApiFallback,
} from './helpers/mockApi';
import { SAMPLE_VACANCIES } from './fixtures/mockedEntities';

test.describe('Public job board (/browse)', () => {
  test.beforeEach(async ({ page }) => {
    // Runs before every test inside its fresh BrowserContext
    await registerApiFallback(page);
    await mockSignedOutSession(page);

    // VacanciesFilters fetches these two public dropdown lists on mount
    await page.route(`${API_BASE}/vacancies/public/existing-tags`, (route) =>
      fulfilledJsonResponse(route, [
        'React',
        'TypeScript',
        'NestJS',
        'PostgreSQL',
      ]),
    );

    await page.route(
      `${API_BASE}/vacancies/public/existing-languages-codes`,
      (route) => fulfilledJsonResponse(route, ['en', 'uk']),
    );
  });

  test('displays open vacancies and filters them with the submitted criteria', async ({
    page,
  }) => {
    await page.route(`${API_BASE}/vacancies/public/search`, async (route) => {
      // Read the JSON body that RTK Query sent in the POST request
      const filters = route.request().postDataJSON() as {
        name?: string;
        minSalary?: number;
      };

      const matched = SAMPLE_VACANCIES.filter((vacancy) => {
        const matchesName =
          !filters.name ||
          vacancy.name.toLowerCase().includes(filters.name.toLowerCase());

        const matchesSalary =
          !filters.minSalary || (vacancy.minSalary ?? 0) >= filters.minSalary;

        return matchesName && matchesSalary;
      });

      await fulfilledJsonResponse(route, paginate(matched));
    });

    await page.goto('/browse');

    await expect(page.getByText('2 open positions')).toBeVisible();
    await expect(page.getByText('React Developer')).toBeVisible();
    await expect(page.getByText('NestJS Backend Engineer')).toBeVisible();

    // Set filters
    await page.getByLabel('Name').fill('React');
    await page.getByLabel('Min salary').fill('4000');

    const searchRequestPromise = page.waitForRequest(
      (req) =>
        req.url().endsWith('/api/vacancies/public/search') &&
        req.method() === 'POST',
    );

    await page.getByRole('button', { name: 'Apply Filters' }).click();

    const searchRequest = await searchRequestPromise;

    expect(searchRequest.postDataJSON()).toMatchObject({
      name: 'React',
      minSalary: 4000,
    });

    await expect(page.getByText('1 open positions')).toBeVisible();
    await expect(page.getByText('React Developer')).toBeVisible();

    // toBeHidden() retries until the filtered-out card is removed from the DOM
    await expect(page.getByText('NestJS Backend Engineer')).toBeHidden();
  });

  test('opens vacancy details with screening questions preview and sign-in button', async ({
    page,
  }) => {
    const reactVacancy = SAMPLE_VACANCIES[0];

    await page.route(`${API_BASE}/vacancies/public/search`, async (route) => {
      await fulfilledJsonResponse(route, paginate([reactVacancy]));
    });

    await page.route(
      `${API_BASE}/vacancies/browse/${reactVacancy.id}`,
      async (route) => {
        await fulfilledJsonResponse(route, reactVacancy);
      },
    );

    await page.route(
      `${API_BASE}/vacancies/public/${reactVacancy.id}/questions`,
      async (route) => {
        await fulfilledJsonResponse(route, [
          {
            vacancyId: reactVacancy.id,
            questionId: 'quest-1',
            isRequired: true,
            label: 'Have experience working with React?',
            type: 'boolean',
          },
        ]);
      },
    );

    await page.goto('/browse');
    await page.getByText(reactVacancy.name).click();

    await expect(page).toHaveURL(`/browse/${reactVacancy.id}/overview`);
    await expect(page.getByText(reactVacancy.description)).toBeVisible();

    await expect(
      page.getByText('Have experience working with React?'),
    ).toBeVisible();

    await expect(
      page.getByRole('link', { name: 'Sign in to apply' }),
    ).toBeVisible();
  });
});
