// Run: node --test tests/interpret.test.mjs  (Node >=23.6 strips TS types natively). Not part of the UI bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import {interpret, issue} from '../frontend/src/model.ts'

const st = body => interpret(body, issue, 'VAN', issue + 36e5).status
const cases = [
  ['Episode 59 began at dawn. It ended at noon.', 'Episode 59 ended'],
  ['Episode 59 fountaining ended at noon.', 'Episode 59 ended'],
  ['Episode 59 likely started overnight.', ''],
  ...['has begun','started','is underway','is ongoing','is in progress','commenced','is occurring'].map(v => [`Episode 59 ${v}.`, 'Episode 59 underway']),
  ['Episode 59 began at 3:12 AM when lava fountains started.', 'Episode 59 underway'],
  ['Episode 59 of the ongoing summit eruption began at 3:12 a.m. HST.', 'Episode 59 underway'],
  ['Episode 59 fountaining is underway at the north vent.', 'Episode 59 underway'],
  ['Episode 59 lava fountaining is occurring from the south vent.', 'Episode 59 underway'],
  ['Lava fountains began at 3:12 AM, marking the start of Episode 59.', 'Episode 59 underway'],
  ['Episode 59 resumed overnight with low fountaining.', 'Episode 59 underway'],
  ['Episode 59 ended at 5:40 PM when fountaining abruptly stopped.', 'Episode 59 ended'],
  ['Episode 59 will begin when the summit recovers.', ''],
  ['If Episode 59 started overnight, fountains would be visible.', ''],
  ['Episode 59 is expected to start in late December.', ''],
  ['Episode 59 has not started.', ''],
  ["Episode 59 hasn't started yet.", ''],
  ['When Episode 59 begins, lava fountains may reach 300 m.', ''],
  ['When Episode 59 started is unknown.', ''],
  ['The summit eruption is paused. Episode 58 ended Dec 14.', ''],
]
for (const [body, want] of cases) test(JSON.stringify(body), () => assert.equal(st(body), want))

import {notice, _internals} from '../early-warning.mjs'
const {combine, report, finish, ISSUE} = _internals
const now = ISSUE + 3600
function parse(body, issued = ISSUE) {
  return notice({noticeHtml: 'VNUM 332010. ' + body, obs: 'hvo', sent_unixtime: issued,
    noticeTitle: 'Update', noticeTypeCd: 'VAN', noticeHighestAlertLevel: 'ADVISORY',
    noticeHighestColorCode: 'YELLOW'}, now)
}
function banner(hans, instrument = {fresh:false, error:'offline'}) {
  const result = report({hans, wave:instrument, tilt:instrument, quakes:instrument}, now)
  return finish({...result, informational:{}}, now).status
}
for (const [body, want] of cases) test('Early Warning · ' + body, () => {
  const h = parse(body)
  assert.equal(h.onset, want === 'Episode 59 underway')
  assert.equal(h.ended, want === 'Episode 59 ended')
  const status = want ? h.ended ? 'ENDED' : 'STARTED' : 'QUIET'
  assert.equal(banner(h), status)
  assert.equal(banner(h, {fresh:true, count_1h:0, count_6h:0}), status)
})
test('latest confirmed event wins across history and instrument outages', () => {
  const end = parse('Episode 59 ended.')
  const resumed = parse('Episode 59 resumed.', ISSUE + 1)
  const update = parse('Wind update.', ISSUE + 2)
  assert.equal(banner(combine([end, update, resumed], false)), 'STARTED')
  assert.equal(banner(combine([resumed, end, parse('Episode 59 has ended.', ISSUE + 3)], false),
    {fresh:true, sustained_ratio:4, count_1h:10}), 'ENDED')
  assert.equal(banner(combine([resumed], true, ISSUE + 2)), 'STARTED')
})
