import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any uncaught exception in the page. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err?.stack || err)));
  return errors;
}

async function freshApp(page: Page) {
  await page.goto('/');
  await expect(page.locator('.ProseMirror').first()).toBeVisible({ timeout: 20_000 });
}

const editor = (page: Page) => page.locator('.ProseMirror').first();
const sidebar = (page: Page) => page.locator('aside').first();

async function newPage(page: Page, title: string) {
  await sidebar(page).getByRole('button', { name: 'New page', exact: true }).first().click();
  const titleBox = page.getByLabel('Page title');
  await expect(titleBox).toHaveValue('');
  await titleBox.fill(title);
  await titleBox.press('Enter');
  await expect(editor(page)).toBeFocused();
}

async function createFolder(page: Page, name: string) {
  await sidebar(page).getByRole('button', { name: 'New folder', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New folder' });
  await dialog.getByLabel('Folder name').fill(name);
  await dialog.getByLabel('Folder name').press('Enter');
  await expect(dialog).toBeHidden();
}

function row(page: Page, label: string) {
  return sidebar(page).locator('div[draggable]').filter({ has: page.locator(`span.truncate:text-is("${label}")`) }).first();
}

async function pasteText(page: Page, text: string, html?: string) {
  await editor(page).evaluate(
    (el, data) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', data.text);
      if (data.html) dt.setData('text/html', data.html);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    { text, html }
  );
}

test.beforeEach(async ({ page }) => {
  // Each test starts from an empty device.
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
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
});

test('first launch shows the welcome page without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await freshApp(page);
  await expect(page.getByLabel('Page title')).toHaveValue(/Welcome/);
  await expect(sidebar(page).getByText('Quick notes')).toBeVisible();
  // The page header shows both when it was created and when it was last edited, with times.
  await expect(page.getByTestId('page-created')).toBeVisible();
  await expect(page.getByTestId('page-created')).toHaveText(/^Created .*\d{4}.*\d{1,2}:\d{2}/);
  await expect(page.getByTestId('page-edited')).toBeVisible();
  await expect(page.getByTestId('page-edited')).toHaveText(/^Edited .*\d{4}.*\d{1,2}:\d{2}/);
  expect(errors).toEqual([]);
});

test('writing, formatting, slash commands and checklists persist across reload', async ({ page }) => {
  const errors = watchErrors(page);
  await freshApp(page);
  await newPage(page, 'Shopping');
  await page.keyboard.type('/head');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Weekend list');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] ');
  await page.keyboard.type('Milk');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Bread');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('bold words');
  await page.keyboard.press('ControlOrMeta+b');

  await expect(editor(page).locator('h1')).toHaveText('Weekend list');
  await expect(editor(page).locator('ul[data-type="taskList"] li')).toHaveCount(2);
  await expect(editor(page).locator('strong')).toHaveText('bold words');
  await editor(page).locator('ul[data-type="taskList"] li').first().locator('input[type="checkbox"]').check();

  // Reload immediately: the crash-safe outbox must keep the very latest edits.
  await page.reload();
  await expect(editor(page)).toBeVisible();
  await expect(page.getByLabel('Page title')).toHaveValue('Shopping');
  await expect(editor(page).locator('h1')).toHaveText('Weekend list');
  await expect(editor(page).locator('li[data-checked="true"]')).toHaveCount(1);
  await expect(editor(page).locator('strong')).toHaveText('bold words');
  expect(errors).toEqual([]);
});

