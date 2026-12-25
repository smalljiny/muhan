import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Character, CreatureInstance, RoomNode, ServerEvent } from 'shared'
import type { CombatRng } from '../combat/dice.js'
import type { TickAwardCollector } from './tickAwardCollector.js'
import type { OnCombatTick } from '../world/creatureTick.js'

// 아래 세 mock은 `.harness/rules/testing.md` "비즈니스 로직 mock 금지"의 문서화된 예외다
// (resolverIdentity.test.ts 관례). 셋 다 실제 구현으로 위임하는 pass-through라 기존 테스트의 동작은 같다.
//
// - `defaultCombatRng`: wiring이 굴림 seam을 하드코딩하므로(D4 — 묶음에 rng seam을 뚫지 않는다) 결정적
//   라운드가 필요한 테스트만 `rngControl.impl`을 꽂는다. 비어 있으면 실 rng에 위임한다.
// - `createTickAwardCollector`: 수집기는 wiring 내부 인스턴스라 `finally` 해제를 관찰할 창구가 없다.
//   생성된 인스턴스를 잡아 두기만 한다(동작 불변).
// - `assembleDeathSeams`: 조립 횟수 관찰용 pass-through spy, 동작 불변.
const rngControl = vi.hoisted(() => ({ impl: null as CombatRng | null }))
const collectorSpy = vi.hoisted(() => ({ instances: [] as TickAwardCollector[] }))

vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const defaultCombatRng: CombatRng = (min, max) =>
    (rngControl.impl ?? actual.defaultCombatRng)(min, max)
  return { ...actual, defaultCombatRng }
})

vi.mock('./tickAwardCollector.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./tickAwardCollector.js')>()
  return {
    ...actual,
    createTickAwardCollector: (): TickAwardCollector => {
      const collector = actual.createTickAwardCollector()
      collectorSpy.instances.push(collector)
      return collector
    },
  }
})

vi.mock('./assembleDeathSeams.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./assembleDeathSeams.js')>()
  return { ...actual, assembleDeathSeams: vi.fn(actual.assembleDeathSeams) }
})

import { assembleDeathSeams } from './assembleDeathSeams.js'
import { createAttackHandler } from './handlers/attack.js'
import { makeCreature } from '../world/roomFixtures.testutil.js'
import { accumulateDamage } from '../combat/enmity.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { normalizeHandlerEvents } from './router.js'
import {
  NOW_TICK,
  makeBundle,
  makeCharacter,
  makeRoom,
  type Harness,
} from './combatWiring.testutil.js'

