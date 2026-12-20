import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type ServerEvent,
  type SupportEffect,
} from 'shared'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { INVINCIBLE } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { NOW, receivedBy, run } from './attack.testutil.js'
import { castCommand, expectWireValid, nameOf } from '../castFixtures.testutil.js'
import { type CastHarness } from './cast.testutil.js'

import {
  resolveCharacterName,
  NAMES,
  CASTER_ID,
  ALLY_ID,
  THIRD_ID,
  caster,
  ally,
  third,
  castSetup,
  docOf,
  castAndStats,
  CLERIC_COOLDOWN,
  markCountFor,
  sentOf,
} from './castSupport.testutil.js'
/**
 * 지원 주문 시전 경로 — `cast.ts`가 게이트 ⑥의 `kind: 'support'`로 `castSupport.ts`에 보낸 뒤의
 * 게이트 ⑧·대상 해석·실행·대상 반영·대기시간·응답(스펙 §3.4 1~5단계, D11·D15·D17).
 *
 * 하네스는 `cast.test.ts`와 같다 — attack `setup`(실 레지스트리·리졸버)을 조립하고 핸들러만 바꿔 끼운다.
 * `setup`이 `composeCharacterFlags` 호출 계수를 비우므로 같은 부분 mock을 둔다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

// ── 픽스처 ────────────────────────────────────────────────────────────────────

// ── 대상·관찰자 송신(6단계) ──────────────────────────────────────────────────

const CASTER_REF = { characterId: CASTER_ID, name: '시전자' }

/** 기대 `magic:received` — 시전자 참조·주문명·효과. correlationId 키가 없다. */
function receivedOf(spellNo: number, effect: SupportEffect): ServerEvent {
  return { type: 'magic:received', actor: CASTER_REF, spellName: nameOf(spellNo), effect }
}

/** 응답 첫 이벤트가 restored `magic:cast`이면 그 효과를 돌려준다. */
function restoredEffect(events: readonly ServerEvent[]): SupportEffect {
  const [cast] = events
  if (cast?.type !== 'magic:cast' || cast.outcome !== 'restored') throw new Error('restored 아님')
  return cast.effect
}

/** 송신된 `magic:received`마다 correlationId 키가 없음을 단언한다(상태 통지, 명령 id를 주어도 싣지 않는다). */
function expectNoCorrelationId(received: ReadonlyArray<[string, ServerEvent]>): void {
  expect(received.length).toBeGreaterThan(0)
  for (const [, event] of received) expect('correlationId' in event).toBe(false)
}

describe('지원 시전 — 수신자 표(스펙 §3.1)', () => {
  it('자기 시전 — 시전자 외 전원이 observed self를 받고 received는 없다', () => {
    const h = castSetup({ others: [ally(), third()] })
    run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR)))

    const observed = sentOf(h, 'magic:observed')
    expect(observed.map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    for (const [, event] of observed) {
      expect(event).toEqual({
        type: 'magic:observed',
        actor: CASTER_REF,
        spellName: nameOf(SPELL_NO.SVIGOR),
        target: { kind: 'self' },
      })
    }
    expectWireValid(observed.map(([, event]) => event))
    expect(sentOf(h, 'magic:received')).toEqual([])
  })

  it('타인 시전 — 시전자·대상 외 observed player, 대상은 stats 뒤에 received 1건을 받는다', () => {
    const h = castSetup({ others: [ally(), third()] })
    const effect = restoredEffect(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자', id: 'r1' })),
    )

    expect(sentOf(h, 'magic:observed')).toEqual([
      [
        THIRD_ID,
        {
          type: 'magic:observed',
          actor: CASTER_REF,
          spellName: nameOf(SPELL_NO.SVIGOR),
          target: { kind: 'player', name: '조력자' },
        },
      ],
    ])
    const received = sentOf(h, 'magic:received')
    expect(received).toEqual([[ALLY_ID, receivedOf(SPELL_NO.SVIGOR, effect)]])
    expectNoCorrelationId(received)
    expectWireValid(received.map(([, event]) => event))
    // 스펙 §3.4 — 4단계(대상 stats)가 6단계(received)보다 먼저다.
    expect(receivedBy(h.sendToCharacter, ALLY_ID).map((e) => e.type)).toEqual([
      'character:stats',
      'magic:received',
    ])
  })

  it('전회복 — observed는 없고 시전자 외 라이브 플레이어 각자가 received 1건을 받는다', () => {
    const h = castSetup({ others: [ally(), third()] })
    const effect = restoredEffect(
      run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO), { id: 'r2' })),
    )

    expect(sentOf(h, 'magic:observed')).toEqual([])
    const received = sentOf(h, 'magic:received')
    expect(received).toEqual([
      [ALLY_ID, receivedOf(SPELL_NO.SRVIGO, effect)],
      [THIRD_ID, receivedOf(SPELL_NO.SRVIGO, effect)],
    ])
    expectNoCorrelationId(received)
  })

  it('failed — observed·received 모두 없다', () => {
    const h = castSetup({ others: [ally(), third()], rng: maxRollRng })
    const [cast] = run(h.handler, castCommand(nameOf(SPELL_NO.SCUREP), { target: '조력자' }))

    expect(cast).toMatchObject({ outcome: 'failed' })
    expect(sentOf(h, 'magic:observed')).toEqual([])
    expect(sentOf(h, 'magic:received')).toEqual([])
  })
})

