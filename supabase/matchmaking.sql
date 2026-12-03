create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.yelkovan_match_rooms (
  id uuid primary key,
  seed integer not null,
  difficulty text not null,
  laps smallint not null,
  start_at timestamptz not null,
  players jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);

create table if not exists public.yelkovan_match_players (
  player_id text primary key,
  token_hash text not null,
  name text not null,
  difficulty text not null,
  laps smallint not null,
  color integer not null,
  trim integer not null,
  rim integer not null,
  badge jsonb,
  status text not null check (status in ('waiting', 'matched')),
  queued_at timestamptz not null default clock_timestamp(),
  last_seen timestamptz not null default clock_timestamp(),
  room_id uuid references public.yelkovan_match_rooms(id) on delete set null,
  seat smallint,
  frame jsonb
);

create index if not exists yelkovan_match_queue_idx
  on public.yelkovan_match_players (difficulty, laps, queued_at)
  where status = 'waiting';

create index if not exists yelkovan_match_last_seen_idx
  on public.yelkovan_match_players (last_seen);

alter table public.yelkovan_match_rooms enable row level security;
alter table public.yelkovan_match_players enable row level security;

revoke all on table public.yelkovan_match_rooms from public, anon, authenticated;
revoke all on table public.yelkovan_match_players from public, anon, authenticated;
grant all on table public.yelkovan_match_rooms to service_role;
grant all on table public.yelkovan_match_players to service_role;

create or replace function public.yelkovan_matchmaking(
  p_action text,
  p_player_id text,
  p_token text,
  p_difficulty text,
  p_laps integer,
  p_name text,
  p_color integer,
  p_trim integer,
  p_rim integer,
  p_badge jsonb,
  p_room_id text,
  p_frame jsonb
)
returns jsonb
language plpgsql
set search_path = pg_catalog, public, extensions
as $function$
declare
  v_token_hash text;
  v_player public.yelkovan_match_players%rowtype;
  v_opponent public.yelkovan_match_players%rowtype;
  v_room public.yelkovan_match_rooms%rowtype;
  v_opponent_profile jsonb;
  v_players jsonb;
  v_room_id uuid;
  v_frame jsonb;
  v_disconnected boolean;
