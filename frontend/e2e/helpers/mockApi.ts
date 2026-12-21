import type { Page, Route } from '@playwright/test';
import type { PaginatedResponse, User } from '../../src/types';

export const API_BASE = 'http://localhost:5174/api';

/** Shorthand helper so tests do not repeat contentType and JSON.stringify on every mock.
 *  Fulfils with status, contentType and body */
export async function fulfilledJsonResponse(
  route: Route,
  body: unknown,
  status = 200,
): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

/** Safety net for Playwright tests that mock backend endpoints.
 * Ensures any unmocked request under ${API_BASE}/** immediately fails loudly
 * with a clear 404 JSON message telling you which URL wasn't mocked
 */
export async function registerApiFallback(page: Page): Promise<void> {
  await page.route(`${API_BASE}/**`, async (route) => {
    await fulfilledJsonResponse(
      route,
      { message: `Unmocked API route: ${route.request().url()}` },
      404,
    );
  });
}

export async function mockSignedOutSession(page: Page): Promise<void> {
  await page.route(`${API_BASE}/auth/refresh`, async (route) => {
    await fulfilledJsonResponse(route, { message: 'Unauthorized' }, 401);
  });
}

export function createFakeJwt(userId: string): string {
  const encode = (obj: object) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');

  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ id: userId })}.mock-signature`;
}

export async function mockAuthenticatedSession(
  page: Page,
  user: User,
): Promise<void> {
  const accessToken = createFakeJwt(user.id);

  await page.route(`${API_BASE}/auth/refresh`, async (route) => {
    await fulfilledJsonResponse(route, { accessToken });
  });

  await page.route(`${API_BASE}/users/${user.id}`, async (route) => {
    await fulfilledJsonResponse(route, user);
  });
}

export function paginate<T>(items: T[]): PaginatedResponse<T> {
  return {
    data: items,
    total: items.length,
    page: 1,
    limit: 10,
    totalPages: items.length > 0 ? 1 : 0,
  };
}
