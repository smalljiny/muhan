import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, serverEventSchema, type Character, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { DM, MAGE, SUB_DM } from '../../combat/constants.js'
import { spyRng } from '../../combat/dice.testutil.js'
import { INDEFINITE_UNTIL } from '../../combat/statusEffects.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { DEBUFF_CAST_RULES } from '../../magic/debuffSpells.js'
import { allItems } from '../../magic/itemNotice.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { RNOKIL } from '../../world/moveGates.js'
import { roomFlags } from '../../world/roomFixtures.testutil.js'
import { castCommand, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { SPELL_NOT_WIRED_MESSAGE } from '../castGates.js'
import { NOW, actor, receivedBy, run } from './attack.testutil.js'
import { castSetupFor, type CastHarness, type CastSetupOptions } from './cast.testutil.js'
import { executeDebuffSpell } from './executeDebuffSpell.js'

// 하네스가 `composeCharacterFlags` 호출 계수를 초기화하므로 같은 부분 mock(실 구현 위임)을 둔다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * 디버프 6종 CAST의 사람 대상(pvp-spell-debuff-opening 스펙 §3.3, D5·D9·D10·D12).
 *
 * 시전자·피해자·관찰자가 같은 방에 있고 피해자 전투상태도 등록한다(`othersInCombat`). 시전자는 지능 10(bonus 0).
 * 굴림 전제(스크립트가 소진되면 min):
 *   - 혼동 MAGE L7: spell_fail 1 → dice(2,6) 6·6 = 12 → 대기 min(9, 12) = 9.
 *   - 실명·봉합구 SUB_DM: spell_fail 굴림 없음. 봉합구 CAST dur 3600 고정.
 *   - 공포 MAGE: dur rng(1,30) 10 → 600 + 100 = 700, spell_fail 1.
 *   - 이혼대법 MAGE L7: dur rng(1,30) 10 → 300 + 100 = 400.
 *   - 백치술 DM L20: dice(5,5,1) 5×5 + 1 = 26 → 780.
 */

const CASTER = actor.characterId
const VICTIM = 'char-2'
const OBSERVER = 'char-3'
const CASTER_NAME = '시전자'
const VICTIM_NAME = '피해자'
const VICTIM_EXP = 5000
const CASTER_MP = 50
const NAMES: ReadonlyMap<string, string> = new Map([
  [CASTER, CASTER_NAME],
  [VICTIM, VICTIM_NAME],
  [OBSERVER, '구경꾼'],
])
const ALL_DEBUFF = knownSpells(
  SPELL_NO.SBEFUD,
  SPELL_NO.SBLIND,
  SPELL_NO.SFEARS,
  SPELL_NO.SSILNC,
  SPELL_NO.SCHARM,
  SPELL_NO.SDREXP,
)
const NEUTRAL_STATS: Character['stats'] = [16, 18, 12, 10, 10]

interface Scenario {
  readonly label: string
  readonly spellNo: number
  readonly effect: 'befuddle' | 'blind' | 'fear' | 'silence' | 'charm' | 'drainExp'
  readonly caster: Partial<Character>
  readonly rolls: readonly number[]
}

const BEFUDDLE: Scenario = {
  label: '혼동',
  spellNo: SPELL_NO.SBEFUD,
  effect: 'befuddle',
  caster: { class: MAGE, level: 7 },
  rolls: [1, 6, 6],
}
const BLIND: Scenario = {
  label: '실명',
  spellNo: SPELL_NO.SBLIND,
  effect: 'blind',
  caster: { class: SUB_DM, level: 7 },
  rolls: [],
}
const FEAR: Scenario = {
  label: '공포',
  spellNo: SPELL_NO.SFEARS,
  effect: 'fear',
  caster: { class: MAGE, level: 7 },
  rolls: [10, 1],
}
const SILENCE: Scenario = {
  label: '봉합구',
  spellNo: SPELL_NO.SSILNC,
  effect: 'silence',
  caster: { class: SUB_DM, level: 7 },
  rolls: [],
}
const CHARM: Scenario = {
  label: '이혼대법',
  spellNo: SPELL_NO.SCHARM,
  effect: 'charm',
  caster: { class: MAGE, level: 7 },
  rolls: [10],
}
const DRAIN: Scenario = {
  label: '백치술',
  spellNo: SPELL_NO.SDREXP,
  effect: 'drainExp',
  caster: { class: DM, level: 20 },
  rolls: [5, 5, 5, 5, 5],
}
const ALL: readonly Scenario[] = [BEFUDDLE, BLIND, FEAR, SILENCE, CHARM, DRAIN]
/** 피해자 문서가 바뀌는 효과 — 피해자 `character:stats`·저장 마킹이 따른다. */
const DOC_CHANGING: readonly Scenario[] = [BLIND, FEAR, SILENCE, DRAIN]
/** 전투상태 필드만 바뀌는 효과 — 문서·마킹 불변. */
const STATE_ONLY: readonly Scenario[] = [BEFUDDLE, CHARM]

interface PvpSetup {
  readonly victim?: Partial<Character>
  readonly options?: CastSetupOptions
}

function pvpSetup(scenario: Scenario, setup: PvpSetup = {}): CastHarness {
  const ref: { harness?: CastHarness } = {}
  const { rng } = spyRng(scenario.rolls)
  const harness = castSetupFor(
    () =>
      makeCharacter({
        _id: CASTER,
        name: CASTER_NAME,
        stats: NEUTRAL_STATS,
        mpCurrent: CASTER_MP,
        spells: ALL_DEBUFF,
        ...scenario.caster,
      }),
    {
      others: [
        makeCharacter({
          _id: VICTIM,
          name: VICTIM_NAME,
          accountId: 'acc-2',
          level: 5,
          experience: VICTIM_EXP,
          ...setup.victim,
        }),
        makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-3' }),
      ],
      othersInCombat: true,
      rng,
      resolveCharacterName: (id) => NAMES.get(id),
      resolveActorFlags: (id) => {
        const live = ref.harness?.liveRegistry.get(id)
        return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
      },
      ...setup.options,
    },
  )
  ref.harness = harness
  return harness
}

const castAt = (scenario: Scenario, target = VICTIM_NAME) =>
  castCommand(nameOf(scenario.spellNo), { target, id: 'q1' })

function victimDoc(h: CastHarness): Character {
  const live = h.liveRegistry.get(VICTIM)
  if (live === undefined) throw new Error('피해자 라이브 엔트리 없음')
  return live.character
}

function expectWire(events: readonly ServerEvent[]): void {
  for (const event of events) {
    expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
  }
}

function victimDirtyCalls(h: CastHarness): number {
  return h.markCharacterDirty.mock.calls.filter(([id]) => id === VICTIM).length
}

describe('사람 대상 디버프 — 응답·피해자·관찰자 통지', () => {
  it.each(ALL)('$label: 시전자 [magic:cast{debuffed, targetName}, character:stats]', (s) => {
    const h = pvpSetup(s)

    const events = run(h.handler, castAt(s))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'debuffed',
      spellName: nameOf(s.spellNo),
      targetName: VICTIM_NAME,
      effect: s.effect,
      resisted: false,
    })
    expectWire(events)
  })

  it.each(ALL)('$label: 피해자 magic:debuffReceived, 관찰자 magic:debuffObserved 1건', (s) => {
    const h = pvpSetup(s)

    run(h.handler, castAt(s))

    const toVictim = receivedBy(h.sendToCharacter, VICTIM)
    expect(toVictim.filter((e) => e.type === 'magic:debuffReceived')).toEqual([
      {
        type: 'magic:debuffReceived',
        actor: { characterId: CASTER, name: CASTER_NAME },
        spellName: nameOf(s.spellNo),
        effect: s.effect,
        resisted: false,
        ...(s.effect === 'drainExp' ? { expLoss: 780 } : {}),
      },
    ])
    expect(toVictim.map((e) => e.type)).not.toContain('magic:debuffObserved')
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([
      {
        type: 'magic:debuffObserved',
        actor: { characterId: CASTER, name: CASTER_NAME },
        spellName: nameOf(s.spellNo),
        effect: s.effect,
        targetName: VICTIM_NAME,
        resisted: false,
      },
    ])
    expect(receivedBy(h.sendToCharacter, CASTER)).toEqual([])
    expectWire(toVictim)
  })

  it.each(ALL)('$label: 성공하면 시전 대기 now + spellCooldownSeconds(class)', (s) => {
    const h = pvpSetup(s)

    run(h.handler, castAt(s))

    const cls = s.caster.class ?? MAGE
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(NOW + spellCooldownSeconds(cls))
  })
})

