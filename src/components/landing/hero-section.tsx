import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ArrowDown } from "lucide-react";
import { signupHref } from "@/lib/registration";
export function HeroSection() {
  return (
    <section className="moonvale">
      <div className="moonvale-scene">
        <Image alt="" src="/moonvale.webp" fill sizes="100vw" unoptimized preload />
      </div>
      <div className="site-wrap">
        <div className="moonvale-copy">
          <p className="site-kicker">Trading card companion</p>
          <h1>
            A living archive
            <br />
            <em>for your cards.</em>
          </h1>
          <p className="hero-intro">
            Scan a new find, follow its value, and build a deck around your favorite cards.
          </p>
          <div className="hero-actions">
            <Link href={signupHref()} className="site-cta">
              Open Aura <ArrowRight size={19} />
            </Link>
            <a href="#features">
              Explore tools <ArrowDown size={16} />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
