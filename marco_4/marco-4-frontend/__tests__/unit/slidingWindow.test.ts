import {
  CO2_SLIDING_WINDOW_MS,
  SPO2_SLIDING_WINDOW_MS,
  computeCO2SlidingWindow,
  computeSpO2SlidingWindow,
} from '@/domain/slidingWindow';
import {
  checkWatermarkFreshness,
  deduplicateBySeqId,
} from '@/domain/streamQuality';

function isoAt(baseMs: number, offsetMs: number): string {
  return new Date(baseMs + offsetMs).toISOString();
}

describe('streamQuality — deduplicateBySeqId & checkWatermarkFreshness', () => {
  describe('deduplicateBySeqId', () => {
    it('returns empty result with zero discarded count for empty input', () => {
      const res = deduplicateBySeqId([]);
      expect(res).toEqual({
        events: [],
        items: [],
        discardedCount: 0,
        duplicateCount: 0,
        discardedSeqIds: [],
      });
    });

    it('drops duplicate seq_id packets (keeping first-seen) and tracks discarded count & keys', () => {
      const res = deduplicateBySeqId([
        { seq_id: 'pkt-1', value: 97 },
        { seq_id: 'pkt-2', value: 95 },
        { seq_id: 'pkt-1', value: 80 }, // duplicate string
        { seq_id: 3, value: 92 },
        { seq_id: '3', value: 70 }, // duplicate normalized key "3"
        { entry_id: 40, value: 91 },
        { entry_id: 40, value: 65 }, // duplicate fallback entry_id
        { value: 96 }, // no identifier -> preserved
      ]);

      expect(res.discardedCount).toBe(3);
      expect(res.duplicateCount).toBe(3);
      expect(res.discardedSeqIds).toEqual(['pkt-1', '3', '40']);
      expect(res.events.map((e) => e.value)).toEqual([97, 95, 92, 91, 96]);
    });
  });

  describe('checkWatermarkFreshness', () => {
    const baseMs = Date.parse('2026-11-27T12:00:00.000Z');

    it('flags empty or untimestamped streams as stale', () => {
      const empty = checkWatermarkFreshness([], isoAt(baseMs, 0), 30_000);
      expect(empty.isStale).toBe(true);
      expect(empty.status).toBe('stale');
      expect(empty.latestEventTimeIso).toBeNull();
      expect(empty.lagMs).toBeNull();

      const invalid = checkWatermarkFreshness(
        [{ seq_id: 1, tempoEvento: 'not-a-date' }, { seq_id: 2 }],
        isoAt(baseMs, 0),
        30_000
      );
      expect(invalid.isStale).toBe(true);
      expect(invalid.validEventCount).toBe(0);
    });

    it('handles exact watermark tolerance boundary (lag === tolerance is fresh, lag > tolerance is stale)', () => {
      const events = [{ seq_id: 1, tempoEvento: isoAt(baseMs, 0) }];

      const fresh = checkWatermarkFreshness(events, isoAt(baseMs, 29_999), 30_000);
      expect(fresh.isStale).toBe(false);
      expect(fresh.status).toBe('fresh');
      expect(fresh.lagMs).toBe(29_999);

      const exactBoundary = checkWatermarkFreshness(events, isoAt(baseMs, 30_000), 30_000);
      expect(exactBoundary.isStale).toBe(false);
      expect(exactBoundary.status).toBe('fresh');
      expect(exactBoundary.lagMs).toBe(30_000);

      const stale = checkWatermarkFreshness(events, isoAt(baseMs, 30_001), 30_000);
      expect(stale.isStale).toBe(true);
      expect(stale.status).toBe('stale');
      expect(stale.lagMs).toBe(30_001);
    });

    it('computes watermark from maximum event time even when packets arrive out of order', () => {
      const events = [
        { seq_id: 2, tempoEvento: isoAt(baseMs, 40_000) },
        { seq_id: 1, tempoEvento: isoAt(baseMs, 10_000) }, // out-of-order late arrival
        { seq_id: 3, tempoEvento: isoAt(baseMs, 25_000) }, // out-of-order late arrival
      ];

      // Max event time is baseMs + 40_000 -> lag is 15_000 ms (fresh under 30_000 ms)
      const res = checkWatermarkFreshness(events, isoAt(baseMs, 55_000), 30_000);
      expect(res.isStale).toBe(false);
      expect(res.latestEventTimeIso).toBe(isoAt(baseMs, 40_000));
      expect(res.lagMs).toBe(15_000);
      expect(res.validEventCount).toBe(3);
      expect(res.outOfOrderCount).toBe(2);
    });

    it('clamps future clock skew lag to 0 and remains fresh', () => {
      const events = [{ seq_id: 1, created_at: isoAt(baseMs, 5_000) }];
      const res = checkWatermarkFreshness(events, isoAt(baseMs, 0), 30_000);
      expect(res.isStale).toBe(false);
      expect(res.lagMs).toBe(0);
    });
  });
});

