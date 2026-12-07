import { expect, test } from '@playwright/test';

test('optimization, reset and background changes use the floating save notice', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/browser-preview/#settings');
  const performance = page.getByRole('region', { name: 'Performance' });
  const optimize = performance.getByRole('button', { name: 'Auto-optimize (experimental)' });
  await expect(optimize).toBeEnabled();
  const before = await performance.boundingBox();
  await optimize.click();
  const notice = page.locator('.settings-notification');
  await expect(notice).toContainText('Graphics optimized.');
  expect(await performance.boundingBox()).toEqual(before);
  await performance.getByRole('button', { name: 'Reset settings…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore previous graphics' }).click();
  await expect(notice).toContainText('Previous graphics settings restored.');
  const launcher = page.getByRole('region', { name: 'Launcher', exact: true });
  await launcher.getByRole('button', { name: 'Browse' }).click();
  await expect(notice).toContainText('Play background updated.');
  await launcher.getByRole('button', { name: 'Use default' }).click();
  await expect(notice).toContainText('Default Play background restored.');
  await expect(page.locator('#status-message')).toBeHidden();
  await page.clock.fastForward(4100);
  await expect(notice.locator('.settings-toast')).toHaveCount(0);
});

for (const [width, height] of [
  [1524, 1460],
  [1120, 780],
  [720, 540],
]) {
  for (const expanded of [false, true]) {
    test(`Settings confirms a save above This start at ${width} × ${height} with the ${expanded ? 'expanded' : 'collapsed'} rail`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/browser-preview/');
      if (expanded) {
        await page.getByRole('button', { name: 'Show library names' }).click();
      }
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      const sixtyFps = page.getByRole('radio', { name: '60 FPS' });
      const fortyFps = page.getByRole('radio', { name: '40 FPS' });
      await expect(sixtyFps).toBeEnabled();
      await sixtyFps.focus();
      const scroll = page.locator('#scroll');
      const position = await scroll.evaluate((element) => element.scrollTop);
      const card = page.getByRole('complementary', { name: 'This start' });
      const summary = await card.boundingBox();

      await sixtyFps.press('ArrowLeft');
      const toast = page.locator('.settings-notification > *');
      await expect(toast).toBeInViewport({ ratio: 1 });
      await expect(fortyFps).toBeFocused();
      expect(await scroll.evaluate((element) => element.scrollTop)).toBe(position);
      const header = await page.locator('main > header').boundingBox();
      const notification = await toast.boundingBox();
      expect(notification!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
      expect(notification!.x + notification!.width).toBeCloseTo(summary!.x + summary!.width, 0);
      expect(notification!.y + notification!.height).toBeLessThan(summary!.y);
      expect(await card.boundingBox()).toEqual(summary);
      expect(notification!.width).toBeLessThan(200);
      await expect(toast).toHaveText('Settings saved');
    });
  }
}

test('each successful save restarts the single Settings notification', async ({ page }) => {
  await page.clock.install();
  await page.goto('/browser-preview/#settings');
  const toast = page.locator('.settings-notification').getByText('Settings saved', { exact: true });

  await page.getByRole('radio', { name: '40 FPS' }).click();
  await expect(toast).toBeVisible();
  await page.clock.fastForward(2500);
  await page.getByRole('radio', { name: '30 FPS' }).click();
  await expect(page.getByRole('radio', { name: '30 FPS' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '30 FPS' })).toBeChecked();
  await page.clock.fastForward(2000);
  await expect(toast).toHaveCount(1);
  await expect(toast).toBeVisible();
  await page.clock.fastForward(2100);
  await expect(toast).toBeHidden();
});

test('a failed Settings write clears the prior confirmation and shows the error', async ({ page }) => {
  await page.goto('/browser-preview/#settings');
  const toast = page.locator('.settings-notification').getByText('Settings saved', { exact: true });
  await page.getByRole('radio', { name: '40 FPS' }).click();
  await expect(toast).toBeVisible();

  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    bridge.invoke = (command, args) =>
      command === 'update_settings' ? Promise.reject(new Error('Cannot save the settings file.')) : invoke(command, args);
  });
  await page.getByRole('radio', { name: '30 FPS' }).click();
  await expect(page.locator('#status-message')).toHaveText('Cannot save the settings file.');
  await expect(toast).toBeHidden();
  await expect(page.getByRole('radio', { name: '40 FPS' })).toBeChecked();
});

