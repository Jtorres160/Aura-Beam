"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Wordmark } from "./aura-mark";

const links = [
  ["The toolkit", "/#features"],
  ["Games", "/#games"],
  ["Questions", "/#faq"],
];
export function LandingNav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="aura-mast">
      <div className="site-wrap mast-inner">
        <Link href="/" aria-label="Aura home">
          <Wordmark />
        </Link>
        <nav
          aria-label="About Aura"
          id="site-links"
          data-open={open}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          {links.map(([title, url]) => (
            <a key={url} href={url} onClick={() => setOpen(false)}>
              {title}
            </a>
          ))}
        </nav>
        <Link className="mast-login" href="/login">
          Sign in <ArrowUpRight size={16} />
        </Link>
        <button
          className="mast-menu"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          aria-controls="site-links"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