describe('slidingWindow — computeSpO2SlidingWindow (30s window, < 90% emergency)', () => {
  const baseMs = Date.parse('2026-11-27T12:00:00.000Z');

  it('returns stale empty result for empty or invalid/NaN SpO2 arrays', () => {
    const empty = computeSpO2SlidingWindow([]);
    expect(empty.stream).toBe('LeituraSpO2');
    expect(empty.windowMs).toBe(SPO2_SLIDING_WINDOW_MS);
    expect(empty.status).toBe('stale');
    expect(empty.latestAverage).toBeNull();
    expect(empty.triggered).toBe(false);
    expect(empty.action).toBeNull();
    expect(empty.targetActuator).toBeNull();
    expect(empty.points).toHaveLength(0);

    const invalid = computeSpO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), spo2: 'nan' },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 5_000), spo2: null },
      { seq_id: 3, tempoEvento: isoAt(baseMs, 10_000), spo2: 105 },
      { seq_id: 4, tempoEvento: 'invalid-ts', spo2: 85 },
    ]);
    expect(invalid.status).toBe('stale');
    expect(invalid.sampleCount).toBe(0);
    expect(invalid.triggered).toBe(false);
  });

  it('enforces exact 30-second inclusive window boundary (30_000 ms in, 30_001 ms evicted)', () => {
    const inclusive = computeSpO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), spo2: 96 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 30_000), spo2: 88 },
    ]);
    // Both samples in [0, 30_000]: avg = (96 + 88) / 2 = 92% (warning, not emergency)
    expect(inclusive.windowSampleCount).toBe(2);
    expect(inclusive.latestAverage).toBe(92);
    expect(inclusive.status).toBe('warning');
    expect(inclusive.triggered).toBe(false);

    const evicted = computeSpO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), spo2: 96 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 30_001), spo2: 88 },
    ]);
    // Sample at 0 ms is outside [1, 30_001]: avg = 88% (critical emergency)
    expect(evicted.windowSampleCount).toBe(1);
    expect(evicted.latestAverage).toBe(88);
    expect(evicted.status).toBe('critical');
    expect(evicted.triggered).toBe(true);
    expect(evicted.action).toBe('acionar_emergencia');
    expect(evicted.targetActuator).toBe('painel_enfermagem');
  });

  it('handles out-of-order timestamps identically to chronological arrival', () => {
    const chronological = [
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), spo2: 97 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 10_000), spo2: 91 },
      { seq_id: 3, tempoEvento: isoAt(baseMs, 20_000), spo2: 88 },
      { seq_id: 4, tempoEvento: isoAt(baseMs, 35_000), spo2: 87 },
    ];
    const outOfOrder = [
      chronological[2], // t=20s
      chronological[0], // t=0s (late)
      chronological[3], // t=35s
      chronological[1], // t=10s (late)
    ];

    const resOrdered = computeSpO2SlidingWindow(chronological);
    const resShuffled = computeSpO2SlidingWindow(outOfOrder);

    expect(resShuffled.outOfOrderCount).toBe(2);
    expect(resShuffled.points.map((p) => p.windowAverage)).toEqual(
      resOrdered.points.map((p) => p.windowAverage)
    );
    // At t=35s, window [5s, 35s] contains t=10s (91), t=20s (88), t=35s (87) -> avg = 88.67%
    expect(resShuffled.windowSampleCount).toBe(3);
    expect(resShuffled.latestAverage).toBe(88.67);
    expect(resShuffled.triggered).toBe(true);
    expect(resShuffled.action).toBe('acionar_emergencia');
    expect(resShuffled.targetActuator).toBe('painel_enfermagem');
  });

  it('deduplicates repeated seq_id packets before averaging so duplicates cannot skew emergency detection', () => {
    const res = computeSpO2SlidingWindow([
      { seq_id: 's1', tempoEvento: isoAt(baseMs, 0), spo2: 96 },
      { seq_id: 's2', tempoEvento: isoAt(baseMs, 10_000), spo2: 86 },
      // Repeated s1 packet with 96% must NOT inflate window average above 90%
      { seq_id: 's1', tempoEvento: isoAt(baseMs, 12_000), spo2: 96 },
      { seq_id: 's1', tempoEvento: isoAt(baseMs, 15_000), spo2: 96 },
      { seq_id: 's3', tempoEvento: isoAt(baseMs, 20_000), spo2: 86 },
    ]);

    expect(res.discardedDuplicateCount).toBe(2);
    expect(res.sampleCount).toBe(3);
    // Unique samples: [96, 86, 86] -> avg = 89.33% (< 90%) -> triggers emergency!
    expect(res.latestAverage).toBe(89.33);
    expect(res.triggered).toBe(true);
    expect(res.action).toBe('acionar_emergencia');
    expect(res.targetActuator).toBe('painel_enfermagem');
  });

  it('handles exact 90.0% vs 89.99% threshold crossing and recovery lifecycle', () => {
    const exact90 = computeSpO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), spo2: 88 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 10_000), spo2: 92 },
    ]);
    // At t=10s, avg = (88 + 92) / 2 = 90.0% -> Warning, NOT emergency
    expect(exact90.latestAverage).toBe(90);
    expect(exact90.status).toBe('warning');
    expect(exact90.triggered).toBe(false);
    expect(exact90.action).toBeNull();
    // Point 0 (88%) DID trigger historically, point 1 (90%) recovered out of critical
    expect(exact90.triggeredEvents).toHaveLength(1);
    expect(exact90.triggeredEvents[0].seq_id).toBe(1);

    const below90 = computeSpO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), spo2: 89.99 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 10_000), spo2: 89.99 },
    ]);
    expect(below90.status).toBe('critical');
    expect(below90.triggered).toBe(true);
    expect(below90.action).toBe('acionar_emergencia');
    expect(below90.targetActuator).toBe('painel_enfermagem');

    // Full crossing: Normal (97) -> Critical (88 at t=40s) -> Recovery (96 at t=80s)
    const lifecycle = computeSpO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), spo2: 97 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 40_000), spo2: 88 },
      { seq_id: 3, tempoEvento: isoAt(baseMs, 80_000), spo2: 96 },
    ]);
    expect(lifecycle.points.map((p) => p.status)).toEqual(['normal', 'critical', 'normal']);
    expect(lifecycle.triggered).toBe(false);
    expect(lifecycle.triggeredEvents).toHaveLength(1);
    expect(lifecycle.triggeredEvents[0].action).toBe('acionar_emergencia');
    expect(lifecycle.triggeredEvents[0].targetActuator).toBe('painel_enfermagem');
  });
});