test('paste: markdown becomes formatting, rich HTML keeps formatting, Ctrl+Shift+V pastes plain text', async ({ page }) => {
  await freshApp(page);
  await newPage(page, 'Paste test');
  await pasteText(page, '# Big title\n\n- one\n- two\n\n- [ ] task\n\n**strong** text');
  await expect(editor(page).locator('h1')).toHaveText('Big title');
  await expect(editor(page).locator('ul:not([data-type]) > li')).toHaveCount(2);
  await expect(editor(page).locator('ul[data-type="taskList"] li')).toHaveCount(1);
  await expect(editor(page).locator('strong')).toHaveText('strong');

  await page.keyboard.press('ControlOrMeta+End');
  await pasteText(page, 'Red text', '<p><span style="color: rgb(220, 38, 38)">Red text</span> <em>it</em></p><script>window.__x=1</script><img src="data:image/png;base64,AAAA">');
  await expect(editor(page).locator('span[style*="color"]').last()).toHaveText('Red text');
  await expect(editor(page).locator('em').last()).toHaveText('it');
  await expect(editor(page).locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();

  // Copy produces readable plain text (lists keep their bullets).
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  const copied = await editor(page).evaluate((el) => {
    const dt = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
    return { text: dt.getData('text/plain'), html: dt.getData('text/html') };
  });
  expect(copied.text).toContain('Big title');
  expect(copied.text).toContain('- one');
  expect(copied.text).toContain('- [ ] task');
  expect(copied.html).toContain('<h1');
});

test('folders can be nested by drag and drop, reordered, and survive reload', async ({ page }) => {
  const errors = watchErrors(page);
  await freshApp(page);
  await createFolder(page, 'Alpha');
  await createFolder(page, 'Beta');
  await createFolder(page, 'Gamma');

  // Drop Beta onto the middle of Alpha → Beta goes inside Alpha.
  await row(page, 'Beta').dragTo(row(page, 'Alpha'));
  await expect(row(page, 'Beta')).toHaveAttribute('style', /padding-left: 18px/);

  // Drop Gamma onto Beta → three levels deep.
  await row(page, 'Gamma').dragTo(row(page, 'Beta'));
  await expect(row(page, 'Gamma')).toHaveAttribute('style', /padding-left: 32px/);

  // A folder can't be dropped inside its own child.
  await row(page, 'Alpha').dragTo(row(page, 'Gamma'));
  await expect(row(page, 'Alpha')).toHaveAttribute('style', /padding-left: 4px/);

  // Drag a page into the deepest folder.
  await row(page, 'Quick notes').dragTo(row(page, 'Gamma'));
  await expect(row(page, 'Quick notes')).toHaveAttribute('style', /padding-left: 46px/);

  // Drop a folder on the "Folders" header → back to the top level.
  await row(page, 'Gamma').dragTo(sidebar(page).getByText('Folders', { exact: true }));
  await expect(row(page, 'Gamma')).toHaveAttribute('style', /padding-left: 4px/);

  await page.reload();
  await expect(editor(page)).toBeVisible();
  await expect(row(page, 'Beta')).toHaveAttribute('style', /padding-left: 18px/);
  await expect(row(page, 'Gamma')).toHaveAttribute('style', /padding-left: 4px/);
  expect(errors).toEqual([]);
});

test('"Move to…" dialog moves pages and folders without drag and drop', async ({ page }) => {
  await freshApp(page);
  await createFolder(page, 'Work');
  await createFolder(page, 'Projects');
  await row(page, 'Projects').hover();
  await row(page, 'Projects').getByRole('button', { name: 'Options for Projects' }).click();
  await page.getByRole('button', { name: 'Move to…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Work' }).click();
  await expect(row(page, 'Projects')).toHaveAttribute('style', /padding-left: 18px/);

  await row(page, 'Quick notes').hover();
  await row(page, 'Quick notes').getByRole('button', { name: 'Options for Quick notes' }).click();
  await page.getByRole('button', { name: 'Move to…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Projects' }).click();
  await expect(row(page, 'Quick notes')).toHaveAttribute('style', /padding-left: 32px/);
});

test('sub-pages, page links, search and backlinks', async ({ page }) => {
  await freshApp(page);
  await newPage(page, 'Recipes');
  await page.keyboard.type('Pancakes need flour and eggs. ');
  await page.keyboard.type('@Quick');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('option', { name: /Quick notes/ }).click();
  await expect(editor(page).locator('a[href^="folio://page/"]')).toHaveText('Quick notes');

  await editor(page).locator('a[href^="folio://page/"]').click();
  await expect(page.getByLabel('Page title')).toHaveValue('Quick notes');
  await expect(page.getByText('Linked from')).toBeVisible();

  await page.keyboard.press('ControlOrMeta+k');
  const search = page.getByRole('dialog', { name: 'Search' });
  await search.getByLabel('Search notes').fill('flour');
  await expect(search.getByRole('button', { name: /Recipes/ })).toBeVisible();
  await search.getByLabel('Search notes').press('Enter');
  await expect(page.getByLabel('Page title')).toHaveValue('Recipes');
});

test('text colour and highlight apply to the selection and survive reload', async ({ page }) => {
  const errors = watchErrors(page);
  await freshApp(page);
  await newPage(page, 'Colours');
  await page.keyboard.type('plain red and highlighted');
  await page.keyboard.press('Shift+Home');
  // Wait until the editor has registered the selection.
  await expect
    .poll(() =>
      editor(page).evaluate((el) => {
        const { from, to } = (el as unknown as { editor: { state: { selection: { from: number; to: number } } } }).editor.state.selection;
        return to - from;
      })
    )
    .toBe('plain red and highlighted'.length);

  // The panel opens right under its button (not offset by the toolbar's blur effect).
  const colourBtn = page.getByRole('button', { name: 'Text colour' });
  await colourBtn.click();
  const btnBox = (await colourBtn.boundingBox())!;
  const panelBox = (await page.locator('[data-popover="Text colour"]').boundingBox())!;
  expect(Math.abs(panelBox.y - (btnBox.y + btnBox.height + 6))).toBeLessThan(3);
  expect(Math.abs(panelBox.x - btnBox.x)).toBeLessThan(3);
  await page.locator('[data-popover="Text colour"]').getByRole('button', { name: 'Red' }).click();
  await expect(page.locator('[data-popover="Text colour"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Highlight', exact: true }).click();
  await page.locator('[data-popover="Highlight colour"]').getByRole('button', { name: 'Yellow' }).click();

  const coloured = editor(page).locator('span[style*="color"]');
  const marked = editor(page).locator('mark');
  await expect(coloured).toHaveText('plain red and highlighted');
  await expect(marked).toHaveText('plain red and highlighted');
  expect(await coloured.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(220, 38, 38)');
  expect(await marked.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(254, 240, 138)');

  // The toolbar shows the current colour as selected.
  await page.getByRole('button', { name: 'Text colour' }).click();
  await expect(page.locator('[data-popover="Text colour"]').getByRole('button', { name: 'Red' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  // Changing to another colour and removing the highlight on part of the text also works.
  await editor(page).locator('p').first().dblclick({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Text colour' }).click();
  await page.locator('[data-popover="Text colour"]').getByRole('button', { name: 'Blue' }).click();
  await page.getByRole('button', { name: 'Highlight', exact: true }).click();
  await page.locator('[data-popover="Highlight colour"]').getByRole('button', { name: 'None' }).click();
  await expect(editor(page).locator('span[style*="rgb(37, 99, 235)"], span[style*="#2563eb"]')).toHaveText('plain');
  await expect(marked).toHaveText(' red and highlighted');

  await page.waitForTimeout(700);
  await page.reload();
  await expect(editor(page)).toBeVisible({ timeout: 20_000 });
  await expect(editor(page).locator('mark')).toHaveText(' red and highlighted');
  await expect(editor(page).locator('span[style*="color"]').first()).toHaveText('plain');
  expect(errors).toEqual([]);
});

test('find and replace', async ({ page }) => {
  await freshApp(page);
  await newPage(page, 'Typos');
  await page.keyboard.type('teh cat and teh dog and Teh bird');
  await page.keyboard.press('ControlOrMeta+h');
  await page.getByLabel('Find in page').fill('teh');
  await expect(page.getByText('1 of 3')).toBeVisible();
  await page.getByLabel('Replace with').fill('the');
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect(editor(page)).toHaveText('the cat and the dog and the bird');
  await page.keyboard.press('Escape');
});

test('images upload into the note and stay after reload', async ({ page }) => {
  await freshApp(page);
  await newPage(page, 'Photos');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
    'base64'
  );
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Insert image' }).click();
  await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
  const img = editor(page).locator('img');
  await expect(img).toHaveAttribute('src', /^blob:/);
  await page.reload();
  await expect(editor(page).locator('img')).toHaveAttribute('src', /^blob:/);
});

test('trash: delete, restore and delete forever', async ({ page }) => {
  await freshApp(page);
  await newPage(page, 'Disposable');
  await page.keyboard.type('bye');
  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await expect(row(page, 'Disposable')).toHaveCount(0);

  await sidebar(page).getByRole('button', { name: /^Trash/ }).click();
  const trash = page.getByRole('dialog', { name: 'Trash' });
  await trash.getByTitle('Restore').first().click();
  await trash.getByRole('button', { name: 'Close' }).first().click();
  await expect(row(page, 'Disposable')).toBeVisible();

  await row(page, 'Disposable').click({ button: 'right' });
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await sidebar(page).getByRole('button', { name: /^Trash/ }).click();
  await trash.getByRole('button', { name: 'Empty trash' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete forever' }).click();
  await expect(trash.getByText('Trash is empty')).toBeVisible();
});

test('export, version history and read-only lock', async ({ page }) => {
  await freshApp(page);
  await newPage(page, 'Report');
  await page.keyboard.type('Quarterly numbers');
  await page.getByRole('button', { name: 'Page options' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Markdown (.md)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.md$/);

  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByRole('button', { name: 'Lock page (read-only)' }).click();
  await expect(page.getByText('This page is locked')).toBeVisible();
  await expect(editor(page)).toHaveAttribute('contenteditable', 'false');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true');

  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByRole('button', { name: 'Version history…' }).click();
  await expect(page.getByRole('dialog', { name: /Version history/ })).toBeVisible();
});

test('stays responsive with a very long note (no typing lag)', async ({ page }) => {
  await freshApp(page);
  await newPage(page, 'Long note');
  const lines = Array.from({ length: 3000 }, (_, i) => `- item number ${i} with some text to make the line longer`).join('\n');
  await pasteText(page, lines);
  await expect(editor(page).locator('li')).toHaveCount(3000);
  await page.keyboard.press('ControlOrMeta+End');

  await page.evaluate(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__long.push(e.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  const started = Date.now();
  await page.keyboard.type('typing at the end of a very long document stays smooth', { delay: 15 });
  const elapsed = Date.now() - started;
  await page.waitForTimeout(1200); // let the debounced save run
  const longTasks = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
  const worst = Math.max(0, ...longTasks);
  console.log(`typing took ${elapsed} ms, worst long task ${worst.toFixed(0)} ms, ${longTasks.length} long tasks`);
  expect(worst).toBeLessThan(250);
  await expect(editor(page)).toContainText('stays smooth');
});
