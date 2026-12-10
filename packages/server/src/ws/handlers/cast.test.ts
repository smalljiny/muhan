import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SPELL_NO,
  emptySpellStore,
  setKnown,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { F_ISSET, MUNKIL, PHIDDN } from '../../world/hexFlags.js'
import { setFlag } from '../../world/door.js'
import { RNOMAG } from '../../world/roomFlags.js'
import { CLERIC, FIGHTER, MAGE } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { PLAYER_TARGET_REJECT } from '../../combat/pvp.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { realmGrowthAmount } from '../../magic/realmGrowth.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { grantBlind, grantSilence } from '../../combat/statusEffects.js'
import { ospOrThrow } from '../../magic/offensiveSpell.testutil.js'
import {
  NOW,
  actor,
  makeFragileCreature,
  makeToughCreature,
  receivedBy,
  run,
  sentEventType,
  statsCalls,
  type SetupOptions,
} from './attack.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { castCommand, expectWireValid, nameOf } from '../castFixtures.testutil.js'
import { castSetupFor } from './cast.testutil.js'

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

// ── 픽스처 ────────────────────────────────────────────────────────────────────

/** 기준 공격 주문 — 삭풍(SHURTS, tier2 바람). */
const SPELL = SPELL_NO.SHURTS
const OSP = ospOrThrow(SPELL)
/** tier5 도술사 전용 주문 — 비-MAGE가 쓰면 mage-only로 끝난다. */
const TIER5 = SPELL_NO.SICEBL
const TIER5_OSP = ospOrThrow(TIER5)

const SPELL_NAME = nameOf(SPELL)
const TIER5_NAME = nameOf(TIER5)

/** MAGE 재시전 간격(3초) — 테스트가 상수를 직접 적지 않는다. */
const MAGE_COOLDOWN = spellCooldownSeconds(MAGE)

/** 시전자 — MAGE·마나 충분·기준 주문과 tier5 주문 습득. */
function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: 'char-1',
    name: '시전자',
    class: MAGE,
    mpCurrent: 50,
    spells: setKnown(setKnown(emptySpellStore(), SPELL), TIER5),
    ...overrides,
  })
}

/**
 * 성장량이 생기는 몬스터 — hpmax 50·exp 100이라 한 번의 명중(최소 굴림)으로 죽지 않으면서
 * 성장량 trunc(피해 × 100 / 50)이 0보다 크다.
 */
const GROWTH_HP = 50
const makeGrowthCreature = () => makeToughCreature({ hpmax: GROWTH_HP, hpcur: GROWTH_HP })

/** 같은 방 다른 점유자 — 관찰자. */
const observer = (): Character =>
  makeCharacter({ _id: 'char-2', name: '조력자', accountId: 'acc-2', experience: 7 })

/**
 * 시전 하네스 — 공용 `castSetupFor`에 이 파일의 시전자를 넘긴다. 기본 rng는 최소 굴림
 * (MAGE spell_fail 통과 → 명중, 피해 최소).
 */
function castSetup(options: SetupOptions = {}) {
  return castSetupFor(caster, options)
}

type MagicCast = Extract<ServerEvent, { type: 'magic:cast' }>

function magicCastOf(events: readonly ServerEvent[]): MagicCast {
  const first = events[0]
  if (first?.type !== 'magic:cast')
    throw new Error(`첫 이벤트가 magic:cast가 아니다: ${first?.type}`)
  return first
}

function statsOf(
  events: readonly ServerEvent[],
): Extract<ServerEvent, { type: 'character:stats' }> {
  const stats = events.find((e) => e.type === 'character:stats')
  if (stats?.type !== 'character:stats') throw new Error('character:stats 없음')
  return stats
}

// ── 연결 격리 ────────────────────────────────────────────────────────────────

