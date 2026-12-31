import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SPELL_NO,
  resolveEffectiveHpMax,
  serverEventSchema,
  type Character,
  type ServerEvent,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RNOKIL } from '../../world/moveGates.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { CARETAKER } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { SPELL_PVP_RULES } from '../../combat/pvp.js'
import { NOW, actor, receivedBy, receivedByOthers, run } from './attack.testutil.js'
import { castCommand } from '../castFixtures.testutil.js'
import { WALL_NOW, castSetupFor, type CastHarness, type CastSetupOptions } from './cast.testutil.js'
import { createCastHandler } from './cast.js'
import { makeSpellWorld } from './spellWorld.testutil.js'
import { MAGE_COOLDOWN, OSP, SPELL_NAME, caster as baseCaster } from './castHandler.testutil.js'
import { skipWorldNotices } from '../worldNotice.testutil.js'

// 하네스가 `composeCharacterFlags` 호출 계수를 초기화하므로 cast.test.ts와 같은 부분 mock(실 구현 위임)을 둔다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * 공격 주문 CAST의 사람 대상(pvp-spell-debuff-opening 스펙 §3.2·§3.6, D2·D3·D11·D14·D15, #248 D18).
 *
 * 하네스는 cast 핸들러 공용 하네스(attack 하네스 + 시전 핸들러)다. 시전자·피해자·관찰자가 같은 방에 있고 피해자
 * 전투상태도 등록한다(`othersInCombat`). 사망 seam·부활 방·presence 방송기·방 송신기는 실 구현이다.
 * 기본 rng는 최소 굴림 — MAGE level 7 spell_fail 통과, 삭풍 피해 최소.
 */

const CASTER = actor.characterId
const VICTIM = 'char-2'
const OBSERVER = 'char-3'
const VICTIM_NAME = '피해자'
const VICTIM_EXP = 5000
const REVIVE_ROOM_ID = 1008
const NAMES: ReadonlyMap<string, string> = new Map([
  [CASTER, '시전자'],
  [VICTIM, VICTIM_NAME],
  [OBSERVER, '구경꾼'],
])
const names = (id: string): string | undefined => NAMES.get(id)
const SINVIS_KEY = String(SPELL_NO.SINVIS)
const SDINVI_KEY = String(SPELL_NO.SDINVI)
const LONG = NOW + 600

const casterDoc = (over: Partial<Character> = {}): Character => baseCaster({ chaos: true, ...over })
const victimDoc = (over: Partial<Character> = {}): Character =>
  makeCharacter({
    _id: VICTIM,
    name: VICTIM_NAME,
    accountId: 'acc-2',
    chaos: true,
    experience: VICTIM_EXP,
    ...over,
  })
const observerDoc = (over: Partial<Character> = {}): Character =>
  makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-3', ...over })

interface PvpSetup {
  readonly caster?: Partial<Character>
  readonly victim?: Partial<Character>
  readonly observer?: Partial<Character>
  readonly options?: CastSetupOptions
}

/** 세 사람을 같은 방에 등록한다. flags 리졸버는 라이브 문서 합성이라 투명 필터가 실제 버프를 본다. */
function pvpSetup(setup: PvpSetup = {}): CastHarness {
  const ref: { harness?: CastHarness } = {}
  const harness = castSetupFor(() => casterDoc(setup.caster), {
    others: [victimDoc(setup.victim), observerDoc(setup.observer)],
    othersInCombat: true,
    resolveCharacterName: names,
    reviveRoom: makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' }),
    resolveActorFlags: (id) => {
      const live = ref.harness?.liveRegistry.get(id)
      return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
    },
    ...setup.options,
  })
  ref.harness = harness
  return harness
}

const castAtVictim = (id = 'req-1') => castCommand(SPELL_NAME, { target: VICTIM_NAME, id })

/**
 * 하네스 deps의 `firePvpDeath`를 실 구현 위임 spy로 감싼 시전 핸들러 — 하네스 핸들러는 deps를 복사해 만들어
 * 나중에 단 spy를 보지 못한다.
 */
function handlerWithDeathSpy(h: CastHarness) {
  const firePvpDeath = vi.fn(h.deps.firePvpDeath)
  const handler = createCastHandler({
    ...h.deps,
    firePvpDeath,
    wallClockSec: () => WALL_NOW,
    spellWorld: makeSpellWorld(),
  })
  return { handler, firePvpDeath }
}

function expectWire(events: readonly ServerEvent[]): void {
  for (const event of events) {
    expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
  }
}

function victimHp(h: CastHarness): number | undefined {
  return h.liveRegistry.get(VICTIM)?.character.hpCurrent
}

