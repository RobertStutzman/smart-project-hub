-- Keep client-visible game state separate from private choices and credentials.
REVOKE SELECT ON public.rooms FROM anon, authenticated;
REVOKE SELECT ON public.players FROM anon, authenticated;

DO $grants$
DECLARE
  room_columns text;
  player_columns text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO room_columns FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'rooms'
      AND column_name NOT IN ('host_session_id', 'tts_calls_count');
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO player_columns FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'players'
      AND column_name NOT IN ('current_answer', 'current_first_answer', 'final_answer', 'final_wager');
  EXECUTE format('GRANT SELECT (%s) ON public.rooms TO anon, authenticated', room_columns);
  EXECUTE format('GRANT SELECT (%s) ON public.players TO anon, authenticated', player_columns);
  -- Limit the WAL stream itself so restricted values never become realtime events.
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime' AND NOT puballtables)
    AND (SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename IN ('rooms', 'players')) = 2 THEN
    ALTER TABLE public.rooms REPLICA IDENTITY DEFAULT;
    ALTER TABLE public.players REPLICA IDENTITY DEFAULT;
    ALTER PUBLICATION supabase_realtime DROP TABLE public.rooms, public.players;
    EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms (%s), public.players (%s)',
      room_columns, player_columns);
  END IF;
END;
$grants$;

ALTER TABLE public.room_secrets ADD COLUMN explanation text,
  ADD COLUMN explanation_tts_url text;

CREATE FUNCTION public.stage_question_explanation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF NEW.phase IN ('question', 'final_intro', 'sudden_death')
     AND (NEW.phase IS DISTINCT FROM OLD.phase
       OR NEW.current_question_id IS DISTINCT FROM OLD.current_question_id
       OR NEW.question_started_at IS DISTINCT FROM OLD.question_started_at) THEN
    INSERT INTO public.room_secrets(room_id, correct_index, explanation, explanation_tts_url)
      VALUES (NEW.id, NEW.current_correct_index, NEW.current_explanation, NEW.current_explanation_tts_url)
      ON CONFLICT (room_id) DO UPDATE SET correct_index = EXCLUDED.correct_index,
        explanation = EXCLUDED.explanation,
        explanation_tts_url = EXCLUDED.explanation_tts_url;
  END IF;

  IF NEW.phase IN ('question', 'final_intro', 'final_wager', 'final_question', 'sudden_death') THEN
    NEW.current_correct_index := NULL;
    NEW.current_explanation := NULL;
    NEW.current_explanation_tts_url := NULL;
  ELSIF NEW.phase IN ('reveal', 'final_reveal') AND NEW.phase IS DISTINCT FROM OLD.phase THEN
    SELECT explanation, explanation_tts_url
      INTO NEW.current_explanation, NEW.current_explanation_tts_url
      FROM public.room_secrets WHERE room_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$function$;

INSERT INTO public.room_secrets(room_id, explanation, explanation_tts_url)
  SELECT id, current_explanation, current_explanation_tts_url FROM public.rooms
  WHERE phase IN ('question', 'final_intro', 'final_wager', 'final_question', 'sudden_death')
    AND (current_explanation IS NOT NULL OR current_explanation_tts_url IS NOT NULL)
  ON CONFLICT (room_id) DO UPDATE SET explanation = EXCLUDED.explanation,
    explanation_tts_url = EXCLUDED.explanation_tts_url;

CREATE TRIGGER stage_question_explanation
  BEFORE UPDATE ON public.rooms FOR EACH ROW EXECUTE FUNCTION public.stage_question_explanation();

UPDATE public.rooms SET current_explanation = NULL, current_explanation_tts_url = NULL
  WHERE phase IN ('question', 'final_intro', 'final_wager', 'final_question', 'sudden_death')
    AND (current_explanation IS NOT NULL OR current_explanation_tts_url IS NOT NULL);

CREATE TABLE public.tts_daily_budget (
  usage_date date PRIMARY KEY,
  calls integer NOT NULL CHECK (calls >= 0)
);
ALTER TABLE public.tts_daily_budget ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.tts_daily_budget TO service_role;
CREATE POLICY tts_daily_budget_service ON public.tts_daily_budget
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE FUNCTION public.reserve_game_tts(
  p_room_id uuid, p_host_key text, p_room_limit integer, p_daily_limit integer
) RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $function$
DECLARE
  current_count integer;
  used_today integer;