/**
 * `characterId`의 n번째 `liveRegistry.get`만 undefined를 돌려주고 나머지는 실 조회를 쓴다.
 * 돌려주는 함수는 주입한 실패가 실제로 발동했는지(n번째 조회가 일어났는지)를 알려 준다.
 */
function failNthLookup(h: CastHarness, characterId: string, n: number): () => boolean {
  h.liveGet.mockRestore()
  const original = h.liveRegistry.get
  let count = 0
  vi.spyOn(h.liveRegistry, 'get').mockImplementation((id) => {
    if (id === characterId && ++count === n) return undefined
    return original.call(h.liveRegistry, id)
  })
  return () => count >= n
}

describe('지원 시전 — received는 반영된 대상에게만 간다', () => {
  it('전회복 — 대상 해석 뒤 라이브에서 빠진 대상은 반영·received 모두 건너뛴다', () => {
    const h = castSetup({ others: [ally(), third()], resolveCharacterName })
    const thirdBefore = docOf(h, THIRD_ID)
    // THIRD 조회: 1회 대상 해석(isLive), 2회 대상 해석(hasPositiveHp — 미등록이라 라이브 문서 폴백, #234 D10),
    // 3회 대상 반영 — 양수 HP 판정을 통과한 뒤 반영 시점에 이탈한 것으로 만든다.
    const fired = failNthLookup(h, THIRD_ID, 3)

    const effect = restoredEffect(run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO))))

    expect(fired()).toBe(true)

    expect(sentOf(h, 'magic:received')).toEqual([[ALLY_ID, receivedOf(SPELL_NO.SRVIGO, effect)]])
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID])
    expect(docOf(h, THIRD_ID)).toBe(thirdBefore)
  })

  it('restored 뒤 5b 시전자 재조회에 실패해도 대상은 received를 받고 시전자는 error{internal}이다', () => {
    const h = castSetup({ others: [ally(), third()], resolveCharacterName })
    // 시전자 조회: 1회 핸들러 진입, 2회 3단계, 3회 5b 재조회.
    failNthLookup(h, CASTER_ID, 3)

    const events = run(
      h.handler,
      castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자', id: 'z' }),
    )

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'z' }),
    ])
    // CLERIC L4=2, 최소 굴림 회복량 4(자기 시전 케이스와 같은 식).
    expect(sentOf(h, 'magic:received')).toEqual([
      [ALLY_ID, receivedOf(SPELL_NO.SVIGOR, { kind: 'heal', amount: 4 })],
    ])
  })
})

