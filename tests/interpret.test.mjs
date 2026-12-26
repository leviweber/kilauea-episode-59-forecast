// Run: node --test tests/interpret.test.mjs  (Node >=23.6 strips TS types natively). Not part of the UI bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import {interpret, issue} from '../frontend/src/model.ts'

const st = body => interpret(body, issue, 'VAN', issue + 36e5).status
const cases = [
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
