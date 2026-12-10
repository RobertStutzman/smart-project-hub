-- Commit score updates and the public reveal together so a failed player
-- update cannot leave a revealed round with missing or partial scores.
CREATE FUNCTION public.commit_question_result(
  p_room_id uuid,
  p_started_at timestamptz,
  p_correct_index integer,
  p_players jsonb,
  p_answered integer,
  p_correct integer,
  p_response_ms bigint
) RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_question_id uuid;
  v_updated integer;
BEGIN
  UPDATE public.rooms
    SET phase = 'reveal', current_correct_index = p_correct_index
    WHERE id = p_room_id AND phase = 'question' AND question_started_at = p_started_at
    RETURNING current_question_id INTO v_question_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.players AS p
    SET score = s.score,
        current_round_score = s.current_round_score,
        streak_count = s.streak_count,
        last_answer_correct = s.last_answer_correct,
        used_2x = s.used_2x,
        pending_2x = s.pending_2x,
        current_round_fastest = s.current_round_fastest,
        correct_count = s.correct_count,
        wrong_count = s.wrong_count,
        best_streak = s.best_streak,
        total_response_ms = s.total_response_ms,
        answered_count = s.answered_count,
        fastest_count = s.fastest_count
    FROM jsonb_to_recordset(p_players) AS s(
      id uuid, score integer, current_round_score integer, streak_count integer,
      last_answer_correct boolean, used_2x boolean, pending_2x boolean,
      current_round_fastest boolean, correct_count integer, wrong_count integer,
      best_streak integer, total_response_ms integer, answered_count integer,
      fastest_count integer
    )
    WHERE p.id = s.id AND p.room_id = p_room_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> jsonb_array_length(p_players) THEN
    RAISE EXCEPTION 'A player changed before scores could be saved; retry the round';
  END IF;

  IF p_answered > 0 AND v_question_id IS NOT NULL THEN
    UPDATE public.questions
      SET times_answered = times_answered + p_answered,
          times_correct = times_correct + p_correct,
          total_response_ms = total_response_ms + p_response_ms
      WHERE id = v_question_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.commit_question_result(uuid, timestamptz, integer, jsonb, integer, integer, bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_question_result(uuid, timestamptz, integer, jsonb, integer, integer, bigint)
  TO service_role;