describe('지원 시전 — 송신 격리(스펙 §3.4 6단계)', () => {
  /** `sendToCharacter`가 `magic:received`일 때만 던지는 하네스. */
  function receivedThrows(others: readonly Character[]): CastHarness {
    const h = castSetup({ others })
    h.sendToCharacter.mockImplementation((_id, event) => {
      if (event.type === 'magic:received') throw new Error('received 송신 실패')
    })
    return h
  }

  it('(i) 타인 시전 received만 실패 — 대상 stats·observed·응답이 진행된다', () => {
    const h = receivedThrows([ally(), third()])

    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' })),
    )

    expect(cast.outcome).toBe('restored')
    expect(sentOf(h, 'magic:received').map(([id]) => id)).toEqual([ALLY_ID])
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID])
    expect(sentOf(h, 'magic:observed').map(([id]) => id)).toEqual([THIRD_ID])
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('(i) 전회복 첫 대상 received 실패 뒤에도 나머지 대상의 received를 시도한다', () => {
    const h = receivedThrows([ally(), third()])

    const { cast } = castAndStats(run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO))))

    expect(cast.outcome).toBe('restored')
    expect(sentOf(h, 'magic:received').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID, THIRD_ID])
    expect(h.logger.error).toHaveBeenCalledTimes(2)
  })

  it('(ii) 관찰자 송신(sendToRoom)만 실패 — 대상 received·stats와 응답이 진행된다', () => {
    const sendToRoom = vi.fn(() => {
      throw new Error('방 송신 실패')
    })
    const h = castSetup({ others: [ally(), third()], sendToRoom: () => sendToRoom })

    const { cast } = castAndStats(
      run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '조력자' })),
    )

    expect(cast.outcome).toBe('restored')
    expect(sendToRoom).toHaveBeenCalledTimes(1)
    expect(receivedBy(h.sendToCharacter, ALLY_ID).map((e) => e.type)).toEqual([
      'character:stats',
      'magic:received',
    ])
    expect(sentOf(h, 'magic:observed')).toEqual([])
    // 관찰자 송신 격리 로그에 타인 시전의 대상 id가 실린다.
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ casterId: CASTER_ID, targetId: ALLY_ID, step: 'observed' }),
      expect.any(String),
    )
    expect(markCountFor(h, CASTER_ID)).toBe(1)
    expect(h.combatRegistry.get(CASTER_ID)?.nextCastAt).toBe(NOW + CLERIC_COOLDOWN)
  })
})

// ── id 지목(스펙 §3.2 지원 주문 표) ──────────────────────────────────────────────

