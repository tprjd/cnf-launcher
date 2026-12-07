import { expect, test } from '@playwright/test';
import type { LauncherState } from '../src/platform/tauri/bridge';

test('Play quick settings share player, console and FPS choices with the rest of the launcher', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.goto('/browser-preview/');
  const quick = page.getByRole('region', { name: 'Quick settings' });
  await expect(quick).toBeVisible();
  const player = quick.getByLabel(/^Player profile,/);
  await player.press('Enter');
  const guest = quick.getByRole('button', { name: 'Guest', exact: true });
  await expect(guest).toBeVisible();
  await player.press('Tab');
  await expect(guest).toBeFocused();
  await guest.press('Escape');
  await expect(guest).toBeHidden();
  await expect(player).toBeFocused();
  await player.press('Enter');
  await player.press('Tab');
  await guest.press('Enter');
  await expect(player).toBeFocused();
  await expect(page.locator('#profile-data-status')).toContainText('\\profiles\\guest\\data');
  await expect(page.getByLabel('Switch player profile. Active profile is Guest')).toBeVisible();
  await quick.getByRole('radio', { name: 'Series X' }).click();
  await quick.getByRole('radio', { name: '40 FPS' }).click();
  const sections = page.getByRole('navigation', { name: 'Sections' });
  await sections.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('radio', { name: 'Series X' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '40 FPS' })).toBeChecked();
  await page.getByRole('radio', { name: '30 FPS' }).click();
  await sections.getByRole('link', { name: 'Play' }).click();
  await expect(quick.getByRole('radio', { name: '30 FPS' })).toBeChecked();
  await page.reload();
  await expect(quick.getByRole('radio', { name: 'Series X' })).toBeChecked();
  await expect(quick.getByRole('radio', { name: '30 FPS' })).toBeChecked();
  await expect(player).toHaveText('Guest');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await player.click();
  await expect(quick.getByRole('button', { name: 'Player 1', exact: true })).toBeDisabled();
  await player.press('Escape');
  await expect(quick.getByRole('radio', { name: 'Series X' })).toBeDisabled();
  await expect(quick.getByRole('radio', { name: '30 FPS' })).toBeDisabled();
});

test('experimental PS5 Pro selection persists and changes the simulated launch command', async ({ page }) => {
  await page.goto('/browser-preview/');
  const quick = page.getByRole('region', { name: 'Quick settings' });
  const profile = quick.getByRole('radio', { name: 'PS5 Pro *', exact: true });
  const note = quick.getByText(/experimental graphics preset/i);
  await expect(profile).toBeVisible();
  await expect(note).toBeHidden();
  await profile.click();
  await expect(note).toBeVisible();
  await expect(profile).toHaveAccessibleDescription(/experimental.*simulated/i);
  const fps = await quick.getByRole('radiogroup', { name: 'FPS limit' }).boundingBox();
  expect((await note.boundingBox())!.y).toBeGreaterThan(fps!.y + fps!.height);
  await page.reload();
  await expect(profile).toBeChecked();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'PS5 Pro *' })).toBeChecked();
  await expect(page.locator('#cmd')).toContainText('--execute --preset ps5-pro -- -skipToIIS');
  const settings = page.getByRole('region', { name: 'Performance' });
  await expect(settings.getByText(/experimental graphics preset/i)).toBeVisible();
  await settings.getByRole('radio', { name: 'Series S' }).click();
  await expect(settings.getByText(/experimental graphics preset/i)).toBeHidden();
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(note).toBeHidden();
  await profile.click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(profile).toBeDisabled();
  await expect(page.locator('#session-log')).toContainText('--preset ps5-pro --');
});

test('desktop PS5 Pro availability follows the explicit runtime check', async ({ page }) => {
  await page.goto('/browser-preview/');
  await expect(page.getByRole('region', { name: 'Quick settings' })).toBeVisible();
  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    let checks = 0;
    bridge.invoke = async (command, args) => {
      if (command === 'check_ps5_pro' && ++checks === 1) {
        throw new Error('The selected CNF runtime does not list the PS5 Pro preset.');
      }
      if (command === 'check_ps5_pro' || command === 'launcher_state' || command === 'update_settings') {
        const state = (await invoke(command === 'check_ps5_pro' ? 'launcher_state' : command, args)) as LauncherState;
        return { ...state, supportsPs5Pro: checks > 1, simulatesPs5Pro: false };
      }
      return invoke(command, args);
    };
  });
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const performance = page.getByRole('region', { name: 'Performance' });
  const profile = performance.getByRole('radio', { name: 'PS5 Pro *', exact: true });
  const check = performance.getByRole('button', { name: 'Check PS5 Pro support' });
  await expect(profile).toBeDisabled();
  await expect(profile).toHaveAccessibleDescription(/requires a CNF runtime that supports PS5 Pro/i);
  await expect(performance.getByText(/requires a CNF runtime that supports PS5 Pro/i)).toBeVisible();
  await check.click();
  await expect(page.locator('#status-message')).toContainText('does not list the PS5 Pro preset');
  await expect(profile).toBeDisabled();
  await check.click();
  await expect(profile).toBeEnabled();
  await profile.click();
  await expect(profile).toBeChecked();
  await expect(profile).toHaveAccessibleDescription(/graphics preset for the Series X base/);
  await expect(page.locator('#cmd')).toContainText('--preset ps5-pro');
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  const quick = page.getByRole('region', { name: 'Quick settings' });
  await expect(quick.getByRole('radio', { name: 'PS5 Pro *', exact: true })).toBeChecked();
});

test('quick settings precede Setup and follow the Play button at compact widths', async ({ page }) => {
  await page.goto('/browser-preview/');
  for (const [width, height] of [
    [1120, 780],
    [720, 540],
  ]) {
    await page.setViewportSize({ width, height });
    const quick = page.getByRole('region', { name: 'Quick settings' });
    await expect(quick).toBeVisible();
    const card = (await quick.boundingBox())!;
    const setup = (await page.getByRole('complementary', { name: 'Setup' }).boundingBox())!;
    const play = (await page.getByRole('button', { name: 'Play', exact: true }).boundingBox())!;
    expect(card.x).toBeCloseTo(setup.x, 0);
    expect(card.y + card.height).toBeLessThanOrEqual(setup.y);
    if (width === 720) {
      expect(card.y).toBeGreaterThan(play.y + play.height);
      expect(card.x).toBeCloseTo(play.x, 0);
    } else {
      expect(card.x).toBeGreaterThan(play.x + play.width);
    }
  }
});
