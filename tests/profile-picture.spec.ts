import { expect, test } from '@playwright/test';

test('Play restores the bundled background after a custom picture', async ({ page }) => {
  await page.goto('/browser-preview/#play');
  const picture = page.locator('#play-background');
  const settings = page.getByRole('link', { name: 'Settings', exact: true });
  const play = page.getByRole('link', { name: 'Play', exact: true });
  const launcher = page.getByRole('region', { name: 'Launcher' });
  const bundledPicture = /\/src\/assets\/play-background\.webp$/;
  await expect(picture).toHaveAttribute('src', bundledPicture);
  await expect(picture).toBeVisible();
  await picture.evaluate((image: HTMLImageElement) => image.decode());

  await settings.click();
  await launcher.getByRole('button', { name: 'Browse' }).click();
  await play.click();
  await expect(picture).toHaveAttribute('src', /^data:image\//);

  await settings.click();
  await launcher.getByRole('button', { name: 'Use default' }).click();
  await play.click();
  await expect(picture).toHaveAttribute('src', bundledPicture);
  await expect(picture).toBeVisible();
});

test('opens profile picture choices with the keyboard and saves a preset', async ({ page }) => {
  await page.goto('/browser-preview/#profiles');
  const change = page.getByRole('button', { name: 'Change picture for Player 1' });
  const choices = page.getByRole('group', { name: 'Picture choices for Player 1' });
  await expect(change).toHaveAttribute('aria-expanded', 'false');
  await change.focus();
  await page.keyboard.press('Enter');
  await expect(change).toHaveAttribute('aria-expanded', 'true');
  await expect(choices.getByRole('button', { name: 'Jason', pressed: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(choices.getByRole('button', { name: 'Default' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(choices).toBeHidden();
  await expect(change).toBeFocused();

  await change.click();
  const lucia = choices.getByRole('button', { name: 'Lucia' });
  await lucia.click();
  await expect(lucia).toHaveAttribute('aria-pressed', 'true');
  await expect(lucia).toBeFocused();
  await expect(page.getByText('Picture saved for Player 1.')).toBeVisible();

  await page.reload();
  await change.click();
  await expect(lucia).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Change picture for Guest' }).click();
  await expect(choices).toBeHidden();
});

test('restores focus after crop cancel and shows the saved custom picture', async ({ page }) => {
  await page.goto('/browser-preview/#profiles');
  await page.getByRole('button', { name: 'Change picture for Player 1' }).click();
  const choices = page.getByRole('group', { name: 'Picture choices for Player 1' });
  const crop = choices.getByRole('button', { name: 'Crop a picture…' });
  const dialog = page.getByRole('dialog', { name: 'Crop profile picture' });
  const zoom = dialog.getByRole('slider', { name: 'Zoom' });
  const horizontal = dialog.getByRole('slider', { name: 'Horizontal position' });
  const vertical = dialog.getByRole('slider', { name: 'Vertical position' });
  const preview = () => dialog.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await crop.click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const original = await preview();
  await zoom.press('End');
  const zoomed = await preview();
  expect(zoomed).not.toBe(original);
  await horizontal.press('Home');
  const shifted = await preview();
  expect(shifted).not.toBe(zoomed);
  await vertical.press('Home');
  expect(await preview()).not.toBe(shifted);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(crop).toBeFocused();
  await expect(choices.getByRole('button', { name: 'Jason', pressed: true })).toBeVisible();

  await crop.click();
  await expect(zoom).toHaveValue('1');
  await expect(horizontal).toHaveValue('50');
  await expect(vertical).toHaveValue('50');
  expect(await preview()).toBe(original);
  await zoom.press('End');
  const adjusted = await preview();
  await dialog.getByRole('button', { name: 'Save picture' }).click();
  await expect(dialog).toBeHidden();
  await expect(crop).toBeFocused();
  await expect(page.getByText('Active · Custom picture')).toBeVisible();
  const picture = page.locator('#profile-rows .profile-badge img');
  await expect(picture).toBeVisible();
  await expect(picture).toHaveJSProperty('naturalWidth', 256);
  await expect(picture).toHaveAttribute('src', adjusted);
  await expect(choices.getByRole('button', { pressed: true })).toHaveCount(0);

  await crop.click();
  await dialog.getByRole('button', { name: 'Save picture' }).click();
  await expect(picture).toHaveAttribute('src', original);
  await expect(page.locator('#active-profile img')).toHaveAttribute('src', original);
});

test('reports a crop drawing error and lets the player choose again', async ({ page }) => {
  await page.goto('/browser-preview/#profiles');
  await page.getByRole('button', { name: 'Change picture for Player 1' }).click();
  const choices = page.getByRole('group', { name: 'Picture choices for Player 1' });
  const crop = choices.getByRole('button', { name: 'Crop a picture…' });
  await crop.click();
  const dialog = page.getByRole('dialog', { name: 'Crop profile picture' });
  await dialog.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')!;
    const draw = context.drawImage;
    context.drawImage = () => {
      context.drawImage = draw;
      throw new Error('Picture could not be drawn.');
    };
  });
  await dialog.getByRole('slider', { name: 'Zoom' }).press('End');
  await expect(page.getByText('Picture could not be drawn.')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(crop).toBeFocused();
  await expect(choices.getByRole('button', { name: 'Jason', pressed: true })).toBeVisible();
  await crop.click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(crop).toBeFocused();
});
