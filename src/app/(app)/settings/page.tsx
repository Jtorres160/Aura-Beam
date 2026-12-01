"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { signOut, useSession } from "next-auth/react";
import { AlertTriangle, Bell, Settings, Trash2, User } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export default function SettingsPage() {
  const { data: session } = useSession();
  const [confirmText, setConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const userName = session?.user?.name || "Aura collector";
  const userEmail = session?.user?.email || "";
  const initials = userName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "A";

  async function deleteAccount() {
    if (confirmText !== "DELETE") return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const res = await fetch("/api/account", { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setDeleteError(json?.message || "We could not delete your account right now.");
        return;
      }

      await signOut({ callbackUrl: "/" });
    } catch {
      setDeleteError("We could not reach the server. Check your connection and try again.");
    } finally {
      setIsDeleting(false);
    }
  }

  async function revokeSessions() {
    setIsRevoking(true);
    setRevokeError(null);
    try {
      const res = await fetch("/api/account/sessions/revoke", { method: "POST" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setRevokeError(json?.message || "Could not sign out all devices. Try again.");
        return;
      }
      await signOut({ callbackUrl: "/login" });
    } catch {
      setRevokeError("Could not reach Aura. Check your connection and try again.");
    } finally {
      setIsRevoking(false);
    }
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-3xl">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-2">
          <Settings className="h-6 w-6 text-aura-purple" /> Settings
        </h1>
      </motion.div>

      {/* Profile */}
      <Card className="glass border-border/50">
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><User className="h-4 w-4 text-aura-purple" />Profile</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <Avatar className="h-16 w-16"><AvatarFallback className="bg-aura-purple/20 text-aura-purple text-xl font-bold">{initials}</AvatarFallback></Avatar>
            <Button variant="outline" size="sm" className="rounded-xl">Change Avatar</Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2"><label className="text-sm font-medium">Name</label><Input value={userName} readOnly className="rounded-xl" /></div>
            <div className="space-y-2"><label className="text-sm font-medium">Email</label><Input value={userEmail} readOnly className="rounded-xl" /></div>
          </div>
          <p className="text-xs text-muted-foreground">Profile editing is not available during the private beta.</p>
        </CardContent>
      </Card>

      {/* Notifications */}
      <Card className="glass border-border/50">
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><Bell className="h-4 w-4 text-aura-purple" />Notifications</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {["Price alerts", "New features", "Weekly report"].map((item) => (
            <div key={item} className="flex items-center justify-between py-2">
              <span className="text-sm">{item}</span>
              <div className="h-6 w-11 rounded-full bg-aura-purple/20 relative cursor-pointer">
                <div className="absolute right-0.5 top-0.5 h-5 w-5 rounded-full bg-aura-purple transition-transform" />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* BETA: Aura subscription/upgrade UI hidden for private beta. Restore this card (and the CreditCard import) when pricing returns. */}
      {/* <Card className="glass border-border/50">
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><CreditCard className="h-4 w-4 text-aura-purple" />Subscription</CardTitle></CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">Free Plan</p>
              <p className="text-sm text-muted-foreground">50 scans/day · Basic features</p>
            </div>
            <Button className="gradient-bg text-white border-0 rounded-xl">Upgrade to Pro</Button>
          </div>
        </CardContent>
      </Card> */}

      <Card className="glass border-border/50">
        <CardHeader><CardTitle className="text-base">Account security</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">Sign out every device using this Aura account. You will need to sign in again here too.</p>
          {revokeError && <p role="alert" className="text-sm text-destructive">{revokeError}</p>}
          <Button type="button" variant="outline" disabled={isRevoking} onClick={revokeSessions}>
            {isRevoking ? "Signing out..." : "Sign out all devices"}
          </Button>
        </CardContent>
      </Card>

      <Card className="border-destructive/40 bg-destructive/5">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-4 w-4" />
            Delete Account
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground leading-relaxed">
            This permanently deletes your Aura account and account-linked collection, scan history, watchlist, notifications, folders, decks, portfolio snapshots, capture reports, and scan feedback from Aura&apos;s primary database. Shared card catalog records remain because they are not personal account data.
          </p>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="delete-confirm">
              Type DELETE to confirm
            </label>
            <Input
              id="delete-confirm"
              value={confirmText}
              disabled={isDeleting}
              onChange={(event) => setConfirmText(event.target.value)}
              className="rounded-xl"
              autoComplete="off"
            />
          </div>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <Button
            type="button"
            variant="destructive"
            disabled={confirmText !== "DELETE" || isDeleting}
            onClick={deleteAccount}
            className="rounded-xl gap-2"
          >
            <Trash2 className="h-4 w-4" />
            {isDeleting ? "Deleting..." : "Delete my account"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
