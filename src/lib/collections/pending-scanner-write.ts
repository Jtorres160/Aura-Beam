import type { PostAddArchive } from "@/types/card";

const STORAGE_PREFIX = "aura:scanner-pending-write:v1:";
const VALID_KEY = /^[A-Za-z0-9_-]{16,96}$/;

type SinglePayload = { cardId: string; scanId?: string };
type BulkPayload = { cardIds: string[] };
export type ScannerWriteInput =
  | { kind: "single"; payload: SinglePayload }
  | { kind: "bulk"; payload: BulkPayload };
export type PendingScannerWrite = ScannerWriteInput & { version: 1; userId: string; key: string };
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type ScannerWriteResult =
  | { outcome: "success"; archive: PostAddArchive | null; message: string }
  | { outcome: "retryable" | "terminal"; message: string };

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && value.trim() === value;
}

function canonicalInput(input: ScannerWriteInput): ScannerWriteInput | null {
  if (input.kind !== "single" && input.kind !== "bulk") return null;
  if (input.kind === "single") {
    if (!validId(input.payload.cardId) ||
        (input.payload.scanId !== undefined && !validId(input.payload.scanId))) return null;
    return { kind: "single", payload: {
      cardId: input.payload.cardId,
      ...(input.payload.scanId ? { scanId: input.payload.scanId } : {}),
    } };
  }
  const ids = input.payload.cardIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 250 || !ids.every(validId)) return null;
  return { kind: "bulk", payload: { cardIds: [...ids] } };
}

function parsePending(raw: string, userId: string): PendingScannerWrite | null {
  try {
    const value = JSON.parse(raw);
    if (value?.version !== 1 || value.userId !== userId || !VALID_KEY.test(value.key)) return null;
    const input = canonicalInput({ kind: value.kind, payload: value.payload });
    return input ? { ...input, version: 1, userId, key: value.key } : null;
  } catch {
    return null;
  }
}

export async function sendPendingScannerWrite(
  operation: PendingScannerWrite,
  fetchImpl: typeof fetch = fetch,
): Promise<ScannerWriteResult> {
  const path = operation.kind === "single" ? "/api/collections/add" : "/api/collections/add/bulk";
  let response: Response;
  try {
    response = await fetchImpl(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": operation.key },
      body: JSON.stringify(operation.payload),
    });
  } catch {
    return { outcome: "retryable", message: "Aura couldn't confirm this save. Retry the pending save with the same identifier." };
  }
  const json: { success?: boolean; archive?: PostAddArchive | null; message?: string } | null =
    await response.json().catch(() => null);
  if (response.ok && json?.success === true) {
    return { outcome: "success", archive: json.archive ?? null, message: json.message || "Saved to your collection." };
  }
  // These responses say the request cannot be committed as sent. Auth failures,
  // rate limits, server errors and ambiguous bodies stay retryable with this key.
  const terminal = [400, 404, 409, 422].includes(response.status);
  return {
    outcome: terminal ? "terminal" : "retryable",
    message: json?.message || (terminal
      ? "This save could not be completed. Check the card and scan again."
      : "Aura couldn't confirm this save. Retry the pending save with the same identifier."),
  };
}

export class PendingScannerWriteStore {
  private operation: PendingScannerWrite | null = null;
  private readonly storage: StorageLike | null;
  storageAvailable: boolean;
  recoveryProblem = false;

  constructor(storage: StorageLike | null) {
    this.storage = storage;
    this.storageAvailable = storage !== null;
  }

  load(userId: string): PendingScannerWrite | null {
    if (this.operation?.userId === userId) return this.operation;
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(STORAGE_PREFIX + userId);
      if (!raw) return null;
      const operation = parsePending(raw, userId);
      if (!operation) this.recoveryProblem = true;
      this.operation = operation;
      return operation;
    } catch {
      this.storageAvailable = false;
      this.recoveryProblem = true;
      return null;
    }
  }

  private clear(operation: PendingScannerWrite) {
    if (this.operation?.key !== operation.key) return;
    this.operation = null;
    try {
      this.storage?.removeItem(STORAGE_PREFIX + operation.userId);
    } catch {
      this.storageAvailable = false;
    }
  }

  async retry(userId: string, fetchImpl: typeof fetch = fetch): Promise<ScannerWriteResult | null> {
    const operation = this.load(userId);
    if (!operation) return null;
    const result = await sendPendingScannerWrite(operation, fetchImpl);
    if (result.outcome !== "retryable") this.clear(operation);
    return result;
  }

  async save(
    userId: string,
    requested: ScannerWriteInput,
    makeKey: () => string = () => crypto.randomUUID(),
    fetchImpl: typeof fetch = fetch,
    onPrepared?: (operation: PendingScannerWrite, storageAvailable: boolean) => void,
  ): Promise<ScannerWriteResult> {
    const input = canonicalInput(requested);
    if (!input) return { outcome: "terminal", message: "This card selection is invalid. Scan again." };
    const existing = this.load(userId);
    if (existing && JSON.stringify({ kind: existing.kind, payload: existing.payload }) !== JSON.stringify(input)) {
      return { outcome: "retryable", message: "A different save is still pending. Retry that save before adding another card." };
    }
    let operation = existing;
    if (!operation) {
      operation = { ...input, version: 1, userId, key: makeKey() };
      this.operation = operation;
      try {
        this.storage?.setItem(STORAGE_PREFIX + userId, JSON.stringify(operation));
      } catch {
        this.storageAvailable = false;
      }
    }
    onPrepared?.(operation, this.storageAvailable);
    const result = await sendPendingScannerWrite(operation, fetchImpl);
    if (result.outcome !== "retryable") this.clear(operation);
    return result;
  }
}
