import { HeroSection } from "@/components/landing/hero-section";
import { FeaturesSection } from "@/components/landing/features-section";
import { GamesSection } from "@/components/landing/games-section";
import { FaqSection } from "@/components/landing/faq-section";
import { LandingNav } from "@/components/landing/landing-nav";
import { LandingFooter } from "@/components/landing/landing-footer";
import "./landing.css";

export default function HomePage() {
  return (
    <div className="aura-site">
      <LandingNav />
      <main>
        <HeroSection />
        <GamesSection />
        <FeaturesSection />
        <FaqSection />
      </main>
      <LandingFooter />
    </div>
  );
}
