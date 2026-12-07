import { expect, test } from '@playwright/test';

/**
 * Browse, order, fail a payment, pay, see the order confirmed and the confirmation email arrive.
 * Each viewport orders as a different seeded customer, so the two can run side by side.
 */
test('a customer orders, pays and gets the confirmation email', async ({ page }, testInfo) => {
  const email = testInfo.project.name === 'phone' ? 'isla@example.com' : 'oliver@example.com';

  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Shop' })).toBeVisible();

  // Browse and add two products.
  const throwCard = page.locator('article', { hasText: 'Wool Throw' });
  await throwCard.getByRole('button', { name: 'One more' }).click();
  await throwCard.getByRole('button', { name: 'Add to basket' }).click();
  await page.locator('article', { hasText: 'Scented Candle' }).getByRole('button', { name: 'Add to basket' }).click();
  await expect(page.getByRole('link', { name: /Basket\s*3/ })).toBeVisible();

  // Give the email at checkout; the review shows UK VAT.
  await page.getByRole('link', { name: /Basket/ }).click();
  await page.getByLabel('Your email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('VAT 20% (UK)')).toBeVisible();

  // Place the order: 10 minutes to pay.
  await page.getByRole('button', { name: /Place order/ }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  const heading = page.getByRole('heading', { name: /Order #\d+/ });
  const orderTitle = (await heading.textContent())!.trim();
  await expect(page.getByText('Awaiting payment').first()).toBeVisible();
  await expect(page.getByText(/Pay within \d+:\d\d/)).toBeVisible();

  // A failed attempt leaves the order payable.
  await page.getByRole('button', { name: 'Pay (fails)' }).click();
  await expect(page.getByText('Payment failed. 2 attempt(s) left.')).toBeVisible();

  // Then it is paid.
  await page.getByRole('button', { name: 'Pay (succeeds)' }).click();
  await expect(page.getByText('Payment received.')).toBeVisible();
  await expect(page.getByText('Confirmed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request full refund' })).toBeVisible();

  // The confirmation email arrives through the outbox, the queue and the Notifications stub.
  await page.getByRole('link', { name: 'Simulation' }).click();
  const number = orderTitle.replace('Order ', '');
  await expect(page.getByText(`Order ${number} confirmed`)).toBeVisible({ timeout: 20_000 });
});
