import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ServerEvent,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { F_ISSET, F_SET, MBEFUD, MCHARM, MFEARS, MNOCHA, MPERMT } from '../../world/hexFlags.js'
import { DM, MAGE } from '../../combat/constants.js'
import { spyRng } from '../../combat/dice.testutil.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { PLAYER_TARGET_REJECT } from '../../combat/pvp.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { NOW, actor, callsOfType, run, staticNames } from './attack.testutil.js'
import { castCommand, expectWireValid, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { castSetupFor, type CastHarness, type CastSetupOptions } from './cast.testutil.js'

/**
 * 디버프 시전 경로 — `cast.ts`가 게이트 ⑥의 `kind: 'debuff'`로 `castDebuff.ts`에 보낸 뒤의 게이트 ⑧·대상
 * 해석·실행·몬스터 반영·적대 등록·관찰자 통지·대기시간·응답(스펙 §3.3, D9·D10·D11).
 *
 * 하네스는 `cast.test.ts`·`castSupport.test.ts`와 같다 — attack `setup`(실 레지스트리·리졸버)을 조립하고
 * 핸들러만 바꿔 끼운다. `setup`이 `composeCharacterFlags` 호출 계수를 비우므로 같은 부분 mock을 둔다.
 *
 * 굴림 전제: 시전자 MAGE level 7, 시드 int 10 → bonus 0. MAGE spell_fail chance 85 — 굴림 1은 성공, 100은 실패.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 픽스처 ────────────────────────────────────────────────────────────────────

const CASTER_ID = actor.characterId
const OBSERVER_ID = 'char-2'
const VICTIM_ID = 'crt-1'
const VICTIM_NAME = '고블린'
const CASTER_MP = 50

const ALL_DEBUFF = knownSpells(
  SPELL_NO.SBEFUD,
  SPELL_NO.SBLIND,
  SPELL_NO.SFEARS,
  SPELL_NO.SSILNC,
  SPELL_NO.SCHARM,
  SPELL_NO.SDREXP,
)

/** 능력치 — 지능 10이라 bonus 0. */
const NEUTRAL_STATS: Character['stats'] = [16, 18, 12, 10, 10]

function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: MAGE,
    level: 7,
    stats: NEUTRAL_STATS,
    mpCurrent: CASTER_MP,
    spells: ALL_DEBUFF,
    ...overrides,
  })
}

function observer(): Character {
  return makeCharacter({ _id: OBSERVER_ID, name: '구경꾼', accountId: 'acc-2' })
}

function victim(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature(VICTIM_ID, VICTIM_NAME, { level: 3, experience: 1000, ...overrides })
}

/** 기본: 관찰자 1명·몬스터 1마리·굴림 기록 rng(값 소진 뒤 min). */
function castSetup(
  rolls: readonly number[] = [],
  options: CastSetupOptions = {},
): { h: CastHarness; calls: [number, number][] } {
  const { rng, calls } = spyRng(rolls)
  const h = castSetupFor(caster, {
    others: [observer()],
    creatures: [victim()],
    rng,
    ...options,
  })
  return { h, calls }
}

function creatureOf(h: CastHarness): CreatureInstance {
  const creature = h.room.creatures.find((c) => c.instanceId === VICTIM_ID)
  if (creature === undefined) throw new Error('몬스터 없음')
  return creature
}

function mpOf(h: CastHarness): number | undefined {
  return h.liveRegistry.get(CASTER_ID)?.character.mpCurrent
}

function cast(spellNo: number, extra: Parameters<typeof castCommand>[1] = {}): ClientCommand {
  return castCommand(nameOf(spellNo), { target: VICTIM_NAME, ...extra })
}

function observedCalls(h: CastHarness): Array<[string, ServerEvent]> {
  return callsOfType(h.sendToCharacter, 'magic:debuffObserved')
}

const MAGE_COOLDOWN = spellCooldownSeconds(MAGE)

// ── 거부 — 아무것도 바꾸지 않는다 ─────────────────────────────────────────────