describe('사람 대상 게이트 거부 — 마나·대기시간·피해자 불변, 피해자·관찰자 무통지(D2·D3)', () => {
  /** 거부 응답과 무변화를 함께 단언한다. */
  function expectRejected(h: CastHarness, message: string): void {
    const mpBefore = h.liveRegistry.get(CASTER)?.character.mpCurrent
    const registeredBefore = h.combatRegistry.get(CASTER)
    const victimStateBefore = h.combatRegistry.get(VICTIM)
    const hpBefore = victimHp(h)

    const events = run(h.handler, castAtVictim())

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message, correlationId: 'req-1' },
    ])
    expect(h.liveRegistry.get(CASTER)?.character.mpCurrent).toBe(mpBefore)
    expect(h.combatRegistry.get(CASTER)).toBe(registeredBefore)
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(registeredBefore?.nextCastAt)
    expect(h.combatRegistry.get(VICTIM)).toBe(victimStateBefore)
    expect(victimHp(h)).toBe(hpBefore)
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  }

  it('RNOKIL 방 — "이 방에선 전투가 금지되있습니다."', () => {
    expectRejected(
      pvpSetup({ options: { roomFlags: roomFlags(RNOKIL) } }),
      SPELL_PVP_RULES.messages.noKill,
    )
  })

  it('저레벨 보호 — 시전자 12·피해자 21', () => {
    expectRejected(
      pvpSetup({ caster: { level: 12 }, victim: { level: 21 } }),
      '!! 좋아요.. 죽을려면 무슨짓을 못하겠어요. !!',
    )
  })

  it('시전자가 선함 — "미안하지만 당신은 선합니다."', () => {
    expectRejected(pvpSetup({ caster: { chaos: false } }), '미안하지만 당신은 선합니다.')
  })

  it('피해자가 선함 — "미안하지만 그사람은 선합니다."', () => {
    expectRejected(pvpSetup({ victim: { chaos: false } }), '미안하지만 그사람은 선합니다.')
  })

  it('매혹 거부 — 시전자가 매혹 중이고 피해자 목록에 시전자가 있으면 영어 원문(D15)', () => {
    const h = pvpSetup({
      options: {
        carry: {
          hpCurrent: 42,
          mpCurrent: 50,
          nextAttackAt: 0,
          nextCastAt: 0,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: NOW + 10,
        },
      },
    })
    const victimState = h.combatRegistry.get(VICTIM)
    if (victimState === undefined) throw new Error('피해자 전투상태 없음')
    h.combatRegistry.register({ ...victimState, charmedPlayers: [CASTER] })

    expectRejected(h, "You just can't bring yourself to do that.")
    expect(h.combatRegistry.get(VICTIM)?.charmedPlayers).toEqual([CASTER])
  })

  it('투명을 풀었으면 거부 응답 선두에 world:unveiled가 온다', () => {
    const h = pvpSetup({
      caster: { buffs: { [SINVIS_KEY]: { until: LONG } } },
      victim: { chaos: false },
      options: { invisibilityRelease: true },
    })

    const events = run(h.handler, castAtVictim())

    expect(events.map((e) => e.type)).toEqual(['world:unveiled', 'error'])
    expect(events[1]).toMatchObject({
      code: 'rule_rejected',
      message: '미안하지만 그사람은 선합니다.',
    })
  })

  it('피해자 전투상태가 없으면 error{internal}이고 부작용이 없다', () => {
    const h = pvpSetup()
    h.combatRegistry.remove(VICTIM)

    const events = run(h.handler, castAtVictim())

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
  })
})

