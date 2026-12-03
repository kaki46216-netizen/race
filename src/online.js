// Çevrimdışı/online katmanı — REST tabanlı. Şu an yerel sunucu (server.mjs) ile çalışır;
// aynı arayüz bir bulut sunucusuna (Netlify Functions / API) taşlanabilir.
const state = {
  enabled: false,
  board: [],
  ghost: null,
  key: '',
  submitting: false,
  lastResult: null,
  lastError: null,
};

async function j(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const data = await res.json();
  if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
  return data;
}

export const online = {
  get enabled() {
    return state.enabled;
  },
  get board() {
    return state.board;
  },
  get ghost() {
    return state.ghost;
  },
  get key() {
    return state.key;
  },

  async check() {
    try {
      const data = await j('/api/health');
      state.enabled = !!(data && data.ok);
      return state.enabled;
    } catch {
      state.enabled = false;
      return false;
    }
  },

  async loadBoard(difficulty, laps) {
    const key = difficulty + '-' + laps;
    state.key = key;
    try {
      const data = await j('/api/board?difficulty=' + encodeURIComponent(difficulty) + '&laps=' + encodeURIComponent(laps) + '&limit=10');
      state.board = Array.isArray(data) ? data : [];
      return state.board;
    } catch {
      state.board = [];
      return [];
    }
  },

  async loadGhost(difficulty, laps) {
    const key = difficulty + '-' + laps;
    state.key = key;
    try {
      const data = await j('/api/ghost?difficulty=' + encodeURIComponent(difficulty) + '&laps=' + encodeURIComponent(laps));
      state.ghost = data && data.samples ? { name: data.name, time: data.time, bestLap: data.bestLap, samples: (data.samples || []).map((s) => ({ t: s[0], x: s[1], y: s[2], z: s[3], yaw: s[4] })) } : null;
      return !!state.ghost;
    } catch {
      state.ghost = null;
      return false;
    }
  },

  async submitRun({ name, difficulty, laps, time, bestLap, samples }) {
    state.submitting = true;
    try {
      const data = await j('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, difficulty, laps, time, bestLap, samples }),
      });
      state.lastResult = data;
      return data;
    } catch (e) {
      state.lastError = String(e && e.message ? e.message : e);
      return null;
    } finally {
      state.submitting = false;
    }
  },

  clear() {
    state.enabled = false;
    state.board = [];
    state.ghost = null;
    state.key = '';
    state.lastResult = null;
    state.lastError = null;
  },

  clearGhost() {
    state.ghost = null;
    state.key = '';
  },
};

export function ghostAt(samples, t) {
  if (!samples || !samples.length) return null;
  const ts = samples[0].t;
  if (t <= ts) return samples[0];
  const last = samples[samples.length - 1];
  if (t >= last.t) return last;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = b.t - a.t;
  const k = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0;
  const mix = (a2, b2) => a2 + (b2 - a2) * k;
  const yaw = a.yaw + ((b.yaw - a.yaw + Math.PI * 3) % (Math.PI * 2)) * k;
  return { t, x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), yaw };
}