describe('지원 시전 — id 지목', () => {
  const GONE_ID = 'char-gone'
  const SINGLE_NO_TARGET = '그런 사람은 존재하지 않습니다.'

  /** 거부 응답과 무변화(시전자 MP·대기시간·마킹·전송)를 함께 단언한다. */
  function expectNoTargetWithoutEffects(h: CastHarness, command: ClientCommand): void {
    const mpBefore = docOf(h, CASTER_ID).mpCurrent
    const registeredBefore = h.combatRegistry.get(CASTER_ID)

    const events = run(h.handler, command)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: SINGLE_NO_TARGET, correlationId: 'req-1' },
    ])
    expect(docOf(h, CASTER_ID).mpCurrent).toBe(mpBefore)
    expect(h.combatRegistry.get(CASTER_ID)).toBe(registeredBefore)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  }

  describe('single', () => {
    it('characterId 다른 사람이면 그 사람에게 반영한다', () => {
      const h = castSetup({ others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: ALLY_ID })),
      )
      expect(cast).toMatchObject({
        outcome: 'restored',
        target: { kind: 'player', name: '조력자' },
      })
      expect(docOf(h, ALLY_ID).hpCurrent).toBeGreaterThan(ally().hpCurrent)
    })

    it('characterId 본인이면 자기 시전이다', () => {
      const h = castSetup({ others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: CASTER_ID })),
      )
      expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'self' } })
    })

    it('instanceId(몬스터)는 자기 시전으로 바뀌지 않고 noTarget이다', () => {
      const h = castSetup({ others: [ally()], creatures: [makeCreature('1:c0', '고블린')] })
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { instanceId: '1:c0', id: 'req-1' }),
      )
    })

    it('떠난 사람의 characterId는 noTarget이다', () => {
      const h = castSetup({ others: [ally()] })
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: GONE_ID, id: 'req-1' }),
      )
    })

    it('이름 미해석 점유자의 characterId는 noTarget이다(마나·클래스·습득 게이트 통과 시전자)', () => {
      // 시전자는 CLERIC·MP 50·지원 주문 8종 습득 — 게이트 ⑧을 모두 통과해 대상 해석에서 거부된다.
      const h = castSetup({
        others: [ally()],
        resolveCharacterName: (id) => (id === ALLY_ID ? undefined : NAMES.get(id)),
      })
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: ALLY_ID, id: 'req-1' }),
      )
    })

    it('방에 남았지만 라이브 미등록인 사람의 characterId는 noTarget이다', () => {
      const h = castSetup({ others: [ally()], resolveCharacterName })
      h.liveRegistry.remove(ALLY_ID)
      expectNoTargetWithoutEffects(
        h,
        castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: ALLY_ID, id: 'req-1' }),
      )
    })

    it('characterId=가람별이면 magic:cast.target이 가람별이고 이름 가람은 가람이다(입장 순서와 무관)', () => {
      const garambyeol = ally({ name: '가람별' })
      const garam = third({ name: '가람' })
      const h = castSetup({ others: [garambyeol, garam] })

      const byId = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: ALLY_ID })),
      )
      expect(byId.cast).toMatchObject({ target: { kind: 'player', name: '가람별' } })

      // 대조 — 같은 방에서 이름 '가람'은 입장 순서와 무관하게 이름 순서로 앞선 '가람'을 지목한다.
      const h2 = castSetup({ others: [garambyeol, garam] })
      const byName = castAndStats(
        run(h2.handler, castCommand(nameOf(SPELL_NO.SVIGOR), { target: '가람' })),
      )
      expect(byName.cast).toMatchObject({ target: { kind: 'player', name: '가람' } })
    })
  })

  describe('restore(도력반)', () => {
    it('characterId 다른 사람이면 그 사람에게 반영한다', () => {
      const h = castSetup({ character: caster({ class: INVINCIBLE }), others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SRESTO), { characterId: ALLY_ID })),
      )
      expect(cast).toMatchObject({
        outcome: 'restored',
        target: { kind: 'player', name: '조력자' },
      })
    })

    it('characterId 본인·instanceId·떠난 사람은 noTarget이다', () => {
      const commands = [
        { characterId: CASTER_ID },
        { instanceId: '1:c0' },
        { characterId: GONE_ID },
      ]
      for (const extra of commands) {
        const h = castSetup({
          character: caster({ class: INVINCIBLE }),
          others: [ally()],
          creatures: [makeCreature('1:c0', '고블린')],
        })
        expectNoTargetWithoutEffects(
          h,
          castCommand(nameOf(SPELL_NO.SRESTO), { ...extra, id: 'req-1' }),
        )
      }
    })
  })

  describe('room(전회복)', () => {
    it('떠난 사람의 characterId여도 대상 인자를 무시하고 방 전체에 반영한다', () => {
      const h = castSetup({ others: [ally()] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO), { characterId: GONE_ID })),
      )
      expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'room' } })
      expect(sentOf(h, 'character:stats').map(([id]) => id)).toEqual([ALLY_ID])
    })

    it('instanceId여도 방 전체에 반영한다', () => {
      const h = castSetup({ others: [ally()], creatures: [makeCreature('1:c0', '고블린')] })
      const { cast } = castAndStats(
        run(h.handler, castCommand(nameOf(SPELL_NO.SRVIGO), { instanceId: '1:c0' })),
      )
      expect(cast).toMatchObject({ outcome: 'restored', target: { kind: 'room' } })
    })
  })
})
