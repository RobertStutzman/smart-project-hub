import {primeMic} from "@/components/show/LobbyDJ";
import {TvFit} from "@/components/show/TvFit";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRemote } from "@/components/show/Director";

import { LegalFooter } from "@/components/LegalFooter";
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Beat the Drop Trivia — Live multiplayer trivia for parties" },
      {
        name: "description",
        content:
          "Host trivia on your TV, play from your phone. Music, movies, and more. No app install — just a 4-letter code.",
      },
      { property: "og:title", content: "Beat the Drop Trivia" },
      {
        property: "og:description",
        content: "Live multiplayer trivia. Host on TV, play on your phone.",
      },
    ],
  }),
  component: LandingPage,
});

function LandingPage() {
  useRemote();
  return (
    <main className="studio home"><TvFit/>
      <div className="wall">
        <strong>Music trivia &nbsp; / &nbsp; After hours</strong>
        <h1>
          BEAT <em>THE</em>
          <br />
          <span>DROP</span>
        </h1>
        <p>Play solo or join a TV game.</p>
      </div>
      <nav className="deck">
        <Link
          data-host-primary="true"
          autoFocus
          to="/host"
          search={{ code: undefined }}
          onClick={primeMic}
        >
          Host on TV
        </Link>
        <Link to="/join">Join on phone</Link>
        <Link to="/host" search={{code:undefined,solo:true}} onClick={primeMic}>Play solo</Link>
      </nav>
      <LegalFooter />
    </main>
  );
}
