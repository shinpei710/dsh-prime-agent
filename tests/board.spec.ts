import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { BoardStore } from '../src/board/store.js'

const owner = { sessionId: 'lead-id', name: 'lead' }
const child = { sessionId: 'child-id', name: 'reviewer' }
const signal = new AbortController().signal
let directory: string

beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'prime-board-')) })
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

it('persists keyed updates with new sequence numbers and isolates trees', async () => {
  const store = new BoardStore(directory)
  await store.post('tree-one', owner, { topic: 'status', key: 'review', message: 'working' }, signal)
  await store.post('tree-one', owner, { topic: 'other', message: 'distinct' }, signal)
  const update = await store.post('tree-one', child, { topic: 'status', key: 'review', message: 'ready' }, signal)
  expect(update).toMatchObject({ updated: true, post: { seq: 3, author: child } })

  const reloaded = new BoardStore(directory)
  expect(await reloaded.read('tree-one', 'status', 1, 10)).toEqual({
    posts: [update.post], latestSeq: 3, hasMore: false,
  })
  expect(await reloaded.read('tree-one', undefined, 0, 1)).toMatchObject({
    posts: [{ seq: 2 }], hasMore: true,
  })
  expect(await reloaded.read('tree-two', undefined, 0, 10)).toEqual({ posts: [], latestSeq: 0, hasMore: false })
})

it('serializes concurrent claims, protects the owner, and permits expiry takeover', async () => {
  let now = 10
  const store = new BoardStore(directory, () => now)
  const otherStore = new BoardStore(directory, () => now)
  const results = await Promise.all([
    store.claim('tree', owner, 'file', 20, '', signal),
    otherStore.claim('tree', child, 'file', 20, '', signal),
  ])
  expect(results.filter(result => result.acquired)).toHaveLength(1)
  const winner = results.find(result => result.acquired)!.claim.owner
  const loser = winner.sessionId === owner.sessionId ? child : owner
  expect(await store.release('tree', loser, 'file', signal)).toEqual({ released: false })
  now = 30
  expect(await store.claim('tree', loser, 'file', 20, '', signal)).toMatchObject({ acquired: true, claim: { owner: loser } })
  expect(await store.release('tree', loser, 'file', signal)).toEqual({ released: true })
})

it('counts each session once and reports quorum and ties after a revised vote', async () => {
  const store = new BoardStore(directory)
  await store.vote('tree', owner, 'plan', 'yes', '', signal)
  await store.vote('tree', child, 'plan', 'no', '', signal)
  expect(await store.tally('tree', 'plan', 2)).toMatchObject({
    counts: { yes: 1, no: 1 }, quorumMet: true, tied: true, leader: null,
  })
  await store.vote('tree', child, 'plan', 'yes', 'revised', signal)
  expect(await store.tally('tree', 'plan', 3)).toMatchObject({
    counts: { yes: 2 }, totalVoters: 2, quorumMet: false, tied: false, leader: 'yes',
  })
})
