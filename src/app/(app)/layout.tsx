"use client";

import { Wordmark } from "@/components/landing/aura-mark";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  Camera,
  House,
  Newspaper,
  Heart,
  Search,
  Layers,
  Library,
  LineChart,
  Settings,
  BookOpen,
  ArrowLeftRight,
  Shield,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Bell,
  Menu,
  X,
} from "lucide-react";
import { useState } from "react";
import { useSession, signOut } from "next-auth/react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetTitle, SheetContent, SheetTrigger, SheetClose } from "@/components/ui/sheet";
import { ScannerProvider, useScannerState } from "@/components/providers/scanning-context";

const primary = [
  { icon: House, label: "Home", href: "/home" },
  { icon: Search, label: "Search", href: "/search" },
  { icon: Library, label: "Collection", href: "/collection" },
  { icon: Layers, label: "Decks", href: "/decks" },
  { icon: Camera, label: "Scanner", href: "/scanner" },
];
const navItems = [
  ...primary,
  { icon: Heart, label: "Watchlist", href: "/watchlist" },
  { icon: ArrowLeftRight, label: "Trades", href: "/trades" },
  { icon: BookOpen, label: "Rule book", href: "/rules" },
  { icon: LineChart, label: "Insights", href: "/insights" },
  { icon: Newspaper, label: "Magic news", href: "/news" },
  { icon: Settings, label: "Settings", href: "/settings" },
];

const bottomItems = [
  { icon: Bell, label: "Notifications", href: "/notifications" },
  { icon: Shield, label: "Admin", href: "/admin" },
];

function NavigationProgress() {
  const { pending } = useLinkStatus();
  return pending ? <span role="status" aria-label="Opening page" className="fixed inset-x-0 top-0 z-[100] h-1 bg-brass animate-pulse pointer-events-none" /> : null;
}

