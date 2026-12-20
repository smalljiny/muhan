import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, emptySpellStore, type ClientCommand } from 'shared'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { MUNKIL } from '../../world/hexFlags.js'
import { SPELL_PVP_RULES } from '../../combat/pvp.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { grantBlind } from '../../combat/statusEffects.js'
import { NOW, actor, makeToughCreature, run, type SetupOptions } from './attack.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { castCommand, nameOf } from '../castFixtures.testutil.js'
import { SPELL_NAME, caster, observer, castSetup } from './castHandler.testutil.js'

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
      {
        carry: {
          hpCurrent: 42,
          mpCurrent: 50,
          nextAttackAt: 0,
          nextCastAt: NOW + 2,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      },
      castCommand(SPELL_NAME, { target: '고블린', id: 'req-1' }),
      '2초동안 기다리세요.',
    )
  })

  it('⑧ 마나 — 게이트는 등록 상태의 MP(carry)를 본다', () => {
    // 문서 MP는 충분하지만 진행 중 전투상태 MP가 0이다.
    expectRejectedWithoutEffects(
      {
        carry: {
          hpCurrent: 42,
          mpCurrent: 0,
          nextAttackAt: 0,
          nextCastAt: 0,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      },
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

  it('다른 플레이어 지목 — 주문 PvP 게이트의 선악 거부(magic1.c:1060-1062)', () => {
    expectRejectedWithoutEffects(
      { othersInCombat: true },
      castCommand(SPELL_NAME, { target: '조력자', id: 'req-1' }),
      SPELL_PVP_RULES.messages.attackerGood,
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

  it('characterId 다른 사람 — 주문 PvP 게이트의 선악 거부(magic1.c:1060-1062)', () => {
    expectRejectedWithoutEffects(
      { othersInCombat: true },
      castCommand(SPELL_NAME, { characterId: 'char-2', id: 'req-1' }),
      SPELL_PVP_RULES.messages.attackerGood,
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
      options: {
        carry: {
          hpCurrent: 42,
          mpCurrent: 50,
          nextAttackAt: 0,
          nextCastAt: NOW + 2,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      },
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
      carry: {
        hpCurrent: 42,
        mpCurrent: 0,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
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
