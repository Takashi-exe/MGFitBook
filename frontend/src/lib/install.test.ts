import { describe, expect, it } from 'vitest';
import { detectInstallPlatform } from './install';

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const IPAD_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

describe('detectInstallPlatform', () => {
  it('detects iPhone and iPad as ios', () => {
    expect(detectInstallPlatform({ userAgent: IPHONE_UA, maxTouchPoints: 5 })).toBe('ios');
    expect(detectInstallPlatform({ userAgent: IPAD_UA, maxTouchPoints: 5 })).toBe('ios');
  });

  it('does not treat a desktop Mac as iOS', () => {
    expect(detectInstallPlatform({ userAgent: MAC_UA, maxTouchPoints: 0 })).toBe('other');
  });

  it('detects Android phones', () => {
    expect(detectInstallPlatform({ userAgent: ANDROID_UA, maxTouchPoints: 5 })).toBe('android');
  });

  it('returns other when there is no navigator', () => {
    expect(detectInstallPlatform(undefined)).toBe('other');
  });
});
