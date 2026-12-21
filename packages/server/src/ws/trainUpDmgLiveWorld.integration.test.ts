import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  isUpDmgActive,
  neededExp,
  resolveHpMax,
  resolveMpMax,
  serverEventSchema,
  UP_DMG_VITAL_BONUS,
  type Character,
  type ServerEvent,
} from 'shared'
import {
  UP_DMG_ACCOUNT_ID,
  UP_DMG_CHARACTER_ID,
  UP_DMG_ROOM,
  buildUpDmgHarness,
  seedUpDmgCharacter,
  type UpDmgLiveWorldHarness,
} from './upDmgLiveWorld.testutil.js'
import { INVINCIBLE } from '../combat/constants.js'
import { RTRAIN, goldToTrain } from '../progression/train.js'
import { F_ISSET, PUPDMG } from '../world/hexFlags.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch, type DispatchResult } from './router.js'

/**
 * 연마의 잠력격발 해제·만료 정리 라이브 월드 통합 테스트(#249 Story 14, 스펙 G3·G4, §3.6, D13).
 *
 * 프로덕션 조립(`createLiveWorldWiring`)의 deps를 plugin과 같은 `buildGameCommandDeps`로 라우터 레지스트리에
 * 연결하고 `dispatch`로 `progress:train`을 보낸다(Story 11 `upDmgLiveWorld.integration.test.ts`와 같은 방식).
 * 핸들러 deps를 손으로 조립하지 않는다. 연마는 굴림이 없어 난수 seam을 쓰지 않고, 재조립 실패는 전투
 * 레지스트리 `register` spy로만 주입한다.
 *
 * 장면은 단일 캐릭터 잠력격발 하네스(`upDmgLiveWorld.testutil.ts`)다. 진입 래퍼가 전투상태를 등록하므로 모든
 * 장면이 "전투상태 등록" 상태다. 훈련방은 시드 방을 RTRAIN 방으로 바꿔 끼워 만든다 — 무적(class 9)은 base
 * RTRAIN만 보면 클래스 비트 서브매칭이 면제된다. 시드 방 그대로면 `not-training-room` 거부(해제 동반)가 된다.
 *
 * "정리 전 만료값"은 활성으로 진입한 뒤 만료 슬롯을 돌리지 않고 시계만 `until` 너머로 옮기거나(성공 장면),
 * 오프라인 보정 뒤 hydrate 틱과 배치 틱을 갈라 재현한다(틱 경계 진입 장면).
 */

const ID = UP_DMG_CHARACTER_ID
/** 진입 틱 == 저장 lastSeenTick — 오프라인 보정(delta 0)이 끼지 않는다. */
const ENTRY_TICK = 1000
const UNTIL = 1120
const READY_AT = 2200
/** 무적 시드 level — 연마 성공 장면은 정확히 1레벨 오를 exp·gold를 준다(승급 경계와 무관한 배치 경로). */
const LEVEL = 7

/** 라우터 레지스트리 — plugin과 같은 `buildGameCommandDeps(wiring, liveWorldBinding)`. */
function dispatchTrain(h: UpDmgLiveWorldHarness): DispatchResult {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  return dispatch(
    registry,
    { type: 'progress:train', id: 't1' },
    { accountId: UP_DMG_ACCOUNT_ID, characterId: ID },
    createPermissivePermissionAdapter(),
  )
}

/** 시드 방을 base RTRAIN 훈련방으로 교체한다(진입 전에 부른다). */
function useTrainingRoom(h: UpDmgLiveWorldHarness): void {
  h.bundle.worldGraph.set(UP_DMG_ROOM, makeRoom({ roomId: UP_DMG_ROOM, flags: roomFlags(RTRAIN) }))
}

/** 정확히 1레벨 연마할 수 있는 exp·gold(배치 1회 뒤 다음 임계에 못 미친다). */
const TRAINABLE: Partial<Character> = {
  experience: neededExp(LEVEL),
  gold: goldToTrain(LEVEL),
}

interface SceneOptions {
  readonly training: boolean
  readonly overrides?: Partial<Character>
}