describe('slidingWindow — computeCO2SlidingWindow (5m window, > 1000 ppm exhaust)', () => {
  const baseMs = Date.parse('2026-11-27T12:00:00.000Z');

  it('returns stale empty result for empty or invalid CO2 arrays', () => {
    const empty = computeCO2SlidingWindow([]);
    expect(empty.stream).toBe('LeituraQualidadeAr');
    expect(empty.windowMs).toBe(CO2_SLIDING_WINDOW_MS);
    expect(empty.status).toBe('stale');
    expect(empty.latestAverage).toBeNull();
    expect(empty.triggered).toBe(false);
    expect(empty.action).toBeNull();
    expect(empty.targetActuator).toBeNull();

    const invalid = computeCO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), co2: -50 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 60_000), co2: 'nan' },
      { seq_id: 3, tempoEvento: isoAt(baseMs, 120_000), fields: { co2: null } },
    ]);
    expect(invalid.status).toBe('stale');
    expect(invalid.sampleCount).toBe(0);
    expect(invalid.triggered).toBe(false);
  });

  it('enforces exact 5-minute inclusive window boundary (300_000 ms in, 300_001 ms evicted)', () => {
    const inclusive = computeCO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), co2: 700 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 300_000), co2: 1200 },
    ]);
    // Both in [0, 300_000]: avg = (700 + 1200) / 2 = 950 ppm (warning, not critical)
    expect(inclusive.windowSampleCount).toBe(2);
    expect(inclusive.latestAverage).toBe(950);
    expect(inclusive.status).toBe('warning');
    expect(inclusive.triggered).toBe(false);

    const evicted = computeCO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), co2: 700 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 300_001), co2: 1200 },
    ]);
    // Sample at 0 ms evicted from [1, 300_001]: avg = 1200 ppm -> triggers aumentar_exaustao
    expect(evicted.windowSampleCount).toBe(1);
    expect(evicted.latestAverage).toBe(1200);
    expect(evicted.status).toBe('critical');
    expect(evicted.triggered).toBe(true);
    expect(evicted.action).toBe('aumentar_exaustao');
    expect(evicted.targetActuator).toBe('ar_condicionado_quarto');
  });

  it('handles out-of-order timestamps and duplicate seq_ids accurately', () => {
    const events = [
      { seq_id: 'c3', tempoEvento: isoAt(baseMs, 360_000), co2: 1120 }, // 6m
      { seq_id: 'c1', tempoEvento: isoAt(baseMs, 0), co2: 500 }, // 0m (outside 5m window of 6m)
      { seq_id: 'c2', tempoEvento: isoAt(baseMs, 180_000), co2: 1080 }, // 3m
      // Duplicate c2 with low CO2 must be ignored
      { seq_id: 'c2', tempoEvento: isoAt(baseMs, 240_000), co2: 400 },
    ];

    const res = computeCO2SlidingWindow(events);
    expect(res.discardedDuplicateCount).toBe(1);
    expect(res.outOfOrderCount).toBe(2);
    expect(res.sampleCount).toBe(3);
    // Chronological averages: t=0m -> 500, t=3m -> (500+1080)/2 = 790, t=6m -> (1080+1120)/2 = 1100
    expect(res.points.map((p) => p.windowAverage)).toEqual([500, 790, 1100]);
    expect(res.windowSampleCount).toBe(2);
    expect(res.latestAverage).toBe(1100);
    expect(res.status).toBe('critical');
    expect(res.triggered).toBe(true);
    expect(res.action).toBe('aumentar_exaustao');
    expect(res.targetActuator).toBe('ar_condicionado_quarto');
    expect(res.triggeredEvents).toHaveLength(1);
    expect(res.triggeredEvents[0].seq_id).toBe('c3');
  });

  it('handles exact 1000.0 ppm vs 1000.01 ppm threshold crossings and post-exhaust recovery', () => {
    const exact1000 = computeCO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), co2: 900 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 60_000), co2: 1100 },
    ]);
    // At t=60s, avg = (900 + 1100) / 2 = 1000.0 ppm -> Warning, does NOT trigger exhaust
    expect(exact1000.latestAverage).toBe(1000);
    expect(exact1000.status).toBe('warning');
    expect(exact1000.triggered).toBe(false);
    expect(exact1000.action).toBeNull();
    expect(exact1000.triggeredEvents).toHaveLength(0);

    const above1000 = computeCO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), co2: 1000.01 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 60_000), co2: 1000.01 },
    ]);
    expect(above1000.status).toBe('critical');
    expect(above1000.triggered).toBe(true);
    expect(above1000.action).toBe('aumentar_exaustao');
    expect(above1000.targetActuator).toBe('ar_condicionado_quarto');

    // Full crossing: Normal (750 at 0m) -> Critical (1250 at 6m) -> Recovery (720 at 12m)
    const lifecycle = computeCO2SlidingWindow([
      { seq_id: 1, tempoEvento: isoAt(baseMs, 0), co2: 750 },
      { seq_id: 2, tempoEvento: isoAt(baseMs, 360_000), co2: 1250 },
      { seq_id: 3, tempoEvento: isoAt(baseMs, 720_000), co2: 720 },
    ]);
    expect(lifecycle.points.map((p) => p.status)).toEqual(['normal', 'critical', 'normal']);
    expect(lifecycle.triggered).toBe(false);
    expect(lifecycle.triggeredEvents).toHaveLength(1);
    expect(lifecycle.triggeredEvents[0].action).toBe('aumentar_exaustao');
    expect(lifecycle.triggeredEvents[0].targetActuator).toBe('ar_condicionado_quarto');
  });
});
