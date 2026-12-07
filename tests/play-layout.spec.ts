import { expect, test, type Page } from '@playwright/test';
import type { LauncherState } from '../src/platform/tauri/bridge';

test('start options open below their trigger and close with Escape or an outside click', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 540 });
  await page.goto('/browser-preview/');
  await page.getByRole('button', { name: 'Show library names' }).click();
  const options = page.getByLabel('More for this start');
  const choice = page.getByRole('button', { name: 'Recommended for this PC' });
  await options.press('Enter');
  await expect(choice).toBeVisible();
  await expect(choice.locator('..')).toBeInViewport({ ratio: 1 });
  const trigger = (await options.boundingBox())!;
  const menu = (await choice.locator('..').boundingBox())!;
  expect(menu.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
  expect(Math.abs(menu.x - trigger.x)).toBeLessThan(2);
  const status = (await page.getByText('Ready to play').boundingBox())!;
  expect(menu.x).toBeGreaterThanOrEqual(status.x + status.width);
  await options.press('Tab');
  await expect(choice).toBeFocused();
  await choice.press('Escape');
  await expect(choice).toBeHidden();
  await expect(options).toBeFocused();
  await options.click();
  await page.getByRole('heading', { name: 'Grand Theft Auto VI' }).click();
  await expect(choice).toBeHidden();
});

test('the Play log opens below both columns and returns focus to the control after closing', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.goto('/browser-preview/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const toggle = page.getByRole('button', { name: 'Play log', exact: true });
  await toggle.press('Enter');
  const region = page.getByRole('region', { name: 'Play log' });
  const log = region.locator('pre');
  await expect(log).toContainText('Demo game started');
  await expect(log).toBeFocused();
  await expect(region.getByRole('heading', { name: 'Play log' })).toBeInViewport();
  const drawer = (await region.boundingBox())!;
  const play = (await page.getByRole('button', { name: 'Stop', exact: true }).boundingBox())!;
  const runtime = (await page.getByRole('complementary', { name: 'CNF runtime packages' }).boundingBox())!;
  expect(drawer.y).toBeGreaterThanOrEqual(runtime.y + runtime.height);
  expect(Math.abs(drawer.x - play.x)).toBeLessThan(2);
  expect(Math.abs(drawer.x + drawer.width - runtime.x - runtime.width)).toBeLessThan(2);
  await region.getByRole('button', { name: 'Close Play log' }).click();
  await expect(region).toBeHidden();
  await expect(toggle).toBeFocused();
});

async function openSetupWithMissingFolders(page: Page, missing: ('game' | 'runtime')[]) {
  await page.goto('/browser-preview/');
  await page.getByRole('complementary', { name: 'Setup' }).locator('[data-browse="game"]').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('cnf-launcher.browser-preview.v1'))).not.toBeNull();
  await page.evaluate((kinds) => {
    const key = 'cnf-launcher.browser-preview.v1';
    const demo = JSON.parse(localStorage.getItem(key)!);
    for (const kind of kinds) {
      demo.folders[kind] = null;
    }
    localStorage.setItem(key, JSON.stringify(demo));
  }, missing);
  await page.reload();
}

test('Find Game keeps search feedback and explicit folder choices in the game row', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 540 });
  await openSetupWithMissingFolders(page, ['game']);
  await page.getByRole('button', { name: 'Show library names' }).click();
  const setup = page.getByRole('complementary', { name: 'Setup' });
  const find = setup.getByRole('button', { name: 'Find my game' });
  const row = setup.getByRole('listitem').filter({ has: page.locator('[data-folder-label="game"]') });
  const folder = row.locator('[data-folder-label="game"]');
  const originalFolder = 'Choose the folder with game_scarlett_master.exe in it.';
  const paths = ['D:\\Games\\GTA VI', 'E:\\Game Library\\Grand Theft Auto VI\\game'];
  const quickSettings = page.getByRole('heading', { name: 'Quick settings', exact: true });
  await expect(folder).toHaveText(originalFolder);
  await expect(quickSettings).toBeHidden();
  await expect(setup.getByRole('button', { name: 'Find my CNF' })).toBeHidden();
  await expect(setup.getByRole('button', { name: 'Download CNF' })).toBeHidden();
  await page.evaluate((folders) => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    bridge.invoke = (command, args) =>
      command === 'discover_folders'
        ? new Promise((resolve) => window.addEventListener('finish-folder-search', () => resolve(folders), { once: true }))
        : invoke(command, args);
  }, paths);

  await find.evaluate((button) => button.scrollIntoView({ block: 'end', behavior: 'instant' }));
  await find.click();
  const status = row.getByRole('status');
  await expect(status).toHaveText('Searching for the game folder…');
  await expect(status).toBeInViewport({ ratio: 1 });
  await expect(find).toBeDisabled();
  await expect(find).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('finish-folder-search')));
  await expect(status).toHaveText('Found 2 game folders. Choose one to use.');
  await expect(row.getByRole('button', { name: `Use this folder, ${paths[0]}` })).toBeInViewport({ ratio: 1 });
  await expect(folder).toHaveText(originalFolder);
  await expect(find).toBeEnabled();
  await find.press('Tab');
  await expect(row.getByRole('button', { name: 'Browse for the game folder' })).toBeFocused();
  for (const path of paths) {
    await page.keyboard.press('Tab');
    await expect(row.getByRole('button', { name: `Use this folder, ${path}` })).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(folder).toHaveText(paths[1]);
  await expect(status).toBeHidden();
  await expect(find).toBeHidden();
  await expect(row.getByRole('button', { name: 'Change the game folder' })).toBeFocused();
  await expect(quickSettings).toBeVisible();
  await page.reload();
  await expect(folder).toHaveText(paths[1]);
});

