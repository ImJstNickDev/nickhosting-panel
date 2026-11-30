import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { queryClient } from '../../src/api/client.js';
import { LocaleProvider } from '../../src/app/i18n.js';
import { NavigationGuardProvider } from '../../src/components/navigation-guard.js';
import { SatisfactoryInstallationPolicy } from '../../src/integrations/satisfactory/installation-policy.js';
import { SatisfactoryModsSection } from '../../src/integrations/satisfactory/mods.js';
import { SatisfactorySettingsSection } from '../../src/integrations/satisfactory/settings.js';
import '../../src/app/style.css';

const settings = location.search.includes('settings');
if (settings) {
  const user = {
    id: 'fixture-user',
    name: 'Owner',
    email: 'fixture@example.test',
    emailVerified: true,
    locale: 'en',
    role: 'owner',
    twoFactorEnabled: false,
  };
  queryClient.setQueryDefaults(['session'], { staleTime: Infinity, refetchInterval: false });
  queryClient.setQueryData(['session'], {
    actor: user,
    subject: user,
    context: {
      actorUserId: user.id,
      subjectUserId: user.id,
      role: 'owner',
      sessionType: 'regular',
      ownerElevation: false,
    },
  });
}
const Section = settings ? SatisfactorySettingsSection : SatisfactoryModsSection;

function FixtureSection() {
  const [runtime, setRuntime] = useState(
    (settings || location.search.includes('running')) && !location.search.includes('offline')
      ? 'running'
      : 'offline',
  );
  useEffect(() => {
    const change = (event: Event) => setRuntime((event as CustomEvent<string>).detail);
    window.addEventListener('fixture-runtime', change);
    return () => window.removeEventListener('fixture-runtime', change);
  }, []);
  const [pending, setPending] = useState(location.search.includes('pending'));
  useEffect(() => {
    const change = (event: Event) => setPending((event as CustomEvent<boolean>).detail);
    window.addEventListener('fixture-pending', change);
    return () => window.removeEventListener('fixture-pending', change);
  }, []);
  return (
    <Section
      data={{ values: {}, rows: [] }}
      serverId="10000000-0000-4000-8000-000000000001"
      serverName="Satisfactory"
      runtimeState={runtime}
      canManage={!location.search.includes('readonly')}
      permissionKeys={
        location.search.includes('readonly')
          ? ['files.read', 'game.satisfactory.mods.read', 'game.satisfactory.settings.read']
          : [
              'server:manage',
              'console.power',
              'game.satisfactory.settings.credentials',
              'game.satisfactory.mods.read',
              'game.satisfactory.mods.write',
              'files.read',
              'files.write',
              'files.delete',
              'files.sftp',
            ]
      }
      pending={pending}
      onAccepted={(jobId) => {
        document.body.dataset.job = jobId;
      }}
      reload={async () => {}}
    />
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing fixture root');
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <LocaleProvider>
      <RouterProvider
        router={createBrowserRouter([
          {
            path: '*',
            element: (
              <NavigationGuardProvider>
                <main style={{ padding: 24, maxWidth: 1000, margin: 'auto' }}>
                  <h1>Satisfactory</h1>
                  {location.search.includes('installation-policy') ? (
                    <SatisfactoryInstallationPolicy />
                  ) : (
                    <FixtureSection />
                  )}
                </main>
              </NavigationGuardProvider>
            ),
          },
        ])}
      />
    </LocaleProvider>
  </QueryClientProvider>,
);