describe('createCastHandler — 연결 격리', () => {
  it('progress:cast가 아닌 명령은 아무 이벤트도 내지 않는다', () => {
    const { handler } = castSetup()
    expect(run(handler, { type: 'combat:attack', target: '고블린' })).toEqual([])
  })

  it('라이브 미등록 actor는 error{internal}을 낸다', () => {
    const { handler } = castSetup()
    const events = run(handler, castCommand(SPELL_NAME), { accountId: 'acc-9', characterId: 'x' })
    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })

  it('방이 해석되지 않으면 error{internal}을 낸다', () => {
    const { handler } = castSetup({ roomless: true })
    const events = run(handler, castCommand(SPELL_NAME, { id: 'r1' }))
    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r1' }),
    ])
  })
})

describe('createCastHandler — 대상 필드 계약 위반', () => {
  it('대상 필드가 둘 이상이면(스키마가 막아 라이브 도달 불가) error{bad_payload}이고 부작용이 없다', () => {
    const h = castSetup({ creatures: [makeToughCreature()] })
    const command: ClientCommand = {
      type: 'progress:cast',
      spell: SPELL_NAME,
      target: '고블린',
      instanceId: '1:c0',
      id: 'bp',
    }

    const events = run(h.handler, command)

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'bad_payload' })])
    expect(events[0]).toMatchObject({ correlationId: 'bp' })
    expect(h.room.creatures[0]?.hpcur).toBe(500)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

// ── 게이트·대상 거부 ─────────────────────────────────────────────────────────