describe('사람 대상 생존 — 응답·피해자·관찰자 통지와 반영', () => {
  it('시전자 응답은 [magic:cast{hit, targetName, damage, killed:false}, character:stats]다', () => {
    const h = pvpSetup()
    const hpBefore = victimHp(h) ?? 0

    const events = run(h.handler, castAtVictim())

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    const cast = events[0]
    expect(cast).toMatchObject({
      type: 'magic:cast',
      outcome: 'hit',
      spellName: SPELL_NAME,
      targetName: VICTIM_NAME,
      killed: false,
    })
    const damage = cast?.type === 'magic:cast' && cast.outcome === 'hit' ? cast.damage : -1
    expect(damage).toBeGreaterThan(0)
    expect(victimHp(h)).toBe(hpBefore - damage)
    expectWire(events)
  })

  it.each([
    ['기본 최대치', {}, 9],
    ['잠력격발 중이면 최대치 +100', { upDmg: { until: LONG, readyAt: LONG } }, 8],
  ])('시전자만 피해를 뺀 체력의 막대를 받는다 — %s', (_label, over, cells) => {
    // 기본 최대 체력 1400. 맞은 뒤의 체력은 1400에서 9칸, 1500에서 8칸이다.
    const h = pvpSetup({ victim: { class: CARETAKER, hpMaxBonus: 600, hpCurrent: 800, ...over } })

    const events = run(h.handler, castAtVictim())

    expect(victimHp(h)).toBeGreaterThan(750)
    expect(victimHp(h)).toBeLessThan(800)
    expect(events[0]).toMatchObject({ outcome: 'hit', targetHealth: { cells, tier: 'yellow' } })
    expect(receivedBy(h.sendToCharacter, VICTIM).length).toBeGreaterThan(0)
    expect(receivedBy(h.sendToCharacter, OBSERVER).length).toBeGreaterThan(0)
    expect(JSON.stringify(receivedByOthers(h.sendToCharacter, CASTER))).not.toContain(
      'targetHealth',
    )
  })

  it('피해자는 magic:pvpReceived → character:stats 순서로 받고 라이브 문서가 마킹된다', () => {
    const h = pvpSetup()

    const events = run(h.handler, castAtVictim())

    const damage =
      events[0]?.type === 'magic:cast' && events[0].outcome === 'hit' ? events[0].damage : -1
    const toVictim = receivedBy(h.sendToCharacter, VICTIM)
    expect(toVictim.map((e) => e.type)).toEqual(['magic:pvpReceived', 'character:stats'])
    expect(toVictim[0]).toEqual({
      type: 'magic:pvpReceived',
      actor: { characterId: CASTER, name: '시전자' },
      spellName: SPELL_NAME,
      damage,
      died: false,
    })
    expect(toVictim[1]).toMatchObject({ type: 'character:stats', hpCurrent: victimHp(h) })
    expect(h.markCharacterDirty).toHaveBeenCalledWith(
      VICTIM,
      expect.objectContaining({ hpCurrent: victimHp(h) }),
    )
    expectWire(toVictim)
  })

  it('관찰자는 magic:pvpObserved 1건만 받는다(magic:observed 없음, 피해자는 받지 않음)', () => {
    const h = pvpSetup()

    run(h.handler, castAtVictim())

    const toObserver = receivedBy(h.sendToCharacter, OBSERVER)
    expect(toObserver).toEqual([
      {
        type: 'magic:pvpObserved',
        actor: { characterId: CASTER, name: '시전자' },
        target: { characterId: VICTIM, name: VICTIM_NAME },
        spellName: SPELL_NAME,
        died: false,
      },
    ])
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).not.toContain(
      'magic:pvpObserved',
    )
  })

  it('피해자를 못 보는 관찰자(투명 피해자·감지 없음)는 magic:pvpObserved를 받지 않는다', () => {
    const h = pvpSetup({
      caster: { buffs: { [SDINVI_KEY]: { until: LONG } } },
      victim: { buffs: { [SINVIS_KEY]: { until: LONG } } },
    })

    const events = run(h.handler, castAtVictim())

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
  })

  it('시전자 MP를 쓰고 nextCastAt = now + spellCooldownSeconds(class)다(PvP +3 없음)', () => {
    const h = pvpSetup()

    run(h.handler, castAtVictim())

    expect(h.liveRegistry.get(CASTER)?.character.mpCurrent).toBe(50 - OSP.mp)
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
    expect(h.combatRegistry.get(CASTER)?.nextAttackAt).toBe(0)
  })
})

