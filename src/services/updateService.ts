import { Capacitor } from '@capacitor/core';
import { APP_VERSION, GITHUB_REPO } from '../version';

export interface ReleaseUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  apkUrl?: string;
  releaseUrl: string;
  notes?: string;
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function compareVersions(latest: string, current: string): number {
  const clean = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const a = clean(latest);
  const b = clean(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function checkGitHubReleaseUpdate(): Promise<ReleaseUpdateInfo> {
  const fallback: ReleaseUpdateInfo = {
    hasUpdate: false,
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    releaseUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
  };

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!res.ok) return fallback;

    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };

    const latestVersion = (data.tag_name || APP_VERSION).replace(/^v/i, '');
    const apkAsset = data.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));

    return {
      hasUpdate: compareVersions(latestVersion, APP_VERSION) > 0,
      currentVersion: APP_VERSION,
      latestVersion,
      apkUrl: apkAsset?.browser_download_url,
      releaseUrl: data.html_url || fallback.releaseUrl,
      notes: data.body?.split('\n')[0]?.trim(),
    };
  } catch {
    return fallback;
  }
}

export function watchPWAUpdates(onUpdateAvailable: () => void): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || isNativeAndroid()) {
    return () => {};
  }

  let active = true;
  let reloading = false;

  const handleControllerChange = () => {
    if (!active || reloading) return;
    onUpdateAvailable();
  };

  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

  navigator.serviceWorker.getRegistration().then((reg) => {
    if (!reg || !active) return;

    if (reg.waiting) {
      onUpdateAvailable();
    }

    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller && active) {
          onUpdateAvailable();
        }
      });
    });

    // Periodically check for new Vercel deployments every 10 minutes
    const interval = window.setInterval(() => {
      reg.update().catch(() => {});
    }, 10 * 60 * 1000);

    // Check once on startup
    reg.update().catch(() => {});

    return () => window.clearInterval(interval);
  });

  return () => {
    active = false;
    reloading = true;
    navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
  };
}

export async function applyPWAUpdate(): Promise<void> {
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await reg?.update();
    } catch {
      // ignore and force reload
    }
  }
  window.location.reload();
}
