import { expect, test } from '@playwright/test';

test('player profiles and their backups fit wide and narrow windows with a long profile name', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.goto('/browser-preview/#profiles');
  const players = page.getByRole('region', { name: 'Player profiles' });
  const backups = page.getByRole('region', { name: 'Save backups' });
  const name = 'W'.repeat(80);
  const field = players.getByLabel('New profile name');
  await field.fill(name);
  await field.press('Enter');
  await expect(backups.getByText(name, { exact: true })).toBeVisible();
  const widePlayers = (await players.boundingBox())!;
  const wideBackups = (await backups.boundingBox())!;
  expect(widePlayers.x + widePlayers.width).toBeLessThan(wideBackups.x);

  await page.setViewportSize({ width: 720, height: 540 });
  const narrowPlayers = (await players.boundingBox())!;
  const narrowBackups = (await backups.boundingBox())!;
  expect(narrowPlayers.y + narrowPlayers.height).toBeLessThan(narrowBackups.y);
  for (const section of [players, backups]) {
    expect(await section.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  const switcher = page.getByLabel('Switch player profile. Active profile is ' + name);
  await switcher.click();
  await expect(page.getByRole('link', { name: 'Manage profiles' })).toBeInViewport({ ratio: 1 });
  await switcher.press('Escape');
  await players.getByRole('button', { name: 'Remove ' + name }).click();
  const confirmation = page.getByRole('dialog', { name: 'Remove ' + name + '?' });
  expect(await confirmation.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await players.getByRole('button', { name: 'Switch to Player 1' }).click();
  await expect(backups.getByText('Player 1', { exact: true })).toBeVisible();
  await expect(backups.getByText('Manual', { exact: true })).toBeVisible();
});
