import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { MAGE } from '../../combat/constants.js'
import { spyRng } from '../../combat/dice.testutil.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { createPresenceBroadcaster } from '../presenceBroadcaster.js'
import { NOW, actor, callsOfType, run } from './attack.testutil.js'
import { castCommand, expectWireValid, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { castSetupFor, WALL_NOW, type CastHarness, type CastSetupOptions } from './cast.testutil.js'
import { createCastHandler } from './cast.js'
import { makeSpellWorld } from './spellWorld.testutil.js'

/**
 * 버프 시전 경로 — `cast.ts`가 게이트 ⑥의 `kind: 'buff'`로 `castBuff.ts`에 넘긴 뒤의 게이트 ⑧·대상 해석·실행·
 * 관찰자·대상 통지·대상 반영·은둔법 `concealed`·시전자 반영·대기시간·응답(#229 스펙 §3.4, D7·D8·D9·D20).
 *
 * 하네스는 `castDebuff.test.ts`와 같다 — attack `setup`(실 레지스트리·리졸버)에 핸들러만 바꿔 끼운다.
 * flags 리졸버는 wiring처럼 라이브 문서에서 매번 합성한다(송신 시점 flags로 투명 필터가 판정되는지 보려고).
 *
 * 굴림 전제: 시전자 MAGE level 7, 지능 10 → bonus 0. MAGE spell_fail chance 85 — 굴림 1은 성공, 100은 실패.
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
const TARGET_ID = 'char-2'
const PLAIN_ID = 'char-3'
const SEER_ID = 'char-4'
const CASTER_MP = 50
const MAGE_COOLDOWN = spellCooldownSeconds(MAGE)
const SINVIS_KEY = String(SPELL_NO.SINVIS)
const SPROTE_KEY = String(SPELL_NO.SPROTE)

/** 지능 10 → bonus 0. */
const NEUTRAL_STATS: Character['stats'] = [16, 18, 12, 10, 10]

const ALL_BUFFS = knownSpells(
  SPELL_NO.SLIGHT,
  SPELL_NO.SPROTE,
  SPELL_NO.SBLESS,
  SPELL_NO.SINVIS,
  SPELL_NO.SDINVI,
  SPELL_NO.SKNOWA,
)

function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: MAGE,
    level: 7,
    stats: NEUTRAL_STATS,
    hpCurrent: 20,
    mpCurrent: CASTER_MP,
    spells: ALL_BUFFS,
    ...overrides,
  })
}

const occupant = (id: string, name: string, account: string, extra: Partial<Character> = {}) =>
  makeCharacter({ _id: id, name, accountId: account, hpCurrent: 5, ...extra })

/** 대상 B·감지 없는 관찰자 C·은둔감지(PDINVI) 관찰자 D. */
function others(): Character[] {
  return [
    occupant(TARGET_ID, '조력자', 'acc-2'),
    occupant(PLAIN_ID, '구경꾼', 'acc-3'),
    occupant(SEER_ID, '감지자', 'acc-4', {
      buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 1000 } },
    }),
  ]
}

/**
 * 하네스 — flags 리졸버는 라이브 레지스트리에서 매번 합성한다(wiring #3과 같은 방식). 레지스트리는 하네스가
 * 만들므로 조립 뒤에 묶는다. presence는 실 방송기를 같은 방 송신기로 조립해 수신자별 판정까지 본다.
 */
function castSetup(
  rolls: readonly number[],
  options: CastSetupOptions & { readonly casterOverrides?: Partial<Character> } = {},
): { h: CastHarness; calls: [number, number][] } {
  const { rng, calls } = spyRng(rolls)
  const { casterOverrides = {}, ...rest } = options
  const bound: { registry?: LiveCharacterRegistry } = {}
  const resolveActorFlags = (id: string): string => {
    const live = bound.registry?.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }
  const base = castSetupFor(() => caster(casterOverrides), {
    others: others(),
    rng,
    resolveActorFlags,
    ...rest,
  })
  bound.registry = base.liveRegistry
  const presence = createPresenceBroadcaster({
    resolveCharacterName: base.deps.resolveCharacterName,
    resolveActorFlags,
    sendToRoom: base.deps.sendToRoom,
    logger: base.logger,
  })
  const deps = {
    ...base.deps,
    presence,
    wallClockSec: (): number => WALL_NOW,
    spellWorld: makeSpellWorld(),
  }
  return { h: { ...base, deps, handler: createCastHandler(deps) }, calls }
}