describe('createCastHandler — 게이트·대상 거부는 부작용이 없다', () => {
  /** 거부 응답과 무변화(MP·nextCastAt·몬스터·마킹·전송)를 함께 단언한다. */
  function expectRejectedWithoutEffects(
    options: SetupOptions,
    command: ClientCommand,
    message: string,
  ): void {
    const sendToRoomSpy = vi.fn<SendToRoom>()
    const h = castSetup({
      others: [observer()],
      creatures: [makeToughCreature()],
      sendToRoom: (real) => sendToRoomSpy.mockImplementation(real),
      ...options,
    })
    const mpBefore = h.liveRegistry.get(actor.characterId)?.character.mpCurrent
    const registeredBefore = h.combatRegistry.get(actor.characterId)
    const nextCastAtBefore = registeredBefore?.nextCastAt
    const creature = h.room.creatures[0]
    const hpBefore = creature?.hpcur
    const enemiesBefore = [...(creature?.enemies ?? [])]

    const events = run(h.handler, command)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message, correlationId: 'req-1' },
    ])
    expect(h.liveRegistry.get(actor.characterId)?.character.mpCurrent).toBe(mpBefore)
    expect(h.combatRegistry.get(actor.characterId)).toBe(registeredBefore)
    expect(h.combatRegistry.get(actor.characterId)?.nextCastAt).toBe(nextCastAtBefore)
    expect(h.room.creatures[0]?.hpcur).toBe(hpBefore)
    expect(h.room.creatures[0]?.enemies ?? []).toEqual(enemiesBefore)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    // 관찰자 전송 없음 — 방 송신기 자체가 불리지 않는다(관찰자 수신 여부와 별개로 직접 단언).
    expect(sendToRoomSpy).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  }

  it('③ 미지 주문 — 미등록 전투상태는 등록되지 않는다', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand('없는주문', { id: 'req-1' }),
      '그런 주문은 존재하지 않습니다.',
    )
  })

  it('⑤ 대기시간 — 등록 상태의 nextCastAt으로 거부하고 남은 초를 안내한다', () => {
    expectRejectedWithoutEffects(
      { carry: { hpCurrent: 42, mpCurrent: 50, nextAttackAt: 0, nextCastAt: NOW + 2 } },
      castCommand(SPELL_NAME, { target: '고블린', id: 'req-1' }),
      '2초동안 기다리세요.',
    )
  })

  it('⑧ 마나 — 게이트는 등록 상태의 MP(carry)를 본다', () => {
    // 문서 MP는 충분하지만 진행 중 전투상태 MP가 0이다.
    expectRejectedWithoutEffects(
      { carry: { hpCurrent: 42, mpCurrent: 0, nextAttackAt: 0, nextCastAt: 0 } },
      castCommand(SPELL_NAME, { target: '고블린', id: 'req-1' }),
      '당신의 도력이 부족합니다.',
    )
  })

  it('⑧ 습득 — 모르는 주문은 거부한다', () => {
    expectRejectedWithoutEffects(
      { character: caster({ spells: emptySpellStore() }) },
      castCommand(SPELL_NAME, { target: '고블린', id: 'req-1' }),
      '당신은 아직 그런 주문을 터득하지 못했습니다.',
    )
  })

  it('대상 없음 — "그런 것은 여기에 존재하지 않습니다."', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand(SPELL_NAME, { target: '드래곤', id: 'req-1' }),
      '그런 것은 여기에 존재하지 않습니다.',
    )
  })

  it('다른 플레이어 지목 — 사람 대상 거부(D2)', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand(SPELL_NAME, { target: '조력자', id: 'req-1' }),
      PLAYER_TARGET_REJECT,
    )
  })

  it('MUNKIL 몬스터 — "당신은 그것을 공격할 수 없습니다."(D12)', () => {
    expectRejectedWithoutEffects(
      { creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })] },
      castCommand(SPELL_NAME, { target: '고블린', id: 'req-1' }),
      '당신은 그것을 공격할 수 없습니다.',
    )
  })

  it('instanceId 미해석 — 점유자 id여도 플레이어로 넘어가지 않고 notFound다', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand(SPELL_NAME, { instanceId: 'char-2', id: 'req-1' }),
      '그런 것은 여기에 존재하지 않습니다.',
    )
  })

  it('instanceId MUNKIL 몬스터 — "당신은 그것을 공격할 수 없습니다."', () => {
    expectRejectedWithoutEffects(
      { creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })] },
      castCommand(SPELL_NAME, { instanceId: '1:c0', id: 'req-1' }),
      '당신은 그것을 공격할 수 없습니다.',
    )
  })

  it('characterId 다른 사람 — 사람 대상 거부(D2)', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand(SPELL_NAME, { characterId: 'char-2', id: 'req-1' }),
      PLAYER_TARGET_REJECT,
    )
  })

  it('characterId 본인 — "그런 것은 여기에 존재하지 않습니다."', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand(SPELL_NAME, { characterId: actor.characterId, id: 'req-1' }),
      '그런 것은 여기에 존재하지 않습니다.',
    )
  })

  it('characterId 떠난 사람 — "그런 것은 여기에 존재하지 않습니다."', () => {
    expectRejectedWithoutEffects(
      {},
      castCommand(SPELL_NAME, { characterId: 'char-gone', id: 'req-1' }),
      '그런 것은 여기에 존재하지 않습니다.',
    )
  })

  it('시각과 플래그 합성은 명령당 1회다(거부 경로)', () => {
    const h = castSetup()
    run(h.handler, castCommand('없는주문'))
    expect(h.nowFn).toHaveBeenCalledTimes(1)
    expect(vi.mocked(composeCharacterFlags)).toHaveBeenCalledTimes(1)
  })

  it('① 실명 — statusEffects 실명 타이머가 게이트에 합성돼 거부되고 레지스트리·문서는 그대로다', () => {
    // 핸들러가 composeCharacterFlags(statusEffects)를 게이트에 넘기는 연결부를 고정한다.
    const blinded = grantBlind(caster(), NOW + 10)
    const h = castSetup({ character: blinded })
    const liveBefore = h.liveRegistry.get(actor.characterId)
    const registeredBefore = h.combatRegistry.get(actor.characterId)

    const events = run(h.handler, castCommand(SPELL_NAME, { target: '고블린', id: 'req-1' }))

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '아무것도 보이지 않습니다!',
        correlationId: 'req-1',
      },
    ])
    expect(registeredBefore).toBeUndefined()
    expect(h.combatRegistry.get(actor.characterId)).toBeUndefined()
    expect(h.liveRegistry.get(actor.characterId)).toBe(liveBefore)
    expect(h.liveRegistry.get(actor.characterId)?.character).toBe(blinded)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