function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { isActivelyScanningOrProcessing } = useScannerState();

  return (
    <div className="flex h-dvh-screen overflow-hidden bg-background">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden md:flex flex-col border-r border-border bg-sidebar transition-all duration-300 shrink-0",
          collapsed ? "w-[72px]" : "w-[240px]",
        )}
      >
        {/* Wordmark */}
        <div className="flex items-center h-16 px-4 border-b border-border">
          <Link href="/home" aria-label="Aura home" className="flex items-center overflow-hidden px-1">
            <Wordmark compact={collapsed} />
          </Link>
        </div>

        {/* Nav items */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto no-scrollbar">
          {navItems.map((item) => {
            const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link key={item.href} href={item.href} aria-label={item.label} aria-current={isActive ? "page" : undefined} className="block active:bg-accent rounded-lg">
                <NavigationProgress />
                <div
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 h-10 text-sm transition-colors duration-200",
                    isActive
                      ? "bg-brass/15 text-brass font-bold"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/60",
                  )}
                >
                  <item.icon className="h-[18px] w-[18px] shrink-0" />
                  {!collapsed && <span className="whitespace-nowrap">{item.label}</span>}
                </div>
              </Link>
            );
          })}
        </nav>

        <Separator />

        {/* Bottom nav items */}
        <div className="p-3 space-y-1">
          {bottomItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} aria-label={item.label} aria-current={isActive ? "page" : undefined} className="block active:bg-accent rounded-lg">
                <NavigationProgress />
                <div
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 h-10 text-sm transition-colors duration-200",
                    isActive
                      ? "bg-brass/15 text-brass font-bold"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/60",
                  )}
                >
                  <item.icon className="h-[18px] w-[18px] shrink-0" />
                  {!collapsed && <span className="whitespace-nowrap">{item.label}</span>}
                </div>
              </Link>
            );
          })}
        </div>

        {/* User */}
        <div className="p-3 border-t border-border">
          <div className="flex items-center gap-3 rounded-lg px-3 py-2">
            <Avatar className="h-8 w-8 shrink-0">
              <AvatarFallback className="bg-accent text-foreground text-xs font-semibold">
                {session?.user?.name?.charAt(0) || "U"}
              </AvatarFallback>
            </Avatar>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{session?.user?.name || "Guest User"}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {session?.user?.email || "guest@aura.gg"}
                </p>
              </div>
            )}
            {!collapsed && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 text-muted-foreground"
                onClick={() => signOut({ callbackUrl: "/login" })}
              >
                <LogOut className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        {/* Collapse toggle */}
        <div className="p-2 border-t border-border">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed(!collapsed)}
            className="w-full h-8 text-muted-foreground hover:text-foreground"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {!isActivelyScanningOrProcessing && (
          <header className="md:hidden fixed top-0 inset-x-0 z-50 border-b border-border bg-background/95 backdrop-blur safe-area-top">
            <div className="flex items-center justify-between h-14 px-4">
              <Link href="/home" aria-label="Aura home">
                <Wordmark />
              </Link>
              <nav aria-label="Primary" className="ml-auto flex items-center gap-1">
                <Link
                  className="grid place-content-center size-10 text-muted-foreground"
                  aria-label="Search cards"
                  href="/search"
                >
                  <Search size={20} />
                </Link>
                <Link className="tool-action !min-h-9 !px-3 mr-2" href="/scanner">
                  <Camera size={17} />
                  Scan
                </Link>
              </nav>
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger
                  render={
                    <Button variant="ghost" size="icon" className="h-10 w-10 -mr-2" aria-label="Open menu" />
                  }
                >
                  <Menu className="h-5 w-5" />
                </SheetTrigger>
                <SheetContent side="right" className="w-72 p-0" showCloseButton={false}>
                  <div className="flex h-full flex-col safe-area-top">
                    <div className="flex items-center justify-between h-14 px-4 border-b border-border">
                      <SheetTitle>
                        <Wordmark />
                      </SheetTitle>
                      <SheetClose
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 -mr-1"
                            aria-label="Close menu"
                          />
                        }
                      >
                        <X className="h-5 w-5" />
                      </SheetClose>
                    </div>
                    <nav className="flex-1 overflow-y-auto p-3 space-y-1">
                      {[...navItems, ...bottomItems].map((item) => {
                        const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onNavigate={() => setMenuOpen(false)}
                            className={cn(
                              "flex items-center gap-3 rounded-lg px-3 h-11 text-sm transition-colors",
                              isActive
                                ? "bg-brass/15 text-brass font-bold"
                                : "text-muted-foreground hover:text-foreground hover:bg-accent/60",
                            )}
                          >
                            <item.icon className="h-[18px] w-[18px] shrink-0" />
                            <span>{item.label}</span>
                          </Link>
                        );
                      })}
                    </nav>
                    <div className="border-t border-border p-3 safe-area-bottom">
                      <div className="flex items-center gap-3 px-2 py-2">
                        <Avatar className="h-8 w-8 shrink-0">
                          <AvatarFallback className="bg-accent text-foreground text-xs font-semibold">
                            {session?.user?.name?.charAt(0) || "U"}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">
                            {session?.user?.name || "Guest User"}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {session?.user?.email || "guest@aura.gg"}
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        className="w-full mt-1"
                        onClick={() => {
                          setMenuOpen(false);
                          signOut({ callbackUrl: "/login" });
                        }}
                      >
                        <LogOut className="h-4 w-4 mr-2" /> Sign out
                      </Button>
                    </div>
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </header>
        )}

        <main
          className={cn(
            "flex-1 overflow-y-auto custom-scrollbar pb-safe-bottom md:pt-0 md:pb-0",
            isActivelyScanningOrProcessing ? "safe-area-top" : "pt-mobile-topbar",
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ScannerProvider>
      <AppLayoutInner>{children}</AppLayoutInner>
    </ScannerProvider>
  );
}