test('Find Game shows the empty result by Browse and Find CNF uses the runtime row', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 780 });
  await openSetupWithMissingFolders(page, ['game', 'runtime']);
  const setup = page.getByRole('complementary', { name: 'Setup' });
  const findGame = setup.getByRole('button', { name: 'Find my game' });
  const findRuntime = setup.getByRole('button', { name: 'Find my CNF' });
  const quickSettings = page.getByRole('heading', { name: 'Quick settings', exact: true });
  const gameRow = setup.getByRole('listitem').filter({ has: page.locator('[data-folder-label="game"]') });
  const runtimeRow = setup.getByRole('listitem').filter({ has: page.locator('[data-folder-label="runtime"]') });
  const originalFolder = 'Choose the folder with game_scarlett_master.exe in it.';
  await expect(gameRow.locator('[data-folder-label="game"]')).toHaveText(originalFolder);
  await expect(setup.getByRole('button', { name: 'Download CNF' })).toBeEnabled();
  await expect(setup.locator('#profile-data-status')).toHaveText('Choose the runtime folder.');
  await expect(setup.locator('#runtime-cache-status')).toHaveText('Choose the runtime folder.');
  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    bridge.invoke = (command, args) => {
      if (command === 'discover_folders' && (args as { kind: string }).kind === 'game') {
        return Promise.resolve([]);
      }
      if (command === 'select_folder') {
        return Promise.reject(new Error('Cannot open this folder.'));
      }
      return invoke(command, args);
    };
  });

  await findGame.click();
  const gameStatus = gameRow.getByRole('status');
  await expect(gameStatus).toHaveText('No game folders found. Use Browse to choose one.');
  await expect(gameStatus).toBeInViewport({ ratio: 1 });
  await expect(gameRow.locator('[data-folder-label="game"]')).toHaveText(originalFolder);
  await gameRow.getByRole('button', { name: 'Browse for the game folder' }).click();
  await expect(gameStatus).toBeHidden();
  await expect(findGame).toBeHidden();
  await expect(quickSettings).toBeHidden();

  await findRuntime.click();
  const runtimeStatus = runtimeRow.getByRole('status');
  const useRuntimeFolder = runtimeRow.getByRole('button', { name: 'Use this folder, C:\\CNF Browser Demo\\Larp' });
  await expect(runtimeStatus).toHaveText('Found 1 runtime folder.');
  await expect(useRuntimeFolder).toBeInViewport({ ratio: 1 });
  await useRuntimeFolder.press('Enter');
  await expect(runtimeStatus).toHaveText('Cannot open this folder.');
  await expect(useRuntimeFolder).toBeFocused();
  await expect(gameStatus).toBeHidden();

  await runtimeRow.getByRole('button', { name: 'Browse for the runtime folder' }).click();
  await expect(findRuntime).toBeHidden();
  await expect(setup.getByRole('button', { name: 'Download CNF' })).toBeHidden();
  const update = page.getByRole('dialog', { name: 'CNF runtime update' });
  await update.getByRole('button', { name: 'Later' }).click();
  await expect(quickSettings).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await expect(gameRow.getByRole('button', { name: 'Change the game folder' })).toBeDisabled();
  await expect(runtimeRow.getByRole('button', { name: 'Change the runtime folder' })).toBeDisabled();
});

test('saved folders use Change in Setup and Settings even when a path is unavailable', async ({ page }) => {
  await openSetupWithMissingFolders(page, ['game']);
  const setup = page.getByRole('complementary', { name: 'Setup' });
  const folders = page.getByRole('region', { name: 'Folders', exact: true });
  const browseGame = { name: 'Browse for the game folder' };
  const changeGame = { name: 'Change the game folder' };
  const changeRuntime = { name: 'Change the runtime folder' };
  await expect(setup.getByRole('button', browseGame)).toHaveText('Browse');
  await expect(setup.getByRole('button', changeRuntime)).toHaveText('Change');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(folders.getByRole('button', browseGame)).toHaveText('Browse');
  await expect(folders.getByRole('button', changeRuntime)).toHaveText('Change');
  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    let searched = false;
    bridge.invoke = async (command, args) => {
      if (command === 'discover_folders') {
        if (searched) {
          throw new Error('Cannot search');
        }
        searched = true;
        return [];
      }
      const result = await invoke(command, args);
      return command === 'browse_folder' ? { ...(result as LauncherState), gameReady: false } : result;
    };
  });
  await folders.getByRole('button', browseGame).click();
  await expect(folders.getByRole('button', changeGame)).toHaveText('Change');
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(setup.getByRole('button', changeGame)).toHaveText('Change');
  const find = setup.getByRole('button', { name: 'Find my game' });
  const status = setup
    .getByRole('listitem')
    .filter({ has: page.locator('[data-folder-label="game"]') })
    .getByRole('status');
  await find.click();
  await expect(status).toHaveText('No game folders found. Use Change to choose one.');
  await find.click();
  await expect(status).toHaveText('Cannot search for the game folder. Use Change to choose it.');
});