// ── 조립 지연 ────────────────────────────────────────────────────────────────

describe('createCastHandler — ①~⑥ 거부는 전투상태를 조립하지 않는다', () => {
  /**
   * 조립 관찰 — 전투상태 조립만 라이브 엔트리의 `inventory`를 읽는다(플래그 합성은 문서만 읽는다).
   * liveRegistry(deps 경계)에 접근 계수 getter를 단 엔트리를 다시 등록해 조립 여부를 본다.
   */
  function withInventoryProbe(h: ReturnType<typeof castSetup>): { readonly reads: () => number } {
    const live = h.liveRegistry.get(actor.characterId)
    if (live === undefined) throw new Error('시드 라이브 엔트리 없음')
    let count = 0
    const { character, inventory } = live
    h.liveRegistry.register({
      character,
      get inventory() {
        count += 1
        return inventory
      },
    })
    return { reads: () => count }
  }

  const rejections: ReadonlyArray<{
    readonly label: string
    readonly options: SetupOptions
    readonly command: ClientCommand
    readonly message: string
  }> = [
    {
      label: '① 실명',
      options: { character: grantBlind(caster(), NOW + 10) },
      command: castCommand(SPELL_NAME),
      message: '아무것도 보이지 않습니다!',
    },
    {
      label: '③ 미지 주문',
      options: {},
      command: castCommand('없는주문'),
      message: '그런 주문은 존재하지 않습니다.',
    },
    {
      label: '⑤ 대기시간(등록 상태)',
      options: { carry: { hpCurrent: 42, mpCurrent: 50, nextAttackAt: 0, nextCastAt: NOW + 2 } },
      command: castCommand(SPELL_NAME),
      message: '2초동안 기다리세요.',
    },
    {
      label: '⑥ 공격도 지원도 아닌 주문(이동 축지법)',
      options: {},
      command: castCommand(nameOf(SPELL_NO.STELEP)),
      message: '아직 쓸 수 없는 주문입니다.',
    },
  ]

  for (const { label, options, command, message } of rejections) {
    it(`${label} — 거부 문구는 그대로이고 조립이 일어나지 않는다`, () => {
      const h = castSetup(options)
      const probe = withInventoryProbe(h)
      const events = run(h.handler, command)
      expect(events).toEqual([expect.objectContaining({ code: 'rule_rejected', message })])
      expect(probe.reads()).toBe(0)
    })
  }

  it('⑧ 마나 거부는 조립된 시전자를 보므로 조립이 일어난다(관찰 대조군)', () => {
    const h = castSetup({
      carry: { hpCurrent: 42, mpCurrent: 0, nextAttackAt: 0, nextCastAt: 0 },
    })
    const probe = withInventoryProbe(h)
    const events = run(h.handler, castCommand(SPELL_NAME))
    expect(events).toEqual([
      expect.objectContaining({ code: 'rule_rejected', message: '당신의 도력이 부족합니다.' }),
    ])
    expect(probe.reads()).toBeGreaterThan(0)
  })
})

// ── 몬스터 대상 명중 ─────────────────────────────────────────────────────────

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
      carry: { hpCurrent: 42, mpCurrent: 50, nextAttackAt: 0, nextCastAt: NOW + 2 },
    })

    const events = run(h.handler, castCommand(SPELL_NAME))

    expect(events).toEqual([expect.objectContaining({ message: '2초동안 기다리세요.' })])
    expectStillHidden(h)
  })

  it('⑥ 미지원 주문 거부는 ⑤ 통과 뒤라 은신을 푼다', () => {
    const h = castSetup({ character: hiddenCaster() })

    const events = run(h.handler, castCommand(nameOf(SPELL_NO.STELEP)))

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