function cast(spellNo: number, extra: Parameters<typeof castCommand>[1] = {}): ClientCommand {
  return castCommand(nameOf(spellNo), extra)
}

function docOf(h: CastHarness, id: string): Character {
  const live = h.liveRegistry.get(id)
  if (live === undefined) throw new Error(`${id} 라이브 엔트리 없음`)
  return live.character
}

const recipientsOf = (h: CastHarness, type: ServerEvent['type']): string[] =>
  callsOfType(h.sendToCharacter, type).map(([id]) => id)

const CASTER_REF = { characterId: CASTER_ID, name: '시전자' }

// ── ⑧·대상 거부 ───────────────────────────────────────────────────────────────

describe('버프 시전 — 게이트 ⑧·대상 거부', () => {
  const orc = makeCreature('crt-1', '오크', {})
  it.each([
    ['⑧ 마나 부족', { mpCurrent: 0 }, cast(SPELL_NO.SPROTE), '당신의 도력이 부족합니다.'],
    [
      '⑧ 미습득',
      { spells: knownSpells() },
      cast(SPELL_NO.SPROTE),
      '당신은 아직 그 주술을 터득하지 못했습니다.',
    ],
    [
      '대상 이름 미해석',
      {},
      cast(SPELL_NO.SPROTE, { target: '없는사람' }),
      '그런 사람은 존재하지 않습니다.',
    ],
    [
      '몬스터 이름',
      {},
      cast(SPELL_NO.SBLESS, { target: '오크' }),
      '그런 사람이 존재하지 않습니다.',
    ],
    [
      '몬스터 instanceId',
      {},
      cast(SPELL_NO.SBLESS, { instanceId: 'crt-1' }),
      '그런 사람이 존재하지 않습니다.',
    ],
  ] as const)(
    '%s → rule_rejected 1개, 미등록·MP·buffs·저장·굴림 불변',
    (_label, overrides, command, message) => {
      const { h, calls } = castSetup([], { casterOverrides: overrides, creatures: [orc] })

      const events = run(h.handler, { ...command, id: 'q1' } as ClientCommand)

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'q1' },
      ])
      expect(h.combatRegistry.get(CASTER_ID)).toBeUndefined()
      expect(docOf(h, CASTER_ID).mpCurrent).toBe(caster(overrides).mpCurrent)
      expect(docOf(h, CASTER_ID).buffs ?? {}).toEqual({})
      expect(docOf(h, TARGET_ID).buffs ?? {}).toEqual({})
      expect(h.markCharacterDirty).not.toHaveBeenCalled()
      expect(h.sendToCharacter).not.toHaveBeenCalled()
      expect(calls).toEqual([])
    },
  )

  it('등록 전투상태가 있어도 대상 거부는 nextCastAt·MP를 바꾸지 않는다(D7)', () => {
    const { h } = castSetup([], {
      carry: {
        hpCurrent: 20,
        mpCurrent: CASTER_MP,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })

    run(h.handler, cast(SPELL_NO.SPROTE, { target: '없는사람' }))

    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
    expect(h.combatRegistry.get(CASTER_ID)?.mpCurrent).toBe(CASTER_MP)
  })
})

// ── applied ─────────────────────────────────────────────────────────────────

