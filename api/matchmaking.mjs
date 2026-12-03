import { randomBytes, randomInt } from 'node:crypto';

const PREFIX = 'yelkovan:{mm}:';
const DIFFICULTIES = new Set(['kolay', 'orta', 'zor', 'usta']);
const LAP_CHOICES = new Set([2, 3, 5]);

const JOIN_SCRIPT = `
local playerKey, queueKey, roomKey = KEYS[1], KEYS[2], KEYS[3]
local now, playerId, token, profile = tonumber(ARGV[1]), ARGV[2], ARGV[3], cjson.decode(ARGV[4])
local currentRaw = redis.call('GET', playerKey)
if currentRaw then
  local current = cjson.decode(currentRaw)
  if current.token == token then
    current.lastSeen = now
    redis.call('SET', playerKey, cjson.encode(current), 'EX', 3600)
    if current.status == 'matched' then
      local room = redis.call('GET', '${PREFIX}room:' .. current.roomId)
      return cjson.encode({status = 'matched', player = current, room = room and cjson.decode(room) or nil})
    end
    return cjson.encode({status = 'waiting', waitedMs = now - current.queuedAt})
  end
end
local candidates = redis.call('ZRANGE', queueKey, 0, 49)
for _, candidateId in ipairs(candidates) do
  if candidateId ~= playerId then
    local candidateKey = '${PREFIX}player:' .. candidateId
    local candidateRaw = redis.call('GET', candidateKey)
    if candidateRaw then
      local candidate = cjson.decode(candidateRaw)
      if candidate.status == 'waiting'
        and candidate.difficulty == profile.difficulty
        and candidate.laps == profile.laps
        and now - candidate.lastSeen <= 30000 then
        local roomId = ARGV[5]
        local room = {
          id = roomId,
          seed = tonumber(ARGV[6]),
          startAt = now + 12000,
          difficulty = profile.difficulty,
          laps = profile.laps,
          players = {
            {id = candidate.id, name = candidate.name, color = candidate.color, trim = candidate.trim, rim = candidate.rim, badge = candidate.badge, seat = 0},
            {id = playerId, name = profile.name, color = profile.color, trim = profile.trim, rim = profile.rim, badge = profile.badge, seat = 1}
          }
        }
        candidate.status = 'matched'
        candidate.roomId = roomId
        candidate.seat = 0
        candidate.lastSeen = now
        local player = profile
        player.status = 'matched'
        player.roomId = roomId
        player.seat = 1
        player.queuedAt = now
        player.lastSeen = now
        redis.call('SET', candidateKey, cjson.encode(candidate), 'EX', 3600)
        redis.call('SET', playerKey, cjson.encode(player), 'EX', 3600)
        redis.call('SET', roomKey, cjson.encode(room), 'EX', 3600)
        redis.call('ZREM', queueKey, candidateId)
        redis.call('ZREM', queueKey, playerId)
        return cjson.encode({status = 'matched', player = player, room = room})
      end
    end
    redis.call('ZREM', queueKey, candidateId)
  end
end
profile.status = 'waiting'
profile.queuedAt = now
profile.lastSeen = now
redis.call('SET', playerKey, cjson.encode(profile), 'EX', 120)
redis.call('ZADD', queueKey, now, playerId)
return cjson.encode({status = 'waiting', waitedMs = 0})
`;

function respond(res, status, data) {
  res.status(status).setHeader('Cache-Control', 'no-store');
  res.json(data);
}

function cleanName(value) {
  const name = String(value || 'Konuk').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14);
  return name || 'Konuk';
}

function cleanColor(value, fallback) {
  const color = Number(value);
  return Number.isInteger(color) && color >= 0 && color <= 0xffffff ? color : fallback;
}

