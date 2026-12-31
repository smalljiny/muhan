import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, emptySpellStore, setKnown, type Character, type ServerEvent } from 'shared'
import { F_ISSET, PHIDDN } from '../../world/hexFlags.js'
import { setFlag } from '../../world/door.js'
import { RNOMAG } from '../../world/roomFlags.js'
import { CLERIC, FIGHTER, MAGE } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { realmGrowthAmount } from '../../magic/realmGrowth.js'
import { grantBlind, grantSilence } from '../../combat/statusEffects.js'
import {
  NOW,
  actor,
  makeFragileCreature,
  makeToughCreature,
  receivedBy,
  receivedByOthers,
  run,
  sentEventType,
  statsCalls,
} from './attack.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { castCommand, expectWireValid, nameOf } from '../castFixtures.testutil.js'
import {
  OSP,
  TIER5_OSP,
  SPELL_NAME,
  TIER5_NAME,
  MAGE_COOLDOWN,
  caster,
  GROWTH_HP,
  makeGrowthCreature,
  observer,
  castSetup,
  magicCastOf,
  statsOf,
} from './castHandler.testutil.js'

/**
 * progress:cast 핸들러 스펙 — 게이트 → 대상 해석 → 실행(몬스터·자기) → 관찰자·기여자 통지 → 반영 → 응답
 * (스펙 §3.1·§3.3, G2~G5·D6·D13).
 *
 * 하네스는 attack 핸들러와 같은 `setup`을 쓴다 — 두 핸들러의 seam 집합이 같으므로(`CastHandlerDeps`)
 * 실 사망 seam·원장·라이브 레지스트리를 그대로 태우고 핸들러만 바꿔 끼운다. `setup`이 시드 조립 뒤
 * `composeCharacterFlags` 호출 계수를 비우므로 같은 부분 mock(실 구현 위임 spy)을 둔다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createCastHandler — 몬스터 대상 명중', () => {
  it('응답은 [magic:cast{hit}, character:stats] 순이고 MP가 osp.mp만큼 준다', () => {
    const h = castSetup({ creatures: [makeToughCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린', id: 'c1' }))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expectWireValid(events)
    const hpAfter = h.room.creatures[0]?.hpcur ?? 0
    expect(magicCastOf(events)).toEqual({
      type: 'magic:cast',
      outcome: 'hit',
      spellName: SPELL_NAME,
      targetName: '고블린',
      damage: 500 - hpAfter,
      killed: false,
      targetHealth: { cells: 15, tier: 'cyan' },
    })
    expect(statsOf(events).mpCurrent).toBe(50 - OSP.mp)
    // 적대 등록은 offensiveSpell 안에서 끝난다 — 살아남은 몬스터가 반격 대상으로 시전자를 안다.
    expect(h.room.creatures[0]?.enemies).toContain(actor.characterId)
  })

  it('instanceId로 같은 이름의 두 번째 몬스터를 지목해 명중한다', () => {
    const first = makeToughCreature({ instanceId: '1:c0' })
    const second = makeToughCreature({ instanceId: '1:c1' })
    const h = castSetup({ creatures: [first, second] })

    const events = run(h.handler, castCommand(SPELL_NAME, { instanceId: '1:c1' }))

    expect(magicCastOf(events)).toMatchObject({ outcome: 'hit', targetName: '고블린' })
    expectWireValid(events)
    expect(h.room.creatures[0]?.hpcur).toBe(500)
    expect(h.room.creatures[1]?.hpcur).toBeLessThan(500)
  })

  it('영역 성장량이 realm[osp.realm-1]에 반영되고 저장 마킹은 1회다(D13)', () => {
    const h = castSetup({ creatures: [makeGrowthCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    const cast = magicCastOf(events)
    const damage = cast.outcome === 'hit' ? cast.damage : 0
    const growth = realmGrowthAmount(damage, 100, GROWTH_HP)
    expect(growth).toBeGreaterThan(0) // 전제 — 성장량이 있는 명중이다.
    const live = h.liveRegistry.get(actor.characterId)?.character
    expect(live?.realm[OSP.realm - 1]).toBe(growth)
    expect(live?.mpCurrent).toBe(50 - OSP.mp)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(actor.characterId, live)
    // 재조립 — 등록된 전투상태도 새 realm을 본다(다음 시전의 bns 입력).
    expect(h.combatRegistry.get(actor.characterId)?.realm[OSP.realm - 1]).toBe(growth)
  })

  it('G5 — 성장량이 있는 명중 직후 재시전은 ⑤로 거부되고 now === nextCastAt이면 통과한다', () => {
    const h = castSetup({ creatures: [makeGrowthCreature()] })
    run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))
    // 전제 — 영역 성장이 재조립을 일으켰어도 대기시간이 풀리지 않아야 한다(carry).
    expect(h.liveRegistry.get(actor.characterId)?.character.realm[OSP.realm - 1]).toBeGreaterThan(0)

    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
    expect(run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))).toEqual([
      { type: 'error', code: 'rule_rejected', message: `${MAGE_COOLDOWN}초동안 기다리세요.` },
    ])

    h.nowFn.mockReturnValue(NOW + MAGE_COOLDOWN)
    const again = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))
    expect(magicCastOf(again).outcome).toBe('hit')
  })
})

// ── 처치 ─────────────────────────────────────────────────────────────────────

describe('createCastHandler — 처치', () => {
  it('응답 세 번째로 죽은 몬스터가 빠진 world:room이 붙는다', () => {
    const h = castSetup({ creatures: [makeFragileCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats', 'world:room'])
    expectWireValid(events)
    expect(magicCastOf(events)).toMatchObject({ outcome: 'hit', killed: true })
    const room = events[2]
    expect(room?.type === 'world:room' ? room.creatures : undefined).toEqual([])
  })

  it('사망 seam이 엔트리를 교체해도 경험치가 유지된다(재조회)', () => {
    const h = castSetup({ creatures: [makeFragileCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    // 첫 주문 처치 — 적대 등록이 사망 seam 전에 끝나 보상 100을 받는다.
    expect(statsOf(events).experience).toBe(100)
    const live = h.liveRegistry.get(actor.characterId)?.character
    expect(live?.experience).toBe(100)
    expect(live?.mpCurrent).toBe(50 - OSP.mp)
    expect(live?.realm[OSP.realm - 1]).toBe(realmGrowthAmount(1, 100, 1))
  })

  it('다른 기여자에게는 character:stats를 1회 보내고 시전자에게는 보내지 않는다', () => {
    const h = castSetup({
      others: [observer()],
      creatures: [makeFragileCreature({ enemies: ['char-2'] })],
    })
    h.ledgers.for('1:c0').set('char-2', 1)

    run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    const stats = statsCalls(h.sendToCharacter)
    expect(stats.map(([id]) => id)).toEqual(['char-2'])
    expect(receivedBy(h.sendToCharacter, actor.characterId)).toEqual([])
  })

  it('라이브 재조회에 실패하면 error{internal}', () => {
    const h = castSetup({
      creatures: [makeToughCreature()],
      resolveCharacterName: () => '시전자',
    })
    const original = h.liveRegistry.get(actor.characterId)
    h.liveGet.mockClear()
    h.liveGet.mockReturnValueOnce(original).mockReturnValueOnce(undefined)

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린', id: 'z' }))

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'z' }),
    ])
  })
})

// ── 대상의 체력 막대 ──────────────────────────────────────────────────────────

describe('createCastHandler — 대상의 체력 막대', () => {
  it('명중하면 시전자만 피해를 뺀 체력의 막대를 받는다', () => {
    // 최소 피해 1로도 맞기 전 854의 9칸이 8칸이다.
    const h = castSetup({
      others: [observer()],
      creatures: [makeToughCreature({ hpmax: 1600, hpcur: 854 })],
    })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(h.room.creatures[0]?.hpcur).toBeLessThan(854)
    expect(magicCastOf(events)).toMatchObject({ targetHealth: { cells: 8, tier: 'yellow' } })
    const others = receivedByOthers(h.sendToCharacter, actor.characterId)
    expect(others.length).toBeGreaterThan(0)
    expect(JSON.stringify(others)).not.toContain('targetHealth')
  })

  it('처치하면 빈 막대다', () => {
    const h = castSetup({ creatures: [makeFragileCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(magicCastOf(events)).toMatchObject({
      killed: true,
      targetHealth: { cells: 0, tier: 'red' },
    })
  })

  it('실패와 자신에게 건 주문에는 필드가 없다', () => {
    const failed = castSetup({ rng: maxRollRng, creatures: [makeToughCreature()] })
    const self = castSetup()

    const failedCast = magicCastOf(
      run(failed.handler, castCommand(SPELL_NAME, { target: '고블린' })),
    )
    const selfCast = magicCastOf(run(self.handler, castCommand(SPELL_NAME)))

    expect(failedCast.outcome).toBe('failed')
    expect(failedCast).not.toHaveProperty('targetHealth')
    expect(selfCast.outcome).toBe('self')
    expect(selfCast).not.toHaveProperty('targetHealth')
  })
})

// ── 자기대상 ─────────────────────────────────────────────────────────────────

describe('createCastHandler — 자기대상', () => {
  it('응답은 [magic:cast{self}, character:stats]이고 HP·MP가 줄고 영역 성장은 없다', () => {
    const h = castSetup()

    const events = run(h.handler, castCommand(SPELL_NAME))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expectWireValid(events)
    const cast = magicCastOf(events)
    expect(cast).toMatchObject({ outcome: 'self', spellName: SPELL_NAME, clampedToOne: false })
    const damage = cast.outcome === 'self' ? cast.damage : 0
    expect(damage).toBeGreaterThan(0)
    const stats = statsOf(events)
    expect(stats.hpCurrent).toBe(42 - damage)
    expect(stats.mpCurrent).toBe(50 - OSP.mp)
    expect(h.liveRegistry.get(actor.characterId)?.character.realm).toEqual([0, 0, 0, 0])
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('HP가 1 미만이 되면 1에서 멈추고 clampedToOne이 실린다', () => {
    const h = castSetup({ character: caster({ hpCurrent: 1 }) })

    const events = run(h.handler, castCommand(SPELL_NAME))

    expect(magicCastOf(events)).toMatchObject({ outcome: 'self', clampedToOne: true })
    expect(statsOf(events).hpCurrent).toBe(1)
  })

  it('G5 — 자기 시전 직후 재시전은 ⑤로 거부되고 now === nextCastAt이면 통과한다', () => {
    const h = castSetup()
    run(h.handler, castCommand(SPELL_NAME))

    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
    expect(run(h.handler, castCommand(SPELL_NAME))).toEqual([
      { type: 'error', code: 'rule_rejected', message: `${MAGE_COOLDOWN}초동안 기다리세요.` },
    ])

    h.nowFn.mockReturnValue(NOW + MAGE_COOLDOWN)
    expect(magicCastOf(run(h.handler, castCommand(SPELL_NAME))).outcome).toBe('self')
  })
})

// ── 실패·도술사 전용 ─────────────────────────────────────────────────────────

describe('createCastHandler — failed·mage-only', () => {
  /** failed·mage-only 공통 불변식 — 응답 2건, nextCastAt 0, 몬스터·관찰자 무변화. */
  function expectNoCooldownNoObservers(
    h: ReturnType<typeof castSetup>,
    events: readonly ServerEvent[],
  ): void {
    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expectWireValid(events)
    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(0)
    expect(receivedBy(h.sendToCharacter, 'char-2')).toEqual([])
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  }

  it('failed — MP만 줄고 몬스터 HP·enemies는 그대로다', () => {
    // MAGE spell_fail 확률 85 — 최대 굴림(100)이면 실패한다.
    const h = castSetup({ rng: maxRollRng, others: [observer()], creatures: [makeToughCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(magicCastOf(events)).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: SPELL_NAME,
    })
    expect(statsOf(events).mpCurrent).toBe(50 - OSP.mp)
    expect(h.room.creatures[0]?.hpcur).toBe(500)
    expect(h.room.creatures[0]?.enemies ?? []).toEqual([])
    expectNoCooldownNoObservers(h, events)
  })

  it('mage-only(몬스터 대상) — 비-MAGE의 tier5는 마나만 소비하고 몬스터는 그대로다', () => {
    const h = castSetup({
      character: caster({ class: FIGHTER }),
      others: [observer()],
      creatures: [makeToughCreature()],
    })

    const events = run(h.handler, castCommand(TIER5_NAME, { target: '고블린' }))

    expect(magicCastOf(events)).toEqual({
      type: 'magic:cast',
      outcome: 'mage-only',
      spellName: TIER5_NAME,
    })
    expect(statsOf(events).mpCurrent).toBe(50 - TIER5_OSP.mp)
    expect(h.room.creatures[0]?.hpcur).toBe(500)
    expect(h.room.creatures[0]?.enemies ?? []).toEqual([])
    expectNoCooldownNoObservers(h, events)
  })

  it('mage-only(자기대상) — 마나도 HP도 그대로다', () => {
    const h = castSetup({ character: caster({ class: FIGHTER }), others: [observer()] })

    const events = run(h.handler, castCommand(TIER5_NAME))

    expect(magicCastOf(events)).toMatchObject({ outcome: 'mage-only' })
    expect(statsOf(events)).toMatchObject({ mpCurrent: 50, hpCurrent: 42 })
    expectNoCooldownNoObservers(h, events)
  })
})

