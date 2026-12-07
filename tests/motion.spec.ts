import { expect, test, type Page } from '@playwright/test';

type Frame = { opacity: number; x: number; y: number; scale: number };
type Motion = { screen: string; frames: Frame[] };

async function observeMotion(page: Page) {
  const motions: Motion[] = [];
  await page.exposeFunction('recordMotion', (motion: Motion) => motions.push(motion));
  await page.evaluate(() => {
    const recorder = window as typeof window & { recordMotion(motion: Motion): void };
    document.addEventListener('animationstart', (event) => {
      if (!(event.target instanceof HTMLElement)) {
        return;
      }
      const { target } = event;
      const screen = target.dataset.screen ?? (target.closest('.settings-notification') ? 'notice' : undefined);
      if (!screen) {
        return;
      }
      const animation = target.getAnimations().find((item) => item instanceof CSSAnimation && item.animationName === event.animationName);
      if (!animation?.effect) {
        return;
      }
      const { activeDuration } = animation.effect.getComputedTiming();
      if (typeof activeDuration !== 'number') {
        return;
      }
      const currentTime = animation.currentTime;
      const frames = [0, activeDuration / 2, activeDuration].map((time) => {
        animation.currentTime = time;
        const style = getComputedStyle(target);
        const matrix = new DOMMatrix(style.transform === 'none' ? undefined : style.transform);
        return { opacity: Number(style.opacity), x: matrix.e, y: matrix.f, scale: matrix.a };
      });
      animation.currentTime = currentTime;
      recorder.recordMotion({ screen, frames });
    });
  });
  return motions;
}

test('the first Settings confirmation fades in with a short downward movement', async ({ page }) => {
  await page.goto('/browser-preview/#settings');
  const motions = await observeMotion(page);
  const notice = page.locator('.settings-notification > *');

  await page.getByRole('radio', { name: '40 FPS' }).click();
  await expect(notice).toBeVisible();
  await expect.poll(() => motions.some((motion) => motion.screen === 'notice')).toBe(true);
  const [start, middle, end] = motions.find((motion) => motion.screen === 'notice')!.frames;
  expect([start.x, middle.x, end.x]).toEqual([0, 0, 0]);
  expect(start.y).toBeGreaterThanOrEqual(-8);
  expect(start.y).toBeLessThanOrEqual(-6);
  expect(middle.y).toBeGreaterThan(start.y);
  expect(middle.y).toBeLessThan(0);
  expect(end.y).toBe(0);
  expect(start.opacity).toBeLessThan(middle.opacity);
  expect(middle.opacity).toBeLessThan(end.opacity);
});

test('a repeat Settings confirmation pulses without replacing or sliding the notice', async ({ page }) => {
  await page.goto('/browser-preview/#settings');
  const motions = await observeMotion(page);
  const notice = page.locator('.settings-notification > *');
  await page.getByRole('radio', { name: '40 FPS' }).click();
  await expect(notice).toHaveText('Settings saved');
  const frame = await notice.elementHandle();
  await expect.poll(() => motions.filter((motion) => motion.screen === 'notice').length).toBe(1);

  await page.getByRole('radio', { name: '30 FPS' }).click();
  await expect.poll(() => motions.filter((motion) => motion.screen === 'notice').length).toBe(2);
  expect(await notice.evaluate((element, original) => element === original, frame)).toBe(true);
  const [start, middle, end] = motions.filter((motion) => motion.screen === 'notice')[1].frames;
  expect([start.x, middle.x, end.x, start.y, middle.y, end.y]).toEqual([0, 0, 0, 0, 0, 0]);
  expect(start.scale).toBe(1);
  expect(middle.scale).toBeGreaterThan(1.005);
  expect(end.scale).toBe(1);
  await expect(notice).toHaveCount(1);
});

test('a save during the notice entrance keeps the original animation running', async ({ page }) => {
  await page.goto('/browser-preview/#settings');
  const motions = await observeMotion(page);
  const notice = page.locator('.settings-notification > *');
  await page.getByRole('radio', { name: '40 FPS' }).click();
  const entrance = await notice.evaluateHandle(async (element) => {
    const [animation] = element.getAnimations();
    animation.pause();
    animation.currentTime = 70;
    await animation.ready;
    return animation;
  });
  const enteringBox = await notice.boundingBox();

  await page.getByRole('radio', { name: '30 FPS' }).click();
  await expect(page.getByRole('radio', { name: '30 FPS' })).toBeChecked();
  expect(
    await notice.evaluate((element, running) => {
      const animations = element.getAnimations({ subtree: true });
      return animations.length === 1 && animations[0] === running;
    }, entrance),
  ).toBe(true);
  expect(await notice.boundingBox()).toEqual(enteringBox);
  await entrance.evaluate((animation) => animation.finish());
  await expect.poll(() => motions.filter((motion) => motion.screen === 'notice').length).toBe(2);
  const pulse = motions.filter((motion) => motion.screen === 'notice')[1];
  expect(pulse.frames[1].scale).toBeGreaterThan(1.005);
});

test('navigation animates the page body on link, Back, and Forward navigation', async ({ page }) => {
  await page.goto('/browser-preview/#settings');
  await expect(page.getByRole('radio', { name: '60 FPS' })).toBeEnabled();
  const motions = await observeMotion(page);
  const sections = page.getByRole('navigation', { name: 'Sections' });
  const header = page.locator('main > header');
  const rail = page.getByRole('navigation', { name: 'Library' });
  const headerBox = await header.boundingBox();
  const railBox = await rail.boundingBox();
  const about = sections.getByRole('link', { name: 'About', exact: true });

  await about.click();
  await expect(about).toBeFocused();
  await expect.poll(() => motions.filter((motion) => motion.screen === 'about').length).toBe(1);
  await page.goBack();
  await expect.poll(() => motions.some((motion) => motion.screen === 'settings')).toBe(true);
  await page.goForward();
  await expect.poll(() => motions.filter((motion) => motion.screen === 'about').length).toBe(2);

  for (const {
    frames: [start, middle, end],
  } of motions) {
    expect(start.opacity).toBeLessThanOrEqual(0.7);
    expect(Math.abs(start.y)).toBeGreaterThanOrEqual(6);
    expect(middle.opacity).toBeGreaterThan(start.opacity);
    expect(middle.opacity).toBeLessThan(1);
    expect(end.opacity).toBe(1);
    expect(end.y).toBe(0);
  }
  expect(await header.boundingBox()).toEqual(headerBox);
  expect(await rail.boundingBox()).toEqual(railBox);
});

test('reduced motion keeps save feedback and navigation visible without animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/browser-preview/#settings');
  const motions = await observeMotion(page);
  const status = page.locator('.settings-notification');

  await page.getByRole('radio', { name: '40 FPS' }).click();
  await expect(status).toHaveText('Settings saved');
  await page.getByRole('radio', { name: '30 FPS' }).click();
  await expect(status).toHaveText('Settings saved');
  expect(await status.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'About' }).click();
  await expect(page.getByRole('heading', { name: 'About', exact: true })).toBeVisible();
  expect(await page.locator('#page-about').evaluate((element) => element.getAnimations().length)).toBe(0);
  expect(motions).toEqual([]);
});
