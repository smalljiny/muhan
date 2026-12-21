import { afterEach, describe, it, expect, vi } from 'vitest'
import { StatIndex, bonusOf, type ServerEvent } from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`meleeSkillPvpSocket.integration.test.ts`·`turnCooldownSkillLiveWorld.integration.test.ts`와 같은 문서화된 예외).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { RANGER } from '../combat/constants.js'
import { hasFlag } from '../world/door.js'
import { RPTRAK } from '../world/roomFlags.js'
import { searchInterval, trackChance, trackInterval } from '../world/searchTrack.js'
import { waitFor } from './wsTestClient.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
} from './multiAccountLiveWorld.testutil.js'

/*
 * 검색·추적 실소켓 통합 테스트(search-track-skills Story 7, 스펙 §3.10) — 실제 방 그래프를
 * `buildApp({ liveWorldDeps })`(plugin 조립: `buildGameCommandDeps`의 `searchTrack` 묶음 → 라우터 등록)에 싣고
 * 계정 셋의 WS 소켓으로 관통한다. 클라이언트 프레임 Zod 파싱 → 세션 FSM → 라우터 → 검색·추적 핸들러 → plugin
 * 송신(본인 반환·관찰자 sendToRoom)을 확인한다. 굴림만 스크립트 큐다(예산 초과·범위 밖·잔여를 모두 잡는다).
 *
 * 시계는 하네스 고정 `now = 0`이다. 그래서 검색 대기(포졸 3초)는 곧바로 재검색에서 거부되고, 5단계 재추적의
 * "대기가 지난" 상태는 A의 민첩 보너스를 5로 두어 추적 대기 간격이 0(다음 시도에 대기 없음, command4.c:906)이
 * 되게 해 만든다.
 */

/** 기준 데이터 50번 방(남쪽대로) — 숨은 돈주머니 1개, 흔적 '서', 동쪽 출구 69번. */
const ROOM = 50
const A = 'char-search-a'
const B = 'char-search-b'
const C = 'char-search-c'
const A_NAME = '포도대장'
const B_NAME = '철수'
const C_NAME = '영희'
/** 민첩 29 → bonus 5 → 추적 대기 0초. */
const A_DEXTERITY = 29

const ofType = <T extends ServerEvent['type']>(events: readonly ServerEvent[], type: T) =>
  events.filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type)

/** 소켓이 받은 검색·추적 관찰 이벤트(관찰자 단언용). */
const observedOf = (events: readonly ServerEvent[]) =>
  events.filter((e) => e.type === 'world:searchObserved' || e.type === 'world:trackObserved')

