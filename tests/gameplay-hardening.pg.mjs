import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite();
const room = "00000000-0000-0000-0000-000000000001";
const player = "00000000-0000-0000-0000-000000000002";
const pack = "00000000-0000-0000-0000-000000000003";
const missing = "00000000-0000-0000-0000-000000000004";
const start = "2026-12-10T17:25:00Z";
const row = async (sql, args) => (await db.query(sql, args)).rows[0];

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE TABLE public.rooms (
      id uuid DEFAULT gen_random_uuid() PRIMARY KEY, room_code text UNIQUE,
      host_session_id text, status text, phase text, tts_calls_count int DEFAULT 0,
      current_question_id uuid, question_started_at timestamptz, current_correct_index integer,
      current_explanation text, current_explanation_tts_url text, sudden_death_session_ids text[],
      custom_pack_id uuid, enabled_categories text[], difficulty_mode text, current_category text
    );
    CREATE TABLE public.players (
      id uuid PRIMARY KEY, room_id uuid, session_id text,
      current_answer int, current_first_answer int, final_answer int, final_wager int,
      score int, current_round_score int, last_answer_correct boolean,
      answered_count int DEFAULT 0, correct_count int DEFAULT 0, wrong_count int DEFAULT 0
    );
    CREATE PUBLICATION supabase_realtime FOR TABLE public.rooms, public.players;
    CREATE TABLE public.room_secrets(room_id uuid PRIMARY KEY, correct_index integer);
    CREATE TABLE public.custom_packs (
      id uuid PRIMARY KEY, is_active boolean, single_use boolean, used_at timestamptz,
      expires_at timestamptz, title text, category_tag text
    );
    GRANT SELECT ON public.rooms, public.players TO anon, authenticated;
    GRANT SELECT, INSERT, UPDATE ON public.rooms, public.players, public.room_secrets,
      public.custom_packs TO service_role;
    INSERT INTO public.rooms(id, room_code, status, phase, host_session_id)
      VALUES ('${room}', 'TEST', 'playing', 'lobby', 'host-key');
    INSERT INTO public.players(id, room_id, session_id, score)
      VALUES ('${player}', '${room}', 'public-player-key', 100);
    INSERT INTO public.custom_packs(id, is_active, single_use, title, category_tag)
      VALUES ('${pack}', true, true, 'Party', 'party');
  `);
  await db.exec(
    await readFile(
      new URL("../supabase/migrations/20261210172500_harden_gameplay.sql", import.meta.url),
      "utf8",
    ),
  );

  const grants = await row(`SELECT
    has_column_privilege('anon', 'public.players', 'current_answer', 'SELECT') AS can_read_answer,
    has_column_privilege('anon', 'public.rooms', 'host_session_id', 'SELECT') AS can_read_host,
    has_column_privilege('anon', 'public.players', 'session_id', 'SELECT') AS can_read_public_id,
    has_function_privilege('anon', 'public.reserve_game_tts(uuid,text,integer,integer)', 'EXECUTE') AS can_reserve`);
  assert.deepEqual(grants, {
    can_read_answer: false,
    can_read_host: false,
    can_read_public_id: true,
    can_reserve: false,
  });

  const stream = await row(`SELECT count(*)::int AS safe_tables FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename IN ('rooms', 'players')
    AND NOT attnames && ARRAY['host_session_id', 'current_answer', 'final_answer', 'final_wager']::name[]`);
  assert.equal(stream.safe_tables, 2);

  await db.exec("SET ROLE service_role");
  await db.query(
    `UPDATE public.rooms SET phase = 'final_intro', current_question_id = $2,
    current_correct_index = 2, current_explanation = 'Private until reveal',
    current_explanation_tts_url = 'test audio' WHERE id = $1`,
    [room, missing],
  );
  assert.deepEqual(
    await row("SELECT current_correct_index, current_explanation FROM rooms WHERE id=$1", [room]),
    {
      current_correct_index: null,
      current_explanation: null,
    },
  );
  assert.equal(
    (await row("SELECT correct_index FROM room_secrets WHERE room_id=$1", [room])).correct_index,
    2,
  );
  await db.query("UPDATE rooms SET phase='final_question', question_started_at=$2 WHERE id=$1", [
    room,
    start,
  ]);

  const updates = [{ id: player, score: 125, current_round_score: 25, last_answer_correct: true }];
  const settle = (players) =>
    row(
      "SELECT public.settle_endgame($1,'final_question',$2,2,$3::jsonb,ARRAY[]::text[]) AS saved",
      [room, start, JSON.stringify(players)],
    );
  await assert.rejects(
    () => settle([...updates, { ...updates[0], id: missing }]),
    /retry the round/,
  );
  assert.equal((await row("SELECT phase FROM rooms WHERE id=$1", [room])).phase, "final_question");
  assert.equal((await row("SELECT score FROM players WHERE id=$1", [player])).score, 100);
  assert.equal((await settle(updates)).saved, true);
  assert.equal((await settle(updates)).saved, false);
  assert.equal(
    (await row("SELECT current_explanation FROM rooms WHERE id=$1", [room])).current_explanation,
    "Private until reveal",
  );
  assert.equal((await row("SELECT score FROM players WHERE id=$1", [player])).score, 125);

  await assert.rejects(
    () => row("SELECT public.create_custom_game_room($1,'TEST','host-key')", [pack]),
    /duplicate/,
  );
  assert.equal((await row("SELECT used_at FROM custom_packs WHERE id=$1", [pack])).used_at, null);
  const created = await row("SELECT public.create_custom_game_room($1,'PACK','host-key') AS room", [
    pack,
  ]);
  await assert.rejects(
    () => row("SELECT public.create_custom_game_room($1,'MORE','host-key')", [pack]),
    /already been used/,
  );

  const reserve = (roomId, key, roomLimit, dailyLimit) =>
    row("SELECT public.reserve_game_tts($1,$2,$3,$4) AS reserved", [
      roomId,
      key,
      roomLimit,
      dailyLimit,
    ]);
  assert.equal((await reserve(room, "other-host", 1, 1)).reserved, false);
  assert.equal((await reserve(room, "host-key", 1, 1)).reserved, true);
  assert.equal((await reserve(room, "host-key", 1, 1)).reserved, false);
  assert.equal((await reserve(created.room.id, "host-key", 1, 1)).reserved, false);

  console.log(
    "PostgreSQL: privacy, atomic final scoring and pack redemption, and voice budget passed.",
  );
} finally {
  await db.close();
}
