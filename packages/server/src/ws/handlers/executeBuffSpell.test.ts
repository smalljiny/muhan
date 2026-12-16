import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type Character, type CreatureInstance } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { MAGE } from '../../combat/constants.js'
import { spyRng } from '../../combat/dice.testutil.js'
import { BUFF_CAST_RULES, type BuffCastRule } from '../../magic/buffSpells.js'
import { ITEM_DELIVERIES, type SpellDelivery } from '../../magic/castContext.js'
import { setFlag } from '../../world/door.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { RPMEXT } from '../../world/roomFlags.js'
import { createPresenceBroadcaster } from '../presenceBroadcaster.js'
import { knownSpells, nameOf } from '../castFixtures.testutil.js'
import { NOW, actor, callsOfType } from './attack.testutil.js'
import { castSetupFor, type CastHarness } from './cast.testutil.js'
import type { ResolvedBuffTarget } from './castEvents.js'
import {
  buffNoticeOf,
  executeBuffSpell,
  type BuffExecutionInput,
  type BuffNotice,
} from './executeBuffSpell.js'

/**
 * executeBuffSpell — ws 버프 시전 경로의 "게이트 뒤 실행부"(등록 → 실행 → 통지 → 대상 반영 → 은둔법 concealed →
 * 시전자 되쓰기)를 delivery를 받아 실행한다. 대기시간(`nextCastAt`)은 실행기 밖 CAST 래퍼 몫이다. `succeeded`는
 * 효과 성공(원본 반환 1, applied)이다. `notice`는 경로별 통지 문구 선택 키다(T5.3).
 *
 * 타인 대상 물약("자신에게만" 거부, magic2.c:403 등)은 물약 명령에 대상 필드가 없어 도달하지 않는다 — 표에 물약·타인
 * 행이 없다.
 *
 * 굴림 전제: 시전자 MAGE level 7, 지능 10 → bonus 0. 굴림 1은 spell_fail 성공, 100은 실패.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 통지 정책 표(T5.3) ─────────────────────────────────────────────────────────

type TargetKind = ResolvedBuffTarget['kind']
type NoticeRow = readonly [string, number, SpellDelivery, TargetKind, BuffNotice]

/** [이름, 주문, 경로, 대상, 기대 notice] — 원본 줄은 각 블록 주석. */
const NOTICE_TABLE: readonly NoticeRow[] = [
  // A군 수호진 magic2.c:389-397(자기) · :437-446(타인) — 자기 물약만 물약 문구, 방 통지 없음
  ['수호진', SPELL_NO.SPROTE, 'cast', 'self', 'cast'],
  ['수호진', SPELL_NO.SPROTE, 'scroll', 'self', 'cast'],
  ['수호진', SPELL_NO.SPROTE, 'potion', 'self', 'item'],
  ['수호진', SPELL_NO.SPROTE, 'wand', 'self', 'cast'],
  ['수호진', SPELL_NO.SPROTE, 'cast', 'player', 'cast'],
  ['수호진', SPELL_NO.SPROTE, 'scroll', 'player', 'cast'],
  ['수호진', SPELL_NO.SPROTE, 'wand', 'player', 'cast'],
  // A군 은둔법 magic3.c:469-478 · :521-531
  ['은둔법', SPELL_NO.SINVIS, 'cast', 'self', 'cast'],
  ['은둔법', SPELL_NO.SINVIS, 'scroll', 'self', 'cast'],
  ['은둔법', SPELL_NO.SINVIS, 'potion', 'self', 'item'],
  ['은둔법', SPELL_NO.SINVIS, 'wand', 'self', 'cast'],
  ['은둔법', SPELL_NO.SINVIS, 'wand', 'player', 'cast'],
  // B군 부양술 magic5.c:507-526 · :528-566 — 방·대상 통지는 경로 무관, 시전자 문구만 CAST/비CAST
  ['부양술', SPELL_NO.SLEVIT, 'cast', 'self', 'cast'],
  ['부양술', SPELL_NO.SLEVIT, 'scroll', 'self', 'itemAnnounced'],
  ['부양술', SPELL_NO.SLEVIT, 'potion', 'self', 'itemAnnounced'],
  ['부양술', SPELL_NO.SLEVIT, 'wand', 'self', 'itemAnnounced'],
  ['부양술', SPELL_NO.SLEVIT, 'cast', 'player', 'cast'],
  ['부양술', SPELL_NO.SLEVIT, 'scroll', 'player', 'itemAnnounced'],
  ['부양술', SPELL_NO.SLEVIT, 'wand', 'player', 'itemAnnounced'],
  // B군 선악감지 magic6.c:142-205
  ['선악감지', SPELL_NO.SKNOWA, 'cast', 'self', 'cast'],
  ['선악감지', SPELL_NO.SKNOWA, 'potion', 'self', 'itemAnnounced'],
  ['선악감지', SPELL_NO.SKNOWA, 'scroll', 'player', 'itemAnnounced'],
  // 발광 magic2.c:319-322 — 경로 무관 시전 문구 + 방, 자기 전용
  ['발광', SPELL_NO.SLIGHT, 'cast', 'self', 'cast'],
  ['발광', SPELL_NO.SLIGHT, 'scroll', 'self', 'cast'],
  ['발광', SPELL_NO.SLIGHT, 'potion', 'self', 'cast'],
  ['발광', SPELL_NO.SLIGHT, 'wand', 'self', 'cast'],
]