describe('검색·추적 world:search·world:track — 실소켓', () => {
  useLiveWorldTestEnv()
  afterEach(() => combatRngScript.reset())

  it('50번 방 숨은 돈주머니 검색 → 대기 거부 → 흔적 추적(서) → 다른 사람이 동쪽으로 나간 뒤 추적(동)', async () => {
    // (1) A(포졸)·B·C를 50번 방에 둔다. C는 5단계(B가 방을 떠난 뒤)의 관찰자다.
    const ranger = liveAccount(A, A_NAME, {
      currentRoom: ROOM,
      class: RANGER,
      stats: [16, A_DEXTERITY, 12, 10, 14],
    })
    const walker = liveAccount(B, B_NAME, { currentRoom: ROOM })
    const watcher = liveAccount(C, C_NAME, { currentRoom: ROOM })
    const { app, graph } = makeMultiAccountApp([ranger, walker, watcher])
    const room = graph.get(ROOM)
    // 전제 — 흔적 '서'가 실린 추적 가능 방이고, 숨은 후보는 돈주머니 하나다(비밀 출구·몬스터 없음).
    expect(room).toBeDefined()
    if (room === undefined) return
    expect(room.track).toBe('서')
    expect(hasFlag(room.flags, RPTRAK)).toBe(false)
    expect(room.exits.map((e) => e.name)).toContain('동')
    expect(room.creatures).toHaveLength(0)
    // 전제 — 포졸 검색 대기 3초, 민첩 보너스 5라 추적 대기 0초·굴림 1은 성공이다(버프 없음이라 유효 민첩 = 원 민첩).
    expect(searchInterval(RANGER)).toBe(3)
    const dexBonus = bonusOf(A_DEXTERITY)
    expect(dexBonus).toBe(5)
    expect(trackInterval(dexBonus)).toBe(0)
    expect(trackChance({ level: ranger.character.level, dexBonus })).toBeGreaterThanOrEqual(1)
    expect(ranger.character.stats[StatIndex.dexterity]).toBe(A_DEXTERITY)

    await app.ready()
    const a = await enterAs(app, ranger)
    const b = await enterAs(app, walker)
    const c = await enterAs(app, watcher)

    // (2) 검색 — 후보는 숨은 돈주머니 1개라 굴림 1회(1 → 포졸 확률 100 안).
    combatRngScript.load([1])
    a.ws.send(JSON.stringify({ type: 'world:search', id: 's1' }))
    await waitFor(
      () =>
        ofType(a.events, 'world:searched').length === 1 &&
        ofType(b.events, 'world:searchObserved').length === 1 &&
        ofType(c.events, 'world:searchObserved').length === 1,
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(a.events, 'world:searched')[0]).toEqual({
      type: 'world:searched',
      finds: [{ kind: 'item', name: '숨겨진 돈주머니' }],
    })
    for (const observer of [b, c]) {
      expect(ofType(observer.events, 'world:searchObserved')[0]).toMatchObject({
        actor: { characterId: A, name: A_NAME },
        found: true,
      })
    }
    // 본인은 관찰 이벤트를 받지 않는다.
    expect(observedOf(a.events)).toHaveLength(0)

    // (3) 곧바로 재검색 — 시계 0이라 남은 3초로 거부되고 굴림·관찰 통지가 없다.
    combatRngScript.load([])
    const bObservedBefore = observedOf(b.events).length
    const cObservedBefore = observedOf(c.events).length
    a.ws.send(JSON.stringify({ type: 'world:search', id: 's2' }))
    await waitFor(() => ofType(a.events, 'error').length === 1)
    expect(ofType(a.events, 'error')[0]).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '3초동안 기다리세요.',
      correlationId: 's2',
    })
    expect(ofType(a.events, 'world:searched')).toHaveLength(1)
    expect(combatRngScript.consumed()).toHaveLength(0)

    // (4) 추적 — 굴림 1 → 50번 방 흔적 '서'.
    combatRngScript.load([1])
    a.ws.send(JSON.stringify({ type: 'world:track', id: 't1' }))
    await waitFor(
      () =>
        ofType(a.events, 'world:tracked').length === 1 &&
        ofType(b.events, 'world:trackObserved').length === 1 &&
        ofType(c.events, 'world:trackObserved').length === 1,
    )
    // 3단계 거부는 관찰 통지가 없었다 — 4단계 이벤트 직전까지 B·C의 관찰 이벤트 수는 그대로다.
    expect(
      observedOf(b.events)
        .slice(bObservedBefore)
        .map((e) => e.type),
    ).toEqual(['world:trackObserved'])
    expect(
      observedOf(c.events)
        .slice(cObservedBefore)
        .map((e) => e.type),
    ).toEqual(['world:trackObserved'])
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(a.events, 'world:tracked')[0]).toEqual({
      type: 'world:tracked',
      outcome: 'found',
      direction: '서',
    })
    for (const observer of [b, c]) {
      expect(ofType(observer.events, 'world:trackObserved')[0]).toMatchObject({
        actor: { characterId: A, name: A_NAME },
      })
    }
    expect(observedOf(a.events)).toHaveLength(0)

    // (5) B가 동쪽으로 나간다 → 출발 방 흔적이 '동'이 된다.
    combatRngScript.load([])
    const bRoomsBefore = ofType(b.events, 'world:room').length
    b.ws.send(JSON.stringify({ type: 'world:move', direction: '동', id: 'm1' }))
    await waitFor(() => ofType(b.events, 'world:room').length > bRoomsBefore)
    const eastTarget = room.exits.find((e) => e.name === '동')?.targetRoomId
    expect(ofType(b.events, 'world:room').at(-1)?.roomId).toBe(eastTarget)
    expect(room.track).toBe('동')

    // 대기 0초라 같은 시각에 재추적한다 — 굴림 1 → 흔적 '동'.
    combatRngScript.load([1])
    a.ws.send(JSON.stringify({ type: 'world:track', id: 't2' }))
    await waitFor(
      () =>
        ofType(a.events, 'world:tracked').length === 2 &&
        ofType(c.events, 'world:trackObserved').length === 2,
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(a.events, 'world:tracked')[1]).toEqual({
      type: 'world:tracked',
      outcome: 'found',
      direction: '동',
    })
    expect(ofType(c.events, 'world:trackObserved')[1]).toMatchObject({
      actor: { characterId: A, name: A_NAME },
    })
    // 방을 떠난 B는 두 번째 추적 관찰 이벤트를 받지 않는다.
    expect(ofType(b.events, 'world:trackObserved')).toHaveLength(1)
    expect(observedOf(a.events)).toHaveLength(0)
    expect(ofType(a.events, 'error')).toHaveLength(1)
    expect(ofType(b.events, 'error')).toHaveLength(0)

    await shutdownApp(app, [a.ws, b.ws, c.ws])
  })
})
