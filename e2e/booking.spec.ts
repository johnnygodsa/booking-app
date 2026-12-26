import { expect, test } from '@playwright/test';

test('a customer books and the shop sees it in the calendar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Beard trim/ }).click();
  await page.getByRole('button', { name: /June/ }).click();
  // Skip today, which may have no times left.
  await page.getByRole('group', { name: 'Date' }).locator('button:enabled').nth(1).click();
  await page.getByRole('group', { name: 'Time' }).getByRole('button').first().click();
  await page.getByLabel('Name').fill('Morgan Vale');
  await page.getByLabel('Email').fill('morgan@example.com');
  await page.getByLabel('Phone').fill('555-0142');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('heading', { name: "You're booked" })).toBeVisible();
  const link = await page.getByRole('link', { name: 'Manage my appointment' }).getAttribute('href');

  await page.goto('/admin');
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill('e2e-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const event = page.getByRole('button', { name: /^Morgan Vale, Beard trim with June/ });
  await expect(page.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
  // Wait for the week to load before deciding whether the booking falls in the next one.
  await expect(page.getByText(/^(\d+ bookings|No bookings in this period\.)$/)).toBeVisible();
  if (!(await event.isVisible())) await page.getByRole('button', { name: 'Next' }).click();
  await expect(event).toBeVisible();

  await page.goto(link!);
  await page.getByRole('button', { name: 'Cancel appointment' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByRole('status')).toContainText('cancelled');
});
