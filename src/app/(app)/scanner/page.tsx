"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { scanOutage } from "@/lib/scanner/scan-outage";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { useSession } from "next-auth/react";
import { useScannerState } from "@/components/providers/scanning-context";
import {
  Camera, X, RotateCcw, Check, AlertCircle, SwitchCamera,
  Sparkles, Loader2, Scan, RefreshCw, Layers, Trash2, CheckCircle2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  captureSharpestFrame,
  computeCaptureRoi,
  MANUAL_FRAME_COUNT,
  AUTO_FRAME_COUNT,
  ROI_CAPTURE_DEFAULT,
  ROI_CAPTURE_PAD,
  type CaptureRegion,
  type CaptureResult,
} from "@/lib/scanner/capture";
import { acquireCameraStream, cameraErrorMessage, enableContinuousFocus, type CameraFacing } from "@/lib/scanner/camera";
import type { CaptureFailureReason } from "@/lib/scanner/capture-rejection";
import { LiveMetricsController } from "@/lib/scanner/live-metrics";
import { evaluateReadiness, LIVE_THRESHOLDS } from "@/lib/scanner/readiness";
// TEMPORARY flag-gated diagnostics collector (Phase 4.5 auto/bulk stall debug).
import { smartDiag, isSmartDiagEnabled } from "@/lib/scanner/smart-diagnostics";
import {
  SmartCaptureMachine,
  computeAverageHash,
  DUP_HAMMING_MAX,
  SMART_TICK_MS,
  SMART_STALE_MS,
  STABILITY_DWELL_MS,
  type AHash,
} from "@/lib/scanner/smart-capture";
import { CaptureGuidance } from "./capture-guidance";
import { ScanProgressBar, SCAN_BAR_EXIT_MS, VaultScanPhaseLabel } from "./scan-progress-bar";
import { SoundToggle } from "./sound-toggle";
import { confirmationTick } from "./haptics";
import { useScanSound } from "@/hooks/use-scan-sound";
import { primeScanAudio, playScanChime } from "@/lib/audio/scan-chime";
// TEMPORARY dev-only calibration overlay — remove with Phase 4.5 cleanup.
import { LiveMetricsDebugOverlay } from "./live-metrics-debug-overlay";
import { CandidatePrices, CardMarket } from "@/components/pricing/card-market";
import { RevealPlate } from "@/components/scanner/reveal-plate";
import { ReportIssue } from "@/components/scanner/report-issue";
import { revealAccentHex } from "@/lib/cards/card-color";
import { PendingScannerWriteStore, type PendingScannerWrite } from "@/lib/collections/pending-scanner-write";
import { visibleScanEvidence } from "@/lib/scanner/visible-evidence";
import type { SavedCard, DisambiguationCandidate, PostAddArchive } from "@/types/card";
import type { ArchiveContext } from "@/types";

type ScanState = "idle" | "scanning" | "processing" | "result" | "bulk-review" | "disambiguation" | "error";

const RECTIFY_CARD = process.env.NEXT_PUBLIC_SCANNER_RECTIFY === "1";
const LOCAL_FIXTURES = process.env.NEXT_PUBLIC_AURA_LOCAL_FIXTURES === "1";
const MAX_BULK_SIZE = 250;

/** "Jun 28" / "Jun 28, 2025" — the register a catalog card would use. */
function formatFiledDate(iso: string): string {
  const d = new Date(iso);
  const opts: Intl.DateTimeFormatOptions =
    d.getFullYear() === new Date().getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" };
  return d.toLocaleDateString("en-US", opts);
}

/** One quiet line describing what this card means in the user's archive. */
function archiveCaption(archive: ArchiveContext | null, setVerified: boolean): string | null {
  if (!archive) return null;
  if (archive.inCollection) {
    const copies = archive.quantity > 1 ? ` · ×${archive.quantity}` : "";
    const filed = archive.addedAt ? ` · filed ${formatFiledDate(archive.addedAt)}` : "";
    return `Already in your archive${copies}${filed}`;
  }
  if (!setVerified) return "New to your archive";
  if (archive.setOwnedCount > 0) {
    return `New to your archive · ${archive.setOwnedCount} from this set already held`;
  }
  return "New to your archive · first from this set";
}

function ManualCardSearch() {
  return (
    <Link href="/search" className="block py-3 text-center text-sm font-medium underline underline-offset-4">
      Search for the correct card manually
    </Link>
  );
}

function scanResultCaption(method?: string | null): string {
  if (method === "set-cn-verified" || method === "name-cn-total-verified") return "Printing matched";
  if (!method || method === "user-selection") return "Collector selected";
  return "Suggested match";
}

/**
 * Width of the card-sized frames on the paper states (idle slot, processing).
 *
 * Width is the ONLY driver: `.card-frame` derives height from its 63:88
 * aspect-ratio, so capping width — never height — is what keeps that ratio
 * exact. The svh term is the vertical budget expressed as a width:
 * `height * 63/88`, so a short viewport shrinks the frame instead of pushing
 * the controls below the fold, and the proportions never change.
 */
const SCAN_FRAME_W =
  "w-[min(52vw,calc(36svh*63/88))] sm:w-[min(208px,calc(46svh*63/88))]";

/**
 * Same idea for the live camera guide, at 2.5:3.5 (the same 63:88 in the units
 * that markup was written in). Replaces a flat `max-w-[280px]`, which ignored
 * how much vertical room a tall phone actually has and left the frame stranded
 * in dead space. Width still drives; the svh term is `height * 5/7`.
 *
 * This element's live bounding rect is what computeCaptureRoi() maps into
 * source-video space, so it can be any SIZE — but the aspect ratio is
 * load-bearing for the crop and must not be touched.
 */
const GUIDE_W = "w-[min(86%,calc(64svh*5/7))]";


/** Rotating flavor text for the processing state. Purely decorative — like the
 *  read-head sweep it reports "work is happening," never a real stage; the
 *  scan is one POST with no observable phases. Kept generic (no invented
 *  capability like foil/serial verification Aura doesn't perform). */
const VAULT_SCAN_PHASES = [
  "ALIGNING FRAME",
  "READING CARD DATA",
  "MATCHING ARCHIVE",
  "FINALIZING",
] as const;

