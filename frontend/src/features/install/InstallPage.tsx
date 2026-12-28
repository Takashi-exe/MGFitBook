import { useEffect, useState } from 'react';
import { isStoragePersisted } from '../../lib/pwa';
import { Button, LinkButton } from '../../components/Button';
import { Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { Notice } from '../../components/Notice';
import { hintClass } from '../../components/formStyles';
import { detectInstallPlatform, isStandaloneDisplay, type InstallPlatform } from '../../lib/install';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const ANDROID_STEPS = [
  'Open MG Fit Book in Chrome.',
  'Tap the menu (⋮) at the top right.',
  'Tap “Add to Home screen” or “Install app”.',
  'Confirm — the icon appears with your other apps.',
] as const;

const IOS_STEPS = [
  'Open MG Fit Book in Safari.',
  'Tap the Share button (the square with an up arrow).',
  'Scroll down and tap “Add to Home Screen”.',
  'Tap “Add” in the top-right corner.',
] as const;

export function InstallPage() {
  const [platform] = useState<InstallPlatform>(detectInstallPlatform);
  const [standalone] = useState<boolean>(isStandaloneDisplay);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installedNotice, setInstalledNotice] = useState(false);
  const [persisted, setPersisted] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void isStoragePersisted().then((value) => {
      if (!cancelled) setPersisted(value);
    });

    const onPrompt = (event: Event) => {
      // Chromium offers a direct install prompt; keep it for the button below.
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setInstalledNotice(true);
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      cancelled = true;
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setInstalledNotice(true);
    setInstallPrompt(null);
  }

  const steps = platform === 'ios' ? IOS_STEPS : platform === 'android' ? ANDROID_STEPS : null;
  const onIphone = platform === 'ios';

  return (
    <Screen>
      <PageHeader
        eyebrow="Settings"
        title="Install on your phone"
        backTo="/settings"
        backLabel="Back to settings"
      />

      <main className="flex-1 space-y-5 px-4 pb-safe-content pt-5">
        {standalone ? (
          <Notice tone="success">
            You are using the installed app. It opens from your home screen and works offline.
          </Notice>
        ) : installedNotice ? (
          <Notice tone="success">
            MG Fit Book is installed. Open it from your home screen from now on.
          </Notice>
        ) : (
          <section className="rounded-2xl border border-border bg-surface p-4">
            <h2 className="text-lg font-semibold text-text">Why install it?</h2>
            <p className={cxHint}>
              Once installed, MG Fit Book opens like a normal app, shows no browser bars, and
              loads fully offline — so measurements work anywhere, with or without a signal.
            </p>
            {installPrompt ? (
              <Button size="lg" fullWidth className="mt-4" onClick={() => void handleInstall()}>
                Install MG Fit Book
              </Button>
            ) : null}
          </section>
        )}

        {steps ? (
          <section className="rounded-2xl border border-border bg-surface p-4">
            <h2 className="text-lg font-semibold text-text">
              {platform === 'android' ? 'On Android (Chrome)' : 'On iPhone (Safari)'}
            </h2>            <ol className="mt-3 space-y-3">
              {steps.map((step, index) => (
                <li key={step} className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-on-primary">
                    {index + 1}
                  </span>
                  <span className="min-w-0 pt-0.5 text-base leading-snug text-text">{step}</span>
                </li>
              ))}
            </ol>
            {onIphone ? (
              <p className={hintClass}>
                The Share button may be in the bottom toolbar, or behind ••• in the address bar
                on newer iOS versions. You must use Safari — Add to Home Screen is not available
                from Chrome or other browsers on iPhone.
              </p>
            ) : null}
          </section>
        ) : (
          <section className="rounded-2xl border border-border bg-surface p-4">
            <h2 className="text-lg font-semibold text-text">Add to Home Screen</h2>
            <p className={cxHint}>
              On iPhone, open this page in Safari and follow the steps below. On Android, open it
              in Chrome and choose “Add to Home screen” or “Install app” from the menu.
            </p>
            <ol className="mt-3 space-y-3">
              {IOS_STEPS.map((step, index) => (
                <li key={step} className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-on-primary">
                    {index + 1}
                  </span>
                  <span className="min-w-0 pt-0.5 text-base leading-snug text-text">{step}</span>
                </li>
              ))}
            </ol>
            <p className={hintClass}>
              You must use Safari on iPhone — Add to Home Screen is not available from Chrome or
              other browsers there.
            </p>
          </section>
        )}

        <section className="rounded-2xl border border-border bg-surface p-4">
          <h2 className="text-lg font-semibold text-text">Does it work offline?</h2>
          <p className={cxHint}>
            Yes — once the app has loaded fully one time while online, every screen and your
            data open with no connection at all.
          </p>
          <p className="mt-3 text-sm font-semibold text-muted">Data on this device</p>
          <p className="mt-0.5 text-base text-text">
            {persisted === null
              ? 'This browser does not say whether your data is protected from cleanup.'
              : persisted
                ? 'Protected: this browser will keep your data unless you clear it yourself.'
                : 'Not protected yet: this browser may clear data if storage runs low. Export a backup now and then, and install the app to help protect it.'}
          </p>
        </section>

        <LinkButton to="/settings/backup" variant="secondary" size="lg" fullWidth>
          Set up backups
        </LinkButton>
      </main>
    </Screen>
  );
}

const cxHint = `${hintClass} mb-0`;