describe('버프 시전 — 자기 applied', () => {
  it('[buffed{self}, stats], 대기시간, 마킹 1회, 문서 한 벌에 buffs·MP 차감, 관찰자 통지', () => {
    const { h, calls } = castSetup([1])

    const events = run(h.handler, cast(SPELL_NO.SPROTE))

    expect(calls).toHaveLength(1)
    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'buffed',
      spellName: nameOf(SPELL_NO.SPROTE),
      target: { kind: 'self' },
      effect: 'protection',
      extended: false,
    })
    expect(events[1]).toMatchObject({ mpCurrent: CASTER_MP - 10 })
    expectWireValid(events)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    const [markedId, marked] = h.markCharacterDirty.mock.calls[0] ?? []
    expect(markedId).toBe(CASTER_ID)
    expect(marked?.mpCurrent).toBe(CASTER_MP - 10)
    expect(marked?.buffs).toHaveProperty(SPROTE_KEY)
    expect(docOf(h, CASTER_ID)).toBe(marked)
    // 자기 시전은 대상 통지가 없고 시전자 외 전원이 관찰한다.
    expect(recipientsOf(h, 'magic:buffReceived')).toEqual([])
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([TARGET_ID, PLAIN_ID, SEER_ID])
    expect(callsOfType(h.sendToCharacter, 'magic:buffObserved')[0]?.[1]).toEqual({
      type: 'magic:buffObserved',
      actor: CASTER_REF,
      spellName: nameOf(SPELL_NO.SPROTE),
      effect: 'protection',
      target: { kind: 'self' },
    })
    expect(callsOfType(h.sendToCharacter, 'world:room')).toEqual([])
  })

  it('선악감지는 spell_fail을 굴리지 않는다(굴림 0)', () => {
    const { h, calls } = castSetup([])

    const events = run(h.handler, cast(SPELL_NO.SKNOWA))

    expect(calls).toEqual([])
    expect(events[0]).toMatchObject({ outcome: 'buffed', effect: 'knowAlignment' })
  })

  it('발광은 대상 인자를 무시하고 자기에게 건다', () => {
    const { h } = castSetup([1])

    const events = run(h.handler, cast(SPELL_NO.SLIGHT, { target: '조력자' }))

    expect(events[0]).toMatchObject({ outcome: 'buffed', target: { kind: 'self' } })
    expect(docOf(h, CASTER_ID).buffs).toHaveProperty(String(SPELL_NO.SLIGHT))
    expect(docOf(h, TARGET_ID).buffs ?? {}).toEqual({})
  })
})

describe('버프 시전 — 타인 applied', () => {
  it('대상 buffReceived 1건, 관찰자 buffObserved{player} — 대상·시전자 제외, 대상 마킹 1회', () => {
    const { h } = castSetup([1])

    const events = run(h.handler, cast(SPELL_NO.SPROTE, { target: '조력자' }))

    expect(events[0]).toMatchObject({
      outcome: 'buffed',
      target: { kind: 'player', name: '조력자' },
    })
    expect(callsOfType(h.sendToCharacter, 'magic:buffReceived')).toEqual([
      [
        TARGET_ID,
        {
          type: 'magic:buffReceived',
          actor: CASTER_REF,
          spellName: nameOf(SPELL_NO.SPROTE),
          effect: 'protection',
        },
      ],
    ])
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([PLAIN_ID, SEER_ID])
    expect(callsOfType(h.sendToCharacter, 'magic:buffObserved')[0]?.[1]).toMatchObject({
      target: { kind: 'player', name: '조력자' },
    })
    expect(docOf(h, TARGET_ID).buffs).toHaveProperty(SPROTE_KEY)
    expect(docOf(h, CASTER_ID).buffs ?? {}).toEqual({})
    const targetMarks = h.markCharacterDirty.mock.calls.filter(([id]) => id === TARGET_ID)
    expect(targetMarks).toHaveLength(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)
    // 대상에게는 character:stats를 보내지 않는다(D8).
    expect(recipientsOf(h, 'character:stats')).toEqual([])
  })
})

// ── failed·rejected ─────────────────────────────────────────────────────────

