BEGIN;

ALTER TABLE public.room_secrets
  ADD COLUMN IF NOT EXISTS saboteur_session_id text,
  ADD COLUMN IF NOT EXISTS wildcard_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS wildcard_outcome jsonb;

-- New questions keep their hidden role in the same private row as the key.
CREATE OR REPLACE FUNCTION public.stage_question_explanation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF NEW.phase IN ('question', 'final_intro', 'sudden_death')
     AND (NEW.phase IS DISTINCT FROM OLD.phase
       OR NEW.current_question_id IS DISTINCT FROM OLD.current_question_id
       OR NEW.question_started_at IS DISTINCT FROM OLD.question_started_at) THEN
    INSERT INTO public.room_secrets(
      room_id, correct_index, explanation, explanation_tts_url,
      saboteur_session_id, wildcard_started_at, wildcard_outcome
    )
    VALUES (
      NEW.id, NEW.current_correct_index, NEW.current_explanation, NEW.current_explanation_tts_url,
      CASE WHEN NEW.wildcard = 'saboteur' THEN NEW.saboteur_session_id END,
      NEW.question_started_at, NULL
    )
    ON CONFLICT (room_id) DO UPDATE SET correct_index = EXCLUDED.correct_index,
      explanation = EXCLUDED.explanation, explanation_tts_url = EXCLUDED.explanation_tts_url,
      saboteur_session_id = EXCLUDED.saboteur_session_id,
      wildcard_started_at = EXCLUDED.wildcard_started_at, wildcard_outcome = NULL;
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

  NEW.saboteur_session_id := NULL;
  RETURN NEW;
END;
$function$;

-- Preserve any round already in progress when this migration is applied.
UPDATE public.room_secrets AS secret
  SET saboteur_session_id = COALESCE(room.saboteur_session_id, secret.saboteur_session_id),
      wildcard_started_at = room.question_started_at
  FROM public.rooms AS room
  WHERE room.id = secret.room_id AND room.phase = 'question' AND room.wildcard IS NOT NULL;

UPDATE public.rooms SET saboteur_session_id = NULL WHERE saboteur_session_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.commit_wildcard_result(
  p_room_id uuid, p_started_at timestamptz, p_correct_index integer, p_players jsonb,
  p_answered integer, p_correct integer, p_response_ms bigint, p_wildcard_outcome jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
BEGIN
  IF NOT public.commit_question_result(
    p_room_id, p_started_at, p_correct_index, p_players, p_answered, p_correct, p_response_ms
  ) THEN
    RETURN false;
  END IF;

  UPDATE public.room_secrets SET wildcard_outcome = p_wildcard_outcome
    WHERE room_id = p_room_id AND wildcard_started_at = p_started_at;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wildcard result does not match the current question';
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.commit_wildcard_result(uuid,timestamptz,integer,jsonb,integer,integer,bigint,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_wildcard_result(uuid,timestamptz,integer,jsonb,integer,integer,bigint,jsonb)
  TO service_role;

COMMIT;
