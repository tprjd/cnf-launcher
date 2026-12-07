import { expect, test } from '@playwright/test';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`dialog entrance and keyboard dismissal with ${reducedMotion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/browser-preview/#settings');
    const input = page.getByRole('checkbox', { name: 'Mouse and keyboard controls' });
    await expect(input).toBeEnabled();
    await page.addStyleTag({
      content: '.launcher-dialog[open] { animation-duration: 60s; }',
    });
    await input.press('Space');

    const dialog = page.getByRole('dialog', { name: 'Use mouse and keyboard?' });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    const motion = await dialog.evaluate((element) => {
      const style = getComputedStyle(element);
      const entrance = element
        .getAnimations()
        .find((animation) => animation instanceof CSSAnimation && animation.animationName === style.animationName);
      if (entrance) {
        entrance.pause();
        entrance.currentTime = 0;
      }
      return {
        entrance: style.animationName,
        backdrop: getComputedStyle(element, '::backdrop').animationName,
        opacity: getComputedStyle(element).opacity,
        transform: getComputedStyle(element).transform,
      };
    });
    expect(motion.transform).toBe('none');
    expect(motion).toMatchObject(
      reducedMotion === 'reduce'
        ? { entrance: 'none', backdrop: 'none', opacity: '1' }
        : { entrance: 'dialog-arrive', backdrop: 'dialog-dim' },
    );
    if (reducedMotion === 'no-preference') {
      expect(Number(motion.opacity)).toBeLessThan(1);
    }

    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Use mouse and keyboard' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).not.toBeChecked();
  });
}
