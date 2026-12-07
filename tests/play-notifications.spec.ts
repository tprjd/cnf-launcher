import { expect, test } from '@playwright/test';
import type { LauncherState } from '../src/platform/tauri/bridge';

const pendingMessage = 'Input mode saved for the next game start';

test.use({
  launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-features=OverlayScrollbar,FluentOverlayScrollbar'] },
});

test.describe('Play with a visible scrollbar', () => {
  for (const width of [1120, 720]) {
    test(`save feedback stays aligned and clear of scrolling controls at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 540 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/browser-preview/');
      if (width === 720) {
        await page.getByRole('button', { name: 'Show library names' }).click();
      }
      const card = page.getByRole('region', { name: 'Quick settings' });
      await card.getByRole('radio', { name: '40 FPS' }).click();
      const notice = page.getByText('Settings saved', { exact: true });
      await expect(notice).toBeVisible();
      const scroll = page.locator('#scroll');
      await scroll.evaluate((element) => {
        element.scrollTop = 90;
      });
      const cardBox = (await card.boundingBox())!;
      const noticeBox = (await notice.boundingBox())!;
      expect(noticeBox.x + noticeBox.width).toBeCloseTo(cardBox.x + cardBox.width, 0);
      expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual((await scroll.boundingBox())!.y);
    });
  }
});

test('a Quick settings save sits above the card and lines up with its right edge', async ({ page }) => {
  await page.setViewportSize({ width: 1524, height: 1460 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/browser-preview/');
  const card = page.getByRole('region', { name: 'Quick settings' });
  await card.getByRole('radio', { name: '30 FPS' }).click();
  const notice = page.getByText('Settings saved', { exact: true });
  await expect(notice).toBeInViewport({ ratio: 1 });
  const cardBox = (await card.boundingBox())!;
  const noticeBox = (await notice.boundingBox())!;
  expect(cardBox.y - noticeBox.y - noticeBox.height).toBeCloseTo(12, 0);
  expect(noticeBox.x + noticeBox.width).toBeCloseTo(cardBox.x + cardBox.width, 0);
});

test('the input save follows the user to Play and lasts until the game starts', async ({ page }) => {
  await page.clock.install();
  await page.goto('/browser-preview/#settings');
  await page.getByRole('checkbox', { name: 'Mouse and keyboard controls' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use mouse and keyboard' }).click();
  const pending = page.getByText(pendingMessage, { exact: true });
  await expect(pending).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Mouse and keyboard controls' })).toBeChecked();
  await expect(pending).toBeVisible();

  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(pending).toBeVisible();
  await page.clock.fastForward(4100);
  await expect(pending).toBeVisible();
  await page.getByRole('button', { name: 'Use controller…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(pending).toBeVisible();

  await page.evaluate(() => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    bridge.invoke = (command, args) => {
      if (command === 'play_game') {
        bridge.invoke = invoke;
        return Promise.reject(new Error('Cannot start the game.'));
      }
      return invoke(command, args);
    };
  });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  await expect(page.getByText('Cannot start the game.', { exact: true })).toBeVisible();
  await expect(pending).toBeVisible();
  await play.click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await expect(pending).toBeHidden();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect(pending).toBeHidden();
});

for (const change of ['external session', 'different input mode', 'different runtime'] as const) {
  test(`an input notice expires when the host reports a ${change}`, async ({ page }) => {
    await page.goto('/browser-preview/');
    await page.getByRole('button', { name: 'Use mouse and keyboard…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Use mouse and keyboard' }).click();
    const pending = page.getByText(pendingMessage, { exact: true });
    await expect(pending).toBeVisible();
    await page.evaluate((change) => {
      const bridge = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } })
        .__TAURI_INTERNALS__;
      const invoke = bridge.invoke;
      bridge.invoke = async (command, args) => {
        const result = await invoke(command, args);
        if (command !== 'launcher_state') {
          return result;
        }
        const next = result as LauncherState;
        if (change === 'external session') {
          next.gameSession = 'external';
        } else if (change === 'different input mode') {
          next.settings.kbEnabled = false;
        } else {
          next.runtimeFolder = 'D:\\Other runtime';
        }
        return next;
      };
    }, change);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(pending).toBeHidden();
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Mouse and keyboard controls' })).toBeChecked();
    await expect(pending).toBeHidden();
  });
}

test('a Play preset toast expires without clearing the input save or shifting Play', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 540 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/browser-preview/');
  await page.getByRole('button', { name: 'Show library names' }).click();
  await page.getByRole('button', { name: 'Use mouse and keyboard…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use mouse and keyboard' }).click();
  const pending = page.getByText(pendingMessage, { exact: true });
  await expect(pending).toBeVisible();
  const options = page.getByLabel('More for this start');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await options.click();
  const preset = page.getByRole('button', { name: 'Recommended for this PC' });
  await expect(preset).toBeInViewport();
  const before = await play.boundingBox();
  await preset.click();
  const notification = page.getByText(/^Recommended setup applied\./);
  await expect(notification).toBeInViewport({ ratio: 1 });
  await expect(pending).toBeInViewport({ ratio: 1 });
  const setup = await page.getByRole('complementary', { name: 'Setup' }).boundingBox();
  const toast = await notification.boundingBox();
  const profile = (await page.getByLabel(/^Switch player profile/).boundingBox())!;
  expect(toast!.y).toBeGreaterThan(profile.y + profile.height);
  expect(toast!.x + toast!.width).toBeCloseTo(setup!.x + setup!.width, 0);
  expect(await play.boundingBox()).toEqual(before);
  await page.clock.fastForward(4100);
  await expect(notification).toBeHidden();
  await expect(pending).toBeVisible();
});

test('copying the Play command confirms the clipboard write with a toast', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.install();
  await page.goto('/browser-preview/');
  await page.getByLabel('More for this start').click();
  await page.getByRole('button', { name: 'Copy the command' }).click();
  const notice = page.getByText('Command copied.', { exact: true });
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#status-message')).toBeHidden();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('C:\\CNF Browser Demo\\Larp');
  await page.clock.fastForward(4100);
  await expect(notice).toBeHidden();
});
