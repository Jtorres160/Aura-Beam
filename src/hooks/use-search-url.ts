"use client";
import { useCallback, useEffect, useRef } from "react";

// A debounced filter can settle after a Link click but before the router commits.
// Replacing history in that gap would supersede the user's navigation.
export function useSearchUrl() {
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = false;
    function follow(event: MouseEvent) {
      if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (link && !link.target && link.origin === location.origin) leaving.current = true;
    }
    const back = () => {
      leaving.current = true;
    };
    const resume = () => {
      leaving.current = false;
    };
    document.addEventListener("click", follow, true);
    window.addEventListener("popstate", back);
    window.addEventListener("pageshow", resume);
    return () => {
      document.removeEventListener("click", follow, true);
      window.removeEventListener("popstate", back);
      window.removeEventListener("pageshow", resume);
    };
  }, []);
  return useCallback((params: URLSearchParams) => {
    const path = "/search" + (params.size ? "?" + params : "");
    if (!leaving.current && location.pathname === "/search" && path !== location.pathname + location.search) {
      window.history.replaceState(null, "", path);
    }
  }, []);
}
