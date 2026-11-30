import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { AxeBuilder } from '@axe-core/playwright';
import { type Browser, expect as check, chromium } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sampleWorldFile } from './fixtures/satisfactory-save-file.js';

let vite: ViteDevServer, browser: Browser, origin: string;
let progressive = false;
let finishStream: (() => void) | undefined;
let responseEnded = false;
const shots = 'docs/screenshots/m6';
beforeAll(async () => {
  vite = await createServer({
    root: `${process.cwd()}/apps/web`,
    configFile: false,
    cacheDir: `${process.cwd()}/.codex/local/satisfactory-worlds-vite`,
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'satisfactory-worlds-fixture',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (progressive && req.url?.endsWith('/worlds/stream')) {
              res.setHeader('content-type', 'application/x-ndjson');
              const events = worldEvents(example);
              for (const event of events.slice(0, -2)) res.write(`${JSON.stringify(event)}\n`);
              res.flushHeaders();
              finishStream = () => {
                responseEnded = true;
                res.end(
                  `${events
                    .slice(-2)
                    .map((event) => JSON.stringify(event))
                    .join('\n')}\n`,
                );
              };
              req.on('close', () => {
                finishStream = undefined;
              });
              return;
            }
            if (!req.url?.startsWith('/satisfactory-worlds-fixture')) return next();
            res.setHeader('content-type', 'text/html');
            res.end(
              '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Satisfactory</title></head><body><div id="root"></div><script type="module" src="/tests/fixtures/satisfactory-worlds-page.tsx"></script></body></html>',
            );
          });
        },
      },
    ],
  });
  await vite.listen();
  origin = vite.resolvedUrls?.local[0] ?? '';
  browser = await chromium.launch({
    headless: true,
    env: {
      ...process.env,
      LD_LIBRARY_PATH: `${homedir()}/.cache/nickhosting-playwright-libs/root/usr/lib/x86_64-linux-gnu`,
    },
  });
  await mkdir(shots, { recursive: true });
});
afterAll(async () => {
  await browser?.close();
  await vite?.close();
});
const example = {
  sessions: [
    {
      sessionName: 'Northern factory',
      saveHeaders: [
        {
          saveVersion: 46,
          mapName: 'Persistent_Level',
          mapOptions: '',
          saveName: 'Factory_autosave_0',
          sessionName: 'Northern factory',
          saveDateTime: '2026.11.02-10.00.00',
          playDurationSeconds: 72000,
          buildVersion: 400001,
          isModdedSave: true,
          isEditedSave: false,
          isCreativeModeEnabled: false,
        },
      ],
    },
  ],
  currentSessionIndex: 0,
};
const retention = {
  defaultKeep: 5,
  minimumKeep: 1,
  maximumKeep: 100,
  environmentLocked: false,
  policies: [],
};
function worldEvents(worlds: typeof example, phase = 'ready', source = 'live') {
  return [
    {
      type: 'state',
      phase: phase === 'ready' ? 'refreshing' : phase,
      configured: true,
      hasSnapshot: source === 'cache',
    },
    { type: 'begin', source, observedAt: Date.parse('2026-11-02T10:00:00Z') },
    ...worlds.sessions.flatMap((session, index) => [
      { type: 'session', source, index, sessionName: session.sessionName },
      ...session.saveHeaders.map((save) => ({ type: 'save', source, sessionIndex: index, save })),
    ]),
    {
      type: 'complete',
      source,
      currentSessionIndex: worlds.currentSessionIndex,
      observedAt: Date.parse('2026-11-02T10:00:00Z'),
    },
    { type: 'state', phase, configured: true, hasSnapshot: true },
  ];
}
const streamBody = (worlds: typeof example, phase = 'ready', source = 'live') => ({
  contentType: 'application/x-ndjson',
  body: `${worldEvents(worlds, phase, source)
    .map((event) => JSON.stringify(event))
    .join('\n')}\n`,
});
it('confirms load, prevents save collisions, preserves errors, searches and uses shared file transfer navigation', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const calls: { path: string; body: unknown }[] = [];

  let failLoad = true,
    stateReads = 0;
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/retention')) return route.fulfill({ json: retention });
    if (path.endsWith('/worlds/stream')) return route.fulfill(streamBody(example));
    if (path.endsWith('/api/state')) {
      stateReads++;
      return route.fulfill({
        json: {
          isGameRunning: true,
          activeSessionName: stateReads > 1 ? 'Northern factory' : 'Another factory',
        },
      });
    }
    calls.push({ path, body: route.request().postDataJSON() });
    if (path.endsWith('/load') && failLoad)
      return route.fulfill({
        status: 503,
        json: { error: { code: 'integration_unavailable', messageKey: 'web.errors.request' } },
      });
    return route.fulfill({ status: 204 });
  });
  await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
  await page.goto(`${origin}satisfactory-worlds-fixture`);
  await check(page.getByRole('heading', { name: 'Northern factory' })).toBeVisible({
    timeout: 15000,
  });
  await check(page.getByRole('heading', { name: 'Save history', exact: true })).toHaveCount(0);
  await check(page.getByLabel('Safety saves to keep')).toHaveCount(0);
  await page.screenshot({ path: `${shots}/satisfactory-worlds-desktop-en.png`, fullPage: true });
  await page.getByRole('button', { name: 'Open Northern factory', exact: true }).click();
  await check(page).toHaveURL(/world=Northern\+factory$/);
  await check(page.getByRole('heading', { name: 'Save history', exact: true })).toBeVisible();
  await page.getByText('Import and export saves', { exact: true }).click();
  await check(
    page.locator('.satisfactory-save-list').getByText('Autosave', { exact: true }),
  ).toBeVisible();
  await check(page.getByRole('link', { name: 'Upload or download save files' })).toHaveAttribute(
    'href',
    /files\?directory=\.config%2FEpic%2FFactoryGame%2FSaved%2FSaveGames$/,
  );
  await page.screenshot({
    path: `${shots}/satisfactory-worlds-detail-desktop-en.png`,
    fullPage: true,
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Save world', exact: true }).click();
  await page.getByLabel('Save name', { exact: true }).fill('Factory_autosave_0');
  await check(
    page.getByRole('dialog').getByRole('button', { name: 'Save world', exact: true }),
  ).toBeDisabled();
  await page.getByLabel('Save name', { exact: true }).fill('Before_Update');
  await page.getByRole('dialog').getByRole('button', { name: 'Save world', exact: true }).click();
  await check(page.getByRole('dialog')).toBeHidden();
  expect(calls[0]?.body).toEqual({ saveName: 'Before_Update' });
  await page.getByRole('button', { name: 'Load Factory_autosave_0' }).click();
  await check(page.getByRole('dialog')).toContainText(
    'The current world is saved before switching',
  );
  expect(calls).toHaveLength(1);
  await page.getByRole('dialog').getByRole('button', { name: 'Load save', exact: true }).click();
  await check(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await page.screenshot({ path: `${shots}/satisfactory-worlds-error-en.png`, fullPage: true });
  failLoad = false;
  await page.getByRole('dialog').getByRole('button', { name: 'Load save', exact: true }).click();
  await check(page.getByRole('dialog')).toBeHidden();
  expect(calls.at(-1)?.body).toEqual({ saveName: 'Factory_autosave_0', confirm: true });
  await check(
    page.getByText('Waiting for the game to report Northern factory as active.'),
  ).toBeVisible();
  await check(
    page.getByRole('button', { name: 'Load Factory_autosave_0', exact: true }),
  ).toBeDisabled();
  await check(
    page.getByText('The game reports Northern factory as the active session.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'All worlds', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search worlds', exact: true }).fill('missing');
  await check(page.getByText('No matching worlds.')).toBeVisible();
  await context.close();
});
it('shows empty and loading states, creates a world with confirmation, and reads snapshots while offline', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const nativeReads: string[] = [],
    mutations: unknown[] = [];
  await page.route('**/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/retention')) return route.fulfill({ json: retention });
    if (path.endsWith('/worlds/stream')) {
      nativeReads.push(path);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return route.fulfill(
        page.url().includes('offline')
          ? streamBody(example, 'offline', 'cache')
          : streamBody({ sessions: [], currentSessionIndex: -1 }),
      );
    }
    if (path.endsWith('/api/state')) {
      nativeReads.push(path);
      return route.fulfill({ json: { isGameRunning: true, activeSessionName: 'New factory' } });
    }
    mutations.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
  await page.goto(`${origin}satisfactory-worlds-fixture`);
  await check(page.getByText('No saves available. Create a world to begin.')).toBeVisible();
  await page.screenshot({ path: `${shots}/satisfactory-worlds-empty-en.png`, fullPage: true });
  await page.getByRole('button', { name: 'Create world', exact: true }).click();
  await page.getByLabel('Session name').fill('New factory');
  await page.getByRole('dialog').getByRole('button', { name: 'Create world', exact: true }).click();
  await check(page.getByRole('dialog')).toBeHidden();
  expect(mutations).toEqual([{ sessionName: 'New factory', confirm: true }]);
  await check(page.getByText('The game reports New factory as the active session.')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('nh.locale', 'it'));
  await page.goto(`${origin}satisfactory-worlds-fixture?offline&readonly`);
  await check(
    page.getByText(
      'Il server è spento. Le informazioni salvate restano disponibili; avvialo per gestire i salvataggi.',
    ),
  ).toBeVisible();
  await check(page.getByRole('heading', { name: 'Northern factory' })).toBeVisible();
  await page.screenshot({
    path: `${shots}/satisfactory-worlds-offline-mobile-it.png`,
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Apri Northern factory', exact: true }).click();
  const before = nativeReads.length;
  await page.waitForTimeout(500);
  expect(nativeReads.length).toBe(before);
  await check(page.getByRole('button', { name: 'Crea mondo' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: `${shots}/satisfactory-worlds-detail-mobile-it.png`,
    fullPage: true,
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await context.close();
});
it('renders the first world before the stream ends and gates mutations until native readiness', async () => {
  progressive = true;
  responseEnded = false;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.route('**/v1/**', (route) =>
    new URL(route.request().url()).pathname.endsWith('/retention')
      ? route.fulfill({ json: retention })
      : route.continue(),
  );
  try {
    await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
    await page.goto(`${origin}satisfactory-worlds-fixture`);
    await check(page.getByRole('heading', { name: 'Northern factory' })).toBeVisible();
    expect(responseEnded).toBe(false);
    await page.getByRole('button', { name: 'Open Northern factory', exact: true }).click();
    await check(page.getByRole('button', { name: 'Load Factory_autosave_0' })).toBeDisabled();
    await check(
      page.locator('.satisfactory-save-list').getByText('Autosave', { exact: true }),
    ).toBeVisible();
    expect(finishStream).toBeTypeOf('function');
    finishStream?.();
    await check(page.getByRole('button', { name: 'Load Factory_autosave_0' })).toBeEnabled();
    expect(responseEnded).toBe(true);
  } finally {
    finishStream?.();
    progressive = false;
    await context.close();
  }
});
it('retains cached worlds during startup and failed live refreshes, labels proven safety saves and edits retention', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }),
    page = await context.newPage();
  let mode = 'cache';
  const policies: { sessionName: string; keep: number }[] = [];
  const withSafety = structuredClone(example);
  const first = withSafety.sessions[0]?.saveHeaders[0];
  if (first)
    withSafety.sessions[0]?.saveHeaders.push({
      ...first,
      saveName: 'nh-stop-10000000-0000-4000-8000-000000000001',
    });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/retention')) {
      if (route.request().method() === 'PUT') policies.push(route.request().postDataJSON());
      return route.fulfill({ json: { ...retention, policies } });
    }
    const events = worldEvents(withSafety, mode === 'cache' ? 'offline' : 'starting', 'cache');
    events.splice(-2, 0, {
      type: 'classification',
      source: 'cache',
      saveNames: ['nh-stop-10000000-0000-4000-8000-000000000001'],
    } as never);
    if (mode === 'starting')
      events.push(
        { type: 'begin', source: 'live', observedAt: Date.now() },
        { type: 'session', source: 'live', index: 0, sessionName: 'Interrupted live data' },
        { type: 'state', phase: 'starting', configured: true, hasSnapshot: true },
      );
    if (mode === 'error')
      events.push(
        { type: 'begin', source: 'live', observedAt: Date.now() },
        { type: 'session', source: 'live', index: 0, sessionName: 'Partial data' },
        { type: 'error', code: 'integration_unavailable' } as never,
      );
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: `${events.map((event) => JSON.stringify(event)).join('\n')}\n`,
    });
  });
  await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
  await page.goto(`${origin}satisfactory-worlds-fixture?offline`);
  await check(page.getByRole('heading', { name: 'Northern factory' })).toBeVisible();
  await page.getByRole('button', { name: 'Open Northern factory', exact: true }).click();
  await check(page.locator('strong', { hasText: 'Platform safety save' })).toBeVisible();
  await check(
    page.getByText('nh-stop-10000000-0000-4000-8000-000000000001.sav', { exact: true }),
  ).toBeHidden();
  await check(
    page.getByRole('heading', { name: 'Safety save retention', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Safety saves to keep').fill('8');
  await page.getByRole('button', { name: 'Save retention', exact: true }).click();
  await check(page.getByRole('button', { name: 'Save retention', exact: true })).toBeDisabled();
  expect(policies).toEqual([{ sessionName: 'Northern factory', keep: 8 }]);
  mode = 'starting';
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('fixture-runtime', { detail: 'starting' })),
  );
  await check(
    page.getByText(
      'The server is starting. Saved worlds remain visible while the game becomes ready.',
    ),
  ).toBeVisible();
  await check(page.getByRole('heading', { name: 'Northern factory' })).toBeVisible();
  await check(page.getByRole('alert')).toHaveCount(0);
  await check(page.getByRole('heading', { name: 'Interrupted live data' })).toHaveCount(0);
  await check(
    page.getByRole('button', { name: 'Load latest save of Northern factory' }),
  ).toBeDisabled();
  await page.screenshot({
    path: `${shots}/satisfactory-worlds-starting-mobile-en.png`,
    fullPage: true,
  });
  mode = 'error';
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await check(page.getByRole('alert')).toBeVisible();
  await check(page.getByRole('heading', { name: 'Northern factory' })).toBeVisible();
  await check(page.getByRole('heading', { name: 'Partial data' })).toHaveCount(0);
  await page.getByRole('heading', { name: 'Northern factory' }).click();
  await page.mouse.move(0, 0);
  await check(page.getByRole('tooltip')).toBeHidden();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await context.close();
});
it('bounds rendered save history for large worlds and filters proven safety saves', async () => {
  const context = await browser.newContext(),
    page = await context.newPage();
  const large = structuredClone(example),
    template = example.sessions[0]?.saveHeaders[0];
  if (!template || !large.sessions[0]) throw new Error('missing_fixture');
  large.sessions[0].saveHeaders = Array.from({ length: 2500 }, (_, index) => ({
    ...template,
    saveName: `Checkpoint_${index}`,
  }));
  await page.route('**/v1/**', (route) => {
    if (new URL(route.request().url()).pathname.endsWith('/retention'))
      return route.fulfill({ json: retention });
    const events = worldEvents(large);
    for (let index = 0; index < 50; index++)
      events.splice(-2, 0, {
        type: 'classification',
        source: 'live',
        saveNames: [`Checkpoint_${index}`],
      } as never);
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: `${events.map((event) => JSON.stringify(event)).join('\n')}\n`,
    });
  });
  await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
  await page.goto(`${origin}satisfactory-worlds-fixture`);
  await check(page.getByText('2,500 saves', { exact: true })).toBeVisible();
  await check(page.locator('.satisfactory-save-list > li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open Northern factory', exact: true }).click();
  await check(page.locator('.satisfactory-save-list > li')).toHaveCount(20);
  await check(page.getByText('1 of 125', { exact: true })).toBeVisible();
  await page.getByLabel('Save type', { exact: true }).selectOption('safety');
  await check(page.getByText('1 of 3', { exact: true })).toBeVisible();
  await check(page.locator('.satisfactory-save-list strong')).toHaveText(
    Array(20).fill('Platform safety save'),
  );
  await page.getByRole('searchbox', { name: 'Search saves', exact: true }).fill('Checkpoint_49');
  await check(page.locator('.satisfactory-save-list > li')).toHaveCount(1);
  await page.getByText('Save details', { exact: true }).click();
  await check(page.getByText('Checkpoint_49.sav', { exact: true })).toBeVisible();
  await context.close();
});
it('renders live and historical overview honestly and exposes request errors', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }),
    page = await context.newPage();
  await page.clock.install({ time: new Date('2026-11-02T10:02:00Z') });
  let snapshot = false,
    failure = false,
    unavailable = false;
  await page.route('**/v1/**', (route) =>
    failure
      ? route.fulfill({
          status: 503,
          json: { error: { code: 'integration_unavailable', messageKey: 'web.errors.request' } },
        })
      : route.fulfill({
          json: {
            configured: true,
            source: unavailable ? 'unavailable' : snapshot ? 'snapshot' : 'live',
            observedAt: unavailable ? null : '2026-11-02T10:00:00Z',
            state: unavailable
              ? null
              : {
                  activeSessionName: 'Northern factory',
                  numConnectedPlayers: 2,
                  playerLimit: 4,
                  techTier: 6,
                  activeSchematic:
                    "/Script/Engine.BlueprintGeneratedClass'/Game/FactoryGame/Schematics/Progression/Schematic_1-1.Schematic_1-1_C'",
                  gamePhase:
                    "/Script/FactoryGame.FGGamePhase'/Game/FactoryGame/GamePhases/GP_Project_Assembly_Phase_0.GP_Project_Assembly_Phase_0'",
                  isGameRunning: true,
                  totalGameDuration: 72000,
                  isGamePaused: false,
                  averageTickRate: 29.8,
                  autoLoadSessionName: 'Northern factory',
                },
          },
        }),
  );
  await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
  await page.goto(`${origin}satisfactory-worlds-fixture?overview`);
  await check(page.getByText('Northern factory', { exact: true })).toBeVisible();
  await check(page.getByText('Last updated 2 minutes ago', { exact: true })).toBeVisible();
  await check(page.getByText('Phase 0 · Establishing Phase', { exact: true })).toBeVisible();
  await check(page.getByText('Base Building', { exact: true })).toBeVisible();
  await check(page.getByText(/\/Script\//)).toHaveCount(0);
  await check(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveText('');
  await check(page.getByText(/Observed at:/)).toHaveCount(0);
  await page.screenshot({ path: `${shots}/satisfactory-overview-desktop-en.png`, fullPage: true });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  snapshot = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem('nh.locale', 'it'));
  await page.goto(`${origin}satisfactory-worlds-fixture?overview&offline`);
  await check(page.getByText('Northern factory', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await check(page.getByText('Stato salvato', { exact: true })).toBeVisible();
  await check(page.getByText('Fase 0 · Insediamento', { exact: true })).toBeVisible();
  await check(page.getByText('Costruzione di base', { exact: true })).toBeVisible();
  await check(page.getByText('Ultimo aggiornamento 2 minuti fa', { exact: true })).toBeVisible();
  await page.clock.fastForward(60_000);
  await check(page.getByText('Ultimo aggiornamento 3 minuti fa', { exact: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({
    path: `${shots}/satisfactory-overview-snapshot-mobile-it.png`,
    fullPage: true,
  });
  failure = true;
  await page.getByRole('button', { name: 'Aggiorna', exact: true }).click();
  await check(page.getByRole('alert')).toBeVisible();
  await check(page.getByText('Stato salvato', { exact: true })).toBeVisible();
  await check(page.getByText('Fase 0 · Insediamento', { exact: true })).toBeVisible();
  await check(page.getByText('Costruzione di base', { exact: true })).toBeVisible();
  failure = false;
  unavailable = true;
  await page.getByRole('button', { name: 'Aggiorna', exact: true }).click();
  await check(page.getByText('Nessuna osservazione del mondo ancora disponibile.')).toBeVisible();
  await check(page.locator('.ficsit-updated time')).toHaveCount(0);
  await context.close();
});

it('uses identical Overview framing and opens named worlds with browser history navigation', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }),
    page = await context.newPage();
  const named = structuredClone(example);
  const name = 'Northern / Factory & città';
  if (!named.sessions[0]) throw new Error('missing_fixture');
  named.sessions[0].sessionName = name;
  named.sessions.push({ ...structuredClone(named.sessions[0]), sessionName: 'Other factory' });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/overview'))
      return route.fulfill({
        json: {
          configured: true,
          state: null,
          source: 'snapshot',
          observedAt: '2026-11-02T10:00:00Z',
        },
      });
    if (path.endsWith('/retention')) return route.fulfill({ json: retention });
    return route.fulfill(streamBody(named));
  });
  const framing = () =>
    page.locator('.ficsit-header').evaluate((header) => {
      const heading = header.querySelector('h2');
      if (!heading) throw new Error('missing_heading');
      const title = getComputedStyle(heading),
        slash = getComputedStyle(heading, '::before'),
        frame = getComputedStyle(header);
      return {
        left: heading.getBoundingClientRect().left,
        top: heading.getBoundingClientRect().top,
        padding: frame.padding,
        font: title.font,
        spacing: title.letterSpacing,
        slash: [slash.width, slash.height, slash.backgroundColor, slash.transform],
      };
    });
  await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
  await page.goto(`${origin}satisfactory-worlds-fixture?overview`);
  await check(page.getByRole('heading', { name: 'FICSIT Overview' })).toBeVisible();
  const overviewFrame = await framing();
  await page.goto(`${origin}satisfactory-worlds-fixture`);
  await check(page.getByRole('heading', { name })).toBeVisible();
  expect(await framing()).toEqual(overviewFrame);
  await page.getByRole('button', { name: `Open ${name}`, exact: true }).click();
  expect(new URL(page.url()).searchParams.get('world')).toBe(name);
  await check(page.getByRole('heading', { name: 'Save history' })).toBeVisible();
  await page.goBack();
  await check(page.getByRole('button', { name: `Open ${name}`, exact: true })).toBeVisible();
  await check(page.getByRole('heading', { name: 'Save history' })).toHaveCount(0);
  await page.goForward();
  await check(page.getByRole('heading', { name: 'Save history' })).toBeVisible();
  await page.reload();
  await check(page.getByRole('heading', { name: 'Save history' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('world')).toBe(name);
  await check(page.getByRole('button', { name: 'Save world', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'All worlds', exact: true }).click();
  await page.getByRole('button', { name: 'Open Other factory', exact: true }).click();
  await check(page.getByRole('heading', { name: 'Other factory', exact: true })).toBeVisible();
  await check(page.getByRole('button', { name: 'Save world', exact: true })).toHaveCount(0);
  await check(
    page.getByRole('button', { name: 'Load latest save of Other factory', exact: true }),
  ).toBeEnabled();
  await page.getByLabel('Safety saves to keep').fill('7');
  await page.getByRole('button', { name: 'All worlds', exact: true }).click();
  await check(page.getByRole('dialog')).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  await check(page.getByRole('button', { name: 'Open Other factory', exact: true })).toBeVisible();
  await context.close();
});

it('formats native save timestamps and orders mixed native and ISO saves chronologically', async () => {
  const context = await browser.newContext(),
    page = await context.newPage();
  const data = structuredClone(example),
    template = data.sessions[0]?.saveHeaders[0];
  if (!template || !data.sessions[0]) throw new Error('missing_fixture');
  data.sessions[0].saveHeaders = [
    { ...template, saveName: 'Older native', saveDateTime: '2026.11.01-10.00.00' },
    { ...template, saveName: 'Newer ISO', saveDateTime: '2026-11-02T12:00:00+01:00' },
    { ...template, saveName: 'Unknown date', saveDateTime: 'not-a-date' },
  ];
  await page.route('**/v1/**', (route) =>
    new URL(route.request().url()).pathname.endsWith('/retention')
      ? route.fulfill({ json: retention })
      : route.fulfill(streamBody(data)),
  );
  await page.route('**/worlds/annotations?*', (route) => route.fulfill({ json: [] }));
  await page.goto(`${origin}satisfactory-worlds-fixture`);
  await page.getByRole('button', { name: 'Open Northern factory' }).click();
  await check(page.locator('.satisfactory-save-list strong')).toHaveText([
    'Newer ISO',
    'Older native',
    'Unknown date',
  ]);
  await check(page.locator('.satisfactory-save-date').nth(1)).not.toHaveText('—');
  await check(page.locator('.satisfactory-save-date').nth(2)).toHaveText('—');
  await page.getByRole('button', { name: 'Load latest save of Northern factory' }).click();
  await check(page.getByRole('dialog')).toContainText('Newer ISO');
  await context.close();
});

it('browses blueprint sessions offline with paired file links, access checks and recoverable listing errors', async () => {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const browserErrors: string[] = [];
    page.on('pageerror', (failure) => browserErrors.push(failure.message));
    const root = '.config/Epic/FactoryGame/Saved/SaveGames/blueprints';
    const name = 'Northern factory';
    const session = `${root}/${name}`;
    const paths: string[] = [];
    let denied = false;
    const entry = (name: string, is_file = false, is_symlink = false) => ({
      name,
      is_file,
      is_symlink,
      size: is_file ? 23456 : 0,
      mode: '755',
      mimetype: 'application/octet-stream',
      created_at: '2026-01-01',
      modified_at: '2026-01-02',
    });
    const data = [
      entry('Copper bus.sbp', true),
      entry('Copper bus.sbpcfg', true),
      entry('Foundry.sbp', true),
      entry('Rail junction.sbp', true),
      entry('Overflow manifold.sbp', true),
      entry('Archived layout.sbpcfg', true),
      entry('hidden.sbp', true, true),
    ];
    await page.route('**/v1/**', async (route) => {
      const url = new URL(route.request().url()),
        path = url.searchParams.get('path') ?? '';
      if (url.pathname === '/v1/web/session') {
        const actor = {
          id: 'pioneer',
          name: 'Pioneer',
          email: 'pioneer@example.test',
          emailVerified: true,
          locale: 'en',
          role: 'owner',
          twoFactorEnabled: true,
        };
        return route.fulfill({
          json: {
            context: {
              actorUserId: actor.id,
              subjectUserId: actor.id,
              role: 'owner',
              sessionType: 'regular',
              ownerElevation: false,
            },
            actor,
            subject: actor,
          },
        });
      }
      if (url.pathname.endsWith('/files')) {
        paths.push(path);
        if (path === session && denied)
          return route.fulfill({
            status: 403,
            json: { error: { code: 'forbidden', messageKey: 'errors.forbidden' } },
          });
        let result =
          path === root
            ? [entry(name), entry('Empty session'), entry('Secret link', false, true)]
            : path === session
              ? data
              : [];
        if (path === '' || root.startsWith(`${path}/`)) {
          const segment = root.slice(path ? path.length + 1 : 0).split('/')[0];
          if (segment) result = [entry(segment)];
        }
        return route.fulfill({ json: result });
      }
      if (url.pathname.endsWith('/transfers'))
        return route.fulfill({
          json: { upload: { available: true }, download: { available: true } },
        });
      if (url.pathname.endsWith('/retention')) return route.fulfill({ json: retention });
      if (url.pathname.endsWith('/worlds/stream'))
        return route.fulfill(streamBody(example, 'offline', 'cache'));
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(`${origin}satisfactory-worlds-fixture?signedin&offline`);
    await page.getByRole('link', { name: 'Blueprint library' }).click();
    await check(page.getByRole('link', { name: 'Northern factory' })).toBeVisible();
    await check(page.getByText('Secret link')).toHaveCount(0);
    expect(paths).not.toContain(session);
    await page.getByRole('link', { name: 'Northern factory' }).click();
    await check(page.getByRole('link', { name: 'Copper bus', exact: true })).toHaveAttribute(
      'href',
      /directory=.*blueprints%2FNorthern\+factory&file=Copper\+bus.sbp$/,
    );
    await check(page.getByRole('link', { name: 'Configuration', exact: true })).toHaveAttribute(
      'href',
      /file=Copper\+bus.sbpcfg$/,
    );
    await check(page.getByText('Configuration file only')).toBeVisible();
    await check(page.locator('[href*="blueprintImport=1"]')).toHaveCount(1);
    await check(page.getByText('hidden.sbp')).toHaveCount(0);
    const notes = page.getByRole('button', { name: 'Notes for Copper bus', exact: true });
    await notes.click();
    await page.getByLabel('Note', { exact: true }).fill('Feeds copper sheets to sheet line B.');
    await page.getByLabel('Tags', { exact: true }).fill('sheet-line, bus');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Save changes', exact: true })
      .click();
    await check(page.getByRole('dialog')).toBeHidden();
    await notes.click();
    await check(page.getByLabel('Note', { exact: true })).toHaveValue(
      'Feeds copper sheets to sheet line B.',
    );
    await check(page.getByLabel('Tags', { exact: true })).toHaveValue('sheet-line, bus');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByLabel('Search blueprints').fill('sheet-line');
    await check(page.getByRole('link', { name: 'Copper bus', exact: true })).toBeVisible();
    await check(page.getByRole('link', { name: 'Foundry', exact: true })).toHaveCount(0);
    await page.getByLabel('Search blueprints').fill('');
    await page.screenshot({
      path: `${shots}/satisfactory-blueprints-desktop-en.png`,
      fullPage: true,
    });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByLabel('Search blueprints').fill('zz');
    await check(page.getByRole('status')).toContainText('No matching blueprints');
    denied = true;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await check(page.getByRole('alert')).toBeVisible();
    await check(page.locator('[href*="file="]')).toHaveCount(0);
    denied = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await check(page.getByRole('link', { name: 'Copper bus', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Blueprint library' }).click();
    await page.getByRole('link', { name: 'Empty session' }).click();
    await check(page.getByRole('status')).toContainText('No blueprints in this session');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => localStorage.setItem('nh.locale', 'it'));
    await page.goto(
      `${origin}satisfactory-worlds-fixture?signedin&offline&readonly&blueprints=Northern+factory`,
    );
    await check(page.getByLabel('Cerca blueprint')).toBeVisible();
    await check(page.locator('[href*="blueprintImport=1"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: `${shots}/satisfactory-blueprints-mobile-it.png`,
      fullPage: true,
    });
    const before = paths.length;
    await page.goto(
      `${origin}satisfactory-worlds-fixture?signedin&offline&nofiles&blueprints=Northern+factory`,
    );
    await check(page.getByRole('heading', { name: 'Northern factory' })).toBeVisible();
    await check(page.getByLabel('Cerca blueprint')).toHaveCount(0);
    expect(paths.length).toBe(before);
    expect(browserErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

it('prepares an empty selected world blueprint folder on explicit request and hands off to Fileman import', async () => {
  const page = await browser.newPage();
  try {
    const world = 'Northern factory';
    const saves = '.config/Epic/FactoryGame/Saved/SaveGames';
    const root = `${saves}/blueprints`;
    const base = `${origin}satisfactory-worlds-fixture?offline&world=${encodeURIComponent(world)}&blueprints=${encodeURIComponent(world)}`;
    const directories = new Map<string, string[]>();
    let parent = '';
    for (const component of saves.split('/')) {
      directories.set(parent, [component]);
      parent = parent ? `${parent}/${component}` : component;
    }
    directories.set(saves, []);
    const writes: unknown[] = [];
    await page.route('**/v1/**', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.pathname.endsWith('/transfers'))
        return route.fulfill({
          json: { upload: { available: true }, download: { available: true } },
        });
      if (url.pathname.endsWith('/files')) {
        if (req.method() === 'POST') {
          const body = req.postDataJSON();
          writes.push(body);
          const children = directories.get(body.root);
          if (!children || body.action !== 'mkdir' || children.includes(body.name))
            return route.fulfill({ status: 409, json: { code: 'conflict' } });
          children.push(body.name);
          directories.set(`${body.root}/${body.name}`, []);
          return route.fulfill({ status: 204 });
        }
        const children = directories.get(url.searchParams.get('path') ?? '');
        return children
          ? route.fulfill({
              json: children.map((name) => ({
                name,
                is_file: false,
                is_symlink: false,
                size: 0,
                mode: '755',
                mimetype: 'inode/directory',
                created_at: '2026-01-01',
                modified_at: '2026-01-01',
              })),
            })
          : route.fulfill({ status: 404, json: { code: 'not_found' } });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    const create = page.getByRole('button', { name: 'Create blueprint folder' });
    await page.goto(`${base}&readonly`);
    await check(page.getByRole('status')).toContainText('No blueprints in this session');
    await check(create).toHaveCount(0);
    await page.goto(base);
    await check(create).toBeVisible();
    expect(writes).toEqual([]);
    await create.click();
    const link = page.getByRole('link', { name: 'Import blueprints' });
    await check(link).toBeVisible();
    expect(writes).toEqual([
      { action: 'mkdir', root: saves, name: 'blueprints' },
      { action: 'mkdir', root, name: world },
    ]);
    await link.click();
    const handoff = new URL(page.url());
    expect(handoff.pathname).toMatch(/\/files$/);
    expect(handoff.searchParams.get('directory')).toBe(`${root}/${world}`);
    expect(handoff.searchParams.get('blueprintImport')).toBe('1');
  } finally {
    await page.close();
  }
});

it('manages blueprint pairs, resumes an interrupted copy and respects independent delete access', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const root = '.config/Epic/FactoryGame/Saved/SaveGames/blueprints';
    const base = `${origin}satisfactory-worlds-fixture?signedin&offline&blueprints=North`;
    const files: Record<string, string[]> = { North: ['Bus.sbp', 'Bus.sbpcfg'], South: [] };
    const calls: {
      action: string;
      operationId: string;
      name: string;
      destinationName?: string;
      destinationSession?: string;
    }[] = [];
    let interrupt = true;
    let pending: unknown;
    const entry = (name: string, is_file = false, is_symlink = false) => ({
      name,
      is_file,
      is_symlink,
      size: 12,
      modified_at: '2026-01-02T00:00:00Z',
    });
    await page.route('**/v1/**', async (route) => {
      const url = new URL(route.request().url()),
        dir = url.searchParams.get('path') ?? '';
      if (url.pathname === '/v1/web/session')
        return route.fulfill({
          json: {
            context: { actorUserId: 'pioneer', subjectUserId: 'pioneer', sessionType: 'regular' },
            actor: { id: 'pioneer', locale: 'en' },
            subject: { id: 'pioneer', locale: 'en' },
          },
        });
      if (url.pathname.endsWith('/transfers'))
        return route.fulfill({
          json: { upload: { available: true }, download: { available: true } },
        });
      if (url.pathname.endsWith('/files')) {
        const rows =
          dir === root
            ? [entry('North'), entry('South'), entry('Symlink', false, true)]
            : dir.startsWith(`${root}/`)
              ? (files[dir.slice(root.length + 1)]?.map((name) => entry(name, true)) ?? [])
              : [entry(root.slice(dir ? dir.length + 1 : 0).split('/')[0] ?? '')];
        return route.fulfill({ json: rows });
      }
      if (url.pathname.endsWith('/blueprints/operations/pending'))
        return route.fulfill({
          json: { operations: pending ? [{ command: pending, state: 'running' }] : [] },
        });
      if (url.pathname.endsWith('/blueprints/operations/capabilities'))
        return route.fulfill({ json: { available: true, actions: ['copy', 'rename', 'delete'] } });
      if (url.pathname.endsWith('/blueprints/operations')) {
        const operation = route.request().postDataJSON();
        calls.push(operation);
        if (operation.action === 'copy') {
          if (interrupt) {
            interrupt = false;
            pending = operation;
            files.South = ['Bus.sbp', 'Bus.sbpcfg'];
            return route.abort('failed');
          }
        } else if (operation.action === 'rename') {
          if (operation.destinationName === 'Taken')
            return route.fulfill({
              status: 409,
              json: { error: { code: 'conflict', messageKey: 'errors.conflict' } },
            });
          files.North = ['Factory.sbp', 'Factory.sbpcfg'];
        } else files.North = [];
        pending = undefined;
        return route.fulfill({ json: { state: 'completed' } });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(base);
    const dialog = page.getByRole('dialog');
    await page.getByRole('button', { name: 'Actions for Bus' }).click();
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    await dialog.getByLabel('Destination session').selectOption('South');
    await check(dialog.getByRole('option', { name: 'Symlink' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    await check(dialog.getByRole('button', { name: 'Resume operation' })).toBeVisible();
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(base.replace('blueprints=North', 'blueprints=South'));
    await page.getByRole('button', { name: 'Resume operation for Bus from North' }).click();
    await dialog.getByRole('button', { name: 'Resume operation' }).click();
    await check(dialog).toBeHidden();
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
    expect(calls[0]).toMatchObject({ action: 'copy', name: 'Bus', destinationSession: 'South' });
    await page.goto(base);
    await page.getByRole('button', { name: 'Actions for Bus' }).click();
    await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
    await dialog.getByLabel('Blueprint name').fill('Taken');
    await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
    await check(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByLabel('Blueprint name').fill('Factory');
    await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
    await check(page.getByRole('link', { name: 'Factory', exact: true })).toBeVisible();
    expect(calls[2]?.operationId).not.toBe(calls[3]?.operationId);
    await page.goto(`${base}&deleteonly`);
    await page.getByRole('button', { name: 'Actions for Factory' }).click();
    await check(dialog.getByRole('button', { name: 'Copy', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await check(dialog).toContainText('Factory.sbpcfg');
    expect(calls).toHaveLength(4);
    await page.screenshot({ path: `${shots}/satisfactory-blueprint-delete-mobile-en.png` });
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await check(page.getByText('No blueprints in this session.')).toBeVisible();
    expect(calls.at(-1)).toMatchObject({ action: 'delete', name: 'Factory' });
    files.North = ['Read only.sbp'];
    await page.goto(`${base}&readonly`);
    await check(page.getByRole('link', { name: 'Read only', exact: true })).toBeVisible();
    await check(page.getByRole('button', { name: /Actions for/ })).toHaveCount(0);
  } finally {
    await page.close();
  }
});

it('indexes visible on-disk save headers offline through Fileman and keeps game state separate', async () => {
  const page = await browser.newPage({ viewport: { width: 1140, height: 950 } });
  try {
    const directory = '.config/Epic/FactoryGame/Saved/SaveGames/server';
    const bytes = sampleWorldFile('Off-grid factory', 506000, 170000);
    const entries = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}.sav`);
    const reads: string[] = [],
      mutations: string[] = [],
      native: string[] = [];
    const data = (name: string, is_file = false, is_symlink = false) => ({
      name,
      is_file,
      is_symlink,
      size: bytes.length,
      modified_at: '2026-01-02T00:00:00Z',
    });
    await page.route('**/v1/**', async (route) => {
      const url = new URL(route.request().url()),
        path = url.searchParams.get('path') ?? '';
      if (route.request().method() !== 'GET') mutations.push(url.pathname);
      if (url.pathname.includes('/satisfactory/api/')) native.push(url.pathname);
      if (url.pathname.endsWith('/transfers'))
        return route.fulfill({
          json: { upload: { available: true }, download: { available: true } },
        });
      if (url.pathname.endsWith('/files')) {
        const files =
          path === directory
            ? [
                ...entries.map((name) => data(name, true)),
                data('hidden.sav', true, true),
                data('ServerSettings.7777.sav', true),
                data('Backup.sav', false),
              ]
            : [data(directory.slice(path ? path.length + 1 : 0).split('/')[0] ?? '')];
        return route.fulfill({ json: files });
      }
      if (url.pathname.endsWith('/viewer'))
        return route.fulfill({
          json: { revision: 'c'.repeat(64), size: bytes.length, mtimeMs: 123 },
        });
      if (url.pathname.endsWith('/viewer/content')) {
        expect(route.request().headers().range).toBe('bytes=0-65535');
        expect(route.request().headers()['if-match']).toBe(`"${'c'.repeat(64)}"`);
        reads.push(path);
        return route.fulfill({
          status: 206,
          headers: {
            'content-type': 'application/octet-stream',
            'content-range': `bytes 0-65535/${bytes.length}`,
          },
          body: bytes.subarray(0, 65536),
        });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(`${origin}satisfactory-worlds-fixture?offline&saveFiles=1`);
    await check(page.getByRole('heading', { name: 'Save files on disk' })).toBeVisible();
    await check(page.getByText('Off-grid factory').first()).toBeVisible();
    await check(page.getByRole('link', { name: 'Import save' })).toHaveAttribute(
      'href',
      /server&worldImport=1$/,
    );
    await page.screenshot({
      path: `${shots}/satisfactory-world-files-desktop-en.png`,
      fullPage: true,
    });
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.length).toBeLessThanOrEqual(8);
    await check(page.getByRole('link', { name: 'hidden.sav' })).toHaveCount(0);
    await check(page.getByRole('link', { name: 'ServerSettings.7777.sav' })).toHaveCount(0);
    const before = reads.length;
    await page.getByLabel('Search filenames').fill('Line 9.');
    await check(page.getByRole('link', { name: 'Line 9.sav' })).toBeVisible();
    await check(page.getByText('Off-grid factory')).toBeVisible();
    expect(reads.length - before).toBeLessThanOrEqual(1);
    expect(native).toEqual([]);
    expect(mutations).toEqual([]);
  } finally {
    await page.close();
  }
});

it('opens an authorized diagnostics preview on request and downloads exactly the report shown', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    let reads = 0,
      storageReads = 0;
    const time = '2026-03-03T17:00:00.000Z';
    const report = {
      version: 1,
      game: 'satisfactory',
      observedAt: time,
      activitySince: '2026-02-24T17:00:00.000Z',
      changesSince: '2026-03-01T17:00:00.000Z',
      startup: { kind: 'failedStart', at: time, errorCode: 'game_not_ready' },
      nativeCrash: { status: 'checked', at: null },
      changes: [
        { kind: 'settings', at: '2026-03-03T15:00:00.000Z', outcome: 'succeeded', count: 1 },
      ],
      truncated: false,
    };
    await page.route('**/v1/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/overview'))
        return route.fulfill({
          json: { configured: true, source: 'unavailable', observedAt: null, state: null },
        });
      if (url.pathname.endsWith('/diagnostics/storage')) {
        storageReads++;
        return route.fulfill({
          json: {
            observedAt: time,
            categories: { saves: { files: 3, bytes: 1024 }, mods: { files: 1, bytes: 20 } },
            directories: 9,
            incomplete: true,
          },
        });
      }
      if (url.pathname.endsWith('/diagnostics/startup')) {
        reads++;
        return route.fulfill({ json: report });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    const base = `${origin}satisfactory-worlds-fixture?overview&offline`;
    await page.goto(base);
    const button = page.getByRole('button', { name: 'Startup diagnostics' });
    await check(button).toBeVisible();
    expect(reads).toBe(0);
    await button.click();
    const dialog = page.getByRole('dialog', { name: 'Startup diagnostics' });
    await check(dialog).toContainText('Failed startup request');
    await dialog.getByText('Preview exported JSON', { exact: true }).click();
    expect(JSON.parse(await dialog.locator('pre').innerText())).toEqual(report);
    const link = dialog.getByRole('link', { name: 'Download report' });
    await check(link).toHaveAttribute('download', 'satisfactory-startup.json');
    const blob = await link.evaluate(
      async (el) => await (await fetch((el as HTMLAnchorElement).href)).json(),
    );
    expect(blob).toEqual(report);
    await page.screenshot({ path: `${shots}/satisfactory-startup-report-mobile-en.png` });
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    expect(storageReads).toBe(0);
    await page.getByRole('button', { name: 'Game data usage' }).click();
    const storage = page.getByRole('dialog', { name: 'Game data usage' });
    await check(storage).toContainText('1 KiB');
    await check(storage).toContainText('3 files');
    await check(storage).toContainText('Partial totals');
    expect(storageReads).toBe(1);
    await page.goto(`${base}&readonly`);
    await check(page.getByRole('heading', { name: 'FICSIT Overview' })).toBeVisible();
    await check(button).toHaveCount(0);
    expect(reads).toBe(1);
  } finally {
    await page.close();
  }
});

it('opts into Activity notifications, consumes terminal SSE hints in the workspace, and disconnects on opt out', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    let enabled = false,
      claims = 0;
    let next = { completed: 0, failed: 0 };
    await page.addInitScript(() => {
      class Feed extends EventTarget {
        events = (e: Event) =>
          this.dispatchEvent(
            new MessageEvent('activity', {
              data: JSON.stringify({ message_key: (e as CustomEvent<string>).detail }),
            }),
          );
        constructor(url: string) {
          super();
          if (url.includes('events/stream')) {
            document.body.dataset.feed = 'open';
            window.addEventListener('fixture-outcome', this.events);
            queueMicrotask(() => this.dispatchEvent(new Event('ready')));
          }
        }
        close() {
          document.body.dataset.feed = 'closed';
          window.removeEventListener('fixture-outcome', this.events);
        }
      }
      Object.defineProperty(window, 'EventSource', { value: Feed });
    });
    const actor = {
      id: 'pioneer',
      name: 'Pioneer',
      email: 'pioneer@example.test',
      emailVerified: true,
      locale: 'en',
      role: 'owner',
      twoFactorEnabled: true,
    };
    await page.route('**/v1/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/v1/web/session')
        return route.fulfill({
          json: {
            context: {
              actorUserId: actor.id,
              subjectUserId: actor.id,
              role: 'owner',
              sessionType: 'regular',
              ownerElevation: false,
            },
            actor,
            subject: actor,
          },
        });
      if (url.pathname.endsWith('/notifications/claim')) {
        claims++;
        const result = { enabled, ...next };
        next = { completed: 0, failed: 0 };
        return route.fulfill({ json: result });
      }
      if (url.pathname.endsWith('/notifications')) {
        if (route.request().method() === 'PUT') enabled = route.request().postDataJSON().enabled;
        return route.fulfill({ json: { enabled } });
      }
      return route.fulfill({
        json: { configured: true, source: 'unavailable', observedAt: null, state: null },
      });
    });
    await page.goto(`${origin}satisfactory-worlds-fixture?overview&notifications&signedin`);
    const bell = page.getByRole('button', { name: 'Operation notifications' });
    await bell.click();
    const pref = page.getByRole('checkbox', { name: /Notify me/ });
    await check(pref).toBeEnabled();
    await check(pref).not.toBeChecked();
    expect(claims).toBe(0);
    await pref.click();
    await check(pref).toBeChecked();
    await check(page.locator('body')).toHaveAttribute('data-feed', 'open');
    await check.poll(() => claims).toBe(1);
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    next = { completed: 0, failed: 1 };
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('fixture-outcome', { detail: 'servers.operation.queued' }),
      ),
    );
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('fixture-outcome', { detail: 'servers.operation.failed' }),
      ),
    );
    await check(page.getByText('1 operation failed', { exact: true })).toBeVisible();
    expect(claims).toBe(2);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await check(page.getByText('1 operation failed', { exact: true })).toHaveCount(0);
    await bell.click();
    await pref.click();
    await check(pref).not.toBeChecked();
    await check(page.locator('body')).toHaveAttribute('data-feed', 'closed');
    expect(enabled).toBe(false);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  } finally {
    await page.close();
  }
});

it('loads only configured connections and observed resource pages when Overview history is opened', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const reads: URL[] = [];
    const cursor = '2026-03-03T10:00:00.000Z';
    await page.route('**/v1/**', (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/connections')) {
        reads.push(url);
        return route.fulfill({
          json: {
            ports: [
              {
                primary: true,
                hostname: 'configured.example.test',
                port: 12345,
                status: 'configured',
                displayAddress: 'configured.example.test:12345',
              },
              {
                primary: true,
                hostname: 'unavailable.example.test',
                port: 9,
                status: 'unavailable',
                displayAddress: 'unavailable.example.test:9',
              },
            ],
          },
        });
      }
      if (url.pathname.endsWith('/metrics')) {
        reads.push(url);
        const old = url.searchParams.get('before') === cursor;
        return route.fulfill({
          json: {
            items: [
              {
                observed_at: old ? '2026-03-03T09:30:00Z' : cursor,
                cpu_percent: old ? 17 : 11,
                memory_bytes: 2048,
              },
            ],
            nextBefore: old ? null : cursor,
          },
        });
      }
      if (url.pathname.endsWith('/overview'))
        return route.fulfill({
          json: { configured: true, source: 'unavailable', observedAt: null, state: null },
        });
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto(`${origin}satisfactory-worlds-fixture?overview&metrics`);
    const trigger = page.getByText('Connection and resource history', { exact: true });
    await check(trigger).toBeVisible();
    expect(reads).toHaveLength(0);
    await trigger.click();
    await check(page.getByText('configured.example.test:12345', { exact: true })).toBeVisible();
    await check(page.getByText('unavailable.example.test:9', { exact: true })).toHaveCount(0);
    await check(page.getByRole('cell', { name: '11%' })).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await check(page.getByRole('cell', { name: '17%' })).toBeVisible();
    expect(reads.at(-1)?.searchParams.get('before')).toBe(cursor);
    await page.getByRole('combobox', { name: /Recorded usage/ }).selectOption('24');
    await check(page.getByRole('cell', { name: '11%' })).toBeVisible();
    const changed = reads.at(-1)?.searchParams;
    expect(changed?.has('before')).toBe(false);
    expect(Date.now() - Date.parse(changed?.get('from') ?? '')).toBeGreaterThan(23 * 3600000);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  } finally {
    await page.close();
  }
});