describe('buffNoticeOf — 주문 × 경로 통지 정책(T5.3)', () => {
  it.each(NOTICE_TABLE)('%s(%i) %s · %s 대상 → %s', (_name, spellNo, delivery, target, expected) => {
    expect(buffNoticeOf(spellNo, delivery, target)).toBe(expected)
  })

  it('버프 주문이 아니면 던진다', () => {
    expect(() => buffNoticeOf(SPELL_NO.SVIGOR, 'potion', 'self')).toThrow(/버프 주문 아님/)
  })
})

// ── 하네스 ─────────────────────────────────────────────────────────────────────

const CASTER_ID = actor.characterId
const TARGET_ID = 'char-2'
const PLAIN_ID = 'char-3'
const CASTER_MP = 50
/** 지능 10 → bonus 0. */
const NEUTRAL_STATS: Character['stats'] = [16, 18, 12, 10, 10]

function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: MAGE,
    level: 7,
    stats: NEUTRAL_STATS,
    hpCurrent: 20,
    mpCurrent: CASTER_MP,
    spells: knownSpells(),
    ...overrides,
  })
}

const occupant = (id: string, name: string, account: string): Character =>
  makeCharacter({ _id: id, name, accountId: account, hpCurrent: 5 })

/** 대상 B·감지 없는 관찰자 C. presence는 실 방송기로 조립한다(은둔법 concealed 수신자 판정). */
function setup(
  rolls: readonly number[],
  creatures: readonly CreatureInstance[] = [],
): CastHarness {
  const { rng } = spyRng(rolls)
  const bound: { registry?: LiveCharacterRegistry } = {}
  const resolveActorFlags = (id: string): string => {
    const live = bound.registry?.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }
  const base = castSetupFor(() => caster(), {
    others: [occupant(TARGET_ID, '조력자', 'acc-2'), occupant(PLAIN_ID, '구경꾼', 'acc-3')],
    rng,
    resolveActorFlags,
    creatures,
  })
  bound.registry = base.liveRegistry
  const presence = createPresenceBroadcaster({
    resolveCharacterName: base.deps.resolveCharacterName,
    resolveActorFlags,
    sendToRoom: base.deps.sendToRoom,
    logger: base.logger,
  })
  return { ...base, deps: { ...base.deps, presence } }
}

function ruleOf(spellNo: number): BuffCastRule {
  const rule = BUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`버프 주문 아님: ${spellNo}`)
  return rule
}

function docOf(h: CastHarness, id: string): Character {
  const live = h.liveRegistry.get(id)
  if (live === undefined) throw new Error(`${id} 라이브 엔트리 없음`)
  return live.character
}

const recipientsOf = (h: CastHarness, type: Parameters<typeof callsOfType>[1]): string[] =>
  callsOfType(h.sendToCharacter, type).map(([id]) => id)