async function redis(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Matchmaking database is not configured. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.');
  const response = await fetch(url.replace(/\/+$/, ''), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(result.error || `Redis returned HTTP ${response.status}`);
  return result.result;
}

async function readJson(key) {
  const value = await redis(['GET', key]);
  return value ? JSON.parse(value) : null;
}

function validIdentity(body) {
  return typeof body.id === 'string'
    && /^[a-f0-9]{32}$/.test(body.id)
    && typeof body.token === 'string'
    && /^[a-f0-9]{64}$/.test(body.token);
}

function validFrame(frame) {
  if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return false;
  const values = ['x', 'z', 'yaw', 'vx', 'vz'].map((key) => frame[key]);
  return values.every((value) => Number.isFinite(value) && Math.abs(value) <= 100000);
}

function publicMatch(player, room) {
  if (!room) return { status: 'waiting' };
  const opponent = room.players.find((item) => item.id !== player.id);
  return {
    status: 'matched',
    roomId: room.id,
    seed: room.seed,
    startAt: room.startAt,
    serverNow: Date.now(),
    difficulty: room.difficulty,
    laps: room.laps,
    seat: player.seat,
    opponent: opponent && {
      name: opponent.name,
      color: opponent.color,
      trim: opponent.trim,
      rim: opponent.rim,
      badge: opponent.badge,
    },
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return respond(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return respond(res, 400, { error: 'BAD_JSON' });
  if (!validIdentity(body)) return respond(res, 400, { error: 'BAD_IDENTITY' });

  const playerKey = `${PREFIX}player:${body.id}`;
  let queueKey = `${PREFIX}queue:${body.difficulty}:${body.laps}`;
  const now = Date.now();
  try {
    if (body.action === 'join') {
      if (!DIFFICULTIES.has(body.difficulty) || !LAP_CHOICES.has(Number(body.laps))) {
        return respond(res, 400, { error: 'BAD_MATCH_SETUP' });
      }
      const profile = {
        id: body.id,
        token: body.token,
        name: cleanName(body.name),
        difficulty: body.difficulty,
        laps: Number(body.laps),
        color: cleanColor(body.color, 0xff7a1a),
        trim: cleanColor(body.trim, 0x1a1a1e),
        rim: cleanColor(body.rim, 0x9aa0aa),
        badge: body.badge && typeof body.badge === 'object'
          ? { fg: cleanColor(body.badge.fg, 0x17181c), bg: cleanColor(body.badge.bg, 0xf4f3ee) }
          : null,
      };
      const roomId = randomBytes(16).toString('hex');
      const result = JSON.parse(await redis([
        'EVAL', JOIN_SCRIPT, '3', playerKey, queueKey, `${PREFIX}room:${roomId}`,
        String(now), body.id, body.token, JSON.stringify(profile), roomId,
        String(randomInt(1, 2147483647)),
      ]));
      if (result.status === 'waiting') return respond(res, 200, result);
      return respond(res, 200, publicMatch(result.player, result.room));
    }

    const player = await readJson(playerKey);
    if (!player || player.token !== body.token) return respond(res, 401, { error: 'SESSION_NOT_FOUND' });
    queueKey = `${PREFIX}queue:${player.difficulty}:${player.laps}`;

    if (body.action === 'status') {
      player.lastSeen = now;
      await redis(['SET', playerKey, JSON.stringify(player), 'EX', player.status === 'waiting' ? '120' : '3600']);
      if (player.status === 'waiting') return respond(res, 200, { status: 'waiting', waitedMs: now - player.queuedAt });
      const room = await readJson(`${PREFIX}room:${player.roomId}`);
      if (!room) return respond(res, 410, { error: 'MATCH_EXPIRED' });
      const opponent = room.players.find((item) => item.id !== player.id);
      const opponentPlayer = opponent && await readJson(`${PREFIX}player:${opponent.id}`);
      const opponentFrame = opponent && await readJson(`${PREFIX}frame:${room.id}:${opponent.id}`);
      return respond(res, 200, {
        ...publicMatch(player, room),
        opponentFrame,
        opponentDisconnected: !opponentPlayer || now - opponentPlayer.lastSeen > 15000,
      });
    }

    if (body.action === 'frame') {
      if (player.status !== 'matched' || typeof body.roomId !== 'string' || body.roomId !== player.roomId || !validFrame(body.frame)) {
        return respond(res, 400, { error: 'BAD_FRAME' });
      }
      const room = await readJson(`${PREFIX}room:${player.roomId}`);
      if (!room) return respond(res, 410, { error: 'MATCH_EXPIRED' });
      const opponent = room.players.find((item) => item.id !== player.id);
      if (!opponent) return respond(res, 409, { error: 'OPPONENT_NOT_FOUND' });
      player.lastSeen = now;
      await Promise.all([
        redis(['SET', playerKey, JSON.stringify(player), 'EX', '3600']),
        redis(['SET', `${PREFIX}frame:${room.id}:${player.id}`, JSON.stringify(body.frame), 'EX', '15']),
      ]);
      const opponentPlayer = await readJson(`${PREFIX}player:${opponent.id}`);
      const opponentFrame = await readJson(`${PREFIX}frame:${room.id}:${opponent.id}`);
      return respond(res, 200, {
        opponentFrame,
        opponentDisconnected: !opponentPlayer || now - opponentPlayer.lastSeen > 15000,
      });
    }

    if (body.action === 'leave') {
      if (player.status === 'waiting') await redis(['ZREM', queueKey, body.id]);
      const deletions = [redis(['DEL', playerKey])];
      if (player.roomId) deletions.push(redis(['DEL', `${PREFIX}frame:${player.roomId}:${body.id}`]));
      await Promise.all(deletions);
      return respond(res, 200, { ok: true });
    }

    return respond(res, 400, { error: 'BAD_ACTION' });
  } catch (error) {
    console.error('Matchmaking request failed:', error);
    return respond(res, 503, { error: error.message || 'MATCHMAKING_UNAVAILABLE' });
  }
}

