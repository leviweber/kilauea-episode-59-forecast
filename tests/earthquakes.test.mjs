import test from 'node:test'
import assert from 'node:assert/strict'
import {earthquakes, _internals} from '../early-warning.mjs'
const {ISSUE: now, quakes15, report, finish} = _internals
const time = now * 1000
const point = (id, ...coordinates) => ({id, geometry:{coordinates}, properties:{type:'earthquake', time}})
const event = (id, depth) => point(id, -155.287, 19.421, depth)
const catalog = (features, generated = time) => JSON.stringify({features, metadata:{generated}})

test('both catalogs skip incomplete events and deduplicate valid ids', () => {
  const data = catalog([null, {}, event('null', null), event('string', '3'), event('bool', false),
    point('missing', -155.287, 19.421), point('badLat', -155.287, '19.421', 2),
    point('badLon', '-155.287', 19.421, 2), event('', 2), event(' ', 2), event(null, 2),
    event(undefined, 2), event(1, 2), {...event('badTime', 2), properties:{type:'earthquake', time:String(time)}},
    event('shallow', 5), event('shallow', 5), event('deep', 6)])
  const q = earthquakes(data, now), info = quakes15(data, now)
  assert.deepEqual([q.count_1h, q.count_6h, info.count_2h, info.count_24h], [1, 1, 2, 2])
})

test('15 km freshness is displayed independently of the shallow catalog', () => {
  const offline = {fresh:false, error:'offline'}
  for (const age of [0, 301]) {
    const r = report({hans:offline, tilt:offline, wave:offline, quakes:earthquakes(catalog([]), now)}, now)
    r.informational = {quakes_15km:quakes15(catalog([], time - age * 1000), now)}
    const row = finish(r, now).checklist.find(x => x.key === 'quakes')
    assert.equal(row.state, 'normal')
    assert.equal(row.detail.includes('stale'), age > 300)
  }
})
