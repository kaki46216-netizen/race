let identity = null;

function randomHex(bytes) {
  const data = new Uint8Array(bytes);
  if (!globalThis.crypto || !globalThis.crypto.getRandomValues) throw new Error('Tarayıcı güvenli eşleşme anahtarı üretemiyor.');
  globalThis.crypto.getRandomValues(data);
  return Array.from(data, (value) => value.toString(16).padStart(2, '0')).join('');
}

async function post(action, data = {}, session = identity) {
  if (!session) throw new Error('Eşleşme oturumu bulunamadı.');
  const response = await fetch('/api/matchmaking', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ action, ...session, ...data }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('Eşleşme sunucusundan geçersiz yanıt alındı.');
  }
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  return result;
}

export const matchmaking = {
  async join({ name, difficulty, laps, color, trim, rim, badge }) {
    const session = { id: randomHex(16), token: randomHex(32) };
    identity = session;
    try {
      return await post('join', { name, difficulty, laps, color, trim, rim, badge }, session);
    } catch (error) {
      if (identity === session) identity = null;
      throw error;
    }
  },

  status() {
    return post('status', {}, identity);
  },

  exchange(roomId, frame) {
    return post('frame', { roomId, frame }, identity);
  },

  async leave() {
    const session = identity;
    if (!session) return;
    try {
      await post('leave', {}, session);
    } finally {
      if (identity === session) identity = null;
    }
  },
};
