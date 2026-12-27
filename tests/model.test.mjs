import test from 'node:test'
import assert from 'node:assert/strict'
import {dailyBreakdown, peakDay, model, day, end, hour, hst, interpret, issue, landmark, quantile, saved, windows} from '../frontend/src/model.ts'

test('original forecast stays frozen at the Dec 26 landmark', () => {
  assert.equal(quantile(50), hst('2026-12-29T03:17'))
  assert.deepEqual(windows(), windows(saved, landmark))
})

test('each quiet hour moves the conditional median later', () => {
  for (let now = landmark; now < end; now += hour) {
    assert.ok(quantile(50, saved, now + hour) > quantile(50, saved, now))
  }
})

test('higher HVO recovery predicts earlier onset at the same elapsed time', () => {
  const time = issue + 24 * hour, now = time + hour
  function median(r) {
    const {anchor} = interpret(`UWD recovered ${r} microradians since the end of episode 58.`, time, 'DU', now)
    assert.deepEqual(anchor, {time, r})
    return quantile(50, anchor, now)
  }
  assert.ok(median(16) < median(15))
  assert.ok(median(15) < median(14))
})

test('conditional windows nest around the median even near the chart boundary', () => {
  const anchor = {time: issue + 24 * hour, r: 15}
  for (const now of [anchor.time, end - 15000]) {
    let left = quantile(50, anchor, now), right = left
    const bands = windows(anchor, now)
    assert.deepEqual(bands.map(([level]) => level), [50, 80, 95])
    for (const [, lo, hi] of bands) {
      assert.ok(now <= lo && lo < left && right < hi)
      left = lo
      right = hi
    }
  }
})

test('HST day bars sum to the conditional curve at each midnight', () => {
  for (const now of [landmark, hst('2026-12-27T00:00'), end - hour]) {
    const rows = dailyBreakdown(saved, now)
    const p = model(saved)
    let start = now, total = 0
    for (const row of rows) {
      assert.equal(row.start, start)
      assert.ok(row.end > start && row.end <= start + day)
      assert.equal((end - row.end) % day, 0)
      total += row.dayProb
      assert.equal(row.cumProb, p(now, row.end))
      assert.ok(Math.abs(total - row.cumProb) < 1e-12)
      start = row.end
    }
    assert.equal(start, end)
    assert.equal(total, rows.at(-1).cumProb)
  }
})

test('peak day matches the tallest bar as the forecast updates', () => {
  for (const anchor of [saved, {time: landmark + hour, r: 14.2}]) {
    for (let now = landmark + hour; now < end; now += day) {
      const rows = dailyBreakdown(anchor, now)
      const max = Math.max(...rows.map(row => row.dayProb))
      assert.deepEqual(peakDay(anchor, now), rows.find(row => row.dayProb === max))
    }
  }
})
