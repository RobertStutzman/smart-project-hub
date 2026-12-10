import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const { PGlite } = await import(process.env.PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite();
try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE TABLE rooms (
      id uuid PRIMARY KEY, phase text, question_started_at timestamptz,
      current_correct_index integer, current_question_id uuid
    );
    CREATE TABLE players (
      id uuid PRIMARY KEY, room_id uuid REFERENCES rooms,
      score integer NOT NULL, current_round_score integer, streak_count integer,
      last_answer_correct boolean, used_2x boolean, pending_2x boolean,
      current_round_fastest boolean, correct_count integer, wrong_count integer,
      best_streak integer, total_response_ms integer, answered_count integer,
      fastest_count integer
    );
    CREATE TABLE questions (
      id uuid PRIMARY KEY, times_answered integer DEFAULT 0,
      times_correct integer DEFAULT 0, total_response_ms bigint DEFAULT 0
    );
    GRANT SELECT, UPDATE ON rooms, players, questions TO service_role;
    INSERT INTO questions VALUES ('00000000-0000-0000-0000-000000000003',0,0,0);
    INSERT INTO rooms VALUES (
      '00000000-0000-0000-0000-000000000001','question','2026-12-02 12:00:00+00',NULL,
      '00000000-0000-0000-0000-000000000003'
    );
    INSERT INTO players (id, room_id, score) VALUES (
      '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',7
    );
  `);
  await db.exec(
    await readFile(
      new URL("../supabase/migrations/20261202042000_commit_question_result.sql", import.meta.url),
      "utf8",
    ),
  );
  const player = {
    id: "00000000-0000-0000-0000-000000000002",
    score: 17,
    current_round_score: 10,
    streak_count: 1,
    last_answer_correct: true,
    used_2x: false,
    pending_2x: false,
    current_round_fastest: true,
    correct_count: 1,
    wrong_count: 0,
    best_streak: 1,
    total_response_ms: 572,
    answered_count: 1,
    fastest_count: 1,
  };
  const roomId = "00000000-0000-0000-0000-000000000001";
  const start = "2026-12-02T12:00:00Z";
  async function score(players = [player], startedAt = start) {
    const { rows } = await db.query(
      "SELECT public.commit_question_result($1,$2,$3,$4::jsonb,$5,$6,$7) AS committed",
      [roomId, startedAt, 2, JSON.stringify(players), 1, 1, 572],
    );
    return rows[0].committed;
  }
  const getPhase = async () => (await db.query("SELECT phase FROM rooms")).rows[0].phase;
  const getScore = async () => (await db.query("SELECT score FROM players")).rows[0].score;

  // Check service-role-only configuration as database metadata.
  const signature =
    "public.commit_question_result(uuid,timestamptz,integer,jsonb,integer,integer,bigint)";
  const { rows: access } = await db.query(
    "SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1, 'EXECUTE') AS authenticated, has_function_privilege('service_role', $1, 'EXECUTE') AS service",
    [signature],
  );
  assert.deepEqual(access[0], { anon: false, authenticated: false, service: true });
  await db.exec("SET ROLE service_role");

  assert.equal(await score([player], "2026-12-02T11:59:00Z"), false);
  assert.equal(await getPhase(), "question");
  assert.equal(await getScore(), 7);
  await assert.rejects(
    () => score([player, { ...player, id: "00000000-0000-0000-0000-000000000004" }]),
    /player changed/,
  );
  assert.equal(await getPhase(), "question");
  assert.equal(await getScore(), 7);
  assert.equal(await score(), true);
  assert.equal(await getPhase(), "reveal");
  assert.equal(await getScore(), 17);
  assert.equal(await score(), false);
  assert.equal(await getScore(), 17);
  const { rows: stats } = await db.query(
    "SELECT times_answered, times_correct, total_response_ms FROM questions",
  );
  assert.deepEqual(
    { ...stats[0], total_response_ms: Number(stats[0].total_response_ms) },
    {
      times_answered: 1,
      times_correct: 1,
      total_response_ms: 572,
    },
  );
  console.log(
    "Local PostgreSQL: permissions, stale-request guard, atomic rollback, single reveal and stats passed.",
  );
} finally {
  await db.close();
}