describe('사람 대상 처치 — 지연 사망과 push 순서(D11)', () => {
  const killSetup = (over: PvpSetup = {}) =>
    pvpSetup({ ...over, victim: { hpCurrent: 1, ...over.victim } })

  it('핸들러는 undefined를 반환하고 모든 이벤트를 push한다', () => {
    const h = killSetup()

    const result = h.handler(castAtVictim(), actor)

    expect(result).toBeUndefined()
    expectWire(h.sendToCharacter.mock.calls.map(([, event]) => event))
  })

  it('시전자는 magic:cast{killed:true} → stats → 피해자 퇴장 presence → world:room 순서로 받는다', () => {
    const h = killSetup()

    run(h.handler, castAtVictim())
    skipWorldNotices(h.sendToCharacter)

    const toCaster = receivedBy(h.sendToCharacter, CASTER)
    expect(toCaster.map((e) => e.type)).toEqual([
      'magic:cast',
      'character:stats',
      'world:presence',
      'world:room',
    ])
    expect(toCaster[0]).toMatchObject({ outcome: 'hit', targetName: VICTIM_NAME, killed: true })
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
  })

  it('시전자는 빈 막대를 받는다 — 되살아난 뒤의 체력이 아니다', () => {
    const h = killSetup()

    run(h.handler, castAtVictim())

    const revived = h.liveRegistry.get(VICTIM)?.character
    if (revived === undefined) throw new Error('피해자 엔트리 없음')
    expect(revived.hpCurrent).toBe(resolveEffectiveHpMax(revived, NOW))
    expect(receivedBy(h.sendToCharacter, CASTER)[0]).toMatchObject({
      killed: true,
      targetHealth: { cells: 0, tier: 'red' },
    })
    const others = receivedByOthers(h.sendToCharacter, CASTER)
    expect(others.length).toBeGreaterThan(0)
    expect(JSON.stringify(others)).not.toContain('targetHealth')
  })

  it('firePvpDeath를 처치자 id로 정확히 1회 부르고 피해자는 경험치를 잃지 않고 부활 방으로 간다', () => {
    const h = killSetup()
    const { handler, firePvpDeath } = handlerWithDeathSpy(h)

    run(handler, castAtVictim())

    expect(firePvpDeath).toHaveBeenCalledTimes(1)
    expect(firePvpDeath).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: VICTIM }),
      h.room,
      NOW,
      CASTER,
    )
    const revived = h.liveRegistry.get(VICTIM)?.character
    expect(revived?.experience).toBe(VICTIM_EXP)
    expect(revived?.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(h.room.occupants.has(VICTIM)).toBe(false)
  })

  it('피해자는 magic:pvpReceived{died:true}를 부활 알림보다 먼저 받는다', () => {
    const h = killSetup()

    run(h.handler, castAtVictim())
    skipWorldNotices(h.sendToCharacter)

    const toVictim = receivedBy(h.sendToCharacter, VICTIM)
    expect(toVictim.map((e) => e.type)).toEqual([
      'magic:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(toVictim[0]).toMatchObject({ died: true })
    expect(toVictim[1]).toMatchObject({ roomId: REVIVE_ROOM_ID })
  })

  it('관찰자는 magic:pvpObserved{died:true} → presence → world:room 순서로 받는다', () => {
    const h = killSetup()

    run(h.handler, castAtVictim())
    skipWorldNotices(h.sendToCharacter)

    const toObserver = receivedBy(h.sendToCharacter, OBSERVER)
    expect(toObserver.map((e) => e.type)).toEqual([
      'magic:pvpObserved',
      'world:presence',
      'world:room',
    ])
    expect(toObserver[0]).toMatchObject({ died: true })
  })

  it('관찰자가 받는 사망 공지는 시전자를 플레이어 처치자로 싣는다', () => {
    const h = killSetup()

    run(h.handler, castAtVictim())

    const notices = receivedBy(h.sendToCharacter, OBSERVER).filter((e) => e.type === 'chat:notice')
    expect(notices).toEqual([
      {
        type: 'chat:notice',
        notice: { kind: 'died', name: VICTIM_NAME, killer: { kind: 'player', name: '시전자' } },
      },
    ])
  })

  it('시전자 라이브 재조회가 실패해도 error{internal}을 push하고 피해자 사망 처리는 실행된다(#248 D18)', () => {
    const h = killSetup()
    const { handler, firePvpDeath } = handlerWithDeathSpy(h)
    // 피해자 통지 시점(시전자 되쓰기 앞)에 시전자 엔트리를 지워 되쓰기 재조회를 빈손으로 만든다.
    h.sendToCharacter.mockImplementation((id, event) => {
      if (id === VICTIM && event.type === 'magic:pvpReceived') h.liveRegistry.remove(CASTER)
    })

    const result = handler(castAtVictim('z'), actor)

    expect(result).toBeUndefined()
    const toCaster = receivedBy(h.sendToCharacter, CASTER)
    expect(toCaster[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'z' })
    expect(toCaster.map((e) => e.type)).not.toContain('magic:cast')
    expect(firePvpDeath).toHaveBeenCalledTimes(1)
    expect(h.liveRegistry.get(VICTIM)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
  })

  it('시전자 송신이 던져도 피해자 사망 처리는 실행된다', () => {
    const h = killSetup()
    h.sendToCharacter.mockImplementation((id) => {
      if (id === CASTER) throw new Error('시전자 소켓 끊김')
    })

    expect(() => h.handler(castAtVictim(), actor)).not.toThrow()
    skipWorldNotices(h.sendToCharacter)

    expect(h.liveRegistry.get(VICTIM)?.character.currentRoom).toBe(REVIVE_ROOM_ID)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'magic:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
  })
})

describe('사람 대상 spell_fail', () => {
  it('magic:cast{failed}이고 피해자 불변·무통지, 대기시간 없음', () => {
    // MAGE level 7 chance 85 — 최대 굴림 100이면 실패한다.
    const h = pvpSetup({ options: { rng: maxRollRng } })
    const hpBefore = victimHp(h)

    const events = run(h.handler, castAtVictim())

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual({ type: 'magic:cast', outcome: 'failed', spellName: SPELL_NAME })
    expect(victimHp(h)).toBe(hpBefore)
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(0)
    // 원본은 마나 차감 뒤 spell_fail을 굴린다(magic1.c:1086-1091).
    expect(h.liveRegistry.get(CASTER)?.character.mpCurrent).toBe(50 - OSP.mp)
  })
})