/** 하네스 시전자를 순수 조립한 실행 입력. 대상은 self 또는 조력자(player). */
function inputOf(
  h: CastHarness,
  spellNo: number,
  delivery: SpellDelivery,
  targetKind: TargetKind = 'self',
  room = h.room,
): BuffExecutionInput {
  const live = h.liveRegistry.get(CASTER_ID)
  if (live === undefined) throw new Error('시전자 라이브 엔트리가 없다')
  const registered = h.combatRegistry.get(CASTER_ID)
  const carry = registered === undefined ? undefined : toCarry(registered)
  const state = assemblePlayerCombatState(live, composeCharacterFlags(live.character, h.now), carry)
  const target: ResolvedBuffTarget =
    targetKind === 'self' ? { kind: 'self' } : { kind: 'player', characterId: TARGET_ID, name: '조력자' }
  return {
    casterId: CASTER_ID,
    live,
    room,
    now: h.now,
    correlationId: 'c1',
    spell: { rule: ruleOf(spellNo), spellName: nameOf(spellNo) },
    state,
    target,
    targetCharacter: targetKind === 'self' ? live.character : docOf(h, TARGET_ID),
    delivery,
  }
}

// ── 실행기 통지(T5.3) — 경로 4종 × 대표 주문 ─────────────────────────────────────

/** 경로 4종 — CAST와 아이템 경로 3종. */
const ALL_DELIVERIES: readonly SpellDelivery[] = ['cast', ...ITEM_DELIVERIES]

type SendRow = readonly [string, number, SpellDelivery, TargetKind, boolean]

/** [이름, 주문, 경로, 대상, 방·대상 통지 여부] */
const SEND_TABLE: readonly SendRow[] = [
  ...ALL_DELIVERIES.map(
    (d): SendRow => ['수호진(A군)', SPELL_NO.SPROTE, d, 'self', d !== 'potion'],
  ),
  ...ALL_DELIVERIES.map(
    (d): SendRow => ['부양술(B군)', SPELL_NO.SLEVIT, d, 'self', true],
  ),
  ...ALL_DELIVERIES.map(
    (d): SendRow => ['발광', SPELL_NO.SLIGHT, d, 'self', true],
  ),
  ['수호진(A군)', SPELL_NO.SPROTE, 'scroll', 'player', true],
  ['수호진(A군)', SPELL_NO.SPROTE, 'wand', 'player', true],
  ['부양술(B군)', SPELL_NO.SLEVIT, 'scroll', 'player', true],
  ['부양술(B군)', SPELL_NO.SLEVIT, 'wand', 'player', true],
]

describe('executeBuffSpell — 경로별 방·대상 통지(T5.3)', () => {
  it.each(SEND_TABLE)('%s %s · %s 대상 → 통지 %s', (_name, spellNo, delivery, target, sends) => {
    const h = setup([1])

    const result = executeBuffSpell(h.deps, inputOf(h, spellNo, delivery, target))

    expect(result.succeeded).toBe(true)
    expect(result.notice).toBe(buffNoticeOf(spellNo, delivery, target))
    const observers = target === 'self' ? [TARGET_ID, PLAIN_ID] : [PLAIN_ID]
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual(sends ? observers : [])
    expect(recipientsOf(h, 'magic:buffReceived')).toEqual(
      sends && target === 'player' ? [TARGET_ID] : [],
    )
  })
})

// ── 실행기 결과 ───────────────────────────────────────────────────────────────

