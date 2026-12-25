// Small pictures for character lists. Full pictures are up to 1280 px and take
// several MB each once decoded; showing hundreds of them at once makes iOS kill
// the page. Lists show a letter first, and rows on screen get a cached thumbnail.
import * as db from './db.js';

const SHORT_SIDE = 168; // 56 px rows on a 3x screen
const LONG_SIDE = 504;
const ready = new Map(); // id -> { sig, url }
let queue = [];
let working = false;
let observer = null;

/** The thumbnail if it is already in memory, otherwise null. */
export function cachedThumb(c) {
  const t = ready.get(c.id);
  return t && t.sig === c.avatarSig ? t.url : null;
}

function shrink(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Could not load image'));
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      const scale = Math.min(1, SHORT_SIDE / Math.min(w, h), LONG_SIDE / Math.max(w, h));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w * scale));
      cv.height = Math.max(1, Math.round(h * scale));
      const cx = cv.getContext('2d');
      cx.imageSmoothingQuality = 'high';
      cx.fillStyle = '#222';
      cx.fillRect(0, 0, cv.width, cv.height);
      cx.drawImage(img, 0, 0, cv.width, cv.height);
      const url = cv.toDataURL('image/jpeg', 0.85);
      cv.width = cv.height = 0; // iOS keeps canvas memory around otherwise
      img.onload = img.onerror = null;
      img.src = '';
      resolve(url);
    };
    img.src = src;
  });
}

async function thumbFor(id, sig, safe) {
  const mem = ready.get(id);
  if (mem && mem.sig === sig) return mem.url;
  let t = await db.get('kv', `thumb:${id}`);
  if (!t || t.sig !== sig || !safe(t.url)) {
    const c = await db.get('characters', id);
    const src = c && safe(c.avatar);
    if (!src) return null;
    t = { sig: db.pictureSig(src), url: await shrink(src) };
    db.put('kv', t, `thumb:${id}`).catch(() => {});
  }
  ready.set(id, t);
  return t.url;
}

// One picture at a time, so only one full-size picture is ever decoded.
async function work(safe) {
  if (working) return;
  working = true;
  while (queue.length) {
    const el = queue.shift();
    if (!el.isConnected) continue;
    try {
      const url = await thumbFor(el.dataset.thumb, el.dataset.sig, safe);
      if (!url || !el.isConnected) continue;
      const img = document.createElement('img');
      img.className = el.dataset.cls;
      img.alt = '';
      img.src = url;
      el.replaceWith(img);
    } catch (e) { console.warn('Thumbnail failed', e); }
  }
  working = false;
}

/** Fill in the [data-thumb] placeholders inside root as they scroll into view. */
export function showThumbs(root, safe) {
  if (observer) observer.disconnect();
  queue = [];
  observer = new IntersectionObserver((entries, obs) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      obs.unobserve(e.target);
      queue.push(e.target);
    }
    work(safe);
  }, { root: root.querySelector('.scroll'), rootMargin: '300px 0px' });
  root.querySelectorAll('[data-thumb]').forEach((el) => observer.observe(el));
}

export function dropThumb(id) {
  ready.delete(id);
  return db.del('kv', `thumb:${id}`);
}
