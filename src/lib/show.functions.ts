import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hostSessionKey } from "./game-access.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { selectBoothLines, type ClipRow } from "./show-lines";

// The browser never supplies a storage path or a voice-generation prompt.
export const loadBooth = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      roomCode: z.string().length(4),
      hostSessionId: z.string().min(8).max(128),
      party: z.boolean(),
    }).parse,
  )
  .handler(async ({ data }) => {
    const { data: room } = await supabaseAdmin
      .from("rooms")
      .select("id")
      .eq("room_code", data.roomCode)
      .eq("host_session_id", hostSessionKey(data.hostSessionId))
      .maybeSingle();
    if (!room) throw new Error("Host session required");
    const categories = ["Persona"];
    const rows: ClipRow[] = [];
    for (let offset = 0; offset < 10000; offset += 800) {
      const { data: page, error } = await supabaseAdmin
        .from("sound_clips")
        .select("storage_path,category,label")
        .eq("is_active", true)
        .in("category", categories)
        .order("id")
        .range(offset, offset + 799);
      if (error) throw new Error("Voice library unavailable");
      rows.push(...page);
      if (page.length < 800) break;
    }
    const cues = selectBoothLines(rows, data.party);
    const urls = new Map<string, string>();
    for (let i = 0; i < cues.length; i += 100) {
      const { data: links } = await supabaseAdmin.storage
        .from("question-media")
        .createSignedUrls(
          cues.slice(i, i + 100).map((c) => c.path),
          21600,
        );
      for (const link of links ?? [])
        if (link.path && link.signedUrl) urls.set(link.path, link.signedUrl);
    }
    return cues.flatMap(({ path, ...cue }) => {
      const url = urls.get(path);
      return url ? [{ ...cue, url }] : [];
    });
  });

// Only sign known, prerecorded lobby lines for the room owner.
export const loadLobby = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      roomCode: z.string().length(4),
      hostSessionId: z.string().min(8).max(128),
    }).parse,
  )
  .handler(async ({ data }) => {
    const { data: room } = await supabaseAdmin
      .from("rooms")
      .select("id")
      .eq("room_code", data.roomCode)
      .eq("host_session_id", hostSessionKey(data.hostSessionId))
      .maybeSingle();
    if (!room) throw new Error("Host session required");
    const { default: lines } = await import("./waiting.json");
    const { createHash } = await import("node:crypto");
    const paths = lines.map(
      (line) =>
        "tts-cache/" +
        createHash("sha256")
          .update("hype::" + line.text)
          .digest("hex") +
        ".mp3",
    );
    const { data: links } = await supabaseAdmin.storage
      .from("question-media")
      .createSignedUrls(paths, 21600);
    const urls = new Map((links ?? []).map((l) => [l.path, l.signedUrl]));
    return lines.flatMap((line, i) => {
      const url = urls.get(paths[i]);
      return url ? [{ ...line, url, voice: "standard" as const }] : [];
    });
  });