describe('디버프 시전 — 게이트 ⑧·대상 거부', () => {
  it.each([
    ['⑧ 마나 부족', { mpCurrent: 0 }, cast(SPELL_NO.SBEFUD), '당신의 도력이 부족합니다.'],
    [
      '⑧ 클래스 하한(실명은 SUB_DM↑)',
      {},
      cast(SPELL_NO.SBLIND),
      '당신은 사용할 권한이 없는 주문입니다.',
    ],
    [
      '대상 없음(이름 미해석)',
      {},
      cast(SPELL_NO.SBEFUD, { target: '없는것' }),
      '그런 사람이 존재하지 않습니다.',
    ],
    ['대상 생략(D3)', {}, castCommand(nameOf(SPELL_NO.SBEFUD)), '아직 쓸 수 없는 주문입니다.'],
    ['다른 사람 지목', {}, cast(SPELL_NO.SBEFUD, { target: '구경꾼' }), PLAYER_TARGET_REJECT],
  ] as const)('%s → rule_rejected 1개, 상태 불변·굴림 0', (_label, overrides, command, message) => {
    const { rng, calls } = spyRng([])
    const h = castSetupFor(() => caster(overrides), {
      others: [observer()],
      creatures: [victim()],
      rng,
    })
    const mpBefore = mpOf(h)

    const events = run(h.handler, { ...command, id: 'q1' } as ClientCommand)

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'q1' }])
    expect(h.combatRegistry.get(CASTER_ID)).toBeUndefined()
    expect(mpOf(h)).toBe(mpBefore)
    expect(creatureOf(h)).toEqual(victim())
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('등록 전투상태가 있어도 거부는 nextCastAt·MP를 바꾸지 않는다', () => {
    const { h } = castSetup([], {
      carry: {
        hpCurrent: 30,
        mpCurrent: CASTER_MP,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })
    run(h.handler, cast(SPELL_NO.SBEFUD, { target: '없는것' }))
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
    expect(h.combatRegistry.get(CASTER_ID)?.mpCurrent).toBe(CASTER_MP)
  })
})

// ── 은신 해제 ───────────────────────────────────────────────────────────────

describe('디버프 시전 — 은신 해제(#247)', () => {
  const hidden =
    (overrides: Partial<Character> = {}) =>
    (): Character =>
      caster({ hidden: { until: NOW + 100 }, ...overrides })

  it.each([
    ['⑧ 거부', hidden({ mpCurrent: 0 }), cast(SPELL_NO.SBEFUD)],
    ['대상 거부', hidden(), cast(SPELL_NO.SBEFUD, { target: '없는것' })],
    ['성공', hidden(), cast(SPELL_NO.SBEFUD)],
  ] as const)('%s도 은신을 푼다', (_label, factory, command) => {
    // 성공 갈래는 혼동 굴림 3회(spell_fail 1 → dice(2,6) 3·4)를 모두 소비한다. 거부 갈래는 굴리지 않는다.
    const h = castSetupFor(factory, { creatures: [victim()], rng: spyRng([1, 3, 4]).rng })
    run(h.handler, command)
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.liveRegistry.get(CASTER_ID)?.character.hidden).toBeNull()
  })
})

// ── applied ─────────────────────────────────────────────────────────────────

describe('디버프 시전 — applied', () => {
  it('혼동: [debuffed, stats], 몬스터 플래그·타이머, 적대 등록, 대기시간, 마킹 1회, 관찰자 1회', () => {
    // spell_fail 1(성공) → dice(2,6) 3·4 → dur 0 + 7 = 7.
    const { h, calls } = castSetup([1, 3, 4])

    const events = run(h.handler, cast(SPELL_NO.SBEFUD))

    expect(calls).toHaveLength(3)
    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'debuffed',
      spellName: nameOf(SPELL_NO.SBEFUD),
      targetName: VICTIM_NAME,
      effect: 'befuddle',
      resisted: false,
    })
    expect(events[1]).toMatchObject({ mpCurrent: CASTER_MP - 10 })
    expectWireValid(events)
    const creature = creatureOf(h)
    expect(F_ISSET(creature.flags, MBEFUD)).toBe(true)
    expect(creature.befuddledUntil).toBe(NOW + 7)
    expect(creature.enemies).toEqual([CASTER_ID])
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
    expect(h.combatRegistry.get(CASTER_ID)?.mpCurrent).toBe(CASTER_MP - 10)
    expect(mpOf(h)).toBe(CASTER_MP - 10)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(observedCalls(h)).toEqual([
      [
        OBSERVER_ID,
        {
          type: 'magic:debuffObserved',
          actor: { characterId: CASTER_ID, name: '시전자' },
          spellName: nameOf(SPELL_NO.SBEFUD),
          effect: 'befuddle',
          targetName: VICTIM_NAME,
          resisted: false,
        },
      ],
    ])
    // 처치가 없으므로 world:room은 누구에게도 가지 않는다.
    expect(callsOfType(h.sendToCharacter, 'world:room')).toEqual([])
  })

  it('이혼대법 applied: 타이머는 걸리지만 적대 목록은 비어 있다(D10)', () => {
    // dur 300 + 10*10 = 400.
    const { h } = castSetup([10])
    run(h.handler, cast(SPELL_NO.SCHARM))
    const creature = creatureOf(h)
    expect(F_ISSET(creature.flags, MCHARM)).toBe(true)
    expect(creature.charmedUntil).toBe(NOW + 400)
    expect(creature.enemies).toEqual([])
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
    expect(observedCalls(h)).toHaveLength(1)
  })

  it('백치술 applied(DM): 경험치가 줄고 적대 목록은 비어 있으며 MP는 그대로다', () => {
    // DM L20 → L4 5, dice(5,5,1) 전부 1 → 6*30 = 180.
    const { rng } = spyRng([1, 1, 1, 1, 1])
    const h = castSetupFor(() => caster({ class: DM, level: 20 }), {
      others: [observer()],
      creatures: [victim()],
      rng,
    })
    const events = run(h.handler, cast(SPELL_NO.SDREXP))
    expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'drainExp', resisted: false })
    expect(creatureOf(h).experience).toBe(1000 - 180)
    expect(creatureOf(h).enemies).toEqual([])
    expect(mpOf(h)).toBe(CASTER_MP)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + spellCooldownSeconds(DM))
  })
})