describe('사람 대상 디버프 — 피해자 반영', () => {
  it('혼동: 피해자 공격·시전 대기를 now + 9로 덮어쓴다(기존 대기가 더 길어도, D10)', () => {
    const h = pvpSetup(BEFUDDLE)
    const before = h.combatRegistry.get(VICTIM)
    if (before === undefined) throw new Error('피해자 전투상태 없음')
    h.combatRegistry.register({ ...before, nextAttackAt: NOW + 100, nextCastAt: NOW + 100 })

    run(h.handler, castAt(BEFUDDLE))

    expect(h.combatRegistry.get(VICTIM)?.nextAttackAt).toBe(NOW + 9)
    expect(h.combatRegistry.get(VICTIM)?.nextCastAt).toBe(NOW + 9)
  })

  it('실명: 피해자 문서에 무기한 실명, 등록 전투상태 flags에 PBLIND', () => {
    const h = pvpSetup(BLIND)

    run(h.handler, castAt(BLIND))

    expect(victimDoc(h).statusEffects?.blind).toEqual({ until: INDEFINITE_UNTIL })
    expect(F_ISSET(h.combatRegistry.get(VICTIM)?.flags ?? '', PBLIND)).toBe(true)
  })

  it('공포: 피해자 문서 fear.until = now + 700', () => {
    const h = pvpSetup(FEAR)

    run(h.handler, castAt(FEAR))

    expect(victimDoc(h).statusEffects?.fear).toEqual({ until: NOW + 700 })
  })

  it('봉합구: 피해자 문서 silence.until = now + 3600', () => {
    const h = pvpSetup(SILENCE)

    run(h.handler, castAt(SILENCE))

    expect(victimDoc(h).statusEffects?.silence).toEqual({ until: NOW + 3600 })
  })

  it('백치술: 피해자 경험치 −780, 레벨 불변', () => {
    const h = pvpSetup(DRAIN)

    run(h.handler, castAt(DRAIN))

    expect(victimDoc(h).experience).toBe(VICTIM_EXP - 780)
    expect(victimDoc(h).level).toBe(5)
  })

  it('이혼대법: 피해자 charmedUntil = now + 400, 시전자 charmedPlayers에 피해자', () => {
    const h = pvpSetup(CHARM)

    run(h.handler, castAt(CHARM))

    expect(h.combatRegistry.get(VICTIM)?.charmedUntil).toBe(NOW + 400)
    expect(h.combatRegistry.get(CASTER)?.charmedPlayers).toEqual([VICTIM])
  })

  it('이혼대법: class DM 피해자는 매혹 시각만 남고 시전자 목록에 넣지 않는다(creature.c:762)', () => {
    const h = pvpSetup(CHARM, { victim: { class: DM, level: 1 } })

    run(h.handler, castAt(CHARM))

    expect(h.combatRegistry.get(VICTIM)?.charmedUntil).toBe(NOW + 400)
    expect(h.combatRegistry.get(CASTER)?.charmedPlayers).toEqual([])
  })

  it.each(DOC_CHANGING)('$label: 피해자 debuffReceived → character:stats 순서와 저장 마킹', (s) => {
    const h = pvpSetup(s)

    run(h.handler, castAt(s))

    // 스펙 §3.6 — 피해자 송신 순서는 magic:debuffReceived → character:stats(공격 주문 pvpReceived → stats와 같다).
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'magic:debuffReceived',
      'character:stats',
    ])
    const stats = receivedBy(h.sendToCharacter, VICTIM).filter((e) => e.type === 'character:stats')
    expect(h.markCharacterDirty).toHaveBeenCalledWith(VICTIM, victimDoc(h))
    expectWire(stats)
  })

  it.each(STATE_ONLY)('$label: 피해자 문서·마킹 불변, 피해자 character:stats 없음', (s) => {
    const h = pvpSetup(s)
    const before = victimDoc(h)

    run(h.handler, castAt(s))

    expect(victimDoc(h)).toBe(before)
    expect(victimDirtyCalls(h)).toBe(0)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'magic:debuffReceived',
    ])
  })
})

