import { describe, expect, it } from 'vitest'
import { MARRIAGE_TEXT } from 'shared'
import { FEMALE, MALE } from '../items/flags.js'
import {
  idOf,
  marriageFrames,
  useMarriageLiveWorld,
  type MarriageSeed,
} from './marriageLiveWorld.testutil.js'

/**
 * 접속하지 않은 배우자와의 이혼 통합 테스트(marriage-commands 스펙 §3.10, 원본 command11.c:1304-1316) — 실 Mongo의
 * 이름 조회로 삭제된 배우자(V4)와 접속하지 않은 배우자(V5)를 가른다. 조회가 끝난 뒤에야 결과가 온다.
 */

const A: MarriageSeed = {
  key: 'gone-a',
  name: '견우',
  character: { gender: MALE, spouseName: '직녀' },
}
const B: MarriageSeed = {
  key: 'gone-b',
  name: '직녀',
  character: { gender: FEMALE, spouseName: '견우' },
}

/** 전체 테스트를 병렬로 돌릴 때를 위한 여유. */
const TEST_TIMEOUT_MS = 20_000

describe('이혼 — 접속하지 않은 배우자 (실 소켓 · 실 Mongo)', { timeout: TEST_TIMEOUT_MS }, () => {
  const live = useMarriageLiveWorld('muhan_marriage_divorce_gone_test')

  it('배우자 캐릭터가 삭제됐으면 결혼이 풀리고 저장된다', async () => {
    const world = await live.start([A, B])
    await live.softDelete(B)
    const deleted = await live.docOf(B)
    await world.enter(A)
    await world.drain(A)

    world.send(A, { type: 'marriage:divorce', id: 'v4' })
    expect(marriageFrames(await world.until(A, 'marriage:result'))).toEqual([
      { type: 'marriage:result', result: { kind: 'spouseGone' } },
    ])

    await live.flushSpouse(world, A, null)
    expect(await live.docOf(B)).toEqual(deleted)

    // 풀린 뒤에는 미혼이다.
    world.send(A, { type: 'marriage:divorce', id: 'v2' })
    expect(marriageFrames(await world.until(A, 'error'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: MARRIAGE_TEXT.notMarried,
        correlationId: 'v2',
      },
    ])
  })

  it('배우자가 있으나 접속하지 않았으면 거부하고 두 문서를 바꾸지 않는다', async () => {
    const world = await live.start([A, B])
    const before = [await live.docOf(A), await live.docOf(B)]
    await world.enter(A)
    await world.drain(A)

    world.send(A, { type: 'marriage:divorce', id: 'v5' })
    expect(marriageFrames(await world.until(A, 'error'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: MARRIAGE_TEXT.spouseOffline,
        correlationId: 'v5',
      },
    ])
    // 저장할 변경이 남지 않았고, 주기 저장을 돌려도 두 문서가 그대로다.
    expect(world.h.bundle.peekPending('characters', idOf(A))).toBeUndefined()
    world.h.clock.tick()
    await world.drain(A)
    expect([await live.docOf(A), await live.docOf(B)]).toEqual(before)

    // 접속을 끝낼 때의 저장까지 마쳐도 결혼은 그대로다.
    await world.leave(A)
    await world.h.saveEngine.shutdown()
    expect((await live.docOf(A))?.spouseName).toBe(B.name)
    expect(await live.docOf(B)).toEqual(before[1])
  })
})
