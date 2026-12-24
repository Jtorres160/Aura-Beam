import { Flame, Zap, Eye } from "lucide-react";
export function GamesSection() {
  return (
    <section className="games-ribbon" aria-label="Supported games" id="games">
      <div className="site-wrap">
        <p className="site-kicker">Supported games</p>
        <span>
          <Flame />
          Magic: The Gathering
        </span>
        <i />
        <span>
          <Zap />
          Pokémon
        </span>
        <i />
        <span>
          <Eye />
          Yu-Gi-Oh!
        </span>
      </div>
    </section>
  );
}
