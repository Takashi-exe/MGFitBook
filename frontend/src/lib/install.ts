export type InstallPlatform = 'ios' | 'android' | 'other';

interface NavigatorLike {
  userAgent: string;
  maxTouchPoints?: number;
}

/**
 * Best-effort guess of what "Add to Home Screen" instructions to show.
 * iPhone/iPad uses Safari's Share menu; the iPad reports a Mac user agent
 * with touch support, hence the maxTouchPoints check.
 */
export function detectInstallPlatform(
  nav: NavigatorLike | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): InstallPlatform {
  if (!nav) return 'other';
  const ua = nav.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1);
  if (isIos) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}
