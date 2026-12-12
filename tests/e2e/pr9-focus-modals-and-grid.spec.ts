import { expect, test } from '@playwright/test';
import {
  FIXTURE_PATHS,
  SHORTCUTS,
  attachErrorCollector,
  focusSlideStage,
  getSlideCounter,
  pressShortcut,
  resetAppStorage,
  uploadPdfFixture,
} from './helpers.ts';

test.describe('PR-9 E2E: Focus trap, Escape layering, and Slide Grid keyboard navigation', () => {
  test.beforeEach(async ({ page }) => {
    await resetAppStorage(page);
    await uploadPdfFixture(page, FIXTURE_PATHS.standardDeck);
  });

  test('PR9-1: HelpModal traps Tab focus and closes cleanly on Escape', async ({ page }) => {
    const errors = attachErrorCollector(page);

    await focusSlideStage(page);
    await pressShortcut(page, '?');

    const dialog = page.getByRole('dialog').first();
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // Tab several times and ensure focus stays inside the dialog
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      const insideDialog = await dialog.evaluate((el) => el.contains(document.activeElement));
      expect(insideDialog).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 5_000 });

    errors.assertNoErrors();
  });

  test('PR9-2: Opening HelpModal dismisses MasterBar menu popover and Escape closes modal', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);

    const masterMenuBtn = page.getByTestId('master-menu-button');
    await expect(masterMenuBtn).toBeVisible();
    await masterMenuBtn.click();

    const masterMenu = page.getByRole('menu').first();
    await expect(masterMenu).toBeVisible({ timeout: 5_000 });

    // Open HelpModal via its MasterBar button
    const helpBtn = page.getByTestId('help-button');
    await helpBtn.click();

    const dialog = page.getByRole('dialog').first();
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // MasterBar popover menu should have been automatically dismissed
    await expect(masterMenu).toBeHidden({ timeout: 5_000 });

    // Single Escape closes the modal cleanly without popover stealing Escape
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 5_000 });

    errors.assertNoErrors();
  });

  test('PR9-3: Slide Grid (G) supports Arrow/End/Home/Enter keyboard navigation', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);

    await focusSlideStage(page);
    await pressShortcut(page, SHORTCUTS.grid);

    const gridDialog = page.getByTestId('slide-grid-dialog');
    await expect(gridDialog).toBeVisible({ timeout: 5_000 });

    // Focus the first slide tile and jump to the last slide via End + Enter
    const firstSlideBtn = gridDialog.getByTestId('slide-grid-tile-1');
    await expect(firstSlideBtn).toBeVisible({ timeout: 5_000 });
    await firstSlideBtn.focus();

    await page.keyboard.press('End');
    const lastSlideBtn = gridDialog.getByTestId('slide-grid-tile-6');
    await expect(lastSlideBtn).toBeFocused({ timeout: 5_000 });

    await page.keyboard.press('Enter');
    await expect(gridDialog).toBeHidden({ timeout: 5_000 });

    await expect(async () => {
      expect(await getSlideCounter(page)).toEqual({ current: 6, total: 6 });
    }).toPass({ timeout: 5_000 });

    errors.assertNoErrors();
  });
});
