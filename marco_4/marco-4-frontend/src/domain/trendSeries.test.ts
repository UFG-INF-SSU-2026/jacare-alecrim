import {
  buildCO2TrendSeries,
  buildClinicalEventFeed,
  buildClinicalTrendStreams,
  buildSpO2TrendSeries,
  countNanFieldsInReadings,
} from './trendSeries';

describe('buildSpO2TrendSeries (30s sliding window on 10s ticks)', () => {
  it('deduplicates seq_id, sorts out-of-order Event-Time points, and flags < 90% critical windows', () => {
    const base = Date.parse('2026-11-27T00:05:00Z');
    const series = buildSpO2TrendSeries(
      [
        { seq_id: 's3', timestamp: new Date(base - 10_000).toISOString(), spo2: 88 },
        { seq_id: 's1', timestamp: new Date(base - 40_000).toISOString(), spo2: 98 },
        { seq_id: 's2', timestamp: new Date(base - 20_000).toISOString(), spo2: 89 },
        // Duplicate seq_id must be filtered and counted
        { seq_id: 's2', timestamp: new Date(base - 20_000).toISOString(), spo2: 89 },
        { seq_id: 's4', timestamp: new Date(base).toISOString(), spo2: 88 },
      ],
      { nowMs: base + 5_000 }
    );

    expect(series.duplicateCount).toBe(1);
    expect(series.points).toHaveLength(4);
    expect(series.points[0].seqId).toBe('s1');
    // At s4 (base), s1 (base - 40s) is outside the 30s window -> avg(89, 88, 88) = 88.33%
    expect(series.latestWindowAverage).toBe(88.33);
    expect(series.status).toBe('critical');
    expect(series.points[3].isCritical).toBe(true);
    expect(series.isStale).toBe(false);
  });
});

describe('buildCO2TrendSeries (5m sliding window on 1m ticks)', () => {
  it('computes 5-minute Event-Time rolling averages and flags > 1000 ppm critical breaches', () => {
    const base = Date.parse('2026-11-27T00:15:00Z');
    const series = buildCO2TrendSeries(
      [
        // 7 minutes old -> excluded from final 5m window
        { seq_id: 'c1', timestamp: new Date(base - 7 * 60_000).toISOString(), co2: 500 },
        { seq_id: 'c2', timestamp: new Date(base - 3 * 60_000).toISOString(), co2: 1050 },
        { seq_id: 'c3', timestamp: new Date(base - 1 * 60_000).toISOString(), co2: 1110 },
        { seq_id: 'c4', timestamp: new Date(base).toISOString(), co2: 1140 },
      ],
      { nowMs: base + 10_000 }
    );

    expect(series.points).toHaveLength(4);
    expect(series.latestWindowAverage).toBe(1100);
    expect(series.status).toBe('critical');
    expect(series.points[3].isCritical).toBe(true);
  });
});

describe('buildClinicalEventFeed & data quality metrics', () => {
  it('emits chronological LeituraSpO2 and LeituraQualidadeAr events with dedup & watermark metrics', () => {
    const nowMs = Date.parse('2026-11-27T00:20:00Z');
    const { spo2Samples, co2Samples } = buildClinicalTrendStreams(nowMs, 'anomaly');
    const spo2Series = buildSpO2TrendSeries(spo2Samples, { nowMs });
    const co2Series = buildCO2TrendSeries(co2Samples, { nowMs });

    const nanCount = countNanFieldsInReadings([
      { channel_id: 3499366, fields: { field1: 'nan', field2: 50 } },
    ]);

    const feed = buildClinicalEventFeed({
      spo2Series,
      co2Series,
      nanFieldCount: nanCount,
      nowMs,
    });

    expect(feed.dataQuality.duplicateSeqIdCount).toBe(2);
    expect(feed.dataQuality.nanFieldCount).toBe(1);
    expect(feed.dataQuality.isWatermarkStale).toBe(false);
    expect(
      feed.events.some(
        (e) =>
          e.stream === 'LeituraSpO2' && e.actionCode === 'acionar_emergencia'
      )
    ).toBe(true);
    expect(
      feed.events.some(
        (e) =>
          e.stream === 'LeituraQualidadeAr' &&
          e.actionCode === 'aumentar_exaustao'
      )
    ).toBe(true);
    // Verify newest-first ordering
    for (let i = 1; i < feed.events.length; i += 1) {
      expect(feed.events[i - 1].timestampMs).toBeGreaterThanOrEqual(
        feed.events[i].timestampMs
      );
    }
  });
});