// ── failed·resisted ─────────────────────────────────────────────────────────

describe('디버프 시전 — failed·resisted', () => {
  it('혼동 failed: MP만 차감, 대기시간·적대·몬스터 불변, 관찰자 0회, 마킹 1회', () => {
    const { h, calls } = castSetup([100])
    const events = run(h.handler, cast(SPELL_NO.SBEFUD))
    expect(calls).toHaveLength(1)
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: nameOf(SPELL_NO.SBEFUD),
    })
    expect(mpOf(h)).toBe(CASTER_MP - 10)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
    expect(creatureOf(h)).toEqual(victim())
    expect(observedCalls(h)).toEqual([])
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('공포 resisted(MPERMT): MP 차감, 대기시간·적대 불변, 관찰자 0회', () => {
    const { h } = castSetup([5, 1], {
      creatures: [victim({ flags: F_SET(victim().flags, MPERMT) })],
    })
    const events = run(h.handler, cast(SPELL_NO.SFEARS))
    expect(events[0]).toMatchObject({ outcome: 'debuffed', effect: 'fear', resisted: true })
    expect(mpOf(h)).toBe(CASTER_MP - 15)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
    expect(F_ISSET(creatureOf(h).flags, MFEARS)).toBe(false)
    expect(creatureOf(h).enemies).toEqual([])
    expect(observedCalls(h)).toEqual([])
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('이혼대법 resisted(MNOCHA): MP 차감, 대기시간·적대 불변, 관찰자에게 반탄 통지 1회', () => {
    const { h } = castSetup([10], {
      creatures: [victim({ flags: F_SET(victim().flags, MNOCHA) })],
    })
    run(h.handler, cast(SPELL_NO.SCHARM))
    expect(mpOf(h)).toBe(CASTER_MP - 15)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
    expect(creatureOf(h).enemies).toEqual([])
    expect(creatureOf(h).charmedUntil).toEqual(victim().charmedUntil)
    expect(observedCalls(h)).toEqual([
      [OBSERVER_ID, expect.objectContaining({ effect: 'charm', resisted: true })],
    ])
  })
})

// ── 격리·재조회 실패 ─────────────────────────────────────────────────────────

describe('디버프 시전 — 송신 격리·재조회 실패', () => {
  it('방 송신기가 던져도 응답을 돌려주고 반영은 끝난다', () => {
    const throwing: SendToRoom = () => {
      throw new Error('송신 실패')
    }
    const { h } = castSetup([1, 3, 4], { sendToRoom: () => throwing })
    const events = run(h.handler, cast(SPELL_NO.SBEFUD))
    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(h.logger.error).toHaveBeenCalled()
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('실행 뒤 시전자 라이브 재조회에 실패하면 error{internal}이다', () => {
    // 이름 리졸버를 레지스트리와 떼어 내 `liveGet` 계수를 진입 조회·재조회 2회로 좁힌다.
    const { h } = castSetup([1, 3, 4], { resolveCharacterName: staticNames })
    const original = h.liveRegistry.get(CASTER_ID)
    h.liveGet.mockClear()
    h.liveGet.mockReturnValueOnce(original).mockReturnValueOnce(undefined)

    const events = run(h.handler, { ...cast(SPELL_NO.SBEFUD), id: 'z' } as ClientCommand)

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'z' }),
    ])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})
