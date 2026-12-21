import type { Vacancy } from '../src/types';
import { RECRUITER_USER, SAMPLE_VACANCIES } from './fixtures/mockedEntities';
import { expect, test } from './fixtures/testFixtures';
import { API_BASE, fulfilledJsonResponse, paginate } from './helpers/mockApi';

test.describe('Recruiter vacancy management (/vacancies)', () => {
  test('creates a vacancy through the dialog and shows it after RTK Query refetches', async ({
    recruiterPage,
  }) => {
    const vacancies: Vacancy[] = [SAMPLE_VACANCIES[0]];

    await recruiterPage.route(`${API_BASE}/vacancies/search`, (route) =>
      fulfilledJsonResponse(route, paginate(vacancies)),
    );

    await recruiterPage.route(`${API_BASE}/vacancies`, async (route) => {
      if (route.request().method() !== 'POST') {
        // Hand non-POST requests to the next matching route (our 404 fallback)
        await route.fallback();
        return;
      }

      const payload = route.request().postDataJSON() as {
        name: string;
        description: string;
        minSalary?: number;
        maxSalary?: number;
      };

      const created: Vacancy = {
        id: 'vac-created',
        name: payload.name,
        description: payload.description,
        minSalary: payload.minSalary,
        maxSalary: payload.maxSalary,
        tenantId: RECRUITER_USER.tenantId!,
        createdById: RECRUITER_USER.id,
        numberOfSubmissions: 0,
        createdAt: '2026-04-10T12:00:00.000Z',
      };

      // Update our in-memory list so RTK Query's automatic refetch returns the new vacancy
      vacancies.unshift(created);
      await fulfilledJsonResponse(route, created, 201);
    });

    await recruiterPage.goto('/vacancies');
    await expect(recruiterPage.getByText('1 open positions')).toBeVisible();

    await recruiterPage.getByRole('button', { name: '+ New Vacancy' }).click();

    // Scope inside the dialog so Name / Min salary do not collide with VacanciesFilters behind it
    const dialog = recruiterPage.getByRole('dialog', {
      name: 'Create Vacancy',
    });

    await dialog.getByLabel(/^Name/).fill('QA Automation Engineer');
    await dialog
      .getByLabel(/^Description/)
      .fill('Own Playwright end-to-end tests across the hiring platform.');
    await dialog.getByLabel('Min salary').fill('3500');
    await dialog.getByLabel('Max salary').fill('5000');

    const createRequestPromise = recruiterPage.waitForRequest(
      (req) => req.url().endsWith('/api/vacancies') && req.method() === 'POST',
    );

    await dialog.getByRole('button', { name: 'Create Vacancy' }).click();

    const createRequest = await createRequestPromise;

    expect(createRequest.postDataJSON()).toMatchObject({
      name: 'QA Automation Engineer',
      minSalary: 3500,
      maxSalary: 5000,
    });

    await expect(
      dialog.getByText('Vacancy created successfully!'),
    ).toBeVisible();

    // CreateVacancy keeps the modal open on success — click Cancel to close it and inspect the list
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await expect(recruiterPage.getByText('2 open positions')).toBeVisible();
    await expect(
      recruiterPage.getByText('QA Automation Engineer'),
    ).toBeVisible();
  });

  test('displays the Free-plan vacancy limit error alert when backend returns 403', async ({
    recruiterPage,
  }) => {
    await recruiterPage.route(`${API_BASE}/vacancies/search`, (route) =>
      fulfilledJsonResponse(route, paginate(SAMPLE_VACANCIES)),
    );

    await recruiterPage.route(`${API_BASE}/vacancies`, async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }

      await fulfilledJsonResponse(
        route,
        {
          statusCode: 403,
          error: 'Forbidden',
          message: 'Free plan is limited to 3 vacancies. Upgrade to Pro.',
        },
        403,
      );
    });

    await recruiterPage.goto('/vacancies');
    await recruiterPage.getByRole('button', { name: '+ New Vacancy' }).click();

    const dialog = recruiterPage.getByRole('dialog', {
      name: 'Create Vacancy',
    });

    await dialog.getByLabel(/^Name/).fill('Fourth Vacancy');
    await dialog.getByLabel(/^Description/).fill('Should be blocked on Free.');
    await dialog.getByRole('button', { name: 'Create Vacancy' }).click();

    await expect(dialog.getByRole('alert')).toContainText(
      'Free plan is limited to 3 vacancies. Upgrade to Pro.',
    );
  });

  test('deletes a vacancy after confirming in the alert dialog', async ({
    recruiterPage,
  }) => {
    let vacancies: Vacancy[] = [...SAMPLE_VACANCIES];

    await recruiterPage.route(`${API_BASE}/vacancies/search`, (route) =>
      fulfilledJsonResponse(route, paginate(vacancies)),
    );

    await recruiterPage.route(
      `${API_BASE}/vacancies/${SAMPLE_VACANCIES[0].id}`,
      async (route) => {
        if (route.request().method() !== 'DELETE') {
          await route.fallback();
          return;
        }

        vacancies = vacancies.filter((v) => v.id !== SAMPLE_VACANCIES[0].id);
        await fulfilledJsonResponse(route, SAMPLE_VACANCIES[0]);
      },
    );

    await recruiterPage.goto('/vacancies');
    await expect(recruiterPage.getByText('2 open positions')).toBeVisible();

    // Click Delete on the first vacancy card (React Developer)
    await recruiterPage.getByRole('button', { name: 'Delete' }).first().click();

    // DeleteEntityButton.tsx renders its confirmation modal with role="alertdialog"
    const confirmDialog = recruiterPage.getByRole('alertdialog', {
      name: 'Delete Vacancy',
    });
    await confirmDialog.getByRole('button', { name: 'Delete' }).click();

    await expect(
      recruiterPage.getByText('Vacancy deleted successfully!'),
    ).toBeVisible();
    await expect(recruiterPage.getByText('1 open positions')).toBeVisible();
    await expect(recruiterPage.getByText('React Developer')).toBeHidden();
  });
});