describe('executeBuffSpell — 아이템 경로', () => {
  it.each(ITEM_DELIVERIES)(
    '%s applied: succeeded, buffs 반영, MP 불변, nextCastAt 불변, [buffed, stats]',
    (delivery) => {
      const h = setup([1])

      const result = executeBuffSpell(h.deps, inputOf(h, SPELL_NO.SPROTE, delivery))

      expect(result.succeeded).toBe(true)
      expect(result.events).toEqual([
        expect.objectContaining({ type: 'magic:cast', outcome: 'buffed', extended: false }),
        expect.objectContaining({ type: 'character:stats', mpCurrent: CASTER_MP }),
      ])
      expect(docOf(h, CASTER_ID).buffs).toHaveProperty(String(SPELL_NO.SPROTE))
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(CASTER_MP)
      expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
      expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    },
  )

  it('아이템 경로는 RPMEXT 방이어도 extended=false다', () => {
    const h = setup([1])
    const flags = [...h.room.flags]
    setFlag(flags, RPMEXT)
    const room = { ...h.room, flags }

    const result = executeBuffSpell(h.deps, inputOf(h, SPELL_NO.SFLYSP, 'scroll', 'self', room))

    expect(result.events[0]).toMatchObject({ outcome: 'buffed', extended: false })
  })

  it('spell_fail 실패는 succeeded=false이고 [failed, stats], 통지 없음', () => {
    const h = setup([100])

    const result = executeBuffSpell(h.deps, inputOf(h, SPELL_NO.SLEVIT, 'wand'))

    expect(result.succeeded).toBe(false)
    expect(result.events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(result.events[0]).toMatchObject({ outcome: 'failed' })
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([])
  })

  it.each(ITEM_DELIVERIES)(
    '은둔법 %s 전투 중: succeeded=false, error{rule_rejected}, 반영·마킹 없음(R10)',
    (delivery) => {
      const hostile = makeCreature('crt-1', '오크', { enemies: [CASTER_ID] })
      const h = setup([1], [hostile])

      const result = executeBuffSpell(h.deps, inputOf(h, SPELL_NO.SINVIS, delivery))

      expect(result.succeeded).toBe(false)
      expect(result.events).toEqual([
        {
          type: 'error',
          code: 'rule_rejected',
          message: '지금 싸우고 있잖아요..!!.',
          correlationId: 'c1',
        },
      ])
      expect(docOf(h, CASTER_ID).buffs ?? {}).toEqual({})
      expect(h.markCharacterDirty).not.toHaveBeenCalled()
    },
  )

  it('은둔법 물약(item 통지): 시전 통지는 없지만 concealed는 경로 무관하게 보낸다', () => {
    const h = setup([1])

    const result = executeBuffSpell(h.deps, inputOf(h, SPELL_NO.SINVIS, 'potion'))

    expect(result.notice).toBe('item')
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([])
    const concealed = callsOfType(h.sendToCharacter, 'world:presence')
    expect(concealed.map(([id]) => id)).toEqual([TARGET_ID, PLAIN_ID])
    expect(concealed[0]?.[1]).toMatchObject({ change: { change: 'concealed' } })
  })

  it('은둔법 막대 타인: 대상의 concealed를 시전자 포함 관찰자에게 보낸다', () => {
    const h = setup([1])

    executeBuffSpell(h.deps, inputOf(h, SPELL_NO.SINVIS, 'wand', 'player'))

    expect(docOf(h, TARGET_ID).buffs).toHaveProperty(String(SPELL_NO.SINVIS))
    const concealed = callsOfType(h.sendToCharacter, 'world:presence')
    expect(concealed.map(([id]) => id)).toEqual([CASTER_ID, PLAIN_ID])
  })

  it('시전자 재조회 실패는 succeeded=false이고 error{internal}이다', () => {
    const h = setup([1])
    const input = inputOf(h, SPELL_NO.SPROTE, 'scroll')
    h.liveGet.mockRestore()
    const realGet = h.liveRegistry.get.bind(h.liveRegistry)
    vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) =>
      id === CASTER_ID ? undefined : realGet(id),
    )

    const result = executeBuffSpell(h.deps, input)

    expect(result.succeeded).toBe(false)
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
    ])
  })
})

describe('executeBuffSpell — CAST 경로', () => {
  it('마나를 차감하고 nextCastAt은 건드리지 않는다(대기시간은 래퍼 몫)', () => {
    const h = setup([1])

    const result = executeBuffSpell(h.deps, inputOf(h, SPELL_NO.SPROTE, 'cast'))

    expect(result.succeeded).toBe(true)
    expect(result.notice).toBe('cast')
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(CASTER_MP - 10)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
  })
})
