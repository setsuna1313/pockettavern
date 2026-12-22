// Update notice for copies of PocketTavern (forks, self-hosted copies).
// The original site updates itself through the service worker. A copy on
// another site only gets new versions when its owner syncs it, so this
// compares the copy's version with the original's and lets people know.
// The version is the number in CACHE in sw.js, which is bumped on every change.

export const ORIGINAL_SITE = 'https://setsuna1313.github.io/pockettavern/';
export const ORIGINAL_REPO = 'https://github.com/setsuna1313/pockettavern';

const CHECK_EVERY = 12 * 60 * 60 * 1000; // at most twice a day
const KEY_CHECK = 'pt-update-check';
const KEY_HIDDEN = 'pt-update-hidden';

function versionOf(swText) {
  const m = /pockettavern-v(\d+)/.exec(swText || '');
  return m ? Number(m[1]) : 0;
}

async function readVersion(url, cache) {
  const r = await fetch(url, { cache, credentials: 'omit' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return versionOf(await r.text());
}

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

export function isOriginal(href = location.href) {
  return new URL('sw.js', href).href === new URL('sw.js', ORIGINAL_SITE).href;
}

// Resolves to { local, latest } when the original has a newer version that
// hasn't been hidden, otherwise null. Never throws.
export async function checkForUpdate({ force = false } = {}) {
  try {
    if (location.protocol === 'file:' || isOriginal()) return null;
    const local = await readVersion(new URL('sw.js', location.href).href, 'no-cache');
    if (!local) return null;
    let last = readJson(KEY_CHECK);
    if (force || !last || !(Date.now() - last.at < CHECK_EVERY)) {
      const latest = await readVersion(new URL('sw.js', ORIGINAL_SITE).href, 'no-store');
      last = { at: Date.now(), latest };
      localStorage.setItem(KEY_CHECK, JSON.stringify(last));
    }
    const latest = last.latest || 0;
    if (latest <= local) return null;
    if (Number(localStorage.getItem(KEY_HIDDEN)) >= latest) return null;
    return { local, latest };
  } catch (e) {
    console.warn('Update check failed', e);
    return null;
  }
}

export function hideUpdate(latest) {
  localStorage.setItem(KEY_HIDDEN, String(latest));
}