describe('버프 시전 — failed·rejected', () => {
  it('failed: MP만 차감, nextCastAt 불변, 통지 0, 대상 buffs 불변', () => {
    const { h, calls } = castSetup([100])

    const events = run(h.handler, cast(SPELL_NO.SPROTE, { target: '조력자' }))

    expect(calls).toHaveLength(1)
    expect(events).toEqual([
      { type: 'magic:cast', outcome: 'failed', spellName: nameOf(SPELL_NO.SPROTE) },
      expect.objectContaining({ type: 'character:stats', mpCurrent: CASTER_MP - 10 }),
    ])
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
    expect(recipientsOf(h, 'magic:buffReceived')).toEqual([])
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([])
    expect(docOf(h, TARGET_ID).buffs ?? {}).toEqual({})
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('은둔법 rejected(방 몬스터 적대): MP 불변, 굴림 1, nextCastAt 불변, 전투 중 문구', () => {
    const hostile = makeCreature('crt-1', '오크', { enemies: [CASTER_ID] })
    const { h, calls } = castSetup([1], { creatures: [hostile] })

    const events = run(h.handler, { ...cast(SPELL_NO.SINVIS), id: 'r1' } as ClientCommand)

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '지금 싸우고 있잖아요..!!.',
        correlationId: 'r1',
      },
    ])
    expect(calls).toHaveLength(1)
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(CASTER_MP)
    expect(h.combatRegistry.get(CASTER_ID)?.mpCurrent).toBe(CASTER_MP)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(0)
    expect(docOf(h, CASTER_ID).buffs ?? {}).toEqual({})
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('버프 시전 — 전투 중인 대상(D8)', () => {
  it('타인 수호진: 대상 AC가 바뀌고 hp carry는 보존, 대기시간은 시전자만 바뀐다', () => {
    const { h } = castSetup([1])
    const targetLive = h.liveRegistry.get(TARGET_ID)
    if (targetLive === undefined) throw new Error('대상 없음')
    // 등록 전투상태 hp(3)를 문서 hp(5)와 다르게 두고, 대상 자신의 대기시간을 걸어 둔다.
    h.combatRegistry.register(
      assemblePlayerCombatState(targetLive, composeCharacterFlags(targetLive.character, NOW), {
        hpCurrent: 3,
        mpCurrent: 2,
        nextAttackAt: 0,
        nextCastAt: NOW + 7,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      }),
    )
    const armorBefore = h.combatRegistry.get(TARGET_ID)?.armor

    run(h.handler, cast(SPELL_NO.SPROTE, { target: '조력자' }))

    const after = h.combatRegistry.get(TARGET_ID)
    expect(after?.armor).not.toBe(armorBefore)
    expect(after?.hpCurrent).toBe(3)
    expect(after?.mpCurrent).toBe(2)
    expect(after?.nextCastAt).toBe(NOW + 7)
    expect(docOf(h, TARGET_ID).hpCurrent).toBe(3)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(TARGET_ID, docOf(h, TARGET_ID))
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + MAGE_COOLDOWN)
  })
})

// ── 은둔법·투명 ──────────────────────────────────────────────────────────────

describe('버프 시전 — 은둔법과 투명', () => {
  const activeInvisible = { [SINVIS_KEY]: { until: NOW + 500 } }

  it('은둔법 자기 applied: 시전 통지는 C·D 모두, concealed는 PDINVI 없는 관찰자에게만', () => {
    const { h } = castSetup([1])

    const events = run(h.handler, cast(SPELL_NO.SINVIS))

    expect(events[0]).toMatchObject({ outcome: 'buffed', effect: 'invisibility' })
    expect(docOf(h, CASTER_ID).buffs).toHaveProperty(SINVIS_KEY)
    // 관찰자 통지는 반영 전이라 PDINVI 없는 관찰자도 은둔법 시전 자체는 본다(magic3.c:472→480).
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([TARGET_ID, PLAIN_ID, SEER_ID])
    const concealed = callsOfType(h.sendToCharacter, 'world:presence')
    expect(concealed.map(([id]) => id)).toEqual([TARGET_ID, PLAIN_ID])
    expect(concealed[0]?.[1]).toMatchObject({
      subject: { kind: 'player', characterId: CASTER_ID },
      change: { change: 'concealed' },
    })
  })

  it('은둔법 타인 applied: 대상의 concealed를 시전자 포함 PDINVI 없는 점유자에게 보낸다', () => {
    const { h } = castSetup([1])

    run(h.handler, cast(SPELL_NO.SINVIS, { target: '조력자' }))

    expect(docOf(h, TARGET_ID).buffs).toHaveProperty(SINVIS_KEY)
    const concealed = callsOfType(h.sendToCharacter, 'world:presence')
    expect(concealed.map(([id]) => id)).toEqual([CASTER_ID, PLAIN_ID])
    expect(concealed[0]?.[1]).toMatchObject({ subject: { characterId: TARGET_ID } })
  })

  it('이미 투명한 사람에게 은둔법 재시전: 시간은 갱신하되 concealed는 보내지 않는다', () => {
    // 이미 감지 없는 관찰자 목록에 없는 사람이라 concealed가 목록 델타가 아니고 이름만 샌다.
    const { h } = castSetup([1], { casterOverrides: { buffs: activeInvisible } })

    const events = run(h.handler, cast(SPELL_NO.SINVIS))

    expect(events[0]).toMatchObject({ outcome: 'buffed', effect: 'invisibility' })
    expect(docOf(h, CASTER_ID).buffs).toHaveProperty(SINVIS_KEY)
    expect(callsOfType(h.sendToCharacter, 'world:presence')).toEqual([])
  })

  it('만료된 투명 엔트리가 남은 사람의 은둔법 재시전은 concealed를 보낸다', () => {
    const { h } = castSetup([1], {
      casterOverrides: { buffs: { [SINVIS_KEY]: { until: NOW - 1 } } },
    })

    run(h.handler, cast(SPELL_NO.SINVIS))

    const concealed = callsOfType(h.sendToCharacter, 'world:presence')
    expect(concealed.map(([id]) => id)).toEqual([TARGET_ID, PLAIN_ID])
  })

  it('은둔법이 아닌 버프는 presence를 보내지 않는다', () => {
    const { h } = castSetup([1])

    run(h.handler, cast(SPELL_NO.SPROTE, { target: '조력자' }))

    expect(callsOfType(h.sendToCharacter, 'world:presence')).toEqual([])
  })

  it('투명 시전자 → PDINVI 없는 대상의 buffReceived.actor는 null, 감지 없는 관찰자 제외', () => {
    const { h } = castSetup([1], { casterOverrides: { buffs: activeInvisible } })

    run(h.handler, cast(SPELL_NO.SPROTE, { target: '조력자' }))

    expect(callsOfType(h.sendToCharacter, 'magic:buffReceived')).toEqual([
      [TARGET_ID, expect.objectContaining({ type: 'magic:buffReceived', actor: null })],
    ])
    expect(recipientsOf(h, 'magic:buffObserved')).toEqual([SEER_ID])
  })

  it('버프 시전은 시전자의 투명을 풀지 않는다(D9) — 실 해제 헬퍼를 연결해도 SINVIS 유지', () => {
    const { h } = castSetup([1], {
      casterOverrides: { buffs: activeInvisible },
      invisibilityRelease: true,
    })

    const events = run(h.handler, cast(SPELL_NO.SPROTE))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(docOf(h, CASTER_ID).buffs).toHaveProperty(SINVIS_KEY)
    expect(callsOfType(h.sendToCharacter, 'world:unveiled')).toEqual([])
  })
})

// ── 은신 해제 ───────────────────────────────────────────────────────────────

describe('버프 시전 — 은신 해제(#247)', () => {
  it.each([
    ['⑧ 거부', { mpCurrent: 0 }],
    ['성공', {}],
  ] as const)('%s도 은신을 푼다', (_label, overrides) => {
    const { h } = castSetup([1], {
      casterOverrides: { hidden: { until: NOW + 100 }, ...overrides },
    })

    run(h.handler, cast(SPELL_NO.SPROTE))

    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(docOf(h, CASTER_ID).hidden).toBeNull()
  })
})

// ── 격리·재조회 실패 ─────────────────────────────────────────────────────────

describe('버프 시전 — 송신 격리·재조회 실패', () => {
  it('송신기가 던져도 응답을 돌려주고 대상·시전자 반영은 끝난다', () => {
    const { h } = castSetup([1])
    h.sendToCharacter.mockImplementation(() => {
      throw new Error('송신 실패')
    })

    const events = run(h.handler, cast(SPELL_NO.SPROTE, { target: '조력자' }))

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(h.logger.error).toHaveBeenCalled()
    expect(docOf(h, TARGET_ID).buffs).toHaveProperty(SPROTE_KEY)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)
  })

  it('반영 단계에서 시전자 라이브 재조회에 실패하면 error{internal}이다', () => {
    const { h } = castSetup([1])
    // 대상 통지(반영 전 송신) 뒤부터 시전자 조회를 실패시킨다 — 시전자 반영 단계의 재조회만 겨눈다.
    h.liveGet.mockRestore()
    const realGet = h.liveRegistry.get.bind(h.liveRegistry)
    let failCaster = false
    h.sendToCharacter.mockImplementation((_id, event) => {
      if (event.type === 'magic:buffReceived') failCaster = true
    })
    vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) =>
      failCaster && id === CASTER_ID ? undefined : realGet(id),
    )

    const command = { ...cast(SPELL_NO.SPROTE, { target: '조력자' }), id: 'z' } as ClientCommand
    const events = run(h.handler, command)

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'z' }),
    ])
    expect(h.markCharacterDirty.mock.calls.map(([id]) => id)).toEqual([TARGET_ID])
  })
})
