import { PREFERRED_CAMERA_HEIGHT, PREFERRED_CAMERA_WIDTH } from "@/lib/scanner/capture";

export type CameraFacing = "environment" | "user";

const RELAX_RESOLUTION_ERRORS = new Set(["AbortError", "NotReadableError", "OverconstrainedError"]);

export async function acquireCameraStream(
  devices: Pick<MediaDevices, "getUserMedia">,
  facing: CameraFacing,
  explicit: boolean,
  signal: AbortSignal,
): Promise<MediaStream> {
  signal.throwIfAborted();
  const facingMode = explicit ? { exact: facing } : { ideal: facing };
  const open = (video: MediaTrackConstraints) => devices.getUserMedia({ video, audio: false });
  let stream: MediaStream;
  try {
    stream = await open({
      facingMode,
      width: { ideal: PREFERRED_CAMERA_WIDTH },
      height: { ideal: PREFERRED_CAMERA_HEIGHT },
    });
  } catch (error) {
    signal.throwIfAborted();
    if (!RELAX_RESOLUTION_ERRORS.has((error as DOMException)?.name)) throw error;
    stream = await open({ facingMode });
  }

  if (signal.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    signal.throwIfAborted();
  }
  return stream;
}

export async function enableContinuousFocus(track: MediaStreamTrack): Promise<void> {
  try {
    const capabilities = track.getCapabilities?.() as (MediaTrackCapabilities & { focusMode?: string[] }) | undefined;
    if (capabilities?.focusMode?.includes("continuous")) {
      const constraints = track.getConstraints();
      const focus = { focusMode: "continuous" };
      await track.applyConstraints({ ...constraints, advanced: [
        ...(constraints.advanced ?? []),
        focus as MediaTrackConstraintSet,
      ] });
    }
  } catch {
    // The camera's default focus stays available when the browser declines.
  }
}

export function cameraErrorMessage(error: unknown): string {
  switch ((error as DOMException)?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Allow camera access in your browser or device settings, then try again.";
    case "NotReadableError":
    case "TrackStartError":
      return "The camera is busy. Close other apps or tabs using it, then try again.";
    case "AbortError":
      return "The camera took too long to start. Try opening it again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "This camera is unavailable. Try the other camera or connect one.";
    default:
      return "Could not start the camera. Try opening it again.";
  }
}