describe('사람 대상 디버프 — 동의 게이트 없음(D5)', () => {
  it.each([FEAR, BEFUDDLE, CHARM])(
    '$label: RNOKIL 방·선한 피해자·선한 시전자에게도 걸린다',
    (s) => {
      const h = pvpSetup(s, {
        victim: { chaos: false },
        options: { roomFlags: roomFlags(RNOKIL) },
      })

      const events = run(h.handler, castAt(s))

      expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'debuffed', resisted: false })
    },
  )
})

describe('사람 대상 디버프 — 이혼대법 반탄(magic8.c:748-756)', () => {
  it('피해자 레벨이 높으면 시전자·피해자·관찰자 모두 resisted:true, 상태·대기 불변', () => {
    const h = pvpSetup(CHARM, { victim: { level: 8 } })

    const events = run(h.handler, castAt(CHARM))

    expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'charm', resisted: true })
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([
      {
        type: 'magic:debuffReceived',
        actor: { characterId: CASTER, name: CASTER_NAME },
        spellName: nameOf(SPELL_NO.SCHARM),
        effect: 'charm',
        resisted: true,
      },
    ])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([
      expect.objectContaining({ type: 'magic:debuffObserved', resisted: true }),
    ])
    expect(h.combatRegistry.get(VICTIM)?.charmedUntil).toBe(0)
    expect(h.combatRegistry.get(CASTER)?.charmedPlayers).toEqual([])
    // 반탄은 원본이 0을 돌려주므로 대기시간을 걸지 않는다(magic1.c:104-112). 시전자는 이 시전으로 처음 등록된다.
    expect(h.combatRegistry.get(CASTER)?.nextCastAt).toBe(0)
    expect(h.liveRegistry.get(CASTER)?.character.mpCurrent).toBe(CASTER_MP - 15)
  })
})

