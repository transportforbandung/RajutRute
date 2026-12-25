// Overpass, for "Muat semua halte di sepanjang rute" only (owner's exception, 2026-12-26; see src/core/overpass-stops.js).
// One POST to overpass-api.de, tried again after a pause when it fails or gives nothing. Never carries the OSM token, cookies
// or a referrer. Only ids are read from the answer.
import { OVERPASS, stopsQuery, readIds } from '../core/overpass-stops.js';

const SAFE = { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' };
const pause = (ms, signal) =>
  new Promise((ok, fail) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), fail(new DOMException('aborted', 'AbortError'))), { once: true });
  });

/** wayIds: the route's roads. onTry(n, tries) before each try, onWait(seconds) before a pause. Throws only when aborted.
 *  Returns readIds()'s answer, or { ok: false, why } after the last try (why: an HTTP status, 'network', 'invalid',
 *  'remark', 'empty', or 'no-roads'). */
export async function overpassStopIds(wayIds, { signal, onTry, onWait, fetchFn = fetch, wait = pause } = {}) {
  const q = stopsQuery(wayIds);
  if (!q) return { ok: false, why: 'no-roads' };
  let why = 'network';
  for (let n = 1; n <= OVERPASS.tries; n++) {
    onTry?.(n, OVERPASS.tries);
    try {
      const res = await fetchFn(OVERPASS.url, {
        ...SAFE,
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
        signal,
      });
      if (!res.ok) why = res.status;
      else {
        const r = readIds(await res.json());
        if (r.ok) return r;
        why = r.why;
      }
    } catch (e) {
      if (signal?.aborted) throw e;
      why = e instanceof SyntaxError ? 'invalid' : 'network';
    }
    if (n < OVERPASS.tries) {
      const s = OVERPASS.waits[n - 1] ?? OVERPASS.waits.at(-1);
      onWait?.(s);
      await wait(s * 1000, signal);
    }
  }
  return { ok: false, why };
}