begin
  if p_player_id !~ '^[a-f0-9]{32}$'
    or p_token !~ '^[a-f0-9]{64}$'
    or p_action not in ('join', 'status', 'frame', 'leave') then
    return jsonb_build_object('error', 'BAD_REQUEST');
  end if;

  v_token_hash := pg_catalog.encode(
    extensions.digest(pg_catalog.convert_to(p_token, 'UTF8'), 'sha256'),
    'hex'
  );

  if p_action = 'join' then
    if p_difficulty not in ('kolay', 'orta', 'zor', 'usta')
      or p_laps not in (2, 3, 5) then
      return jsonb_build_object('error', 'BAD_MATCH_SETUP');
    end if;

    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(p_difficulty || ':' || p_laps::text, 0)
    );

    delete from public.yelkovan_match_players
    where status = 'waiting' and last_seen < clock_timestamp() - interval '30 seconds';

    delete from public.yelkovan_match_players
    where status = 'matched' and last_seen < clock_timestamp() - interval '1 day';

    delete from public.yelkovan_match_rooms
    where created_at < clock_timestamp() - interval '1 day';

    select * into v_player
    from public.yelkovan_match_players
    where player_id = p_player_id
    for update;

    if found then
      if v_player.token_hash <> v_token_hash then
        return jsonb_build_object('error', 'SESSION_NOT_FOUND');
      end if;

      if v_player.status = 'matched' then
        select * into v_room
        from public.yelkovan_match_rooms
        where id = v_player.room_id;

        if not found then
          return jsonb_build_object('error', 'MATCH_EXPIRED');
        end if;

        select players.item into v_opponent_profile
        from jsonb_array_elements(v_room.players) as players(item)
        where players.item->>'id' <> p_player_id
        limit 1;

        return jsonb_build_object(
          'status', 'matched',
          'roomId', v_room.id,
          'seed', v_room.seed,
          'startAt', (extract(epoch from v_room.start_at) * 1000)::bigint,
          'serverNow', (extract(epoch from clock_timestamp()) * 1000)::bigint,
          'difficulty', v_room.difficulty,
          'laps', v_room.laps,
          'seat', v_player.seat,
          'opponent', jsonb_build_object(
            'name', v_opponent_profile->>'name',
            'color', (v_opponent_profile->>'color')::integer,
            'trim', (v_opponent_profile->>'trim')::integer,
            'rim', (v_opponent_profile->>'rim')::integer,
            'badge', v_opponent_profile->'badge'
          )
        );
      end if;
    end if;

    select * into v_opponent
    from public.yelkovan_match_players
    where status = 'waiting'
      and difficulty = p_difficulty
      and laps = p_laps
      and player_id <> p_player_id
      and last_seen >= clock_timestamp() - interval '30 seconds'
    order by queued_at
    limit 1
    for update skip locked;

    if found then
      v_room_id := gen_random_uuid();
      v_players := jsonb_build_array(
        jsonb_build_object(
          'id', v_opponent.player_id,
          'name', v_opponent.name,
          'color', v_opponent.color,
          'trim', v_opponent.trim,
          'rim', v_opponent.rim,
          'badge', v_opponent.badge,
          'seat', 0
        ),
        jsonb_build_object(
          'id', p_player_id,
          'name', p_name,
          'color', p_color,
          'trim', p_trim,
          'rim', p_rim,
          'badge', p_badge,
          'seat', 1
        )
      );

      insert into public.yelkovan_match_rooms (id, seed, difficulty, laps, start_at, players)
      values (
        v_room_id,
        floor(random() * 2147483646)::integer + 1,
        p_difficulty,
        p_laps::smallint,
        clock_timestamp() + interval '12 seconds',
        v_players
      )
      returning * into v_room;

      update public.yelkovan_match_players
      set status = 'matched',
          room_id = v_room_id,
          seat = 0,
          last_seen = clock_timestamp()
      where player_id = v_opponent.player_id;

      insert into public.yelkovan_match_players (
        player_id, token_hash, name, difficulty, laps, color, trim, rim,
        badge, status, queued_at, last_seen, room_id, seat
      )
      values (
        p_player_id, v_token_hash, p_name, p_difficulty, p_laps::smallint,
        p_color, p_trim, p_rim, p_badge, 'matched', clock_timestamp(),
        clock_timestamp(), v_room_id, 1
      )
      on conflict (player_id) do update
      set name = excluded.name,
          difficulty = excluded.difficulty,
          laps = excluded.laps,
          color = excluded.color,
          trim = excluded.trim,
          rim = excluded.rim,
          badge = excluded.badge,
          status = 'matched',
          last_seen = excluded.last_seen,
          room_id = excluded.room_id,
          seat = excluded.seat
      returning * into v_player;

      select players.item into v_opponent_profile
      from jsonb_array_elements(v_room.players) as players(item)
      where players.item->>'id' <> p_player_id
      limit 1;

      return jsonb_build_object(
        'status', 'matched',
        'roomId', v_room.id,
        'seed', v_room.seed,
        'startAt', (extract(epoch from v_room.start_at) * 1000)::bigint,
        'serverNow', (extract(epoch from clock_timestamp()) * 1000)::bigint,
        'difficulty', v_room.difficulty,
        'laps', v_room.laps,
        'seat', v_player.seat,
        'opponent', jsonb_build_object(
          'name', v_opponent_profile->>'name',
          'color', (v_opponent_profile->>'color')::integer,
          'trim', (v_opponent_profile->>'trim')::integer,
          'rim', (v_opponent_profile->>'rim')::integer,
          'badge', v_opponent_profile->'badge'
        )
      );
    end if;

    insert into public.yelkovan_match_players (
      player_id, token_hash, name, difficulty, laps, color, trim, rim,
      badge, status, queued_at, last_seen
    )
    values (
      p_player_id, v_token_hash, p_name, p_difficulty, p_laps::smallint,
      p_color, p_trim, p_rim, p_badge, 'waiting', clock_timestamp(), clock_timestamp()
    )
    on conflict (player_id) do update
    set name = excluded.name,
        difficulty = excluded.difficulty,
        laps = excluded.laps,
        color = excluded.color,
        trim = excluded.trim,
        rim = excluded.rim,
        badge = excluded.badge,
        status = 'waiting',
        queued_at = coalesce(public.yelkovan_match_players.queued_at, excluded.queued_at),
        last_seen = excluded.last_seen,
        room_id = null,
        seat = null,
        frame = null
    returning * into v_player;

    return jsonb_build_object(
      'status', 'waiting',
      'waitedMs', greatest(
        0,
        (extract(epoch from clock_timestamp() - v_player.queued_at) * 1000)::bigint
      )
    );
  end if;

  select * into v_player
  from public.yelkovan_match_players
  where player_id = p_player_id
  for update;

  if not found or v_player.token_hash <> v_token_hash then
    return jsonb_build_object('error', 'SESSION_NOT_FOUND');
  end if;

  if p_action = 'leave' then
    delete from public.yelkovan_match_players where player_id = p_player_id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'frame' and v_player.status <> 'matched' then
    return jsonb_build_object('error', 'BAD_FRAME');
  end if;

  if v_player.status = 'waiting' then
    update public.yelkovan_match_players
    set last_seen = clock_timestamp()
    where player_id = p_player_id
    returning * into v_player;

    return jsonb_build_object(
      'status', 'waiting',
      'waitedMs', greatest(
        0,
        (extract(epoch from clock_timestamp() - v_player.queued_at) * 1000)::bigint
      )
    );
  end if;

  select * into v_room
  from public.yelkovan_match_rooms
  where id = v_player.room_id;

  if not found then
    return jsonb_build_object('error', 'MATCH_EXPIRED');
  end if;

  select players.item into v_opponent_profile
  from jsonb_array_elements(v_room.players) as players(item)
  where players.item->>'id' <> p_player_id
  limit 1;

  if v_opponent_profile is null then
    return jsonb_build_object('error', 'OPPONENT_NOT_FOUND');
  end if;

  if p_action = 'frame' then
    if p_room_id <> v_room.id::text
      or jsonb_typeof(p_frame) <> 'object'
      or not (p_frame ?& array['x', 'z', 'yaw', 'vx', 'vz'])
      or exists (
        select 1
        from jsonb_each(p_frame) as item
        where item.key in ('x', 'z', 'yaw', 'vx', 'vz')
          and case
            when jsonb_typeof(item.value) = 'number'
              then abs((item.value #>> '{}')::double precision) > 100000
            else true
          end
      ) then
      return jsonb_build_object('error', 'BAD_FRAME');
    end if;

    update public.yelkovan_match_players
    set last_seen = clock_timestamp(), frame = p_frame
    where player_id = p_player_id;
  elsif p_action = 'status' then
    update public.yelkovan_match_players
    set last_seen = clock_timestamp()
    where player_id = p_player_id;
  else
    return jsonb_build_object('error', 'BAD_ACTION');
  end if;

  select * into v_opponent
  from public.yelkovan_match_players
  where player_id = v_opponent_profile->>'id';

  if found then
    v_disconnected := v_opponent.last_seen < clock_timestamp() - interval '15 seconds';
    v_frame := case when v_disconnected then null else v_opponent.frame end;
  else
    v_frame := null;
    v_disconnected := true;
  end if;

  if p_action = 'frame' then
    return jsonb_build_object(
      'opponentFrame', v_frame,
      'opponentDisconnected', v_disconnected
    );
  end if;

  return jsonb_build_object(
    'status', 'matched',
    'roomId', v_room.id,
    'seed', v_room.seed,
    'startAt', (extract(epoch from v_room.start_at) * 1000)::bigint,
    'serverNow', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'difficulty', v_room.difficulty,
    'laps', v_room.laps,
    'seat', v_player.seat,
    'opponent', jsonb_build_object(
      'name', v_opponent_profile->>'name',
      'color', (v_opponent_profile->>'color')::integer,
      'trim', (v_opponent_profile->>'trim')::integer,
      'rim', (v_opponent_profile->>'rim')::integer,
      'badge', v_opponent_profile->'badge'
    ),
    'opponentFrame', v_frame,
    'opponentDisconnected', v_disconnected
  );
end;
$function$;

revoke all on function public.yelkovan_matchmaking(
  text, text, text, text, integer, text, integer, integer, integer, jsonb, text, jsonb
) from public, anon, authenticated;
grant execute on function public.yelkovan_matchmaking(
  text, text, text, text, integer, text, integer, integer, integer, jsonb, text, jsonb
) to service_role;