describe('사람 대상 디버프 — 실패·거부', () => {
  it('spell_fail(혼동 굴림 100): magic:cast{failed}, 피해자 불변·무통지', () => {
    const h = pvpSetup({ ...BEFUDDLE, rolls: [100] })
    const before = h.combatRegistry.get(VICTIM)

    const events = run(h.handler, castAt(BEFUDDLE))

    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: nameOf(SPELL_NO.SBEFUD),
    })
    expect(h.combatRegistry.get(VICTIM)?.nextAttackAt).toBe(before?.nextAttackAt)
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
  })

  it('피해자 전투상태가 없으면 error{internal}, 피해자 송신 0건', () => {
    const h = pvpSetup(FEAR)
    h.combatRegistry.remove(VICTIM)

    const events = run(h.handler, castAt(FEAR))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(receivedBy(h.sendToCharacter, VICTIM)).toEqual([])
    expect(victimDoc(h).statusEffects?.fear).toBeUndefined()
  })

  it.each([CHARM, DRAIN])('$label(사람 먼저): 자기 지목은 미연결 문구(D9), 부작용 없음', (s) => {
    const h = pvpSetup(s)

    const events = run(h.handler, castAt(s, CASTER_NAME))

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: SPELL_NOT_WIRED_MESSAGE,
        correlationId: 'q1',
      },
    ])
    expect(h.liveRegistry.get(CASTER)?.character.mpCurrent).toBe(CASTER_MP)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })
})

describe('사람 대상 디버프 — 통지 키 silent(실행기 직접)', () => {
  it('행의 itemNotice가 silent면 반영은 하되 피해자·관찰자 통지를 보내지 않는다', () => {
    // 실데이터의 silent 칸(백치술 두루마리)은 사전 게이트가 먼저 거부하므로, 공포 행의 통지 칸만 바꿔 실행기를 부른다.
    const fear = DEBUFF_CAST_RULES.get(SPELL_NO.SFEARS)
    if (fear === undefined) throw new Error('공포 행 없음')
    const rule = { ...fear, itemNotice: allItems('silent' as const) }
    const h = pvpSetup(FEAR)
    const live = h.liveRegistry.get(CASTER)
    if (live === undefined) throw new Error('시전자 라이브 엔트리 없음')
    const flags = composeCharacterFlags(live.character, NOW)
    const state = assemblePlayerCombatState(live, flags, undefined)

    const { succeeded, notice, events } = executeDebuffSpell(h.deps, {
      casterId: CASTER,
      room: h.room,
      now: NOW,
      correlationId: 'q1',
      spell: { rule, spellName: nameOf(SPELL_NO.SFEARS) },
      target: { kind: 'player', characterId: VICTIM },
      delivery: 'scroll',
      unveil: {
        kind: 'release-before-execute',
        input: { casterId: CASTER, live, flags, state, registered: undefined, now: NOW },
      },
      itemDice: { ndice: 1, sdice: 4, pdice: 0 },
    })

    expect(succeeded).toBe(true)
    expect(notice).toBe('silent')
    expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'fear' })
    expect(victimDoc(h).statusEffects?.fear?.until).toBeGreaterThan(NOW)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual(['character:stats'])
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
  })
})

describe('사람 대상 디버프 — 격리와 재조회 실패', () => {
  it('피해자 통지 시점에 시전자 엔트리가 사라지면 error{internal}이고 피해자 반영은 남는다', () => {
    const h = pvpSetup(FEAR)
    h.sendToCharacter.mockImplementation((id, event) => {
      if (id === VICTIM && event.type === 'magic:debuffReceived') h.liveRegistry.remove(CASTER)
    })

    const events = run(h.handler, castAt(FEAR))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(victimDoc(h).statusEffects?.fear).toEqual({ until: NOW + 700 })
  })

  it('피해자 character:stats 송신이 던져도 통지·시전자 응답은 나간다', () => {
    const h = pvpSetup(BLIND)
    h.sendToCharacter.mockImplementation((id, event) => {
      if (id === VICTIM && event.type === 'character:stats') throw new Error('송신 실패')
    })

    const events = run(h.handler, castAt(BLIND))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)).toEqual([
      'magic:debuffObserved',
    ])
  })
})
