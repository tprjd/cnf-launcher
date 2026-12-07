import { expect, test } from '@playwright/test';

test('a stale tab protects the displayed player’s saves and cannot select a removed player profile', async ({ context, page }) => {
  const other = await context.newPage();
  await Promise.all([page.goto('/browser-preview/#profiles'), other.goto('/browser-preview/#profiles')]);
  const guest = page.getByRole('button', { name: 'Switch to Guest' });
  await expect(guest).toBeEnabled();
  await other.getByRole('button', { name: 'Switch to Guest' }).click();
  await expect(other.getByText('Guest is active.')).toBeVisible();
  await page.getByRole('button', { name: 'Back up saves now' }).click();
  await expect(page.getByText(/active player profile changed in another tab/)).toBeVisible();
  await other.reload();
  await expect(other.getByText('No save snapshots yet.')).toBeVisible();
  await other.getByRole('button', { name: 'Remove Guest' }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'Remove profile' }).click();
  await expect(other.getByText('Guest was removed.')).toBeVisible();
  await guest.click();
  await expect(page.getByRole('status').filter({ hasText: 'no longer available' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Switch player profile. Active profile is Player 1')).toBeVisible();
});

test('preview edits remain available in the tab when browser storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage is blocked.', 'SecurityError');
      },
    });
  });
  await page.goto('/browser-preview/#settings');
  await page.getByRole('radio', { name: '40 FPS' }).click();
  await expect(page.getByText('Settings saved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('radio', { name: '40 FPS' })).toBeChecked();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('radio', { name: '40 FPS' })).toBeChecked();
});

test('simultaneous edits in two preview tabs both survive reload', async ({ context, page }) => {
  const other = await context.newPage();
  await Promise.all([page.goto('/browser-preview/#settings'), other.goto('/browser-preview/#settings')]);
  const frameRate = page.getByRole('radio', { name: '40 FPS' });
  const skipIntro = other.getByRole('checkbox', { name: 'Skip intro' });
  await Promise.all([frameRate.click(), skipIntro.click()]);
  await Promise.all([expect(frameRate).toBeChecked(), expect(skipIntro).not.toBeChecked()]);
  await page.reload();
  await expect(frameRate).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Skip intro' })).not.toBeChecked();
});

test('rapid backups stay independently selectable after reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T12:00:00Z'));
  await page.goto('/browser-preview/#profiles');
  const backup = page.getByRole('button', { name: 'Back up saves now' });
  await backup.click();
  await backup.click();
  await expect(page.locator('#snapshot-rows > li')).toHaveCount(3);
  await page.reload();
  await backup.click();
  const rows = page.locator('#snapshot-rows > li');
  await expect(rows).toHaveCount(4);
  await rows.nth(2).getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(rows.nth(2).getByRole('button', { name: 'Unarchive' })).toBeVisible();
  await expect(rows.first().getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
});