export default function ScannerPage() {
  const { data: session } = useSession();
  const { setIsActivelyScanningOrProcessing } = useScannerState();
  const [state, setState] = useState<ScanState>("idle");
  const [scanResult, setScanResult] = useState<SavedCard | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  // Pipeline stage the server blamed for a failed scan (Phase 5.2.5) — shown
  // as a small caption in the error state so field reports say WHERE it broke.
  const [errorStage, setErrorStage] = useState<string | null>(null);
  const [scanSound, setScanSound] = useScanSound();
  // Transient "just caught this" confirmation for bulk mode (presentational).
  const [bulkCatch, setBulkCatch] = useState<{ name: string; at: number } | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [addSuccess, setAddSuccess] = useState(false);
  const [addNotice, setAddNotice] = useState("");
  // Post-add archive totals (Phase 5 · Batch 2) — returned by the add routes.
  const [postAddArchive, setPostAddArchive] = useState<PostAddArchive | null>(null);
  const [selectedGame, setSelectedGame] = useState<string>("All");
  const [disambiguationCandidates, setDisambiguationCandidates] = useState<DisambiguationCandidate[]>([]);
  const [disambiguationCardName, setDisambiguationCardName] = useState("");
  const [reviewEvidenceNote, setReviewEvidenceNote] = useState<string | null>(null);
  const [scanEvidence, setScanEvidence] = useState<string[]>([]);
  // ScanHistory row of the attempt that triggered disambiguation — echoed to
  // save-selection so the user's pick lands on that row as ground truth.
  const [disambiguationScanId, setDisambiguationScanId] = useState<string | null>(null);
  
  // Auto-scan feature — use REF not state for the scanning lock to avoid re-render loops
  const [isAutoScan, setIsAutoScan] = useState(false);
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [bulkQueue, setBulkQueue] = useState<SavedCard[]>([]);
  const bulkLimitReached = isBulkMode && bulkQueue.length >= MAX_BULK_SIZE;

  const [autoScanBusy, setAutoScanBusy] = useState(false); // only for UI spinner
  // Why the last auto/bulk attempt didn't queue a card (Phase 5.2.5). Silent
  // retry loops made bulk look dead; this quiet, auto-fading chip keeps the
  // instrument honest without interrupting the loop.
  const [autoSkipNotice, setAutoSkipNotice] = useState<{ message: string; count: number } | null>(null);
  const autoSkipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRetryAtRef = useRef(0);
  const isAutoScanningRef = useRef(false); // true lock — prevents overlapping scans
  const lastBulkAddRef = useRef<string | null>(null);
  const pendingStoreRef = useRef<PendingScannerWriteStore | null>(null);
  const [pendingWrite, setPendingWrite] = useState<PendingScannerWrite | null>(null);
  const [storageAvailable, setStorageAvailable] = useState<boolean | null>(null);
  const [storageRecoveryProblem, setStorageRecoveryProblem] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState("");
  const [bulkSaveStarted, setBulkSaveStarted] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraNotice, setCameraNotice] = useState("");
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>("environment");

  const pendingStore = useCallback(() => {
    if (!pendingStoreRef.current) {
      let storage: Storage | null = null;
      try { storage = window.sessionStorage; } catch { /* private-mode storage can be unavailable */ }
      pendingStoreRef.current = new PendingScannerWriteStore(storage);
    }
    return pendingStoreRef.current;
  }, []);

  useEffect(() => {
    if (!session?.user?.id) { setPendingWrite(null); return; }
    const store = pendingStore();
    setPendingWrite(store.load(session.user.id));
    setStorageAvailable(store.storageAvailable);
    setStorageRecoveryProblem(store.recoveryProblem);
  }, [session?.user?.id, pendingStore]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraSessionRef = useRef<AbortController | null>(null);
  const cameraStartingRef = useRef(false);
  // Guide overlay box — source of truth for ROI capture (Phase 4.5 · Commit 2).
  const guideRef = useRef<HTMLDivElement>(null);

  const roiCaptureEnabledRef = useRef(ROI_CAPTURE_DEFAULT);

  // ─── Live Capture Metrics (Phase 4.5 · Commit 1) ──────────────────────
  // Allocation-conscious ~10Hz analysis loop over the live preview. Consumed by
  // the live guidance chip (Commit 3) and smart auto-capture (Commit 4) via
  // getLatest(). Does not alter manual scan behavior.
  const liveMetricsRef = useRef<LiveMetricsController | null>(null);

  // ─── Smart Auto-Capture (Phase 4.5 · Commit 4) ────────────────────────
  // Machine + a reused 8×8 canvas for duplicate-frame aHashing.
  const smartMachineRef = useRef<SmartCaptureMachine | null>(null);
  const aHashCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // TEMPORARY runtime opt-in for the SmartCapture diagnostics (Phase 4.5
  // auto/bulk stall debug), so they can run on a phone against an HTTPS
  // Preview deployment. False on the server and on the client's first paint
  // (the flag reads window.location), then resolved once after mount — keeping
  // server and client HTML identical. Off in production unless opted in.
  const [smartDiagEnabled, setSmartDiagEnabled] = useState(false);
  useEffect(() => {
    setSmartDiagEnabled(isSmartDiagEnabled());
  }, []);

  // Sync active scanning state to context so mobile nav can hide during active scans
  useEffect(() => {
    const isActive = ["scanning", "processing", "bulk-review"].includes(state);
    setIsActivelyScanningOrProcessing(isActive);
    return () => setIsActivelyScanningOrProcessing(false);
  }, [state, setIsActivelyScanningOrProcessing]);

  // ─── Camera Management ────────────────────────────────────────────────
  // Attach the current stream to a <video> and (re)start playback. Shared by
  // the mount-time callback ref AND mid-session restarts (Phase 5.2.5): the
  // callback ref only fires on mount, so "Restart Camera" while scanning must
  // re-attach explicitly or the preview freezes on the stopped old stream with
  // cameraReady stuck false — a dead scanner until the page was left.
  const releaseCamera = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream && videoRef.current?.srcObject === stream) videoRef.current.srcObject = null;
    stream?.getTracks().forEach((track) => track.stop());
    if (canvasRef.current) canvasRef.current.width = 0;
  }, []);

  const cancelCameraSession = useCallback(() => {
    cameraSessionRef.current?.abort();
    cameraSessionRef.current = null;
    cameraStartingRef.current = false;
    isAutoScanningRef.current = false;
    releaseCamera();
  }, [releaseCamera]);

  const attachStreamToVideo = useCallback((video: HTMLVideoElement) => {
    const stream = streamRef.current;
    if (!stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {
      if (streamRef.current === stream && videoRef.current === video) {
        setCameraNotice("The camera preview paused. Restart the camera to continue.");
      }
    });
  }, []);

  const startCamera = useCallback(async (facing?: CameraFacing): Promise<boolean> => {
    if (cameraStartingRef.current) return false;
    // Unlock audio on this tap. Mobile browsers — iOS Safari strictest — only
    // let an AudioContext start from inside a user gesture, and this is the
    // gesture that begins a scanning session, so the completion chime later
    // needs no second tap. Must run BEFORE the first await: once execution
    // resumes after `await getUserMedia(...)` we are no longer in the gesture's
    // call stack and iOS will refuse.
    primeScanAudio();

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraNotice(window.isSecureContext
        ? "Camera access is unavailable in this browser."
        : "Camera access requires HTTPS or localhost.");
      return false;
    }

    cancelCameraSession();
    const controller = new AbortController();
    cameraSessionRef.current = controller;
    cameraStartingRef.current = true;
    setCameraStarting(true);
    setCameraReady(false);
    setAutoScanBusy(false);
    setCameraNotice("");
    const requestedFacing = facing ?? cameraFacing;

    try {
      const mediaStream = await acquireCameraStream(navigator.mediaDevices, requestedFacing, facing !== undefined, controller.signal);
      if (controller.signal.aborted) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return false;
      }
      streamRef.current = mediaStream;
      const track = mediaStream.getVideoTracks()[0];
      if (!track || track.readyState === "ended") throw new DOMException("Camera ended", "NotReadableError");
      const actualFacing = track.getSettings().facingMode;
      setCameraFacing(actualFacing === "user" || actualFacing === "environment" ? actualFacing : requestedFacing);
      track.addEventListener("ended", () => {
        if (streamRef.current !== mediaStream) return;
        cancelCameraSession();
        setCameraReady(false);
        setCameraStarting(false);
        setAutoScanBusy(false);
        setCameraNotice("The camera disconnected. Restart it to continue.");
      }, { once: true, signal: controller.signal });
      void enableContinuousFocus(track);
      if (videoRef.current) attachStreamToVideo(videoRef.current);
      setState("scanning");
      return true;
    } catch (err) {
      if (!controller.signal.aborted) {
        releaseCamera();
        setCameraNotice(cameraErrorMessage(err));
      }
      return false;
    } finally {
      if (cameraSessionRef.current === controller) {
        cameraStartingRef.current = false;
        setCameraStarting(false);
      }
    }
  }, [attachStreamToVideo, cameraFacing, cancelCameraSession, releaseCamera]);

  // Callback ref: fires the instant the <video> element mounts into the DOM.
  // This avoids the race condition where AnimatePresence mode="wait" delays
  // mounting while the useEffect already fired and found videoRef === null.
  const videoRefCallback = useCallback(
    (video: HTMLVideoElement | null) => {
      // Store in the persistent ref so other code (canvas capture) can use it
      videoRef.current = video;
      if (!video) return;
      // Attach the live stream to the freshly-mounted video element
      attachStreamToVideo(video);
    },
    [attachStreamToVideo]
  );

  const stopCamera = useCallback(() => {
    cancelCameraSession();
    setIsAutoScan(false);
    setIsBulkMode(false);
    setAutoScanBusy(false);
    setCameraReady(false);
    setCameraStarting(false);
    setCameraNotice("");

    // If in bulk mode and have queue, go to review. Otherwise idle.
    if (bulkQueue.length > 0) {
      setState("bulk-review");
    } else {
      setState("idle");
    }
  }, [bulkQueue.length, cancelCameraSession]);

  const toggleScanMode = useCallback((mode: "manual" | "auto" | "bulk") => {
    if (mode === "manual") {
      setIsAutoScan(false);
      setIsBulkMode(false);
    } else if (mode === "auto") {
      setIsAutoScan(true);
      setIsBulkMode(false);
    } else if (mode === "bulk") {
      setIsAutoScan(true); // Bulk is essentially auto-scan that queues
      setIsBulkMode(true);
    }
  }, []);

  // ─── Image Capture (Phase 4) ──────────────────────────────────────────
  // Multi-frame capture + sharpness selection + quality gate all live in
  // src/lib/scanner/capture.ts. This is a thin wrapper: `frameCount` is the
  // only per-caller knob (manual can afford more frames than the auto loop).
  // Map the on-screen guide box to a source-pixel crop. Returns null (→ full
  // frame) when ROI is disabled or any measurement is invalid, so ROI can never
  // make capture worse than before.
  const computeRoiForCapture = useCallback((pad = ROI_CAPTURE_PAD): CaptureRegion | null => {
    if (!roiCaptureEnabledRef.current) return null;
    const video = videoRef.current;
    const guide = guideRef.current;
    if (!video || !guide || !video.videoWidth || !video.videoHeight) return null;

    const vRect = video.getBoundingClientRect();
    const gRect = guide.getBoundingClientRect();
    if (!vRect.width || !vRect.height || !gRect.width || !gRect.height) return null;

    return computeCaptureRoi({
      sourceW: video.videoWidth,
      sourceH: video.videoHeight,
      elemW: vRect.width,
      elemH: vRect.height,
      guideX: gRect.left - vRect.left,
      guideY: gRect.top - vRect.top,
      guideW: gRect.width,
      guideH: gRect.height,
      pad,
    });
  }, []);

  // Report a gate rejection so "capture blocked the scan" is measurable server-
  // side (Phase 5.14.3). Fire-and-forget by design: this is observation, the
  // gate has already decided, and the retry must not wait on a telemetry POST.
  // A failed report is one lost measurement and nothing else — never surfaced to
  // the user, never retried, never inferred back.
  const reportCaptureRejection = useCallback((reason: CaptureFailureReason, mode?: string) => {
    void fetch("/api/scanner/capture-rejected", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reason,
        mode,
        // The active UI filter, not the card's game — no card was read here.
        game: selectedGame === "All" ? undefined : selectedGame,
      }),
      keepalive: true,
    }).catch(() => {});
  }, [selectedGame]);

  // The single choke point for all three capture paths (manual, smart, legacy
  // auto) — reporting here means no path can be added later that silently skips
  // measurement.
  const captureBestFrame = useCallback(
    async (frameCount: number, signal: AbortSignal, mode: string): Promise<CaptureResult> => {
      const roi = computeRoiForCapture();
      const guide = roi && computeRoiForCapture(0);
      const result = await captureSharpestFrame(videoRef.current, canvasRef.current, {
        frameCount,
        roi: roi ?? undefined,
        guide: guide ?? undefined,
        hashCanvas: mode === "smart" ? aHashCanvasRef.current ?? undefined : undefined,
        rectify: RECTIFY_CARD,
        signal,
      });
      if (!result.ok && !signal.aborted && !document.hidden) reportCaptureRejection(result.reason, mode);
      return result;
    },
    [computeRoiForCapture, reportCaptureRejection]
  );

  // Surface (and coalesce) one skip reason at a time; fades after a beat.
  const reportAutoSkip = useCallback((message: string) => {
    setAutoSkipNotice((prev) =>
      prev && prev.message === message ? { message, count: prev.count + 1 } : { message, count: 1 }
    );
    if (autoSkipTimerRef.current) clearTimeout(autoSkipTimerRef.current);
    autoSkipTimerRef.current = setTimeout(() => setAutoSkipNotice(null), 4000);
  }, []);

  // ─── Scan Request ─────────────────────────────────────────────────────
  // Returns true when the server actually identified a card (saved, queued,
  // recognized-but-still-in-frame, or sent to disambiguation) and false on any
  // failure. Smart capture commits its dedup hash only on true — a failed
  // attempt must stay retryable (Phase 5.2.5 bulk dead-stall fix).
  const processScanRequest = useCallback(async (
    capture: Pick<Extract<CaptureResult, { ok: true }>, "dataUrl" | "stripTop">, signal: AbortSignal, isBackground: boolean,
    requestedGame = selectedGame,
  ): Promise<boolean> => {
    const requestedAt = performance.now();
    const diagMode = isBackground ? (isBulkMode ? "bulk" : "auto") : "manual";
    try {
      const res = await fetch(`/api/scanner/scan`, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: capture.dataUrl,
          stripTop: capture.stripTop,
          game: requestedGame === "All" ? undefined : requestedGame,
          // Background (auto/bulk) scans save with no review screen, so the
          // server holds them to a stricter confidence threshold.
          isAutoScan: isBackground,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        if (signal.aborted) return false;
        if (res.status === 429) {
          const retryAfter = Number(res.headers.get("Retry-After"));
          if (Number.isFinite(retryAfter) && retryAfter > 0) {
            autoRetryAtRef.current = performance.now() + retryAfter * 1000;
          }
        }
        const msg = errJson?.message || "Failed to identify card.";
        const stage = errJson?.stage || "unknown";
        if (smartDiagEnabled) {
          smartDiag.record({
            event: "scan_response",
            mode: diagMode,
            reason: stage,
            detail: `http ${res.status} · ${Math.round(performance.now() - requestedAt)}ms · ${msg}`,
          });
        }
        // Stop automatic retries on outages. stopCamera opens review
        // when there are unsaved cards, keeping the whole batch intact.
        const outage = scanOutage(res.status, stage, msg, bulkQueue.length);
        if (outage) {
          stopCamera();
          setErrorMessage(outage.message);
          setErrorStage(stage);
          setState(outage.screen);
          return false;
        }
        if (isBackground) {
          console.log(`[AutoScan] Background scan failed [${stage}]:`, msg);
          reportAutoSkip(msg);
          return false; // continue auto-scanning; dedup hash must NOT commit
        }
        const err = new Error(msg) as Error & { stage?: string };
        err.stage = stage;
        throw err;
      }

      const json = await res.json();
      if (signal.aborted) return false;
      setScanEvidence(visibleScanEvidence(json.ocrData));

      if (smartDiagEnabled) {
        smartDiag.record({
          event: "scan_response",
          mode: diagMode,
          detail: `http 200 · ${Math.round(performance.now() - requestedAt)}ms · ${
            json.requiresDisambiguation ? `disambiguation (${json.candidates?.length ?? 0} candidates)` : `accepted: ${json.data?.name ?? "?"}`
          }`,
        });
      }

      // AI is uncertain — show disambiguation grid for user to pick
      if (json.requiresDisambiguation) {
        setDisambiguationCandidates((json.candidates as DisambiguationCandidate[]) || []);
        setDisambiguationCardName(json.cardName || "");
        setReviewEvidenceNote(typeof json.evidenceNote === "string" ? json.evidenceNote : null);
        setDisambiguationScanId(json.scanId || null);
        // Stop auto-scan while user picks.
        releaseCamera();
        setState("disambiguation");
        return true;
      }

      const card = json.data as SavedCard;

      if (isBulkMode) {
        // A stationary card can look different as lighting changes. Require
        // an intentional copy action for consecutive results of the same ID.
        if (lastBulkAddRef.current !== card.id) {
          lastBulkAddRef.current = card.id;
          setBulkQueue((prev) => prev.length < MAX_BULK_SIZE ? [...prev, card] : prev);
          // Presentational only — names what was just caught so rapid bulk
          // scanning still reads as individual captures. Does not gate, delay,
          // or otherwise touch the queue.
          setBulkCatch({ name: card.name, at: Date.now() });
          confirmationTick();
          playScanChime();
        }
      } else {
        // Normal Mode logic: stop auto-scan and show result.
        releaseCamera();
        
        setScanResult(card);
        setState("result");
      }
      return true;

    } catch (error: any) {
      if (signal.aborted) return false;
      if (isBackground) {
        reportAutoSkip("Connection interrupted. Aura will try again.");
      } else {
        // Just set the error state, no need to print scary red console errors
        setErrorMessage(error.message || "Failed to identify card.");
        setErrorStage(error.stage ?? null);
        setState("error");
      }
      return false;
    }
  }, [selectedGame, isBulkMode, releaseCamera, reportAutoSkip, smartDiagEnabled, stopCamera, bulkQueue.length]);

  const submitImage = useCallback(async (file: Blob, requestedGame = selectedGame) => {
    if (!session?.user?.id) return;
    if (file.size > 3 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setErrorMessage("Choose a JPEG, PNG, or WebP image under 3 MB.");
      setErrorStage("parse");
      setState("error");
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read this image."));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(file);
      });
      releaseCamera();
      setState("processing");
      await processScanRequest({ dataUrl }, new AbortController().signal, false, requestedGame);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not read this image.");
      setErrorStage("parse");
      setState("error");
    }
  }, [session?.user?.id, selectedGame, releaseCamera, processScanRequest]);

  const submitLocalFixture = useCallback(async (game: "MTG" | "POKEMON" | "YUGIOH") => {
    try {
      const response = await fetch(`/api/dev/fixture-image/${game}`);
      if (!response.ok) throw new Error("Local samples require fixture mode and a local database.");
      await submitImage(await response.blob(), game);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Local sample is unavailable.");
      setErrorStage("fixture");
      setState("error");
    }
  }, [submitImage]);

  // ─── Manual Scan ──────────────────────────────────────────────────────
  const captureCard = useCallback(async () => {
    const signal = cameraSessionRef.current?.signal;
    if (!session?.user?.id || !signal || !cameraReady || isAutoScanningRef.current) return;
    isAutoScanningRef.current = true;
    setAutoScanBusy(true);
    setCameraNotice("");

    try {
      const capture = await captureBestFrame(MANUAL_FRAME_COUNT, signal, "manual");
      if (signal.aborted || document.hidden) return;
      if (!capture.ok) {
        setCameraNotice(capture.message);
        return;
      }
      releaseCamera();
      setCameraReady(false);
      setState("processing");
      await processScanRequest(capture, signal, false);
    } finally {
      if (!signal.aborted) {
        isAutoScanningRef.current = false;
        setAutoScanBusy(false);
      }
    }
  }, [session, cameraReady, captureBestFrame, releaseCamera, processScanRequest]);

  // ─── Live Metrics Loop (Phase 4.5 · Commit 1) ─────────────────────────
  // Runs the analysis engine while the camera is live; tears it down when
  // scanning stops, the camera isn't ready, or the component unmounts. The
  // engine itself also self-pauses when the tab is hidden. Inert for now.
  useEffect(() => {
    if (state !== "scanning" || !cameraReady) return;
    const video = videoRef.current;
    if (!video) return;
    const engine = (liveMetricsRef.current ??= new LiveMetricsController());
    // Analyse the guide-box ROI (Phase 5.2.5) so readiness judges the same
    // pixels the capture gate will — full frame only when ROI is unavailable.
    engine.start(video, computeRoiForCapture, RECTIFY_CARD ? () => computeRoiForCapture(0) : undefined);
    return () => engine.stop();
  }, [state, cameraReady, computeRoiForCapture]);

  // ─── Smart Auto-Capture Loop (Phase 4.5 · Commit 4) ───────────────────
  // Replaces the fixed 4s timer for auto-scan (both Auto and Bulk). Fires only
  // when a frame has been "ready" (evaluateReadiness — the SAME policy the
  // guidance chip uses) for a short dwell, and skips a card still in frame via
  // 8×8 aHash dedup.
  useEffect(() => {
    if (state !== "scanning" || !isAutoScan || !cameraReady || bulkLimitReached) return;

    const machine = (smartMachineRef.current ??= new SmartCaptureMachine());
    machine.restart();
    const hashCanvas = (aHashCanvasRef.current ??= document.createElement("canvas"));

    let raf = 0;
    let lastTick = 0;
    let cancelled = false;

    // ─── TEMP DIAG (Phase 4.5 auto/bulk stall debug) ──────────────────────
    // Flag-gated (dev, NEXT_PUBLIC_SMART_DIAG, or ?diag=1 — see
    // isSmartDiagEnabled), behavior-preserving. Traces exactly where the
    // auto/bulk pipeline stops: readiness state + reason, raw metric values,
    // the stability timer (start/reset/complete), every SmartCapture state
    // transition, duplicate-detection skips, the captureBestFrame() call, and
    // whether processScanRequest() is reached. Remove once root-caused.
    const SMART_DIAG = smartDiagEnabled;
    let lastDiagAt = 0;      // throttle for the idle ~1Hz state line
    let lastDwellLogAt = 0;  // throttle for candidate-state dwell progress
    let dwellStartAt = 0;    // wall-clock when the stability dwell began
    let prevReadyCode = "";  // last readiness code, to log only on change

    // TEMP DIAG — structured event collector for phone export. Dev-only: every
    // rec() call sits behind SMART_DIAG, so nothing is buffered in production.
    const diagMode = isBulkMode ? "bulk" : "auto";
    const diagThresholds = { motion: LIVE_THRESHOLDS.maxMotion, dwellMs: STABILITY_DWELL_MS };
    const metricsOf = (
      mm: { sharpness: number; brightness: number; glare: number; motion: number } | null
    ) =>
      mm
        ? { sharpness: mm.sharpness, brightness: mm.brightness, glare: mm.glare, motion: mm.motion }
        : { sharpness: null, brightness: null, glare: null, motion: null };
    const rec = (event: string, extra: Record<string, unknown> = {}) =>
      smartDiag.record({ event, mode: diagMode, thresholds: diagThresholds, ...extra });

    if (SMART_DIAG) {
      smartDiag.startSession();
      rec("session_start", { detail: `mode=${diagMode}` });
      console.log(
        `[SmartCapture] loop initialized (mode=${diagMode}) — waiting for readiness`
      );
    }

    const runCapture = async (decisionHash: AHash | null, signal: AbortSignal) => {
      setAutoScanBusy(true);
      // Whether this attempt actually identified a card. Drives the dedup-hash
      // commit in settle(): a failed attempt (rejected frame, server error, no
      // card found) leaves dedup memory untouched so the SAME scene can retry —
      // committing on failure was the bulk-mode dead stall (Phase 5.2.5).
      let identified = false;
      let frameHash = decisionHash;
      try {
        if (SMART_DIAG) {
          console.log("[SmartCapture] → captureBestFrame() called");
          rec("capture_best_frame_called");
        }
        const capture = await captureBestFrame(AUTO_FRAME_COUNT, signal, "smart");
        if (signal.aborted || document.hidden) return;
        if (SMART_DIAG) {
          console.log(
            capture.ok
              ? "[SmartCapture] capture OK → processScanRequest() (OCR dispatch)"
              : `[SmartCapture] capture REJECTED by quality gate: ${capture.reason} — retrying`
          );
          rec("capture_result", {
            detail: capture.ok ? "ok" : `rejected:${capture.reason}`,
            reason: capture.ok ? undefined : capture.reason,
          });
        }
        if (capture.ok) {
          frameHash = capture.frameHash ?? decisionHash;
          if (SMART_DIAG) rec("ocr_dispatch", { detail: "processScanRequest reached" });
          identified = await processScanRequest(capture, signal, true);
        } else {
          reportAutoSkip(capture.message);
        }
        if (SMART_DIAG) rec("attempt_outcome", { detail: identified ? "identified" : "not-identified" });
      } finally {
        // Release the persistent lock BEFORE settling so a re-subscribed loop
        // can resume cleanly.
        if (!signal.aborted) {
          isAutoScanningRef.current = false;
          setAutoScanBusy(false);
          machine.settle(performance.now(), frameHash, identified);
        }
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - lastTick < SMART_TICK_MS) return;
      lastTick = now;
      // isAutoScanningRef is a PERSISTENT lock (survives effect re-subscribes,
      // unlike machine.state which reset() clears) — it's what prevents a
      // second, overlapping OCR call if the effect re-runs mid-capture (e.g.
      // the user taps a game filter while a scan is in flight).
      const signal = cameraSessionRef.current?.signal;
      if (cancelled || !signal || signal.aborted || document.hidden || now < autoRetryAtRef.current ||
          isAutoScanningRef.current || machine.state === "capturing") return;

      const m = liveMetricsRef.current?.getLatest() ?? null;
      const fresh = !!m && now - m.at <= SMART_STALE_MS;
      // Motion hysteresis: if a dwell is already counting down (state
      // "candidate"), evaluate motion against the relaxed EXIT ceiling so
      // handheld-webcam jitter in the 10–16 band can't reset it. This only
      // READS the machine's existing state — it doesn't alter the state flow.
      const holding = machine.state === "candidate";
      const rd = fresh ? evaluateReadiness(m!, LIVE_THRESHOLDS, holding) : null;
      const ready = !!rd && rd.ready;

      // Widened to string so the diag transition compare below isn't narrowed
      // away by the "capturing" guard above (machine.step may advance state).
      const before: string = machine.state;
      // Hash the guide-box ROI, not the full frame — the static background
      // otherwise dominates the 64 cells and different cards hash near-alike.
      const result = machine.step(now, ready, () =>
        videoRef.current
          ? computeAverageHash(videoRef.current, hashCanvas, computeRoiForCapture())
          : null
      );

      // Duplicate gate fired: same card judged still in frame, capture skipped.
      // Made visible regardless of the diag flag — silence here is what used to
      // read as "bulk scanner died".
      if (before === "candidate" && machine.state === "cooldown") {
        reportAutoSkip("Card already scanned — swap in the next card");
      }

      // TEMP DIAG — narrate readiness, the stability dwell, and transitions.
      if (SMART_DIAG) {
        const after: string = machine.state;
        const readyCode = !m ? "no-metrics" : !fresh ? "stale-metrics" : rd!.code;
        const metrics = m
          ? `sharp=${m.sharpness.toFixed(1)} bright=${m.brightness.toFixed(1)} glare=${(m.glare * 100).toFixed(1)}% motion=${m.motion.toFixed(2)}`
          : "sharp=— bright=— glare=— motion=—";

        const metricsObj = metricsOf(m);

        // (1) Full readiness evaluation — logged only when the state CHANGES.
        if (readyCode !== prevReadyCode) {
          prevReadyCode = readyCode;
          const detail =
            rd && !rd.ready ? `${rd.debug.metric}=${rd.debug.value.toFixed(2)} (thr ${rd.debug.threshold})`
            : !m ? "no sample yet"
            : !fresh ? `sample age=${Math.round(now - m.at)}ms > ${SMART_STALE_MS}ms`
            : "all checks passed";
          console.log(
            `[Readiness] ready=${ready} reason=${readyCode} · ${detail} · ${metrics}`
          );
          rec("readiness_change", {
            ready,
            reason: readyCode,
            detail,
            metrics: metricsObj,
          });
        }

        // (2) State transitions — interpreted in stability-timer terms.
        if (after !== before) {
          if (before === "scanning" && after === "candidate") dwellStartAt = now;
          const elapsed = Math.round(now - dwellStartAt);
          const note =
            before === "scanning" && after === "candidate" ? "stability timer STARTED"
            : before === "candidate" && after === "scanning" ? `stability timer RESET after ${elapsed}ms/${STABILITY_DWELL_MS}ms (lost readiness)`
            : before === "candidate" && after === "capturing" ? `stability timer COMPLETE ${elapsed}ms/${STABILITY_DWELL_MS}ms → capture`
            : before === "candidate" && after === "cooldown" ? "DUPLICATE detected (aHash) → capture BLOCKED, cooldown"
            : before === "cooldown" && after === "scanning" ? "cooldown ended → re-armed"
            : "";
          console.log(`[SmartCapture] ${before} → ${after}${note ? ` · ${note}` : ""}`);

          // Map each transition to a named diagnostic event.
          const transitionEvent =
            before === "scanning" && after === "candidate" ? "candidate_started"
            : before === "candidate" && after === "scanning" ? "candidate_reset"
            : before === "candidate" && after === "capturing" ? "dwell_complete"
            : before === "candidate" && after === "cooldown" ? "duplicate_blocked"
            : before === "cooldown" && after === "scanning" ? "cooldown_end"
            : "state_change";
          rec(transitionEvent, {
            reason: after === "scanning" && before === "candidate" ? rd?.debug.metric ?? readyCode : readyCode,
            ready,
            metrics: metricsObj,
            dwellMs: before === "candidate" ? elapsed : undefined,
            requiredDwellMs: STABILITY_DWELL_MS,
            detail:
              transitionEvent === "duplicate_blocked"
                ? `${before} -> ${after} · hamming=${machine.lastDuplicateDistance ?? "?"} (max ${DUP_HAMMING_MAX})`
                : `${before} -> ${after}`,
          });
        }
        // (3) Dwell progress while waiting out the stability timer (~8Hz).
        else if (machine.state === "candidate" && now - lastDwellLogAt >= 120) {
          lastDwellLogAt = now;
          const elapsed = Math.round(now - dwellStartAt);
          console.log(
            `[SmartCapture] candidate · elapsed=${elapsed}ms / ${STABILITY_DWELL_MS}ms · ${metrics}`
          );
          rec("dwell_progress", {
            ready,
            reason: readyCode,
            metrics: metricsObj,
            dwellMs: elapsed,
            requiredDwellMs: STABILITY_DWELL_MS,
          });
        }
        // (4) Idle heartbeat (~1Hz) while not yet armed — shows why not ready.
        else if (machine.state !== "candidate" && now - lastDiagAt >= 1000) {
          lastDiagAt = now;
          console.log(`[SmartCapture] state=${machine.state} · reason=${readyCode} · ${metrics}`);
          rec("heartbeat", {
            ready,
            reason: readyCode,
            metrics: metricsObj,
            detail: `state=${machine.state}`,
          });
        }
      }

      if (result.action === "capture") {
        if (SMART_DIAG) rec("capture_triggered", { detail: "machine action=capture" });
        isAutoScanningRef.current = true;
        void runCapture(result.hash, signal);
      }
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
    // smartDiagEnabled resolves once right after mount (while the scanner is
    // still idle), so including it never re-subscribes a live scanning loop.
  }, [state, isAutoScan, cameraReady, smartDiagEnabled, captureBestFrame, processScanRequest, computeRoiForCapture, reportAutoSkip, isBulkMode, bulkLimitReached]);

  // ─── Reset / Add to Collection ────────────────────────────────────────
  const resetScan = useCallback(() => {
    smartMachineRef.current?.reset();
    lastBulkAddRef.current = null;
    setBulkSaveStarted(false);
    setScanResult(null);
    setErrorMessage("");
    setErrorStage(null);
    setAddSuccess(false);
    setAddNotice("");
    setPostAddArchive(null);
    setBulkQueue([]);
    setDisambiguationCandidates([]);
    setDisambiguationCardName("");
    setDisambiguationScanId(null);
    startCamera();
  }, [startCamera]);

  // ─── Leave disambiguation WITHOUT touching the bulk queue ─────────────
  // resetScan() wipes bulkQueue by design (it's "start over"), which made both
  // disambiguation exits in a bulk session destroy every card already scanned:
  // picking an artwork restarted the camera blind (a failed restart stranded a
  // blank panel), and "None of these" called resetScan outright. This clears
  // ONLY the disambiguation state, then resumes scanning — and if the camera
  // won't come back, falls through to the bulk review so the queue stays
  // visible instead of vanishing.
  const resumeAfterDisambiguation = useCallback(async () => {
    setDisambiguationCandidates([]);
    setDisambiguationCardName("");
    setDisambiguationScanId(null);
    const cameraUp = await startCamera();
    if (!cameraUp) {
      setState(bulkQueue.length > 0 ? "bulk-review" : "idle");
    }
  }, [startCamera, bulkQueue.length]);

  // ─── Handle user selecting a specific variant from disambiguation ─────
  const handleSelectCandidate = async (candidate: DisambiguationCandidate) => {
    setAddNotice("");
    setIsAdding(true);
    try {
      // Identifiers only — the server re-fetches the card from its source
      // database; nothing else in the candidate object is trusted or needed.
      const res = await fetch("/api/scanner/save-selection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          externalId: candidate.externalId,
          game: candidate.game,
          scanId: disambiguationScanId ?? undefined,
        }),
      });
      // Phase 5.13C: the server now distinguishes "the source wouldn't confirm
      // your pick" (503) from "that card isn't there" (404), and says which
      // source went quiet. This used to throw away the response body and alert a
      // flat "Failed to save your selection", so even a perfectly honest server
      // message died here. The grid stays up either way — the retry that can
      // actually succeed is the save, so leave the user standing on it.
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || "Failed to save your selection. Please try again.");
      }
      const json = await res.json();
      const card = json.data as SavedCard;

      if (isBulkMode) {
        lastBulkAddRef.current = card.id;
        setBulkQueue((prev) => prev.length < MAX_BULK_SIZE ? [...prev, card] : prev);
        await resumeAfterDisambiguation();
      } else {
        setScanResult(card);
        setState("result");
      }
    } catch (error) {
      setAddNotice(error instanceof Error ? error.message : "Failed to save your selection. Please try again.");
    } finally {
      setIsAdding(false);
    }
  };

  const handleAddToCollection = async () => {
    if (!session?.user?.id || !scanResult?.id) return;
    setIsAdding(true);
    setAddNotice("");
    try {
      const store = pendingStore();
      const result = await store.save(
        session.user.id,
        { kind: "single", payload: { cardId: scanResult.id, scanId: scanResult.historyId } },
        undefined, undefined,
        (operation, available) => { setPendingWrite(operation); setStorageAvailable(available); },
      );
      setPendingWrite(store.load(session.user.id));
      setStorageAvailable(store.storageAvailable);
      if (result.outcome !== "success") {
        setAddNotice(result.message);
        return;
      }
      setPostAddArchive(result.archive);
      setAddSuccess(true);
    } finally {
      setIsAdding(false);
    }
  };

  // ─── "Not this card" — reject an auto-accepted match ──────────────────────
  // The counterpart to Add to Collection on the review screen. Until this
  // existed, a collector who disagreed with an auto-accept had only "Scan Next",
  // which is indistinguishable from walking away — so the accuracy of every
  // auto-accepting method was unmeasurable in production.
  //
  // Best-effort by design: the record is observational, so a failed POST must
  // not trap the collector on a card they've already told us is wrong. Either
  // way they end up rescanning, which is what they wanted.
  const handleRejectMatch = async () => {
    const scanId = scanResult?.historyId;
    setIsRejecting(true);
    try {
      if (scanId) {
        // Only the scan id: WHICH printing was rejected is already on that
        // scan's telemetry as acceptedExternalId, written server-side when the
        // decision was made. Re-sending it from the client would let the client
        // assert a fact the server already knows better.
        await fetch("/api/scanner/reject-match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scanId, game: scanResult?.game }),
        });
      }
    } catch (error) {
      console.error("Failed to record match rejection:", error);
    } finally {
      setIsRejecting(false);
      resetScan();
    }
  };

  const handleAddBulkToCollection = async () => {
    if (!session?.user?.id || bulkQueue.length === 0) return;
    setIsAdding(true);
    setBulkSaveStarted(true);
    setAddNotice("");
    try {
      const store = pendingStore();
      const result = await store.save(
        session.user.id,
        { kind: "bulk", payload: { cardIds: bulkQueue.map((card) => card.id) } },
        undefined, undefined,
        (operation, available) => { setPendingWrite(operation); setStorageAvailable(available); },
      );
      setPendingWrite(store.load(session.user.id));
      setStorageAvailable(store.storageAvailable);
      if (result.outcome !== "success") {
        setAddNotice(result.message);
        return;
      }
      setPostAddArchive(result.archive);
      setAddSuccess(true);
    } finally {
      setIsAdding(false);
    }
  };

  const retryPendingWrite = async () => {
    if (!session?.user?.id || !pendingWrite) return;
    const operation = pendingWrite;
    const store = pendingStore();
    setIsAdding(true);
    setRecoveryNotice("");
    try {
      const result = await store.retry(session.user.id);
      setPendingWrite(store.load(session.user.id));
      setStorageAvailable(store.storageAvailable);
      if (!result) return;
      if (result.outcome === "success") {
        const matchesSingle = operation.kind === "single" && state === "result" &&
          scanResult?.id === operation.payload.cardId;
        const matchesBulk = operation.kind === "bulk" && state === "bulk-review" &&
          JSON.stringify(bulkQueue.map((card) => card.id)) === JSON.stringify(operation.payload.cardIds);
        if (matchesSingle || matchesBulk) {
          setPostAddArchive(result.archive);
          setAddSuccess(true);
        }
        setRecoveryNotice("Collection save confirmed. The receipt was reused if this request had already completed.");
      } else {
        setRecoveryNotice(result.message);
      }
    } finally {
      setIsAdding(false);
    }
  };

  const removeFromBulkQueue = (index: number) => {
    if (bulkSaveStarted) return;
    setBulkQueue((prev) => prev.filter((_, i) => i !== index));
    if (bulkQueue.length <= 1) {
      resetScan();
    }
  };

  // Skip notices only make sense over a live viewfinder.
  useEffect(() => {
    if (state !== "scanning") setAutoSkipNotice(null);
  }, [state]);

  // Bulk catch confirmation self-clears. Keyed on `at` so a rapid second catch
  // restarts the window rather than inheriting the first one's remaining time.
  useEffect(() => {
    if (!bulkCatch) return;
    const id = setTimeout(() => setBulkCatch(null), 1400);
    return () => clearTimeout(id);
  }, [bulkCatch]);

  // Confirmation for a single (non-bulk) identification, fired as the result
  // state mounts so the chime lands with the foil hairline and the card's
  // scale-settle. Bulk fires its own per-card confirmation at the point of
  // queueing. Failures are deliberately silent — a failed scan must not sound
  // like a win.
  useEffect(() => {
    if (state === "result") {
      confirmationTick();
      playScanChime();
    }
  }, [state]);

  // Cleanup on unmount
  useEffect(() => {
    const onPageHide = () => {
      if (!streamRef.current && !cameraStartingRef.current && !isAutoScanningRef.current) return;
      cancelCameraSession();
      setCameraReady(false);
      setCameraStarting(false);
      setAutoScanBusy(false);
      setState((current) => current === "processing" ? "idle" : current);
      setCameraNotice("The camera session ended. Restart the camera to continue.");
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      cancelCameraSession();
      if (autoSkipTimerRef.current) clearTimeout(autoSkipTimerRef.current);
    };
  }, [cancelCameraSession]);

  // ─── Render ───────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full">
      <canvas ref={canvasRef} className="hidden" />
      {cameraNotice && (
        <p role="status" className="mx-4 my-2 rounded-lg border border-brass/30 bg-card px-3 py-2 text-sm text-foreground">
          {cameraNotice}
        </p>
      )}
      {addNotice && (
        <p role="status" className="mx-4 my-2 rounded-lg border border-brass/30 bg-card px-3 py-2 text-sm text-foreground">
          {addNotice}
        </p>
      )}

      {/* The visible processing state is deliberately wordless, so this is the
          only place the scan's state is stated in words. Screen readers can
          afford to be more explicit than the UI. `polite` so it never
          interrupts, and it holds one short sentence rather than the running
          commentary the old cycling status line produced. */}
      <p className="sr-only" role="status" aria-live="polite">
        {state === "processing"
          ? "Scanning card"
          : state === "result" && scanResult
            ? `Card identified: ${scanResult.name}`
            : state === "error"
              ? `Scan failed. ${errorMessage}`
              : bulkCatch
                ? `Card identified: ${bulkCatch.name}`
                : ""}
      </p>

      {/* TEMPORARY flag-gated diagnostics export (Phase 4.5 auto/bulk debug):
          dev, NEXT_PUBLIC_SMART_DIAG=true, or ?diag=1. Fixed so it's tappable
          from the phone in any scan state. Remove with the SmartCapture
          diagnostics cleanup. */}
      {smartDiagEnabled && (
        <button
          type="button"
          onClick={() => smartDiag.export()}
          className={cn(
            "fixed right-3 z-50 rounded-full border border-emerald-400/40 bg-black/80 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-300 shadow-lg backdrop-blur active:scale-95",
            state === "scanning" ? "bottom-40" : "bottom-20 md:bottom-3"
          )}
          title="Download aura-smartcapture-debug.json"
        >
          ⤓ Export SmartCapture Diag
        </button>
      )}

      {/* Header — hidden while the camera is live so the scan view is immersive
          and the capture controls always fit within the visible viewport. */}
      {state !== "scanning" && (
        <div className="p-4 sm:p-6 border-b border-border flex justify-between items-center">
          <div>
            <h1 className="tool-title">Scanner</h1>
            <p className="text-sm text-muted-foreground mt-1">Identify a card and enter it into your archive.</p>
          </div>
          <SoundToggle sound={scanSound} onChange={setScanSound} />
        </div>
      )}

      {(pendingWrite || storageAvailable === false || storageRecoveryProblem || recoveryNotice) && (
        <div className="mx-4 mt-3 rounded-lg border border-emerald-300/40 bg-amber-500/10 p-3 text-sm" role="status">
          {pendingWrite && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>A {pendingWrite.kind === "bulk" ? `${pendingWrite.payload.cardIds.length}-card batch` : "card"} save is awaiting confirmation. Retry this exact save before adding another card.</p>
              <Button type="button" size="sm" disabled={isAdding} onClick={retryPendingWrite}>
                {isAdding ? "Checking save..." : "Retry pending save"}
              </Button>
            </div>
          )}
          {storageAvailable === false && <p>Tab storage is unavailable. Keep this tab open while retrying; after a reload, check your collection before adding again.</p>}
          {storageRecoveryProblem && <p>A previous pending save could not be recovered. Check your collection before adding again.</p>}
          {recoveryNotice && <p>{recoveryNotice}</p>}
        </div>
      )}

      <div className="flex-1 p-2 sm:p-6 flex flex-col min-h-0">
        <div className="max-w-2xl w-full mx-auto flex-1 flex flex-col h-full">
          <AnimatePresence mode="wait">
            
            {/* ── IDLE STATE ── */}
            {state === "idle" && (
              <motion.div key="idle" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
                {/* min-h-full centers this intro when it fits and lets it scroll
                    WITHIN this bounded region (which sits above the bottom nav)
                    on very short viewports — so the "Open Camera" button is
                    always reachable without dragging the whole page, which also
                    avoids the mobile-Safari toolbar collapse/relayout on release. */}
                <div className="min-h-full flex flex-col items-center justify-center py-6">
                {/* Empty archive slot — the card is the object being captured.
                    The outer .card-frame keeps the 63:88 aspect untouched: it is
                    the same geometry the live viewfinder guide uses for ROI
                    capture, so only what's drawn INSIDE it changes here. */}
                <div className={cn("card-frame border border-border bg-card mb-5 relative", SCAN_FRAME_W)}>
                  {/* Corner-bracket reticle — echoes the gold brackets on the
                      live guide frame (see the scanning state) so idle and
                      active read as the same instrument. */}
                  <div className="absolute inset-3">
                    <div className="absolute top-0 left-0 h-4 w-4 border-t border-l border-brass" />
                    <div className="absolute top-0 right-0 h-4 w-4 border-t border-r border-brass" />
                    <div className="absolute bottom-0 left-0 h-4 w-4 border-b border-l border-brass" />
                    <div className="absolute bottom-0 right-0 h-4 w-4 border-b border-r border-brass" />
                  </div>
                  {/* Focus reticle — drawn hairline, not a filled camera glyph. */}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <svg
                      viewBox="0 0 32 32"
                      className="h-7 w-7 text-muted-foreground/35"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1"
                      aria-hidden="true"
                    >
                      <circle cx="16" cy="16" r="6.5" />
                      <path d="M16 4v4.5M16 23.5V28M4 16h4.5M23.5 16H28" strokeLinecap="round" />
                    </svg>
                  </div>
                </div>
                <h2 className="font-bold text-xl">Ready to scan</h2>
                {/* Foil rule — this state's single foil moment. (The result state
                    carries its own; the two are mutually exclusive.) */}
                <div className="foil-edge h-px w-16 my-3" />

                <div className="flex flex-wrap items-center justify-center gap-2 mb-6 mt-4">
                  {["All", "Pokemon", "MTG", "Yugioh"].map((g) => {
                    const label = g === "Pokemon" ? "Pokémon" : g === "MTG" ? "Magic (MTG)" : g === "Yugioh" ? "Yu-Gi-Oh!" : g;
                    const isActive = selectedGame === g;
                    return (
                      <Button
                        key={g}
                        variant={isActive ? "secondary" : "outline"}
                        size="sm"
                        onClick={() => setSelectedGame(g)}
                        className={cn(
                          "rounded-full px-4 font-medium transition-all border",
                          isActive
                            ? "bg-brass/15 text-foreground border-brass font-semibold"
                            : "text-muted-foreground border-border/60 hover:bg-muted hover:text-foreground"
                        )}
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
                <Button
                  onClick={() => void startCamera()}
                  disabled={cameraStarting}
                  className="h-12 px-8 font-semibold text-base w-full max-w-xs bg-primary text-primary-foreground hover:bg-primary/90 border-0"
                >
                  <Camera className="h-5 w-5 mr-2" /> {cameraStarting ? "Opening Camera…" : "Open Camera"}
                </Button>
                <label className="mt-3 cursor-pointer text-sm underline underline-offset-4 text-muted-foreground hover:text-foreground">
                  Submit a card image
                  <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void submitImage(file);
                  }} />
                </label>
                {LOCAL_FIXTURES && (
                  <div className="mt-4 rounded-lg border border-emerald-300/40 p-3 text-center text-xs max-w-sm">
                    <p className="font-semibold">Local samples · synthetic cards</p>
                    <p className="mt-1 text-muted-foreground">Exercise review and collection saves without live recognition or market data.</p>
                    <div className="mt-2 flex flex-wrap justify-center gap-2">
                      {(["MTG", "POKEMON", "YUGIOH"] as const).map((game) => (
                        <Button key={game} type="button" variant="outline" size="sm" onClick={() => void submitLocalFixture(game)}>
                          {game === "MTG" ? "Magic" : game === "POKEMON" ? "Pokémon" : "Yu-Gi-Oh!"}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                </div>
              </motion.div>
            )}

            {/* ── SCANNING STATE ── */}
            {state === "scanning" && (
              <motion.div key="scanning" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="flex-1 flex flex-col h-full min-h-0">
                <div className="relative rounded-xl overflow-hidden border border-border bg-card flex-1 flex flex-col h-full min-h-0">

                  {/* Status Indicators */}
                  <div className="absolute top-4 left-4 z-10 flex flex-col gap-2">
                    {isAutoScan && !isBulkMode && (
                      <div className="flex items-center gap-2 bg-black/70 text-white px-3 py-1.5 rounded-full font-mono text-[11px] uppercase tracking-wide border border-white/15">
                        <div className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" /> Auto
                      </div>
                    )}
                    {isBulkMode && (
                      <div className="flex items-center gap-2 bg-black/70 text-white px-3 py-1.5 rounded-full font-mono text-[11px] uppercase tracking-wide border border-white/15">
                        <Layers className="h-3 w-3 text-brass" /> Bulk · {bulkQueue.length}
                      </div>
                    )}
                  </div>

                  {/* Live capture guidance (Phase 4.5 · Commit 3) — one chip,
                      isolated so live updates don't re-render this page. */}
                  <CaptureGuidance controllerRef={liveMetricsRef} />

                  {/* Skip notice (Phase 5.2.5) — why the last auto/bulk attempt
                      didn't queue a card. Quiet and self-fading; the loop keeps
                      running. Auto modes only — manual failures use the full
                      error state. */}
                  {isAutoScan && autoSkipNotice && (
                    <div className="pointer-events-none absolute left-1/2 top-14 z-10 -translate-x-1/2">
                      <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-3 py-1 text-[11px] font-medium text-emerald-200/90 shadow-lg backdrop-blur-sm">
                        {autoSkipNotice.message}
                        {autoSkipNotice.count > 1 && <span className="font-mono text-emerald-200/60">×{autoSkipNotice.count}</span>}
                      </div>
                    </div>
                  )}

                  {/* TEMPORARY dev-only live-metrics HUD (Phase 4.5 calibration). */}
                  {process.env.NODE_ENV === "development" && (
                    <LiveMetricsDebugOverlay controllerRef={liveMetricsRef} />
                  )}

                  {/* Camera Quick Restart + sound. Sound is repeated here because
                      the page header is hidden while the camera is live, and bulk
                      mode — where the chime repeats most — never leaves this view. */}
                  <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
                    <SoundToggle sound={scanSound} onChange={setScanSound} overlay />
                    <Button
                      variant="outline"
                      size="icon"
                      disabled={cameraStarting}
                      onClick={() => void startCamera(cameraFacing === "environment" ? "user" : "environment")}
                      className="rounded-full h-10 w-10 bg-black/60 border-white/10 hover:bg-white/20 text-white"
                      aria-label={cameraFacing === "environment" ? "Use front camera" : "Use rear camera"}
                    >
                      <SwitchCamera className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline" 
                      size="icon" 
                      onClick={() => void startCamera()}
                      disabled={cameraStarting}
                      className="rounded-full h-10 w-10 bg-black/60 backdrop-blur-sm border-white/10 hover:bg-white/20 text-white transition-all shadow-md shrink-0 flex items-center justify-center"
                      title="Restart Camera"
                      aria-label="Restart camera"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  </div>

                  {/* Recently Scanned Mini-tray (Bulk Mode) */}
                  {isBulkMode && bulkQueue.length > 0 && (
                    <div className="absolute right-4 top-4 bottom-24 w-16 z-10 flex flex-col items-center gap-2 overflow-hidden justify-end pb-2 pointer-events-none">
                      <AnimatePresence>
                        {bulkQueue.slice(-3).map((card, i) => (
                          <motion.div 
                            key={`${card.id}-${i}`}
                            initial={{ opacity: 0, x: 20, scale: 0.8 }}
                            animate={{ opacity: 1, x: 0, scale: 1 }}
                            exit={{ opacity: 0, x: 20 }}
                            className="w-12 h-16 rounded-md overflow-hidden border border-brass shadow-md bg-black/50"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={card.thumbnailUrl || card.imageUrl || undefined} alt="Card" className="w-full h-full object-cover" />
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </div>
                  )}

                  <div className="flex-1 min-h-0 bg-black relative">
                    <video 
                      ref={videoRefCallback} 
                      autoPlay 
                      playsInline 
                      muted
                      onPlaying={(e) => {
                        if (streamRef.current && e.currentTarget.srcObject === streamRef.current) {
                          setCameraReady(true);
                          setCameraNotice("");
                        }
                      }}
                      onWaiting={() => setCameraReady(false)}
                      onPause={() => setCameraReady(false)}
                      className="w-full h-full object-cover" 
                    />

                    <div className="absolute inset-0 flex items-center justify-center">
                      {/* Guide frame at true trading-card proportions. Aspect kept
                          identical to before — this box drives ROI capture. */}
                      <div ref={guideRef} className={cn("relative aspect-[2.5/3.5] border border-emerald-300/20 rounded-lg transition-all duration-1000", GUIDE_W)}>
                        <div className="absolute -top-px -left-px w-8 h-8 border-t-2 border-l-2 rounded-tl-lg border-emerald-300 shadow-[0_0_12px_rgba(141,234,205,0.7)]" />
                        <div className="absolute -top-px -right-px w-8 h-8 border-t-2 border-r-2 rounded-tr-lg border-emerald-300 shadow-[0_0_12px_rgba(141,234,205,0.7)]" />
                        <div className="absolute -bottom-px -left-px w-8 h-8 border-b-2 border-l-2 rounded-bl-lg border-emerald-300 shadow-[0_0_12px_rgba(141,234,205,0.7)]" />
                        <div className="absolute -bottom-px -right-px w-8 h-8 border-b-2 border-r-2 rounded-br-lg border-emerald-300 shadow-[0_0_12px_rgba(141,234,205,0.7)]" />

                        {isAutoScan && (
                          // Own overflow-hidden layer, separate from the guide frame
                          // itself: the corner brackets above bleed OUTSIDE this box
                          // on purpose (-top-px/-left-px), so clipping had to be
                          // scoped to just the laser band, not the whole frame.
                          <div className="absolute inset-0 overflow-hidden rounded-lg">
                            <div className="vault-laser absolute left-0 right-0 h-16 sm:h-20 animate-scan-line" />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bulk catch confirmation — names the card that just entered
                        the queue so a fast run reads as a series of individual
                        captures rather than a blur. Anchored inside the video
                        region (not the outer panel) so it clears the game-filter
                        row and capture controls below. Non-blocking and
                        pointer-transparent: the queue advances on its own
                        schedule whether this is showing or not. */}
                    <AnimatePresence>
                      {isBulkMode && bulkCatch && (
                        <motion.div
                          key={bulkCatch.at}
                          initial={{ opacity: 0, y: 8, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6, scale: 0.98 }}
                          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                          className="pointer-events-none absolute left-1/2 bottom-5 z-10 -translate-x-1/2"
                        >
                          <div className="flex max-w-[80vw] items-center gap-2 rounded-full border border-brass/60 bg-black/75 px-3 py-1.5 shadow-lg backdrop-blur-sm">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-brass" />
                            <span className="truncate text-[12px] font-medium text-white">{bulkCatch.name}</span>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <div className="px-4 pt-3 pb-1 bg-card border-t border-border flex items-center justify-center gap-2">
                    {["All", "Pokemon", "MTG", "Yugioh"].map((g) => {
                      const label = g === "Pokemon" ? "Pokémon" : g === "MTG" ? "Magic" : g === "Yugioh" ? "Yu-Gi-Oh!" : g;
                      return (
                        <Button
                          key={g}
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedGame(g)}
                          disabled={autoScanBusy}
                          aria-pressed={selectedGame === g}
                          className={cn(
                            "rounded-full h-8 px-4 text-xs font-semibold transition-all border",
                            selectedGame === g
                              ? "bg-secondary text-foreground border-brass/50"
                              : "text-muted-foreground border-transparent hover:bg-muted"
                          )}
                        >
                          {label}
                        </Button>
                      );
                    })}
                  </div>

                  {/* Camera Controls */}
                  <div className="p-4 pt-2 flex items-center justify-between gap-4 bg-card">
                    <Button variant="outline" size="icon" onClick={stopCamera} aria-label={bulkQueue.length > 0 ? "Review scanned cards" : "Close camera"} className="rounded-full h-12 w-12 shrink-0 hover:bg-destructive hover:text-white hover:border-destructive transition-colors">
                      {isBulkMode && bulkQueue.length > 0 ? <Check className="h-5 w-5" /> : <X className="h-5 w-5" />}
                    </Button>

                    <div className="flex bg-secondary rounded-full p-1 border border-border overflow-hidden">
                      <Button
                        onClick={() => toggleScanMode("manual")}
                        disabled={autoScanBusy}
                        aria-pressed={!isAutoScan && !isBulkMode}
                        variant="ghost"
                        className={cn("rounded-full h-10 px-4 text-xs font-semibold transition-all", !isAutoScan && !isBulkMode ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                      >
                        Single
                      </Button>
                      <Button
                        onClick={() => toggleScanMode("auto")}
                        disabled={autoScanBusy}
                        aria-pressed={isAutoScan && !isBulkMode}
                        variant="ghost"
                        className={cn("rounded-full h-10 px-4 text-xs font-semibold transition-all", isAutoScan && !isBulkMode ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                      >
                        Auto
                      </Button>
                      <Button
                        onClick={() => toggleScanMode("bulk")}
                        disabled={autoScanBusy}
                        aria-pressed={isBulkMode}
                        variant="ghost"
                        className={cn("rounded-full h-10 px-4 text-xs font-semibold transition-all", isBulkMode ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                      >
                        Bulk
                      </Button>
                    </div>

                    {!isAutoScan ? (
                      <Button onClick={captureCard} disabled={!cameraReady || autoScanBusy} aria-label="Scan card" className="h-12 w-12 rounded-full shrink-0 ring-1 ring-border ring-offset-2 ring-offset-card disabled:opacity-40">
                        <Camera className="h-5 w-5" />
                      </Button>
                    ) : (
                      <div className="h-12 w-12 flex items-center justify-center shrink-0">
                        {autoScanBusy && <RefreshCw className="h-5 w-5 text-brass animate-spin" />}
                      </div>
                    )}
                  </div>
                </div>

                {isBulkMode && (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {bulkQueue.length > 0 && (
                      <Button variant="outline" disabled={autoScanBusy || bulkQueue.length >= MAX_BULK_SIZE} onClick={() => {
                        setBulkQueue((prev) => {
                          const last = prev.at(-1);
                          return last && prev.length < MAX_BULK_SIZE ? [...prev, last] : prev;
                        });
                      }}>
                        Add another copy
                      </Button>
                    )}
                    <Button
                      onClick={stopCamera}
                      className="w-full sm:w-auto min-w-[200px] h-12"
                      disabled={bulkQueue.length === 0}
                    >
                      Finish Bulk Scan ({bulkQueue.length} cards)
                    </Button>
                  </div>
                )}
              </motion.div>
            )}

            {/* ── PROCESSING STATE ── */}
            {state === "processing" && (
              <motion.div 
                key="processing"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                // Exit is faster than the framer default so the snap-to-full and
                // the handoff to the result never feel like added latency. The
                // bar's own exit rides this same window.
                exit={{ opacity: 0, y: -15, transition: { duration: SCAN_BAR_EXIT_MS / 1000 } }}
                transition={{ duration: 0.28 }}
                // flex-1 so this actually fills the scroll region and centres in
                // it. Without it the block sat at its natural height near the
                // top, stranding the frame above a screenful of dead space on a
                // tall phone.
                className="flex-1 min-h-0 flex flex-col items-center justify-center py-8"
              >
                {/* Card under examination. Same 63:88 .card-frame and the same
                    corner-bracket reticle as the idle slot — the brackets snap
                    INWARD on entry, so the transition from idle reads as a
                    viewfinder locking focus rather than a screen swap. */}
                {/* Frame and bar share one width container so the bar always
                    reads as the frame's own readout, at every viewport. */}
                <div className={cn("flex flex-col items-center", SCAN_FRAME_W)}>
                {/* Status badge — the vault's "still working" chip. Text rotates
                    (VaultScanPhaseLabel below carries the same discipline: it
                    never claims a real stage) so this only needs a fixed label. */}
                <div className="vault-glass mb-4 flex items-center gap-2 rounded-full px-3 py-1">
                  <span className="vault-badge-dot h-1.5 w-1.5 rounded-full bg-emerald-300" />
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-emerald-200">
                    Searching pattern
                  </span>
                </div>

                <div className="vault-ambient relative card-frame w-full border border-emerald-300/30 bg-card shadow-[0_0_24px_-4px_rgba(141,234,205,0.35)] mb-4 overflow-hidden">
                  <motion.div
                    className="absolute"
                    initial={{ top: 2, right: 2, bottom: 2, left: 2, opacity: 0.5 }}
                    animate={{ top: 12, right: 12, bottom: 12, left: 12, opacity: 1 }}
                    transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="absolute top-0 left-0 h-4 w-4 border-t border-l border-emerald-300 shadow-[0_0_10px_rgba(141,234,205,0.7)]" />
                    <div className="absolute top-0 right-0 h-4 w-4 border-t border-r border-emerald-300 shadow-[0_0_10px_rgba(141,234,205,0.7)]" />
                    <div className="absolute bottom-0 left-0 h-4 w-4 border-b border-l border-emerald-300 shadow-[0_0_10px_rgba(141,234,205,0.7)]" />
                    <div className="absolute bottom-0 right-0 h-4 w-4 border-b border-r border-emerald-300 shadow-[0_0_10px_rgba(141,234,205,0.7)]" />
                  </motion.div>

                  {/* Read-head: a tall gold band with a hot leading edge,
                      sweeping one direction on a loop. Purely decorative — it
                      reports that work is happening, never how far along. */}
                  <div className="vault-laser absolute left-0 right-0 h-28 animate-scan-sweep" />
                </div>

                <VaultScanPhaseLabel phases={VAULT_SCAN_PHASES} />

                {/* Everything a screen reader needs is in the live region at
                    the top of the scanner, which does not render visibly. */}
                <div className="mt-2 w-full">
                  <ScanProgressBar />
                </div>
                </div>
              </motion.div>
            )}

            {/* ── ERROR STATE ── */}
            {state === "error" && (
              <motion.div key="error" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="flex flex-col items-center justify-center py-16">
                <div className="w-20 h-20 rounded-xl bg-destructive/10 flex items-center justify-center mb-8 border border-destructive/20">
                  <AlertCircle className="h-8 w-8 text-destructive" />
                </div>
                {/* A card database that went quiet is not a failed scan (Phase
                    5.13B). "Scan failed" over a message that says "your image was
                    fine" tells the collector they did something wrong, when what
                    actually happened is that we couldn't reach a source. */}
                <h2 className="font-serif text-2xl mb-2">
                  {errorStage === "provider-unavailable" ? "Couldn't verify" : "Scan failed"}
                </h2>
                <p className="text-sm text-muted-foreground mb-2 max-w-xs text-center">{errorMessage}</p>
                {/* Failure stage (Phase 5.2.5) — names WHERE it failed, so a
                    field report is actionable instead of "it failed". */}
                {errorStage && (
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground/60 mb-6">
                    stage: {errorStage}
                  </p>
                )}
                {!errorStage && <div className="mb-4" />}
                <Button variant="outline" className="h-11 px-8 font-medium" onClick={resetScan}>
                  <RotateCcw className="h-4 w-4 mr-2" /> Try Again
                </Button>

                <ManualCardSearch />

                {/* A failed scan is the case Sentry cannot fully explain: the
                    stage says WHERE it broke, but only the person holding the
                    card can say what they were scanning and how often it has
                    happened. The stage travels with the report, so the two
                    halves land together. No scanId: a scan that failed before
                    its telemetry row was written has none, and inventing one
                    would attach the complaint to the wrong attempt. */}
                <ReportIssue
                  surface="error"
                  className="mt-6 w-full max-w-sm"
                  context={{
                    failureStage: errorStage,
                    game: selectedGame === "All" ? null : selectedGame,
                  }}
                />
              </motion.div>
            )}

            {/* ── DISAMBIGUATION STATE ── */}
            {state === "disambiguation" && disambiguationCandidates.length > 0 && (
              <motion.div
                key="disambiguation"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                {/* Header */}
                <div className="p-4 rounded-lg bg-card border border-border flex items-start gap-3">
                  <div className="shrink-0 mt-0.5">
                    <Scan className="h-4 w-4 text-brass" />
                  </div>
                  <div>
                    <p className="font-serif text-lg leading-snug">Choose a card match</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {reviewEvidenceNote ? "Review the local sample" : "Aura read"} &ldquo;<span className="font-medium text-foreground">{disambiguationCardName}</span>&rdquo;. Check the name and artwork, then select the matching card.
                    </p>
                    {reviewEvidenceNote && <p className="mt-2 text-xs text-amber-700 dark:text-emerald-200">{reviewEvidenceNote}</p>}
                    {scanEvidence.length > 0 && <p className="mt-2 text-xs text-muted-foreground">OCR observations: {scanEvidence.join(" · ")}. These readings may be wrong; compare the image and printed details before choosing.</p>}
                    {!reviewEvidenceNote && <p className="mt-2 text-xs text-muted-foreground">Aura could not verify an exact printing from the available evidence.</p>}
                  </div>
                </div>

                {/* Candidate Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[60vh] overflow-y-auto pr-1 custom-scrollbar">
                  {disambiguationCandidates.map((candidate, idx) => (
                    <motion.button
                      key={`${candidate.externalId}-${idx}`}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: idx * 0.04 }}
                      onClick={() => !isAdding && handleSelectCandidate(candidate)}
                      disabled={isAdding}
                      className={cn(
                        "group relative rounded-lg overflow-hidden border bg-card text-left transition-all duration-200",
                        "hover:border-brass/60 hover:shadow-md hover:-translate-y-0.5",
                        "focus:outline-none focus:ring-2 focus:ring-ring/50",
                        candidate.isBestMatch
                          ? "border-brass ring-1 ring-brass/40"
                          : "border-border",
                        isAdding && "opacity-50 cursor-not-allowed"
                      )}
                    >
                      {/* Suggested badge — vision's top pick */}
                      {candidate.isBestMatch && (
                        <div className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1 rounded-full bg-brass px-2 py-0.5 shadow-sm">
                          <span className="font-mono text-[9px] font-semibold uppercase tracking-wide text-white">Suggested</span>
                        </div>
                      )}
                      {/* Card Image */}
                      <div className="aspect-[2.5/3.5] w-full bg-muted overflow-hidden">
                        {candidate.thumbnailUrl || candidate.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={candidate.thumbnailUrl || candidate.imageUrl || undefined}
                            alt={candidate.name}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Sparkles className="h-8 w-8 text-muted-foreground/40" />
                          </div>
                        )}
                        {/* Hover overlay */}
                        <div className="absolute inset-0 bg-transparent group-hover:bg-black/10 transition-colors duration-200 flex items-center justify-center">
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity bg-brass rounded-full p-2 shadow-md">
                            <Check className="h-4 w-4 text-white" />
                          </div>
                        </div>
                      </div>

                      {/* Card Info */}
                      <div className="p-2">
                        <p className="text-[11px] font-semibold leading-tight line-clamp-2 text-foreground">{candidate.name}</p>
                        <p className="text-[10px] text-muted-foreground">{candidate.game === "YUGIOH" ? "Set unverified" : candidate.setName}</p>
                        {candidate.game !== "YUGIOH" && (candidate.setCode || candidate.collectorNumber) && (
                          <p className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                            {[
                              candidate.setCode ? candidate.setCode.toUpperCase() : null,
                              candidate.collectorNumber ? `#${candidate.collectorNumber}` : null,
                            ].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {candidate.game !== "YUGIOH" && candidate.rarity && (
                          <p className="mt-1 truncate text-[10px] text-muted-foreground">{candidate.rarity}</p>
                        )}
                      </div>
                    </motion.button>
                  ))}
                </div>

                <CandidatePrices candidates={disambiguationCandidates} />

                {/* In bulk, skipping this card must not discard the queue —
                    resume scanning with everything already identified intact. */}
                <Button
                  variant="outline"
                  className="w-full h-11"
                  onClick={isBulkMode ? resumeAfterDisambiguation : resetScan}
                  disabled={isAdding}
                >
                  <RotateCcw className="h-4 w-4 mr-2" /> None of these — Scan Again
                </Button>
                {!isBulkMode && <ManualCardSearch />}
              </motion.div>
            )}

            {/* ── RESULT STATE (Single Card) ── */}
            {state === "result" && scanResult && !isBulkMode && (
              <motion.div key="result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, y: -12 }} className="py-4 space-y-5">
                {/* Catalog entry caption */}
                <p className="text-center font-mono text-[11px] uppercase tracking-[0.2em] text-amber-500/80">
                  {scanResultCaption(scanResult.method)}
                </p>
                {scanEvidence.length > 0 && <p className="text-center text-xs text-muted-foreground">OCR observations: {scanEvidence.join(" · ")}. Compare these readings with the card before adding it.</p>}
                {reviewEvidenceNote && <p className="text-center text-xs text-amber-700 dark:text-emerald-200">{reviewEvidenceNote}</p>}

                {/* The card itself, entering the archive. The accent is a wash in
                    the card's OWN declared color — MTG mana identity, Pokémon
                    energy type — so every reveal differs because every card does.
                    Returns null for a card that declares no color (colorless MTG,
                    Trainer/Energy, Yu-Gi-Oh!), and the reveal stays flat: absence
                    of a color is never dressed up as one. */}
                <RevealPlate
                  name={scanResult.name}
                  imageUrl={scanResult.imageUrl}
                  accent={revealAccentHex(scanResult)}
                />

                {/* Foil rule — the screen's single foil moment. Now draws itself
                    out from the centre as the card settles, so the confirmation
                    lands as one gesture. Still the same one --foil element. */}
                <motion.div
                  initial={{ scaleX: 0, opacity: 0 }}
                  animate={{ scaleX: 1, opacity: 1 }}
                  transition={{ duration: 0.45, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="foil-edge h-px w-24 mx-auto" />

                {/* Catalog details — vault-glass drawer. Every field below is a
                    real value off scanResult; nothing here is invented for the
                    look (see the 2026-07-29 decision to drop the mockup's PSA
                    grade, which Aura has no basis to report). */}
                <div className="vault-glass rounded-2xl p-4">
                  <div className="text-center space-y-1">
                    <h3 className="font-bold text-xl sm:text-2xl leading-tight text-emerald-50">{scanResult.name}</h3>
                    <p className="text-sm text-neutral-400">
                      {scanResult.game === "YUGIOH"
                        ? "Set unverified"
                        : [scanResult.set, scanResult.collectorNumber && `#${scanResult.collectorNumber}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 py-2.5 border-y border-emerald-300/15 my-3 text-center text-xs">
                    <div className="bg-black/20 p-1.5 rounded-lg border border-emerald-300/10">
                      <span className="text-[9px] text-neutral-400 block font-mono uppercase tracking-wide">Game</span>
                      <span className="font-mono font-bold text-emerald-200">{scanResult.game}</span>
                    </div>
                    <div className="bg-black/20 p-1.5 rounded-lg border border-emerald-300/10">
                      <span className="text-[9px] text-neutral-400 block font-mono uppercase tracking-wide">Rarity</span>
                      <span className="font-mono font-bold text-emerald-200">
                        {scanResult.game === "YUGIOH" ? "Unverified" : scanResult.rarity?.replace(/_/g, " ") || "—"}
                      </span>
                    </div>
                  </div>

                  {/* Archive context (Phase 5 · Batch 2) — what this card means
                      in the user's own collection. One quiet catalog line. */}
                  {archiveCaption(scanResult.archive, scanResult.game !== "YUGIOH") && (
                    <p className="text-center font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-400">
                      {archiveCaption(scanResult.archive, scanResult.game !== "YUGIOH")}
                    </p>
                  )}
                </div>

                {/* "Not this card" is the only way a collector can tell us an
                    auto-accepted match was wrong. Without it, disagreement and
                    walking away leave identical traces, and the accuracy of
                    every auto-accepting method stays unmeasurable. Shown only
                    before an add — once the card is in the collection, the
                    honest correction is removing it, not relabelling the scan. */}
                {!addSuccess && (
                  <button
                    type="button"
                    onClick={handleRejectMatch}
                    disabled={isRejecting || isAdding}
                    className="w-full pt-2 text-center font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground disabled:opacity-50"
                  >
                    {isRejecting ? "Recording…" : "Not this card?"}
                  </button>
                )}

                {!addSuccess && !isAdding && !isRejecting && <ManualCardSearch />}

                {/* Sits beside "Not this card?" and does a different job. That
                    button is measured, structured disagreement written onto the
                    scan row (reject-match); this is the free-text channel for
                    everything the fixed vocabulary cannot express — a wrong
                    printing, a bad price, a card the grid never offered.
                    Shown on a match whether or not it was added: a collector
                    may only realise the printing is wrong after saving it. */}
                <ReportIssue
                  surface="result"
                  context={{
                    scanId: scanResult.historyId,
                    cardId: scanResult.id,
                    cardName: scanResult.name,
                    // confidence 0 means "no scorer ran" (the scan truth-boundary
                    // convention), so it is sent as null — an absent reading, not
                    // a claim of 0% certainty.
                    confidence: scanResult.confidence > 0 ? scanResult.confidence : null,
                    matchMethod: scanResult.method ?? null,
                    game: scanResult.game,
                  }}
                />

                <div className="flex gap-3 pt-2">
                  <Button variant="outline" className="flex-1 h-12" onClick={resetScan}>
                    <RotateCcw className="h-4 w-4 mr-2" /> Scan Next
                  </Button>
                  <Button
                    className="flex-1 h-12 font-semibold bg-primary text-primary-foreground hover:bg-primary/90 border-0 disabled:opacity-60"
                    onClick={handleAddToCollection}
                    disabled={isAdding || addSuccess}
                  >
                    {addSuccess ? (
                      <><Check className="h-4 w-4 mr-2" /> Added</>
                    ) : isAdding ? (
                      <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Adding...</>
                    ) : (
                      <>Add to Collection</>
                    )}
                  </Button>
                </div>

                {/* Post-add archive delta — the add banked into the archive. */}
                {addSuccess && postAddArchive?.totalCards != null && (
                  <motion.p
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-center font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground"
                  >
                    Archive · {postAddArchive.totalCards} {postAddArchive.totalCards === 1 ? "card" : "cards"}
                  </motion.p>
                )}
                <CardMarket key={scanResult.id} cardId={scanResult.id} game={scanResult.game} compact localFixture={scanResult.name.startsWith("LOCAL FIXTURE ·")} />
              </motion.div>
            )}

            {/* ── BULK REVIEW STATE ── */}
            {state === "bulk-review" && (
              <motion.div key="bulk-review" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="space-y-4">
                <div className="flex items-center justify-between p-4 rounded-lg bg-card border border-border">
                  <div>
                    <h3 className="font-serif text-xl">Bulk scan complete</h3>
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground mt-0.5">{bulkQueue.length} cards identified</p>
                    {errorMessage && <p role="alert" className="mt-2 text-sm">{errorMessage} Review your cards before leaving.</p>}
                  </div>
                  <Button variant="outline" size="sm" onClick={resetScan} disabled={isAdding}>
                    <RotateCcw className="h-4 w-4 mr-2" /> Discard All
                  </Button>
                </div>

                {/* Intake ledger */}
                <div className="rounded-lg border border-border bg-card divide-y divide-border max-h-[50vh] overflow-y-auto custom-scrollbar">
                  {bulkQueue.map((card, i) => (
                    <div key={`${card.id}-${i}`} className="p-3 flex items-center gap-4">
                      <span className="font-mono text-[10px] text-muted-foreground w-6 text-right shrink-0">{String(i + 1).padStart(2, "0")}</span>
                      {(card.thumbnailUrl || card.imageUrl) ? (
                        <div className="w-11 shrink-0 card-frame border border-border">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={card.thumbnailUrl || card.imageUrl || undefined} alt={card.name} className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <div className="w-11 shrink-0 card-frame border border-border bg-muted flex items-center justify-center">
                          <Sparkles className="h-4 w-4 text-muted-foreground/40" />
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <h4 className="font-medium text-sm truncate">{card.name}</h4>
                        <p className="text-xs text-muted-foreground truncate">
                          {card.game === "YUGIOH" ? "Set unverified" : card.set} · {card.game}
                          {/* Quiet ownership chip — the card was already held
                              before this bulk session (Phase 5 · Batch 2). */}
                          {card.archive?.inCollection && (
                            <span className="font-mono text-[10px] text-brass"> · ×{card.archive.quantity} owned</span>
                          )}
                        </p>
                      </div>

                      <Button variant="ghost" size="icon" onClick={() => removeFromBulkQueue(i)} disabled={bulkSaveStarted} aria-label={`Remove ${card.name} from this batch`} className="shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>

                <div className="pt-4 border-t border-border">
                  <Button
                    className="w-full h-12"
                    onClick={handleAddBulkToCollection}
                    disabled={isAdding || addSuccess || bulkQueue.length === 0}
                  >
                    {addSuccess ? (
                      <><CheckCircle2 className="h-5 w-5 mr-2" /> Successfully Added</>
                    ) : isAdding ? (
                      <><Loader2 className="h-5 w-5 mr-2 animate-spin" /> Adding {bulkQueue.length} Cards...</>
                    ) : (
                      <>Add All {bulkQueue.length} to Collection</>
                    )}
                  </Button>

                  {/* Post-add archive delta (Phase 5 · Batch 2) */}
                  {addSuccess && postAddArchive?.totalCards != null && (
                    <p className="mt-3 text-center font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                      Archive · {postAddArchive.totalCards} {postAddArchive.totalCards === 1 ? "card" : "cards"}
                    </p>
                  )}

                  {addSuccess && (
                    <Button variant="outline" className="w-full h-12 mt-3" onClick={resetScan}>
                      <RotateCcw className="h-4 w-4 mr-2" /> Start New Scan
                    </Button>
                  )}
                </div>
              </motion.div>
            )}

          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