/** 활성 upDmg(until 1120·readyAt 2200)로 ENTRY_TICK에 진입한 무적 캐릭터. */
async function enteredActive({
  training,
  overrides = {},
}: SceneOptions): Promise<UpDmgLiveWorldHarness> {
  const h = buildUpDmgHarness(
    seedUpDmgCharacter({
      class: INVINCIBLE,
      level: LEVEL,
      lastSeenTick: ENTRY_TICK,
      upDmg: { until: UNTIL, readyAt: READY_AT },
      ...overrides,
    }),
  )
  if (training) useTrainingRoom(h)
  await h.enter({ hydrateTick: ENTRY_TICK })
  return h
}

/** 본인에게 송신된 만료 통지(만료 이벤트·character:stats) 타입 순서. 응답(반환) 이벤트는 포함하지 않는다. */
function noticeTypes(h: UpDmgLiveWorldHarness): string[] {
  return h.sent
    .filter(
      ({ to, event }) =>
        to === ID && (event.type === 'combat:upDmgExpired' || event.type === 'character:stats'),
    )
    .map(({ event }) => event.type)
}

function runSlotThrough(h: UpDmgLiveWorldHarness, from: number, to: number): void {
  for (let tick = from; tick <= to; tick += 1) {
    h.setNow(tick)
    h.runExpirySlot()
  }
}

