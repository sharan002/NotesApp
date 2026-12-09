import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.clear();
    const dbs = (await indexedDB.databases?.()) || [];
    await Promise.all(
      dbs.map(
        (d) =>
          new Promise<void>((resolve) => {
            if (!d.name) return resolve();
            const req = indexedDB.deleteDatabase(d.name);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          })
      )
    );
  });
  await page.goto('/');
  await expect(page.locator('.ProseMirror')).toBeVisible({ timeout: 20_000 });
});

test('phone: bottom navigation, drawer, back button and Move to…', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const nav = page.getByRole('navigation', { name: 'Mobile navigation' });
  await expect(nav).toBeVisible();

  // New page from the bottom bar; the bar hides while typing.
  await nav.getByRole('button', { name: 'New' }).tap();
  await page.getByLabel('Page title').fill('Phone note');
  await expect(nav).toBeHidden();
  await page.getByLabel('Page title').press('Enter');
  await page.keyboard.type('Written on a phone');
  await page.locator('.ProseMirror').blur();
  await page.getByLabel('Page title').blur();
  await expect(nav).toBeVisible();

  // Drawer opens and the system Back button closes it instead of leaving the app.
  await nav.getByRole('button', { name: 'Pages' }).tap();
  const drawer = page.locator('aside').last();
  await expect(drawer.getByText('Phone note')).toBeVisible();
  await page.goBack();
  await expect(drawer).toBeHidden();
  await expect(page.getByLabel('Page title')).toHaveValue('Phone note');

  // Create a folder and move the page into it with the tap-friendly dialog.
  await nav.getByRole('button', { name: 'Pages' }).tap();
  await page.locator('aside').last().getByRole('button', { name: 'New folder', exact: true }).tap();
  await page.getByLabel('Folder name').fill('Mobile folder');
  await page.getByRole('dialog', { name: 'New folder' }).getByRole('button', { name: 'Create', exact: true }).tap();
  const noteRow = page.locator('aside').last().locator('div[draggable]').filter({ hasText: 'Phone note' }).first();
  await noteRow.getByRole('button', { name: 'Options for Phone note' }).tap();
  await page.getByRole('button', { name: 'Move to…' }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Mobile folder' }).tap();
  await expect(noteRow).toHaveAttribute('style', /padding-left: 18px/);

  // Opening a page closes the drawer.
  await noteRow.tap();
  await expect(page.locator('aside:visible')).toHaveCount(0);
  await expect(page.locator('.ProseMirror')).toContainText('Written on a phone');

  // Search works full-screen.
  await nav.getByRole('button', { name: 'Search' }).tap();
  await page.getByLabel('Search notes').fill('phone');
  await expect(page.getByRole('dialog', { name: 'Search' }).getByRole('button', { name: /Phone note/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Search' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('phone: toolbar scrolls horizontally and formatting works by tap', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'New' }).tap();
  await page.getByLabel('Page title').press('Enter');
  await page.keyboard.type('tap bold');
  await page.keyboard.press('Shift+Home');
  await page.getByRole('button', { name: 'Bold (Ctrl+B)' }).tap();
  await expect(page.locator('.ProseMirror strong')).toHaveText('tap bold');
  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });
  const overflow = await toolbar.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(overflow).toBe(true);
  await toolbar.getByRole('button', { name: 'Find & replace (Ctrl+F)' }).scrollIntoViewIfNeeded();
  await toolbar.getByRole('button', { name: 'Find & replace (Ctrl+F)' }).tap();
  await expect(page.getByLabel('Find in page')).toBeVisible();
});

test('phone: colour and highlight work even when the tap clears the selection', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'New' }).tap();
  await page.getByLabel('Page title').press('Enter');
  await page.keyboard.type('keep this colour');
  const pm = page.locator('.ProseMirror');
  const pmSelection = () =>
    pm.evaluate((el) => {
      const s = (el as unknown as { editor: { state: { selection: { from: number; to: number } } } }).editor.state.selection;
      return s.to - s.from;
    });
  // Select the word "this" like a long-press would.
  await pm.evaluate((el) => {
    const text = el.querySelector('p')!.firstChild!;
    getSelection()!.setBaseAndExtent(text, 5, text, 9);
  });
  await expect.poll(pmSelection).toBe(4);

  for (const [button, panel, swatch] of [
    ['Text colour', 'Text colour', 'Green'],
    ['Highlight', 'Highlight colour', 'Pink'],
  ] as const) {
    await page.getByRole('button', { name: button, exact: true }).tap();
    // Some phones drop the selection when the toolbar is tapped.
    await pm.evaluate(() => getSelection()!.collapseToEnd());
    await expect.poll(pmSelection).toBe(0);
    await page.locator(`[data-popover="${panel}"]`).getByRole('button', { name: swatch }).tap();
  }
  await expect(pm.locator('span[style*="color"]')).toHaveText('this');
  await expect(pm.locator('mark')).toHaveText('this');
});

test('phone: page header shows created and edited date with time', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'New' }).tap();
  await page.getByLabel('Page title').fill('Dated note');
  const created = page.getByTestId('page-created');
  const edited = page.getByTestId('page-edited');
  await expect(created).toHaveText(/^Created .*\d{4}.*\d{1,2}:\d{2}/);
  await expect(edited).toHaveText(/^Edited .*\d{4}.*\d{1,2}:\d{2}/);
  // Both fit on a phone screen (no horizontal overflow).
  for (const el of [created, edited]) {
    const box = (await el.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
});
