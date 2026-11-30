import { mkdir } from 'node:fs/promises';
import { expect as check } from '@playwright/test';
import { expect, it } from 'vitest';
import { blueprintSessionDirectory } from '../../../games/satisfactory/src/blueprints.js';
import { browserHarness } from './harness.js';
import { prepareJourneyIdentities } from './journey-fixture.js';
import { installBrowserFixtures } from './provider-fixture.js';

it('reviews blueprint import conflicts before sending the pair through exclusive Fileman uploads', async () => {
  // The provider fixture's disk observer stats this isolated staging path at admission.
  await mkdir('mountdata/m2-tests', { recursive: true });
  const harness = await browserHarness();
  let provider: Awaited<ReturnType<typeof installBrowserFixtures>> | undefined;
  try {
    const { user, ownerId, userId } = await prepareJourneyIdentities(harness);
    provider = await installBrowserFixtures(
      harness.database,
      ownerId,
      userId,
      harness.env,
      harness.codec,
    );
    harness.setManagement(provider.management);
    const id = provider.ids.serverId;
    const remote = await provider.files();
    const directory = blueprintSessionDirectory('Mill');
    if (!directory) throw new Error('Invalid test session');
    const server = await harness.database.db
      .selectFrom('managed_servers')
      .select('pterodactyl_identifier')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    if (!server.pterodactyl_identifier) throw new Error('Missing fixture identity');
    let parent = '';
    for (const name of directory.split('/')) {
      await provider.adapter.createDirectory(server.pterodactyl_identifier, parent, name);
      parent = parent ? `${parent}/${name}` : name;
    }
    const original = Buffer.from('original layout');
    remote.set(`${directory}/Factory.sbp`, original);
    await user.route(`**/v1/platform/servers/${id}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        json: { ...(await response.json()), gameId: 'satisfactory', runtimeId: 'satisfactory' },
      });
    });
    let planned: { path: string; overwrite: boolean }[] = [];
    user.on('request', (req) => {
      if (
        new URL(req.url()).pathname === `/v1/servers/${id}/files/upload-batches` &&
        req.method() === 'POST'
      )
        planned = planned.concat(req.postDataJSON().files);
    });
    await user.goto(
      `${harness.origin}/servers/${id}/files?${new URLSearchParams({ directory, blueprintImport: '1' })}`,
    );
    const dialog = user.getByRole('dialog', { name: 'Import blueprints' });
    await check(dialog).toBeVisible();
    await dialog.locator('input[type=file]').setInputFiles([
      {
        name: 'Factory.sbp',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('new layout'),
      },
      {
        name: 'Factory.sbpcfg',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('paired config'),
      },
    ]);
    await check(dialog.getByRole('button', { name: 'Import 0 of 1' })).toBeDisabled();
    await check(dialog).toContainText('This name is in use');
    expect(planned).toEqual([]);
    await dialog.getByLabel('Name for Factory').fill('Factory north');
    await check(dialog.getByRole('button', { name: 'Import 1 of 1' })).toBeEnabled();
    await user.setViewportSize({ width: 390, height: 844 });
    await check(dialog.getByRole('button', { name: 'Import 1 of 1' })).toBeInViewport();
    await dialog.getByRole('button', { name: 'Import 1 of 1' }).click();
    await check(dialog).toHaveCount(0);
    await check
      .poll(() => remote.get(`${directory}/Factory north.sbpcfg`)?.toString(), { timeout: 20_000 })
      .toBe('paired config');
    await check
      .poll(() => remote.get(`${directory}/Factory north.sbp`)?.toString())
      .toBe('new layout');
    expect(remote.get(`${directory}/Factory.sbp`)).toEqual(original);
    expect(planned.map((e) => e.path).sort()).toEqual([
      `${directory}/Factory north.sbp`,
      `${directory}/Factory north.sbpcfg`,
    ]);
    expect(planned.every((e) => e.overwrite === false)).toBe(true);
    await user.reload();
    await check(user.getByRole('button', { name: 'Import blueprints', exact: true })).toBeVisible();
    await check(dialog).toHaveCount(0);
    await user.goto('about:blank');
  } finally {
    provider?.dispose();
    await harness.close();
  }
}, 120_000);