function expectWireValid(events: readonly ServerEvent[]): void {
  for (const event of events) {
    expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('연마 — 재조립 실패 무확정(D13)', () => {
  // 성공 연마(활성 해제 뒤 1레벨 배치)와 활성 해제를 동반한 거부(훈련방 아님) 각각에 실패를 주입한다.
  const cases: ReadonlyArray<{ readonly name: string; readonly scene: SceneOptions }> = [
    { name: '성공 연마', scene: { training: true, overrides: TRAINABLE } },
    { name: '활성 해제 거부', scene: { training: false } },
  ]

  for (const { name, scene } of cases) {
    it(`${name}: 재조립이 던지면 error{internal}이고 라이브 문서·등록 전투상태·저장 대기열·송신이 모두 불변이다`, async () => {
      const h = await enteredActive(scene)
      const now = ENTRY_TICK + 10
      h.setNow(now)
      const before = h.live()
      const stateBefore = h.state()
      const hpBefore = stateBefore.hpCurrent
      const mpBefore = stateBefore.mpCurrent
      const goldBefore = before.gold
      const liveHpBefore = before.hpCurrent
      const liveMpBefore = before.mpCurrent
      const experienceBefore = before.experience
      const marksBefore = h.markedCharacters().length
      const sentBefore = h.sent.length
      expect(isUpDmgActive(before, now)).toBe(true)
      expect(F_ISSET(stateBefore.flags, PUPDMG)).toBe(true)

      const register = vi.spyOn(h.wiring.combatRegistry, 'register').mockImplementationOnce(() => {
        throw new Error('재조립 실패 주입')
      })

      const result = dispatchTrain(h)

      expect(register).toHaveBeenCalledTimes(1)
      expect(result.outcome).toBe('rejected')
      expect(result.events).toHaveLength(1)
      expect(result.events[0]).toMatchObject({
        type: 'error',
        code: 'internal',
        correlationId: 't1',
      })
      expect(
        result.events.some((e) => e.type === 'character:stats' || e.type === 'progress:trained'),
      ).toBe(false)

      // 라이브 문서 — 같은 참조, 레벨·골드·hp·mp·upDmg 그대로.
      const live = h.live()
      expect(live).toBe(before)
      expect(live.level).toBe(LEVEL)
      expect(live.gold).toBe(goldBefore)
      expect(live.hpCurrent).toBe(liveHpBefore)
      expect(live.mpCurrent).toBe(liveMpBefore)
      expect(live.experience).toBe(experienceBefore)
      expect(live.upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })

      // 등록 전투상태 — 같은 참조, hp·mp·PUPDMG 그대로.
      expect(h.state()).toBe(stateBefore)
      expect(h.state().hpCurrent).toBe(hpBefore)
      expect(h.state().mpCurrent).toBe(mpBefore)
      expect(F_ISSET(h.state().flags, PUPDMG)).toBe(true)

      // 저장 대기열 — markCharacterDirty 미호출. 송신 0.
      expect(h.markedCharacters()).toHaveLength(marksBefore)
      expect(h.sent).toHaveLength(sentBefore)
    })
  }
})

describe('연마 — 틱 경계 진입의 정리 전 만료값(§3.5 "진입 도중 만료")', () => {
  it('보정 until=2000·틱 2001 배치 뒤 exp 부족 연마는 error 1개이고 문서를 바꾸지 않으며, 다음 틱 슬롯이 만료·스탯을 1회씩 통지한다', async () => {
    // 저장 until == lastSeenTick == 1120, 틱 2000 hydrate → 보정 until 2000·readyAt 3080, 틱 2001 배치.
    const h = buildUpDmgHarness(
      seedUpDmgCharacter({
        class: INVINCIBLE,
        level: LEVEL,
        experience: 0,
        lastSeenTick: UNTIL,
        upDmg: { until: UNTIL, readyAt: READY_AT },
      }),
    )
    useTrainingRoom(h)
    await h.enter({ hydrateTick: 2000, placeTick: 2001 })
    const shifted = { until: 2000, readyAt: READY_AT + (2000 - UNTIL) }
    const before = h.live()
    expect(before.upDmg).toEqual(shifted)
    expect(isUpDmgActive(before, h.now())).toBe(false)
    // 해제의 기본 최대치 대입이 일어났다면 관측되도록 현재치가 기본 최대치보다 낮다.
    expect(before.hpCurrent).toBeLessThan(resolveHpMax(before))
    expect(before.mpCurrent).toBeLessThan(resolveMpMax(before))
    const stateBefore = h.state()
    const marksBefore = h.markedCharacters().length

    const result = dispatchTrain(h)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '경험이 부족합니다', correlationId: 't1' },
    ])
    const live = h.live()
    expect(live.upDmg).toEqual(shifted)
    expect(live.hpCurrent).toBe(before.hpCurrent)
    expect(live.mpCurrent).toBe(before.mpCurrent)
    expect(h.state()).toBe(stateBefore)
    expect(h.markedCharacters()).toHaveLength(marksBefore)
    expect(noticeTypes(h)).toEqual([])

    // 다음 틱 슬롯이 정리하고 만료 이벤트·character:stats를 1회씩 보낸다. 이후 슬롯은 재통지하지 않는다.
    h.setNow(2002)
    h.runExpirySlot()
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.live().upDmg).toEqual({ until: null, readyAt: shifted.readyAt })
    expect(h.live().hpCurrent).toBe(before.hpCurrent)
    expect(h.live().mpCurrent).toBe(before.mpCurrent)
    runSlotThrough(h, 2003, 2030)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expectWireValid(h.sent.map(({ event }) => event))
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('연마 — 정리 전 만료값에서 성공한 뒤 만료 정리의 현재치(§3.6 "전투상태 동기화")', () => {
  it('등록 전투상태 hp·mp가 연마 결과와 같고, 다음 슬롯의 정리 문서·저장 스냅샷·character:stats hp·mp도 연마 결과와 같다', async () => {
    // 활성 시전 직후처럼 늘어난 최대치까지 가득 찬 채 진입한다 — 만료 뒤에도 현재치는 그대로 남는다(D6).
    const base = seedUpDmgCharacter({ class: INVINCIBLE, level: LEVEL })
    const boostedHp = resolveHpMax(base) + UP_DMG_VITAL_BONUS
    const boostedMp = resolveMpMax(base) + UP_DMG_VITAL_BONUS
    const h = await enteredActive({
      training: true,
      overrides: { ...TRAINABLE, hpCurrent: boostedHp, mpCurrent: boostedMp },
    })
    const now = UNTIL + 1
    h.setNow(now)
    expect(h.live().upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })
    expect(isUpDmgActive(h.live(), now)).toBe(false)
    expect(h.state().hpCurrent).toBe(boostedHp)
    expect(h.state().mpCurrent).toBe(boostedMp)

    const result = dispatchTrain(h)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['progress:trained', 'character:stats', 'chat:notice'])
    expectWireValid(result.events)
    const trained = result.events[0]
    if (trained?.type !== 'progress:trained') throw new Error('progress:trained 없음')
    expect(trained.level).toBe(LEVEL + 1)
    expect(trained.levelsGained).toBe(1)
    // resync 클램프가 늘어난 현재치를 새 기본 최대치로 깎았다 — 이전 전투상태 hp·mp와 달라 동기화가 관측된다.
    const trainedHp = trained.hpCurrent
    const trainedMp = trained.mpCurrent
    expect(trainedHp).toBe(resolveHpMax(h.live()))
    expect(trainedMp).toBe(resolveMpMax(h.live()))
    expect(trainedHp).not.toBe(boostedHp)
    expect(trainedMp).not.toBe(boostedMp)

    // 결과 문서는 해제 없이 정리 전 값을 그대로 든다. 등록 전투상태 hp·mp는 결과 문서와 같다.
    expect(h.live().upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })
    expect(h.live().hpCurrent).toBe(trainedHp)
    expect(h.live().mpCurrent).toBe(trainedMp)
    expect(h.state().hpCurrent).toBe(trainedHp)
    expect(h.state().mpCurrent).toBe(trainedMp)
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)
    expect(noticeTypes(h)).toEqual([])

    // 다음 슬롯 — 정리 문서·저장 스냅샷·character:stats의 hp·mp가 연마 결과와 같다.
    const marksBefore = h.markedCharacters().length
    const sentBefore = h.sent.length
    h.setNow(now + 1)
    h.runExpirySlot()
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    const cleaned = h.live()
    expect(cleaned.upDmg).toEqual({ until: null, readyAt: READY_AT })
    expect(cleaned.level).toBe(LEVEL + 1)
    expect(cleaned.hpCurrent).toBe(trainedHp)
    expect(cleaned.mpCurrent).toBe(trainedMp)
    const marks = h.markedCharacters().slice(marksBefore)
    expect(marks).toHaveLength(1)
    expect(marks[0]).toMatchObject({
      upDmg: { until: null, readyAt: READY_AT },
      hpCurrent: trainedHp,
      mpCurrent: trainedMp,
    })
    const stats = h.sent
      .slice(sentBefore)
      .find(({ to, event }) => to === ID && event.type === 'character:stats')
    expect(stats?.event).toMatchObject({
      level: LEVEL + 1,
      hpCurrent: trainedHp,
      mpCurrent: trainedMp,
    })
    expect(h.state().hpCurrent).toBe(trainedHp)
    expect(h.state().mpCurrent).toBe(trainedMp)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('연마 — 활성 해제를 동반한 거부(G4)', () => {
  it('[character:stats, error]를 반환하고 저장 스냅샷은 until=null·hp·mp 기본 최대치이며, 이후 슬롯은 만료를 통지하지 않는다', async () => {
    // 훈련방이 아닌 시드 방 — 해제 뒤 location 게이트가 거부한다. 현재치는 기본 최대치보다 낮다.
    const h = await enteredActive({ training: false, overrides: { hpCurrent: 10, mpCurrent: 1 } })
    const now = ENTRY_TICK + 10
    h.setNow(now)
    const before = h.live()
    expect(isUpDmgActive(before, now)).toBe(true)
    const hpMax = resolveHpMax(before)
    const mpMax = resolveMpMax(before)
    expect(before.hpCurrent).toBeLessThan(hpMax)
    expect(before.mpCurrent).toBeLessThan(mpMax)
    const marksBefore = h.markedCharacters().length

    const result = dispatchTrain(h)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['character:stats', 'error'])
    expect(result.events[0]).toMatchObject({
      type: 'character:stats',
      hpCurrent: hpMax,
      hpMax,
      mpCurrent: mpMax,
      mpMax,
      level: LEVEL,
    })
    expect(result.events[1]).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '이곳에서는 연마할 수 없습니다',
      correlationId: 't1',
    })
    expectWireValid(result.events)

    // 저장 스냅샷 1회 — 해제 문서(until=null·readyAt 유지, hp·mp 기본 최대치 대입).
    const marks = h.markedCharacters().slice(marksBefore)
    expect(marks).toHaveLength(1)
    expect(marks[0]).toMatchObject({
      upDmg: { until: null, readyAt: READY_AT },
      hpCurrent: hpMax,
      mpCurrent: mpMax,
      level: LEVEL,
    })
    expect(h.live().upDmg).toEqual({ until: null, readyAt: READY_AT })
    expect(h.state().hpCurrent).toBe(hpMax)
    expect(h.state().mpCurrent).toBe(mpMax)
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)

    // 원래 만료 시각을 지나도 슬롯은 통지·마킹하지 않는다(until이 이미 null).
    runSlotThrough(h, now, UNTIL + 30)
    expect(noticeTypes(h)).toEqual([])
    expect(h.markedCharacters().slice(marksBefore)).toHaveLength(1)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