/**
 * 전투 연결 테스트 — 몬스터 전투 tick 조립(반격 라운드·원장 라우터·사망 seam 공유·몬스터 단위 격리·수집기
 * 분리). 결정적 라운드를 위해 굴림 seam·수집기·사망 seam 조립을 pass-through mock으로 관찰한다. 세션 수명·
 * attackDeps 파생·슬롯 조립은 `combatWiring.test.ts`가 맡는다.
 */

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createLiveWorldWiring — 몬스터 전투 tick 조립', () => {
  /** 항상 상한을 내는 굴림 — 명중 확정·최대 피해·크리/불발 미발생으로 라운드가 결정적이다. */
  const maxRng: CombatRng = (_min, max) => max

  /** 반격으로 죽지 않을 만큼 단단한 몬스터. experience=hpmax라 보상 = 원장 누적 피해(정수 버림 없음). */
  function makeTarget(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
    return makeCreature('4:c0', '고블린', {
      hpmax: 1000,
      hpcur: 1000,
      experience: 1000,
      ndice: 1,
      sdice: 4,
      enemies: ['char-1'],
      ...overrides,
    })
  }

  type Setup = {
    readonly wiring: ReturnType<typeof createLiveWorldWiring>
    readonly handler: OnCombatTick
    readonly bind: ReturnType<typeof vi.fn<(handler: OnCombatTick) => void>>
    readonly send: ReturnType<typeof vi.fn<(id: string, event: ServerEvent) => void>>
    readonly room: RoomNode
    readonly creature: CreatureInstance
    readonly character: Character
    readonly h: Harness
  }

  /** 묶음에 bind spy를 실어 조립하고 char-1을 배치한다. 꽂힌 핸들러를 돌려준다. */
  function setup(
    creature: CreatureInstance,
    bundleOverrides: Partial<LiveWorldWiringBundle> = {},
  ): Setup {
    const room = makeRoom(4, { creatures: [creature] })
    const worldGraph = new Map<number, RoomNode>([[4, room]])
    const character = makeCharacter('char-1', 4)
    const bind = vi.fn<(handler: OnCombatTick) => void>()
    const h = makeBundle(worldGraph, character, { bindCombatTick: bind, ...bundleOverrides })
    const send = vi.fn<(id: string, event: ServerEvent) => void>()
    const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: send })
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
    const handler = bind.mock.calls[0]?.[0]
    if (handler === undefined) throw new Error('bindCombatTick에 핸들러가 꽂히지 않았다')
    return { wiring, handler, bind, send, room, creature, character, h }
  }

  /** 인스턴스별 `begin` spy를 걸고 `run`을 실행해, 그동안 `begin`이 불린 수집기 인스턴스를 돌려준다. */
  function beganDuring(run: () => void): TickAwardCollector[] {
    const spies = collectorSpy.instances.map((c) => [c, vi.spyOn(c, 'begin')] as const)
    run()
    const began = spies.filter(([, spy]) => spy.mock.calls.length > 0).map(([c]) => c)
    for (const [, spy] of spies) spy.mockRestore()
    return began
  }

  /**
   * 행동으로 tick 수집기를 식별한다 — 정상 tick 1회 동안 `begin`이 불린 유일한 인스턴스다. 그 인스턴스가
   * 공격 의존의 오프너 수집기와 같으면 두 범위가 한 가변 집합을 공유하는 것이다(OQ3 분리 가드).
   */
  function identifyTickCollector(s: Setup): TickAwardCollector {
    const began = beganDuring(() => s.handler(s.creature, s.room))
    expect(began).toHaveLength(1)
    const [collector] = began
    if (collector === undefined) throw new Error('tick 수집기 미식별')
    expect(collector).not.toBe(s.wiring.attackDeps.openerAwards)
    return collector
  }

  beforeEach(() => {
    rngControl.impl = maxRng
    collectorSpy.instances.length = 0
  })

  afterEach(() => {
    rngControl.impl = null
  })

  it('bindCombatTick이 핸들러 함수를 정확히 1회 받는다', () => {
    const { bind } = setup(makeTarget())

    expect(bind).toHaveBeenCalledTimes(1)
    expect(bind.mock.calls[0]?.[0]).toBeTypeOf('function')
  })

  it('bindCombatTick 미주입 묶음도 throw 없이 조립된다', () => {
    const room = makeRoom(4)
    const h = makeBundle(new Map([[4, room]]), makeCharacter('char-1', 4))

    expect(() => createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })).not.toThrow()
  })

  it('transport와 bindCombatTick을 모두 생략한 부분 조립이 성공한다', () => {
    const room = makeRoom(4)
    const h = makeBundle(new Map([[4, room]]), makeCharacter('char-1', 4))

    const wiring = createLiveWorldWiring(h.bundle)

    expect(wiring.attackDeps).toBeDefined()
    expect(wiring.combatRegistry).toBeDefined()
  })

  it('꽂힌 핸들러의 라운드가 wiring.combatRegistry의 플레이어 hp를 바꾼다(같은 레지스트리)', () => {
    const { wiring, handler, room, creature, character } = setup(makeTarget())
    const hpBefore = wiring.combatRegistry.get('char-1')?.hpCurrent

    handler(creature, room)

    // maxRng: 몬스터 근접이 명중해 피해(최소 1)를 깎는다. 정확한 피해 산술은 attackStats 단위 테스트 몫이다.
    expect(hpBefore).toBe(character.hpCurrent)
    expect(wiring.combatRegistry.get('char-1')?.hpCurrent).toBeLessThan(character.hpCurrent)
  })

  it('반격 데미지가 공격 핸들러의 원장 라우터에 쌓여 이후 오프너 처치 보상에 합산된다', () => {
    const { wiring, handler, room, creature, h } = setup(makeTarget())
    // 오프너 처치자 — 몬스터의 적이 아니라 tick 반격에 참여하지 않는다.
    const opener = makeCharacter('char-2', 4, { name: '오프너' })
    wiring.liveWorldBinding.entry.place({ character: opener, inventory: [] })

    handler(creature, room)

    const counterDamage = wiring.attackDeps.ledgers.for(creature.instanceId).get('char-1') ?? 0
    expect(counterDamage).toBeGreaterThan(0)
    expect(creature.hpcur).toBe(1000 - counterDamage)

    // 오프너 한 방에 죽도록 hp를 낮춘다(같은 몬스터 객체 — 원장 키는 instanceId).
    creature.hpcur = 1
    const attack = createAttackHandler(wiring.attackDeps)
    attack(
      { type: 'combat:attack', target: '고블린' },
      { accountId: 'acct-2', characterId: 'char-2' },
    )

    expect(room.creatures).not.toContain(creature)
    // tick 반격만 한 char-1이 보상을 받는다 — 원장이 갈렸다면 char-1은 기여자가 아니라 0이다.
    // 보상 = expdiv(experience*damage/hpmax = 누적 피해) + 그룹킬 가산(기여자 2명 → experience/10).
    expect(h.liveRegistry.get('char-1')?.character.experience).toBe(counterDamage + 1000 / 10)
    expect(h.liveRegistry.get('char-2')?.character.experience).toBeGreaterThan(0)
  })

  it('사망 seam은 1회만 조립돼 반격 처치도 같은 seam(경험치 적립·수령자 통지)을 탄다', () => {
    const { handler, room, creature, h, send } = setup(makeTarget({ hpcur: 1 }))

    handler(creature, room)

    expect(vi.mocked(assembleDeathSeams)).toHaveBeenCalledTimes(1)
    expect(room.creatures).not.toContain(creature)
    const experience = h.liveRegistry.get('char-1')?.character.experience ?? 0
    expect(experience).toBeGreaterThan(0)
    expect(send).toHaveBeenCalledWith(
      'char-1',
      expect.objectContaining({ type: 'character:stats', experience }),
    )
  })

  it('combatTick이 throw하면 래퍼가 몬스터 단위로 격리해 로그만 남기고, finally로 수집기를 끈다', () => {
    let nowThrows = false
    const now = (): number => {
      if (nowThrows) throw new Error('시계 실패')
      return NOW_TICK
    }
    const s = setup(makeTarget(), { now })
    const { wiring, handler, room, creature, h } = s
    const collector = identifyTickCollector(s)

    nowThrows = true
    // 예외가 creatureTick으로 새면 그 tick의 나머지 방·몬스터 처리가 끊긴다 — 래퍼가 삼켜야 한다.
    expect(() => handler(creature, room)).not.toThrow()
    nowThrows = false

    // 어느 몬스터가 실패했는지 남는다(WorldClock 슬롯 catch는 slot 이름만 남긴다).
    const logError = vi.mocked(h.bundle.logger.error)
    expect(logError).toHaveBeenCalledTimes(1)
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        err: new Error('시계 실패'),
        creatureInstanceId: creature.instanceId,
        roomId: room.roomId,
      }),
      expect.any(String),
    )

    // 다음 tick(begin()) 없이 오프너 경로로 사망 관찰자를 실행한다. 수집기가 켜진 채 남았다면 기록된다.
    accumulateDamage(wiring.attackDeps.ledgers.for(creature.instanceId), 'char-1', 10)
    wiring.attackDeps.fireCreatureDeath(creature, room, NOW_TICK)

    expect(h.liveRegistry.get('char-1')?.character.experience).toBeGreaterThan(0)
    expect(collector.current().size).toBe(0)
  })

  it('공격 핸들러는 tick 수집기의 begin을 부르지 않는다 (오프너 인스턴스만 연다)', () => {
    const s = setup(makeTarget())
    const attack = createAttackHandler(s.wiring.attackDeps)
    let events: readonly ServerEvent[] = []

    const attackBegan = beganDuring(() => {
      events = normalizeHandlerEvents(
        attack(
          { type: 'combat:attack', target: '고블린' },
          { accountId: 'acct-1', characterId: 'char-1' },
        ),
      )
    })

    // 공격이 initiateAttack까지 갔다 — 거부 갈래(begin 이전)로 빠지면 이 케이스는 공허하다.
    expect(events[0]).toMatchObject({ type: 'combat:attacked' })
    expect(attackBegan).toHaveLength(1)
    expect(attackBegan[0]).toBe(s.wiring.attackDeps.openerAwards)
    expect(attackBegan).not.toContain(identifyTickCollector(s))
  })

  it('로거 자체가 throw해도 핸들러는 throw하지 않는다', () => {
    let nowThrows = false
    const now = (): number => {
      if (nowThrows) throw new Error('시계 실패')
      return NOW_TICK
    }
    const logger = {
      warn: vi.fn(),
      error: vi.fn(() => {
        throw new Error('로거 실패')
      }),
    }
    const { handler, room, creature } = setup(makeTarget(), { now, logger })

    nowThrows = true
    expect(() => handler(creature, room)).not.toThrow()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('라운드 결과가 transport.sendToCharacter로 combat:round를 보낸다', () => {
    const { handler, room, creature, send } = setup(makeTarget())

    handler(creature, room)

    expect(send).toHaveBeenCalledWith('char-1', expect.objectContaining({ type: 'combat:round' }))
  })
})