test('Settings confirms input mode changes with the next-start message', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 540 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/browser-preview/#settings');
  await page.getByRole('button', { name: 'Show library names' }).click();
  await page.getByRole('checkbox', { name: 'Mouse and keyboard controls' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use mouse and keyboard' }).click();
  const toast = page.locator('.settings-notification > *');
  await expect(toast).toBeInViewport({ ratio: 1 });
  await expect(toast).toHaveText('Input mode saved for the next game start');
  const scroll = page.locator('#scroll');
  expect(await scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const notification = await toast.boundingBox();
  const summary = await page.getByRole('complementary', { name: 'This start' }).boundingBox();
  expect(notification!.x + notification!.width).toBeCloseTo(summary!.x + summary!.width, 0);
  expect(notification!.width).toBeGreaterThan(220);
  await expect(page.getByRole('checkbox', { name: 'Mouse and keyboard controls' })).toBeChecked();
});

test('Settings keeps the background control and uses app navigation for Profiles and About', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 540 });
  await page.goto('/browser-preview/#settings');
  await page.getByRole('button', { name: 'Show library names' }).click();
  const sections = page.getByRole('navigation', { name: 'Sections' });
  const launcher = page.getByRole('region', { name: 'Launcher', exact: true });
  await expect(launcher.getByText('Background picture', { exact: true })).toBeVisible();
  await expect(launcher.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Back to / })).toHaveCount(0);

  await page.getByLabel(/^Switch player profile/).click();
  await page.getByRole('link', { name: 'Manage profiles', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Profiles', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Settings', exact: true }).click();
  await expect(page).toHaveURL(/#settings$/);

  const about = sections.getByRole('link', { name: 'About', exact: true });
  await expect(about).toBeInViewport({ ratio: 1 });
  await about.click();
  await expect(about).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'About', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Settings', exact: true }).click();
  await expect(page).toHaveURL(/#settings$/);
  await expect(launcher).toBeVisible();
});

test('in-page Back follows the previous app page and preserves browser Forward', async ({ page }) => {
  await page.goto('/browser-preview/');
  await expect(page.getByRole('link', { name: /^Back to / })).toHaveCount(0);
  const sections = page.getByRole('navigation', { name: 'Sections' });
  await sections.getByRole('link', { name: 'About', exact: true }).click();
  await page.getByLabel(/^Switch player profile/).click();
  await page.getByRole('link', { name: 'Manage profiles', exact: true }).click();
  const backToAbout = page.getByRole('link', { name: 'Back to About', exact: true });
  await expect(backToAbout).toBeVisible();
  await page.reload();
  await backToAbout.click();
  await expect(page).toHaveURL(/#about$/);
  await page.goForward();
  await expect(backToAbout).toBeVisible();
});

test('returning to Play resets in-page Back across the tab, library and launcher logo', async ({ page }) => {
  await page.goto('/browser-preview/');
  const sections = page.getByRole('navigation', { name: 'Sections' });
  const about = sections.getByRole('link', { name: 'About', exact: true });
  const settings = sections.getByRole('link', { name: 'Settings', exact: true });
  const backLink = page.getByRole('link', { name: /^Back to / });
  const backToPlay = page.getByRole('link', { name: 'Back to Play', exact: true });
  const playHeading = page.getByRole('heading', { name: 'Grand Theft Auto VI', exact: true });

  await about.click();
  await expect(backToPlay).toBeVisible();
  await sections.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(playHeading).toBeVisible();
  await expect(backLink).toHaveCount(0);
  expect(await page.evaluate(() => history.state.cnfPages)).toEqual(['play']);

  await settings.click();
  const settingsHeading = page.getByRole('heading', { name: 'Settings', exact: true });
  await expect(backToPlay).toBeVisible();
  expect((await backToPlay.boundingBox())!.y).toBeLessThan((await settingsHeading.boundingBox())!.y);
  await backToPlay.click();
  await expect(playHeading).toBeVisible();
  await expect(backLink).toHaveCount(0);
  await page.goForward();
  await expect(backToPlay).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(about).toHaveAttribute('aria-current', 'page');

  await page.getByRole('link', { name: 'GTA VI through CNF' }).click();
  await expect(playHeading).toBeVisible();
  await expect(backLink).toHaveCount(0);
  await settings.click();
  await expect(backToPlay).toBeVisible();
  await page.getByRole('link', { name: 'CNF Launcher', exact: true }).click();
  await expect(playHeading).toBeVisible();
  await expect(backLink).toHaveCount(0);
});

test('a saved Play entry starts a new trail after reload', async ({ page }) => {
  await page.goto('/browser-preview/#play');
  await page.evaluate(() => history.replaceState({ cnfPages: ['about', 'play'] }, '', '#play'));
  await page.reload();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  expect(await page.evaluate(() => history.state.cnfPages)).toEqual(['play', 'settings']);
  await page.getByRole('link', { name: 'Back to Play', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Grand Theft Auto VI', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Back to / })).toHaveCount(0);
});

for (const destination of ['about', 'profiles']) {
  test(`a direct ${destination} link returns to Settings without adding a history entry`, async ({ page }) => {
    await page.goto(`/browser-preview/#${destination}`);
    const historyLength = await page.evaluate(() => history.length);
    const heading = page.getByRole('heading', { name: new RegExp(`^${destination}$`, 'i') });
    const back = page.getByRole('link', { name: 'Back to Settings', exact: true });
    await expect(back).toBeVisible();
    expect((await back.boundingBox())!.y).toBeLessThan((await heading.boundingBox())!.y);
    await back.click();
    await expect(page).toHaveURL(/#settings$/);
    await expect(page.getByRole('link', { name: /^Back to / })).toHaveCount(0);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });
}
