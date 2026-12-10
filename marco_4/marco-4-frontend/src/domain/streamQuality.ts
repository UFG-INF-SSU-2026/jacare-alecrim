import { WATERMARK_THRESHOLDS } from './thresholds';
import {
  parseTimestampMs,
  type IdentifiableSample,
} from './types';

export const DEFAULT_WATERMARK_TOLERANCE_MS =
  WATERMARK_THRESHOLDS.streamDefaultToleranceMs;

export interface StreamEvent extends IdentifiableSample {
  tempoEvento?: string | number | null;
  created_at?: string | null;
  timestamp?: string | number | null;
}

export interface StreamDeduplicationResult<T> {
  /** Deduplicated events in first-seen arrival order */
  events: T[];
  /** Alias of `events` for compatibility with evaluator utilities */
  items: T[];
  /** Number of duplicate `seq_id` / `entry_id` packets discarded */
  discardedCount: number;
  /** Alias of `discardedCount` */
  duplicateCount: number;
  /** Duplicate `seq_id` / `entry_id` keys dropped from the stream */
  discardedSeqIds: string[];
}

export interface WatermarkFreshnessResult {
  isStale: boolean;
  status: 'fresh' | 'stale';
  latestEventTimeIso: string | null;
  latestEventTimeMs: number | null;
  nowIso: string | null;
  lagMs: number | null;
  toleranceMs: number;
  validEventCount: number;
  outOfOrderCount: number;
}

/**
 * Extracts event time in epoch milliseconds from `tempoEvento`, `created_at`, or `timestamp`.
 */
export function extractEventTimeMs(event: StreamEvent): number | null {
  return parseTimestampMs(event.tempoEvento ?? event.created_at ?? event.timestamp);
}

/**
 * Counts how many timestamped events arrived with an event time earlier than
 * the highest event time observed so far (out-of-order arrivals).
 */
export function countOutOfOrderArrivals(events: readonly StreamEvent[]): number {
  let maxSeenMs: number | null = null;
  let outOfOrderCount = 0;

  for (const event of events) {
    const ts = extractEventTimeMs(event);
    if (ts === null) {
      continue;
    }
    if (maxSeenMs !== null && ts < maxSeenMs) {
      outOfOrderCount += 1;
    } else {
      maxSeenMs = ts;
    }
  }

  return outOfOrderCount;
}

/**
 * Drops duplicate `seq_id` packets (falling back to `entry_id` when `seq_id` is absent),
 * preserving first-seen order and tracking the discarded count and duplicate IDs.
 */
export function deduplicateBySeqId<T extends IdentifiableSample>(
  events: readonly T[]
): StreamDeduplicationResult<T> {
  if (!events || events.length === 0) {
    return {
      events: [],
      items: [],
      discardedCount: 0,
      duplicateCount: 0,
      discardedSeqIds: [],
    };
  }

  const seen = new Set<string>();
  const unique: T[] = [];
  const discardedSeqIds: string[] = [];

  for (const event of events) {
    const rawKey = event.seq_id ?? event.entry_id;
    if (rawKey === null || rawKey === undefined || rawKey === '') {
      unique.push(event);
      continue;
    }

    const key = String(rawKey);
    if (seen.has(key)) {
      discardedSeqIds.push(key);
      continue;
    }

    seen.add(key);
    unique.push(event);
  }

  return {
    events: unique,
    items: unique,
    discardedCount: discardedSeqIds.length,
    duplicateCount: discardedSeqIds.length,
    discardedSeqIds,
  };
}

/**
 * Evaluates event-time watermark freshness against `nowIso` and `toleranceMs`.
 * Flags telemetry as stale when no valid event timestamps exist or when
 * `(nowMs - maxEventTimeMs) > toleranceMs`.
 */
export function checkWatermarkFreshness(
  events: readonly StreamEvent[],
  nowIso: string | number = new Date().toISOString(),
  toleranceMs: number = DEFAULT_WATERMARK_TOLERANCE_MS
): WatermarkFreshnessResult {
  const safeToleranceMs = Number.isFinite(toleranceMs) && toleranceMs >= 0
    ? toleranceMs
    : DEFAULT_WATERMARK_TOLERANCE_MS;
  const nowMs = parseTimestampMs(nowIso);
  const normalizedNowIso = nowMs !== null ? new Date(nowMs).toISOString() : null;

  if (!events || events.length === 0) {
    return {
      isStale: true,
      status: 'stale',
      latestEventTimeIso: null,
      latestEventTimeMs: null,
      nowIso: normalizedNowIso,
      lagMs: null,
      toleranceMs: safeToleranceMs,
      validEventCount: 0,
      outOfOrderCount: 0,
    };
  }

  let latestEventTimeMs: number | null = null;
  let validEventCount = 0;
  let outOfOrderCount = 0;

  for (const event of events) {
    const ts = extractEventTimeMs(event);
    if (ts === null) {
      continue;
    }
    validEventCount += 1;
    if (latestEventTimeMs === null) {
      latestEventTimeMs = ts;
    } else if (ts < latestEventTimeMs) {
      outOfOrderCount += 1;
    } else {
      latestEventTimeMs = ts;
    }
  }

  if (latestEventTimeMs === null || nowMs === null) {
    return {
      isStale: true,
      status: 'stale',
      latestEventTimeIso: latestEventTimeMs !== null ? new Date(latestEventTimeMs).toISOString() : null,
      latestEventTimeMs,
      nowIso: normalizedNowIso,
      lagMs: null,
      toleranceMs: safeToleranceMs,
      validEventCount,
      outOfOrderCount,
    };
  }

  const rawLagMs = nowMs - latestEventTimeMs;
  const lagMs = Math.max(0, rawLagMs);
  const isStale = rawLagMs > safeToleranceMs;

  return {
    isStale,
    status: isStale ? 'stale' : 'fresh',
    latestEventTimeIso: new Date(latestEventTimeMs).toISOString(),
    latestEventTimeMs,
    nowIso: normalizedNowIso,
    lagMs,
    toleranceMs: safeToleranceMs,
    validEventCount,
    outOfOrderCount,
  };
}