test('older preview backups with the same ID keep their separate archive flags', async ({ page }) => {
  await page.goto('/browser-preview/#profiles');
  await page.getByRole('button', { name: 'Back up saves now' }).click();
  await expect(page.locator('#snapshot-rows > li')).toHaveCount(2);
  await page.evaluate(() => {
    const key = 'cnf-launcher.browser-preview.v1';
    const saved = JSON.parse(localStorage.getItem(key)!);
    saved.snapshots.default.unshift({ ...saved.snapshots.default[0], archived: true });
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  const rows = page.locator('#snapshot-rows > li');
  await expect(rows.first().getByRole('button', { name: 'Unarchive' })).toBeVisible();
  await rows.nth(1).getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(rows.nth(1).getByRole('button', { name: 'Unarchive' })).toBeVisible();
  await page.reload();
  await expect(rows.nth(1).getByRole('button', { name: 'Unarchive' })).toBeVisible();
  await expect(rows.first().getByRole('button', { name: 'Unarchive' })).toBeVisible();
});

test('CNF defaults restore controls, startup and graphics in the preview', async ({ page }) => {
  await page.goto('/browser-preview/#settings');
  const keyboard = page.getByRole('checkbox', { name: 'Mouse and keyboard controls' });
  await keyboard.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use mouse and keyboard' }).click();
  await page.getByRole('radio', { name: 'Stick emulation' }).click();
  await page.getByRole('checkbox', { name: 'Skip intro' }).click();
  await page.getByRole('radio', { name: 'Series X', exact: true }).click();
  await page.getByRole('radio', { name: '30 FPS' }).click();
  await page.getByLabel('Texture memory (MiB or default)').fill('2500');
  await page.getByLabel('Texture memory (MiB or default)').press('Enter');
  await page.getByRole('button', { name: 'Reset settings…' }).click();
  await page.getByRole('button', { name: 'Use CNF defaults' }).click();
  await expect(keyboard).not.toBeChecked();
  await expect(page.getByRole('radio', { name: 'Direct 1:1' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Skip intro' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Series S' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '60 FPS' })).toBeChecked();
  await expect(page.getByLabel('Texture memory (MiB or default)')).toHaveValue('default');
});

test('browser preview simulates play and keeps settings until reset', async ({ page }) => {
  await page.goto('/browser-preview/');
  await expect(page).toHaveTitle('CNF Launcher · Browser preview');
  await expect(page.getByText('Simulated launcher')).toBeVisible();

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await expect(page.locator('#session-log')).toContainText('Demo game started');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.locator('#stop-accept').click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel(/^Switch player profile/).click();
  await page.getByRole('link', { name: 'Manage profiles', exact: true }).click();
  await expect(page.locator('#snapshot-rows')).toContainText('Automatic');
  await page.getByRole('link', { name: 'Back to Settings', exact: true }).click();
  const frameRate = page.getByRole('radiogroup', { name: 'Frame rate' });
  const sixtyFps = frameRate.getByRole('radio', { name: '60 FPS' });
  const fortyFps = frameRate.getByRole('radio', { name: '40 FPS' });
  await expect(sixtyFps).toBeChecked();
  await sixtyFps.press('ArrowLeft');
  await expect(page.getByText('Settings saved', { exact: true })).toBeVisible();
  await expect(fortyFps).toBeFocused();
  await expect(fortyFps).toBeChecked();
  await page.reload();
  await expect(fortyFps).toBeChecked();

  await page.getByRole('link', { name: 'Reset demo' }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(sixtyFps).toBeChecked();
});

test('browser preview simulates runtime verification and installation', async ({ context, page }) => {
  await page.goto('/browser-preview/');
  await expect(page.locator('#runtime-version')).toHaveText('v1.2.2');
  const packages = page.getByRole('complementary', { name: 'CNF runtime packages' });
  const check = packages.getByRole('button', { name: 'Check for updates' });
  const view = packages.getByRole('button', { name: 'View package' });
  await expect(packages.getByRole('status')).toHaveText('CNF runtime update v1.2.3 is available.');
  await expect(check).toBeHidden();
  await expect(view).toBeHidden();
  await packages.getByRole('button', { name: 'Update available', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'CNF runtime update' });
  await expect(dialog.getByText('Simulated download and installation.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Download & Verify' }).click();
  await expect(dialog.getByRole('progressbar')).toBeVisible();
  const settings = await context.newPage();
  await settings.goto('/browser-preview/#settings');
  const frameRate = settings.getByRole('radio', { name: '40 FPS' });
  await expect(frameRate).toBeEnabled();
  await dialog.getByRole('button', { name: 'Install update' }).click();
  await frameRate.click();
  await expect(frameRate).toBeChecked();
  await expect(page.locator('#runtime-version')).toHaveText('v1.2.3');
  const details = page.getByRole('dialog', { name: 'Runtime package details' });
  await expect(details.getByRole('status')).toContainText('installed and up to date');
  await details.getByRole('button', { name: 'Done' }).click();
  await expect(check).toBeEnabled();
  await expect(view).toBeVisible();
  await page.reload();
  await expect(page.locator('#runtime-version')).toHaveText('v1.2.3');
  await expect(packages.getByRole('status')).toHaveText('CNF runtime v1.2.3 is up to date.');
  await check.click();
  await expect(details.getByText('Simulated download and installation.')).toBeVisible();
  await details.getByRole('button', { name: 'Close' }).click();
  await view.click();
  await expect(details.getByRole('button')).toHaveCount(1);
  await expect(details.getByRole('button', { name: 'Close' })).toBeVisible();
  await settings.reload();
  await expect(frameRate).toBeChecked();
});

test('Setup shows the active player profile save folder and shared runtime cache', async ({ page }) => {
  await page.goto('/browser-preview/');
  const setup = page.getByRole('complementary', { name: 'Setup' });
  const runtime = 'C:\\CNF Browser Demo\\Larp';
  await expect(setup.locator('#profile-data-status')).toHaveText(`${runtime}\\data`);
  await expect(setup.locator('#runtime-cache-status')).toHaveText(`${runtime}\\cache`);
  await expect(setup.getByRole('button')).toHaveCount(2);
  await page.getByLabel(/^Switch player profile/).click();
  await page.getByRole('button', { name: /Guest/ }).click();
  await expect(setup.locator('#profile-data-status')).toHaveText(`${runtime}\\profiles\\guest\\data`);
  await expect(setup.locator('#runtime-cache-status')).toHaveText(`${runtime}\\cache`);
});