BEGIN
  SELECT tts_calls_count INTO current_count FROM public.rooms
    WHERE id = p_room_id AND host_session_id = p_host_key
      AND status IN ('lobby', 'playing', 'ended')
    FOR UPDATE;
  IF NOT FOUND OR current_count >= p_room_limit THEN RETURN false; END IF;

  INSERT INTO public.tts_daily_budget(usage_date, calls)
    VALUES ((now() AT TIME ZONE 'UTC')::date, 1)
    ON CONFLICT (usage_date) DO UPDATE SET calls = public.tts_daily_budget.calls + 1
    WHERE public.tts_daily_budget.calls < p_daily_limit
    RETURNING calls INTO used_today;
  IF used_today IS NULL THEN RETURN false; END IF;

  UPDATE public.rooms SET tts_calls_count = current_count + 1 WHERE id = p_room_id;
  RETURN true;
END;
$function$;

CREATE FUNCTION public.create_custom_game_room(p_pack_id uuid, p_code text, p_host_key text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $function$
DECLARE
  pack public.custom_packs%ROWTYPE;
  new_room_id uuid;
BEGIN
  SELECT * INTO pack FROM public.custom_packs WHERE id = p_pack_id FOR UPDATE;
  IF NOT FOUND OR NOT pack.is_active THEN RAISE EXCEPTION 'This custom code is unavailable.'; END IF;
  IF pack.expires_at < now() THEN RAISE EXCEPTION 'This custom code has expired.'; END IF;
  IF pack.single_use AND pack.used_at IS NOT NULL THEN
    RAISE EXCEPTION 'This custom code has already been used.';
  END IF;

  INSERT INTO public.rooms(room_code, host_session_id, status, custom_pack_id,
    enabled_categories, difficulty_mode, current_category)
    VALUES (p_code, p_host_key, 'playing', pack.id, ARRAY[pack.category_tag], NULL, pack.title)
    RETURNING id INTO new_room_id;
  IF pack.single_use THEN
    UPDATE public.custom_packs SET used_at = now() WHERE id = pack.id;
  END IF;
  RETURN jsonb_build_object('id', new_room_id, 'room_code', p_code);
END;
$function$;

CREATE FUNCTION public.settle_endgame(
  p_room_id uuid, p_phase text, p_started_at timestamptz, p_correct_index integer,
  p_players jsonb, p_remaining text[]
) RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $function$
DECLARE
  updated_count integer;
BEGIN
  IF p_phase NOT IN ('final_question', 'sudden_death') THEN RAISE EXCEPTION 'Invalid scoring phase'; END IF;
  UPDATE public.rooms SET phase = 'final_reveal', current_correct_index = p_correct_index,
    sudden_death_session_ids = p_remaining
    WHERE id = p_room_id AND phase = p_phase AND question_started_at = p_started_at;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.players AS player SET score = result.score,
    current_round_score = result.current_round_score,
    last_answer_correct = result.last_answer_correct,
    answered_count = coalesce(result.answered_count, player.answered_count),
    correct_count = coalesce(result.correct_count, player.correct_count),
    wrong_count = coalesce(result.wrong_count, player.wrong_count)
    FROM jsonb_to_recordset(p_players) AS result(
      id uuid, score integer, current_round_score integer, last_answer_correct boolean,
      answered_count integer, correct_count integer, wrong_count integer
    )
    WHERE player.id = result.id AND player.room_id = p_room_id;
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count <> jsonb_array_length(p_players) THEN
    RAISE EXCEPTION 'A player changed before final scores could be saved; retry the round';
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.stage_question_explanation(),
  public.reserve_game_tts(uuid,text,integer,integer),
  public.create_custom_game_room(uuid,text,text),
  public.settle_endgame(uuid,text,timestamptz,integer,jsonb,text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_game_tts(uuid,text,integer,integer),
  public.create_custom_game_room(uuid,text,text),
  public.settle_endgame(uuid,text,timestamptz,integer,jsonb,text[]) TO service_role;
