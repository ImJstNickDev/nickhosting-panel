import { mkdir } from 'node:fs/promises';
import { expect as check } from '@playwright/test';
import { expect, it } from 'vitest';
import { satisfactoryManifest } from '../../../games/satisfactory/src/manifest.js';
import { satisfactoryServerSaves as directory } from '../../../games/satisfactory/src/world-paths.js';
import { sampleWorldFile } from './fixtures/satisfactory-save-file.js';
import { browserHarness } from './harness.js';
import { prepareJourneyIdentities } from './journey-fixture.js';
import { installBrowserFixtures } from './provider-fixture.js';

it('imports a checked save through Fileman without replacing a conflicting server save', async () => {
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
    const id = provider.ids.serverId,
      remote = await provider.files();
    const server = await harness.database.db
      .selectFrom('managed_servers')
      .select(['pterodactyl_identifier', 'pterodactyl_id', 'mapping_id'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    if (!server.pterodactyl_identifier) throw new Error('Missing fixture identity');
    let parent = '';
    for (const segment of directory.split('/')) {
      await provider.adapter.createDirectory(server.pterodactyl_identifier, parent, segment);
      parent = parent ? `${parent}/${segment}` : segment;
    }
    const db = harness.database.db;
    const url = `/v1/servers/${id}/satisfactory/api/worlds/import-reference`;
    expect((await user.request.get(`${harness.origin}${url}`)).status()).toBe(403);
    // The shared browser fixture initially installs Minecraft. Bind this isolated
    // provider server to Satisfactory with its actual profile and image invariants.
    await db.deleteFrom('minecraft_server_profiles').where('server_id', '=', id).execute();
    await db
      .insertInto('game_integrations')
      .values({
        id: 'satisfactory',
        version: satisfactoryManifest.version,
        manifest: satisfactoryManifest,
      })
      .onConflict((c) => c.column('id').doNothing())
      .execute();
    const image = satisfactoryManifest.runtimes[0]?.imagePolicy;
    if (!server.pterodactyl_id || image?.mode !== 'fixed')
      throw new Error('Missing fixture game image');
    const remoteServer = await provider.adapter.getApplicationServer(server.pterodactyl_id);
    await provider.adapter.updateStartup(server.pterodactyl_id, {
      egg: remoteServer.egg,
      environment: {},
      startup: './FactoryServer.sh',
      image: image.image,
    });
    await db
      .updateTable('runtime_egg_mappings')
      .set({
        game_id: 'satisfactory',
        runtime_id: 'dedicated',
        docker_image: '',
        image_mode: 'integration',
        startup: './FactoryServer.sh',
      })
      .where('id', '=', server.mapping_id)
      .execute();
    const getReference = async () =>
      await (await user.request.get(`${harness.origin}${url}`)).json();
    expect(await getReference()).toEqual({ observation: null });
    const observedAt = new Date(Date.now() - 86400000).toISOString();
    await db
      .insertInto('satisfactory_server_state')
      .values({
        server_id: id,
        snapshot: {
          state: 1,
          netCL: 500000,
          flags: '0',
          substates: [],
          name: 'private-name',
          observedAt,
        },
      })
      .execute();
    expect(await getReference()).toEqual({ observation: { netCL: 500000, observedAt } });
    const original = Buffer.from('original');
    remote.set(`${directory}/Import.sav`, original);
    const uploads: { path: string; overwrite: boolean }[] = [];
    user.on('request', (req) => {
      if (
        new URL(req.url()).pathname === `/v1/servers/${id}/files/upload-batches` &&
        req.method() === 'POST'
      )
        uploads.push(...req.postDataJSON().files);
    });
    await user.goto(
      `${harness.origin}/servers/${id}/files?${new URLSearchParams({ directory, worldImport: '1' })}`,
    );
    const dialog = user.getByRole('dialog', { name: 'Import save' }),
      picker = dialog.locator('input[type=file]'),
      submit = dialog.getByRole('button', { name: 'Upload save' });
    await check(dialog).toBeVisible();
    await picker.setInputFiles({
      name: 'ServerSettings.7777.sav',
      mimeType: 'application/octet-stream',
      buffer: sampleWorldFile(),
    });
    await check(dialog.getByRole('alert')).toContainText('Choose a world save');
    await check(submit).toBeDisabled();
    const future = sampleWorldFile();
    future.writeInt32LE(99, 0);
    await picker.setInputFiles({
      name: 'Future.sav',
      mimeType: 'application/octet-stream',
      buffer: future,
    });
    await check(dialog.getByRole('alert')).toContainText('not supported');
    await picker.setInputFiles({
      name: 'Existing-build.sav',
      mimeType: 'application/octet-stream',
      buffer: sampleWorldFile('Current build', 500000),
    });
    await check(dialog).toContainText('Current build');
    await check(dialog).not.toContainText('reported NetCL');
    const incoming = sampleWorldFile('Desert foundry', 506000, 500000);
    await picker.setInputFiles({
      name: 'Import.sav',
      mimeType: 'application/octet-stream',
      buffer: incoming,
    });
    await check(dialog).toContainText('Desert foundry');
    await check(dialog).toContainText(
      'The save records build 506000. The server reported NetCL 500000',
    );
    await check(dialog).toContainText('This name is in use');
    await check(submit).toBeDisabled();
    await dialog.getByLabel('Destination filename').fill('Desert.sav');
    expect(uploads).toEqual([]);
    await check(submit).toBeEnabled();
    await user.setViewportSize({ width: 390, height: 844 });
    await check(submit).toBeInViewport();
    await user.screenshot({ path: 'docs/screenshots/m6/satisfactory-save-import-mobile-en.png' });
    await submit.click();
    await check(dialog).toBeHidden();
    await check
      .poll(() => remote.get(`${directory}/Desert.sav`)?.length, { timeout: 20000 })
      .toBe(incoming.length);
    expect(remote.get(`${directory}/Desert.sav`)?.equals(incoming)).toBe(true);
    expect(remote.get(`${directory}/Import.sav`)).toEqual(original);
    expect(uploads).toMatchObject([{ path: `${directory}/Desert.sav`, overwrite: false }]);
    await user.goto('about:blank');
  } finally {
    provider?.dispose();
    await harness.close();
  }
}, 120000);
