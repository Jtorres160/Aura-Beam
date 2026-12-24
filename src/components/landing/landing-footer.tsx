import Link from "next/link";
import { Wordmark } from "./aura-mark";
export function LandingFooter() {
  return (
    <footer className="aura-end">
      <div className="site-wrap">
        <Link href="/" aria-label="Aura home">
          <Wordmark />
        </Link>
        <nav aria-label="More from Aura">
          {["About", "Contact", "Privacy", "Terms", "Cookies"].map((label) => (
            <Link key={label} href={"/" + label.toLowerCase()}>
              {label}
            </Link>
          ))}
        </nav>
        <small>© {new Date().getFullYear()} Aura</small>
      </div>
    </footer>
  );
}
