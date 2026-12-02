import assert from "node:assert/strict";
import test from "node:test";
import { acquireCameraStream, cameraErrorMessage, enableContinuousFocus } from "@/lib/scanner/camera";

test("permission denial surfaces without requesting access again", async () => {
  let calls = 0;
  const denied = new DOMException("Denied", "NotAllowedError");
  const devices = { getUserMedia: async () => { calls++; throw denied; } };
  await assert.rejects(acquireCameraStream(devices, "environment", false, new AbortController().signal), denied);
  assert.equal(calls, 1);
  assert.match(cameraErrorMessage(denied), /Allow camera access/);
});

test("retry relaxes resolution and preserves an explicit camera selection", async () => {
  const settings: (MediaStreamConstraints | undefined)[] = [];
  const stream = {} as MediaStream;
  const devices = { getUserMedia: async (constraints?: MediaStreamConstraints) => {
    settings.push(constraints);
    if (settings.length === 1) throw new DOMException("Busy", "NotReadableError");
    return stream;
  } };
  assert.equal(await acquireCameraStream(devices, "user", true, new AbortController().signal), stream);
  assert.deepEqual(settings[0]?.video && (settings[0].video as MediaTrackConstraints).facingMode, { exact: "user" });
  assert.deepEqual(settings[1], { video: { facingMode: { exact: "user" } }, audio: false });
});

test("a stream arriving after the camera closes is immediately stopped", async () => {
  const controller = new AbortController();
  let stopped = 0;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] } as unknown as MediaStream;
  const devices = { getUserMedia: async () => stream };
  const opening = acquireCameraStream(devices, "environment", false, controller.signal);
  controller.abort();
  await assert.rejects(opening, { name: "AbortError" });
  assert.equal(stopped, 1);
});

test("continuous focus is requested only when the camera supports it", async () => {
  const calls: MediaTrackConstraints[] = [];
  function track(focusMode: string[]) {
    return {
      getCapabilities: () => ({ focusMode }),
      getConstraints: () => ({ width: { ideal: 2560 } }),
      applyConstraints: async (value: MediaTrackConstraints) => { calls.push(value); },
    } as unknown as MediaStreamTrack;
  }
  await enableContinuousFocus(track(["manual"]));
  await enableContinuousFocus(track(["manual", "continuous"]));
  assert.deepEqual(calls, [{ width: { ideal: 2560 }, advanced: [{ focusMode: "continuous" }] }]);
});
