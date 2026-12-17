import { OutboxOperation, OutboxOperationType } from "../types";

export const DEFAULT_LOCAL_STORAGE_OUTBOX_PREFIX = "rtg_sync_outbox_";

/**
 * Generate a unique collision-resistant Transaction ID for idempotent cloud operations.
 */
export function generateTransactionId(prefix = "TXN"): string {
  const ts = Date.now().toString(36).toUpperCase();
  let rand = "";
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      rand = crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
    } else {
      rand = Math.random().toString(36).slice(2, 10).toUpperCase();
    }
  } catch {
    rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  }
  return `${prefix}-${ts}-${rand}`;
}

export function getOutboxStorageKey(storeKey: string): string {
  const cleanKey = (storeKey || "default").trim() || "default";
  return `${DEFAULT_LOCAL_STORAGE_OUTBOX_PREFIX}${cleanKey}`;
}

export function loadOutboxQueue(storeKey: string): OutboxOperation[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(getOutboxStorageKey(storeKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOutboxQueue(storeKey: string, queue: OutboxOperation[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(getOutboxStorageKey(storeKey), JSON.stringify(queue));
  } catch (err) {
    console.warn("Failed to persist sync outbox queue:", err);
  }
}

export function enqueueOutboxOperation(
  queue: OutboxOperation[],
  op: {
    transactionId: string;
    type: OutboxOperationType;
    label: string;
    payload: Record<string, any>;
  }
): OutboxOperation[] {
  // Deduplicate by transactionId so the same operation is never queued twice
  if (queue.some((item) => item.transactionId === op.transactionId)) {
    return queue;
  }

  const entry: OutboxOperation = {
    id: `OUT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    transactionId: op.transactionId,
    type: op.type,
    label: op.label,
    payload: op.payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };

  return [...queue, entry];
}

export function removeOutboxOperation(
  queue: OutboxOperation[],
  transactionId: string
): OutboxOperation[] {
  return queue.filter((item) => item.transactionId !== transactionId);
}