// ── 관찰자 전송 ──────────────────────────────────────────────────────────────

describe('createCastHandler — 관찰자 전송', () => {
  const casterRef = { characterId: 'char-1', name: '시전자' }

  it('몬스터 명중은 시전자를 뺀 점유자에게 magic:observed{creature, killed:false}를 보낸다', () => {
    const h = castSetup({ others: [observer()], creatures: [makeToughCreature()] })

    run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(receivedBy(h.sendToCharacter, 'char-2')).toEqual([
      {
        type: 'magic:observed',
        actor: casterRef,
        spellName: SPELL_NAME,
        target: { kind: 'creature', name: '고블린' },
        killed: false,
      },
    ])
    expect(receivedBy(h.sendToCharacter, actor.characterId)).toEqual([])
  })

  it('처치하면 magic:observed{killed:true} 뒤에 world:room이 따른다', () => {
    const h = castSetup({ others: [observer()], creatures: [makeFragileCreature()] })

    run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    const received = receivedBy(h.sendToCharacter, 'char-2')
    expect(received.map((e) => e.type)).toEqual(['magic:observed', 'world:room'])
    expect(received[0]).toMatchObject({ killed: true })
    expectWireValid(received)
  })

  it('자기대상은 magic:observed{target:self}를 killed 없이 보낸다', () => {
    const h = castSetup({ others: [observer()] })

    run(h.handler, castCommand(SPELL_NAME))

    const received = receivedBy(h.sendToCharacter, 'char-2')
    expect(received).toEqual([
      { type: 'magic:observed', actor: casterRef, spellName: SPELL_NAME, target: { kind: 'self' } },
    ])
    expect(received[0] !== undefined && 'killed' in received[0]).toBe(false)
    expectWireValid(received)
  })

  it('시전자 이름이 해석되지 않으면 관찰자 통지를 생략하고 응답은 그대로다', () => {
    const h = castSetup({
      others: [observer()],
      creatures: [makeToughCreature()],
      resolveCharacterName: (id) => (id === 'char-2' ? '조력자' : undefined),
    })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(receivedBy(h.sendToCharacter, 'char-2')).toEqual([])
    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
  })

  it('2a 전송이 던져도 2b world:room과 시전자 응답은 이어진다', () => {
    const h = castSetup({
      others: [observer()],
      creatures: [makeFragileCreature()],
      sendToRoom: (real) => (room, event, exclude) => {
        if (sentEventType(event) === 'magic:observed') throw new Error('boom')
        real(room, event, exclude)
      },
    })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(receivedBy(h.sendToCharacter, 'char-2').map((e) => e.type)).toEqual(['world:room'])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats', 'world:room'])
  })

  it('전송 실패 로그는 몬스터 대상이면 targetInstanceId를, 자기대상이면 casterId만 싣는다', () => {
    const throwingObserved =
      (real: SendToRoom): SendToRoom =>
      (room, event, exclude) => {
        if (sentEventType(event) === 'magic:observed') throw new Error('boom')
        real(room, event, exclude)
      }
    const creature = makeToughCreature()
    const atCreature = castSetup({
      others: [observer()],
      creatures: [creature],
      sendToRoom: throwingObserved,
    })
    run(atCreature.handler, castCommand(SPELL_NAME, { target: '고블린' }))
    expect(atCreature.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        casterId: actor.characterId,
        targetInstanceId: creature.instanceId,
        step: 'observed',
      }),
      expect.any(String),
    )

    const atSelf = castSetup({ others: [observer()], sendToRoom: throwingObserved })
    run(atSelf.handler, castCommand(SPELL_NAME))
    expect(atSelf.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ casterId: actor.characterId, step: 'observed' }),
      expect.any(String),
    )
    const selfCalls: ReadonlyArray<readonly unknown[]> = vi.mocked(atSelf.logger.error).mock.calls
    const selfFields = selfCalls.map(([fields]) => fields)
    expect(selfFields.length).toBeGreaterThan(0)
    for (const fields of selfFields) expect(fields).not.toHaveProperty('targetInstanceId')
  })
})

