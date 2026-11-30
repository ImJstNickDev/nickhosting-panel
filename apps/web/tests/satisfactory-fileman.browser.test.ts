import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect as browserExpect } from '@playwright/test';
import { expect, it } from 'vitest';
import { browserHarness } from './harness.js';
import { journeyRequest, prepareJourneyIdentities } from './journey-fixture.js';
import { installBrowserFixtures } from './provider-fixture.js';

function save(version = 14, name = 'Factory_A', duration = 3661) {
  const parts: Buffer[] = [];
  const int = (value: number) => {
    const b = Buffer.alloc(4);
    b.writeInt32LE(value);
    parts.push(b);
  };
  const string = (value: string) => {
    const b = Buffer.from(`${value}\0`);
    int(b.length);
    parts.push(b);
  };
  int(version);
  int(51);
  int(500000);
  string(name);
  string('Persistent_Level');
  string('');
  string('Northern factory');
  int(duration);
  const date = Buffer.alloc(9);
  date.writeBigInt64LE(621355968000000000n + 1700000000000n * 10000n);
  parts.push(date);
  return Buffer.concat([...parts, Buffer.alloc(100_000)]);
}

it('uses actual Fileman navigation and compiled Satisfactory viewer with bounded reads and permission-aware Worlds links', async () => {
  const harness = await browserHarness();
  let provider: Awaited<ReturnType<typeof installBrowserFixtures>> | undefined;
  try {
    const identities = await prepareJourneyIdentities(harness);
    const page = identities.user;
    provider = await installBrowserFixtures(
      harness.database,
      identities.ownerId,
      identities.userId,
      harness.env,
      harness.codec,
    );
    harness.setManagement(provider.management);
    const id = provider.ids.serverId;
    const beforeOperations = await harness.database.db
      .selectFrom('server_operations')
      .select('job_id')
      .where('server_id', '=', id)
      .execute();
    const server = await harness.database.db
      .selectFrom('managed_servers')
      .select('pterodactyl_identifier')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    const identifier = server.pterodactyl_identifier;
    if (!identifier) throw new Error('Missing fixture provider identity');
    await provider.adapter.createDirectory(identifier, '', 'FactoryGame');
    await provider.adapter.createDirectory(identifier, 'FactoryGame', 'Saved');
    await provider.adapter.createDirectory(identifier, 'FactoryGame/Saved', 'Logs');
    const files = await provider.files();
    files.clear();
    files.set('Factory_A.sav', save());
    files.set('Factory_B.sav', save(14, 'Factory_B', 7261));
    files.set('Future.sav', save(15));
    files.set('ServerSettings.28014.sav', Buffer.from('GVAS server settings fixture'));
    const directoryRequests: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === `/v1/servers/${id}/files`)
        directoryRequests.push(url.searchParams.get('path') ?? '');
    });
    const ranges: string[] = [];
    let worlds = true;
    await page.route(`**/v1/platform/servers/${id}`, async (route) => {
      const response = await route.fetch();
      const value = await response.json();
      await route.fulfill({
        json: {
          ...value,
          gameId: 'satisfactory',
          runtimeId: 'satisfactory',
          capabilities: { ...value.capabilities, worlds },
        },
      });
    });
    const revision = (body: Buffer) => createHash('sha256').update(body).digest('hex');
    await page.route(
      (url) => url.pathname === `/v1/servers/${id}/files/viewer`,
      async (route) => {
        const body = files.get(new URL(route.request().url()).searchParams.get('path') ?? '');
        if (!body) return route.fulfill({ status: 404, json: { code: 'not_found' } });
        return route.fulfill({
          json: { revision: revision(body), size: body.length, mtimeMs: 1700000000000 },
        });
      },
    );
    await page.route(`**/v1/servers/${id}/files/viewer/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/capabilities'))
        return route.fulfill({ json: { available: true } });
      if (url.pathname.endsWith('/preferences'))
        return route.fulfill({ json: { preferences: [] } });
      if (url.pathname.endsWith('/content')) {
        const body = files.get(url.searchParams.get('path') ?? '');
        if (!body) return route.fulfill({ status: 404, json: { code: 'not_found' } });
        expect(route.request().headers()['if-match']).toBe(`"${revision(body)}"`);
        const range = route.request().headers().range ?? '';
        ranges.push(range);
        const match = /^bytes=(\d+)-(\d+)$/.exec(range);
        if (!match) return route.fulfill({ status: 400 });
        const start = Number(match[1]),
          end = Math.min(Number(match[2]), body.length - 1);
        return route.fulfill({
          status: 206,
          body: body.subarray(start, end + 1),
          contentType: 'application/octet-stream',
          headers: {
            'Content-Range': `bytes ${start}-${end}/${body.length}`,
            'Content-Length': String(end - start + 1),
            'Accept-Ranges': 'bytes',
          },
        });
      }
      return route.fulfill({ status: 404 });
    });
    const base = `${harness.origin}/servers/${id}/files`;
    await page.goto(base);
    await browserExpect(page.getByRole('combobox', { name: 'Game folders' })).toBeVisible();
    await browserExpect(page.getByRole('img', { name: 'Satisfactory save' }).first()).toBeVisible();
    await page.screenshot({
      path: 'test-results/satisfactory-fileman-desktop-en.png',
      fullPage: true,
    });
    await page.locator('.fm-filename').getByText('Factory_A.sav', { exact: true }).click();
    await browserExpect(page.locator('.satisfactory-save-viewer')).toContainText(
      'Northern factory',
    );
    await browserExpect(
      page.getByRole('link', { name: 'Open Worlds', exact: true }),
    ).toHaveAttribute('href', `/servers/${id}/game/worlds`);
    expect(ranges.length).toBeGreaterThan(0);
    expect(ranges.every((range) => range === 'bytes=0-65535')).toBe(true);
    expect((await new AxeBuilder({ page }).include('.file-manager').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({
      path: 'test-results/satisfactory-save-desktop-en.png',
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Back to files', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select Factory_A.sav', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Select Factory_B.sav', exact: true }).check();
    const beforeComparison = ranges.length;
    await page.getByRole('button', { name: 'Compare save details', exact: true }).click();
    const comparison = page.getByRole('dialog', { name: 'Compare save details' });
    await browserExpect(comparison).toContainText('2:01:01');
    await browserExpect(comparison).toContainText('1:01:01');
    await browserExpect(comparison.getByText('Different', { exact: true }).first()).toBeVisible();
    expect(ranges.length - beforeComparison).toBe(1);
    expect(
      (await new AxeBuilder({ page }).include('.satisfactory-save-comparison').analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: 'test-results/satisfactory-compare-desktop-en.png',
      fullPage: true,
    });
    await comparison.getByRole('button', { name: 'Close', exact: true }).click();
    await browserExpect(
      page.getByRole('checkbox', { name: 'Select Factory_A.sav', exact: true }),
    ).toBeChecked();
    const afterComparison = ranges.length;
    await page.getByRole('button', { name: 'Compare save details', exact: true }).click();
    await browserExpect(comparison).toContainText('2:01:01');
    expect(ranges.length).toBe(afterComparison);
    await comparison.getByRole('button', { name: 'Close', exact: true }).click();
    files.set('Factory_B.sav', save(14, 'Factory_B', 10861));
    await page.getByRole('button', { name: 'Compare save details', exact: true }).click();
    await browserExpect(comparison).toContainText('3:01:01');
    expect(ranges.length).toBe(afterComparison + 1);
    await comparison.getByRole('button', { name: 'Close', exact: true }).click();
    await page
      .getByRole('checkbox', { name: 'Select ServerSettings.28014.sav', exact: true })
      .check();
    await browserExpect(
      page.getByRole('button', { name: 'Compare save details', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Select Factory_B.sav', exact: true }).uncheck();
    await browserExpect(
      page.getByRole('button', { name: 'Compare save details', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select Factory_A.sav', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Select Future.sav', exact: true }).check();
    await page.getByRole('button', { name: 'Compare save details', exact: true }).click();
    await browserExpect(comparison).toContainText('not supported');
    await browserExpect(comparison).toContainText('Northern factory');
    await browserExpect(comparison.getByText('Different', { exact: true })).toHaveCount(0);
    await comparison.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
    await page.getByRole('link', { name: 'Open Worlds', exact: true }).click();
    await browserExpect(page).toHaveURL(new RegExp(`/servers/${id}/game/worlds$`));
    await page.goto(base);
    const folders = page.getByRole('combobox', { name: 'Game folders' });
    await browserExpect(folders.locator('option[value="logs"]')).toHaveCount(1);
    await browserExpect(folders.locator('option[value="mods"]')).toHaveCount(0);
    expect(directoryRequests).not.toContain('FactoryGame/Mods');
    await page.screenshot({
      path: 'test-results/satisfactory-folders-filtered-en.png',
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).include('.file-manager').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({
      path: 'test-results/satisfactory-folders-filtered-mobile-en.png',
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await provider.adapter.createDirectory(identifier, 'FactoryGame', 'Mods');
    await folders.focus();
    await browserExpect(folders.locator('option[value="mods"]')).toHaveCount(1);
    await provider.adapter.deleteFiles(identifier, 'FactoryGame', ['Mods']);
    await folders.blur();
    await folders.focus();
    await browserExpect(folders.locator('option[value="mods"]')).toHaveCount(0);
    await browserExpect(
      page.getByRole('status').filter({ hasText: /folder.*not.*created/i }),
    ).toHaveCount(0);
    await provider.adapter.createDirectory(identifier, 'FactoryGame', 'Mods');
    await folders.blur();
    await folders.focus();
    await browserExpect(folders.locator('option[value="mods"]')).toHaveCount(1);
    const request = page.waitForRequest(
      (r) =>
        new URL(r.url()).pathname === `/v1/servers/${id}/files` &&
        new URL(r.url()).searchParams.get('path') === 'FactoryGame/Mods',
    );
    await page.getByRole('combobox', { name: 'Game folders' }).selectOption('mods');
    await request;
    await page.goto(`${base}?directory=`);
    const readsBeforeSettings = ranges.length;
    await page
      .locator('.fm-filename')
      .getByText('ServerSettings.28014.sav', { exact: true })
      .click();
    await browserExpect(page.getByRole('button', { name: 'Open with', exact: true })).toBeVisible();
    await browserExpect(page.locator('.satisfactory-save-viewer')).toHaveCount(0);
    expect(ranges).toHaveLength(readsBeforeSettings);
    await page.getByRole('button', { name: 'Open with', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Show all', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Save details', exact: true })
      .click();
    await browserExpect(
      page.getByText('This file contains server settings, not a world save.', { exact: true }),
    ).toBeVisible();
    await browserExpect(page.getByRole('link', { name: 'Open Worlds', exact: true })).toHaveCount(
      0,
    );
    expect(ranges).toHaveLength(readsBeforeSettings);
    await page.getByRole('button', { name: 'Back to files', exact: true }).click();
    await page.locator('.fm-filename').getByText('Future.sav', { exact: true }).click();
    await browserExpect(page.getByRole('alert')).toContainText('not supported');
    await page.getByRole('button', { name: 'Back to files', exact: true }).click();
    worlds = false;
    await journeyRequest(harness, page, '/api/auth/update-user', { locale: 'it' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}?directory=`);
    await browserExpect(page.getByRole('combobox', { name: 'Cartelle del gioco' })).toBeVisible();
    await browserExpect(page.getByRole('link', { name: 'Apri Worlds', exact: true })).toHaveCount(
      0,
    );
    await page.locator('.fm-filename').getByText('Factory_A.sav', { exact: true }).click();
    await browserExpect(page.locator('.satisfactory-save-viewer')).toContainText(
      'Northern factory',
    );
    await browserExpect(page.getByRole('link', { name: 'Apri Worlds', exact: true })).toHaveCount(
      0,
    );
    expect((await new AxeBuilder({ page }).include('.file-manager').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: 'test-results/satisfactory-save-mobile-it.png', fullPage: true });
    await page.getByRole('button', { name: 'Torna ai file', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Seleziona Factory_A.sav', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Seleziona Factory_B.sav', exact: true }).check();
    await page.getByRole('button', { name: 'Confronta dettagli salvataggi', exact: true }).click();
    await browserExpect(page.getByRole('dialog')).toContainText('3:01:01');
    expect(
      (await new AxeBuilder({ page }).include('.satisfactory-save-comparison').analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: 'test-results/satisfactory-compare-mobile-it.png',
      fullPage: true,
    });
    const layout = Buffer.alloc(24);
    for (const [i, value] of [2, 46, 400001, 4, 4, 4].entries()) layout.writeInt32LE(value, i * 4);
    files.set('Steel line.sbp', layout);
    files.set('Steel line.sbpcfg', Buffer.alloc(8));
    await page.goto(`${base}?directory=&file=Steel+line.sbp`);
    const blueprint = page.locator('.satisfactory-blueprint-viewer');
    await browserExpect(blueprint).toContainText('Steel line.sbpcfg');
    await browserExpect(blueprint).toContainText('4 × 4 × 4');
    expect(
      (await new AxeBuilder({ page }).include('.satisfactory-blueprint-viewer').analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: 'test-results/satisfactory-blueprint-viewer-mobile-it.png',
      fullPage: true,
    });
    await page.goto(`${base}?directory=&file=Missing.sbp`);
    await browserExpect(page.getByRole('alert')).toBeVisible();
    await browserExpect(blueprint).toHaveCount(0);
    await page.goto('about:blank');
    expect(
      await harness.database.db
        .selectFrom('server_operations')
        .select('job_id')
        .where('server_id', '=', id)
        .execute(),
    ).toEqual(beforeOperations);
  } finally {
    provider?.dispose();
    await harness.close();
  }
});