// ── 은신 해제(#247) ──────────────────────────────────────────────────────────

/**
 * 시전 은신 해제 지점(스펙 §3.3) — 오라클 cast()는 ⑤ 대기 통과 직후 `F_CLR(PHIDDN)`(magic1.c:86)을 하고 그
 * 뒤에 주문 종류·class·마나·습득·대상을 본다. 즉 ①~⑤ 거부는 풀지 않고, ⑥ 이후 거부·성공은 푼다. 지원 주문
 * 경로도 같은 지점(⑥ 통과)이라 같은 규칙이다.
 */
describe('createCastHandler — 은신 해제', () => {
  const HIDDEN = { hidden: { until: NOW + 100 } } as const
  const hiddenCaster = (overrides: Partial<Character> = {}): Character =>
    caster({ ...HIDDEN, ...overrides })

  /** 은신이 그대로 남았는지 — 해제 0회와 라이브 문서 hidden 유지를 함께 본다. */
  function expectStillHidden(h: ReturnType<typeof castSetup>): void {
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.liveRegistry.get(actor.characterId)?.character.hidden).toEqual({ until: NOW + 100 })
  }

  /** 해제가 정확히 1회였고 라이브 문서가 풀린 상태인지. */
  function expectReleased(h: ReturnType<typeof castSetup>): void {
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.liveRegistry.get(actor.characterId)?.character.hidden).toBeNull()
  }

  it.each([
    ['① 실명', () => grantBlind(hiddenCaster(), NOW + 10), SPELL_NAME],
    ['② 침묵', () => grantSilence(hiddenCaster(), NOW + 10), SPELL_NAME],
    ['③ 주문명 없음', () => hiddenCaster(), '없는주문'],
  ])('%s 거부는 은신을 풀지 않는다', (_label, character, spell) => {
    const h = castSetup({ character: character(), creatures: [makeToughCreature()] })

    const events = run(h.handler, castCommand(spell))

    expect(events).toEqual([expect.objectContaining({ code: 'rule_rejected' })])
    expectStillHidden(h)
  })

  it('④ RNOMAG 거부는 은신을 풀지 않는다', () => {
    const h = castSetup({ character: hiddenCaster(), creatures: [makeToughCreature()] })
    setFlag(h.room.flags, RNOMAG)

    const events = run(h.handler, castCommand(SPELL_NAME))

    expect(events).toEqual([
      expect.objectContaining({
        code: 'rule_rejected',
        message: '주술을 출수 하는데 실패 하셨습니다.',
      }),
    ])
    expectStillHidden(h)
  })

  it('⑤ 대기 거부는 은신을 풀지 않는다', () => {
    const h = castSetup({
      character: hiddenCaster(),
      carry: {
        hpCurrent: 42,
        mpCurrent: 50,
        nextAttackAt: 0,
        nextCastAt: NOW + 2,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })

    const events = run(h.handler, castCommand(SPELL_NAME))

    expect(events).toEqual([expect.objectContaining({ message: '2초동안 기다리세요.' })])
    expectStillHidden(h)
  })

  it('⑥ 미지원 주문 거부는 ⑤ 통과 뒤라 은신을 푼다', () => {
    const h = castSetup({ character: hiddenCaster() })

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.SRECAL)))

    expect(events).toEqual([expect.objectContaining({ message: '아직 쓸 수 없는 주문입니다.' })])
    expectReleased(h)
  })

  it.each([
    ['⑦ class 0', { class: 0 }, '당신은 공격주문을 쓸 수 없는 직업을 갖고 있습니다.'],
    ['⑧ 마나 부족', { mpCurrent: 0 }, '당신의 도력이 부족합니다.'],
  ])('%s 거부도 은신을 푼다', (_label, overrides, message) => {
    const h = castSetup({ character: hiddenCaster(overrides), creatures: [makeToughCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME))

    expect(events).toEqual([expect.objectContaining({ code: 'rule_rejected', message })])
    expectReleased(h)
  })

  it('대상 거부(없는 대상)도 은신을 푼다', () => {
    const h = castSetup({ character: hiddenCaster(), creatures: [makeToughCreature()] })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '없는것' }))

    expect(events).toEqual([expect.objectContaining({ code: 'rule_rejected' })])
    expectReleased(h)
  })

  it('몬스터 대상 성공은 관찰자 통지 전에 1회 풀고 되쓰기 문서·전투상태 flags에 은신이 남지 않는다', () => {
    const h = castSetup({
      character: hiddenCaster(),
      others: [observer()],
      creatures: [makeToughCreature()],
    })

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린' }))

    expect(events[0]).toMatchObject({ type: 'magic:cast' })
    expectReleased(h)
    expect(h.markCharacterDirty).toHaveBeenLastCalledWith(
      actor.characterId,
      expect.objectContaining({ hidden: null }),
    )
    const state = h.combatRegistry.get(actor.characterId)
    expect(state !== undefined && F_ISSET(state.flags, PHIDDN)).toBe(false)
    const releaseOrder = h.releaseStealth.mock.invocationCallOrder[0] ?? Infinity
    const observedOrders = h.sendToCharacter.mock.calls
      .map(([, event], index) => ({
        event,
        order: h.sendToCharacter.mock.invocationCallOrder[index],
      }))
      .filter(({ event }) => event.type === 'magic:observed')
      .map(({ order }) => order ?? 0)
    expect(observedOrders.length).toBeGreaterThan(0)
    for (const order of observedOrders) expect(releaseOrder).toBeLessThan(order)
  })

  it('자기대상 성공도 1회 풀고 되쓰기 문서는 hidden === null이다', () => {
    const h = castSetup({ character: hiddenCaster() })

    run(h.handler, castCommand(SPELL_NAME))

    expectReleased(h)
  })

  describe('지원 주문 경로', () => {
    const supportCaster = (overrides: Partial<Character> = {}): Character =>
      hiddenCaster({
        class: CLERIC,
        spells: setKnown(emptySpellStore(), SPELL_NO.SVIGOR),
        ...overrides,
      })

    it('① 실명 거부는 은신을 풀지 않는다', () => {
      const h = castSetup({ character: grantBlind(supportCaster(), NOW + 10) })

      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

      expectStillHidden(h)
    })

    it('⑧ 클래스 거부(MAGE의 회복)도 은신을 푼다', () => {
      const h = castSetup({ character: supportCaster({ class: MAGE }) })

      const events = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

      expect(events).toEqual([expect.objectContaining({ code: 'rule_rejected' })])
      expectReleased(h)
    })

    it('대상 거부(없는 대상)도 ⑤ 통과 뒤라 은신을 푼다', () => {
      const h = castSetup({ character: supportCaster() })

      const events = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '없는사람' }))

      expect(events).toEqual([expect.objectContaining({ code: 'rule_rejected' })])
      expectReleased(h)
      expect(h.broadcastVisibility).toHaveBeenCalledWith(
        h.room,
        { characterId: actor.characterId },
        'revealed',
      )
    })

    it('자기 시전 성공은 1회 풀고 마지막 마킹 문서도 hidden === null이다', () => {
      const h = castSetup({ character: supportCaster() })

      const events = run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

      expect(events[0]).toMatchObject({ type: 'magic:cast' })
      expectReleased(h)
      expect(h.markCharacterDirty).toHaveBeenLastCalledWith(
        actor.characterId,
        expect.objectContaining({ hidden: null }),
      )
    })
  })
})
