import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resolveEffectiveHpMax, serverEventSchema, type ServerEvent } from 'shared'
import { receivedBy, receivedByOthers } from './attack.testutil.js'
import { ACTOR, NOW, OBSERVER, barbarian, types } from './meleeSkillCreature.testutil.js'
import { VICTIM, arrange, victimDoc, type Run } from './meleeSkillPlayer.testutil.js'

/**
 * 직업 전투 기술 사람 대상 실행 — 사망 갈래(스펙 §3.2 수신자별 순서표, D16, `attackPlayer.ts` D10·D18 선례).
 * 하네스는 `meleeSkillPlayer.testutil.ts`.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('사망 — PvP 사망 seam과 처치자 공지(D16)', () => {
  const lethal = (): Run =>
    arrange('kick', {
      character: barbarian(),
      victim: victimDoc({ hpCurrent: 1 }),
      rolls: [1, 20, 1, 1],
    })

  it('공격자 이벤트를 push하고 undefined를 반환한다 — firePvpDeath(dead, room, now, attackerId) 1회', () => {
    const r = lethal()

    const events = r.exec()

    expect(events).toBeUndefined()
    expect(r.firePvpDeath).toHaveBeenCalledTimes(1)
    expect(r.firePvpDeath).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: VICTIM }),
      r.h.room,
      NOW,
      ACTOR,
    )
    const attackerTypes = types(receivedBy(r.h.sendToCharacter, ACTOR))
    expect(attackerTypes.slice(0, 2)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(receivedBy(r.h.sendToCharacter, ACTOR)[0]).toMatchObject({ damage: 24, died: true })
    const victimTypes = types(receivedBy(r.h.sendToCharacter, VICTIM))
    expect(victimTypes[0]).toBe('skill:meleeReceived')
    expect(receivedBy(r.h.sendToCharacter, VICTIM)[0]).toMatchObject({ died: true })
    const observed = receivedBy(r.h.sendToCharacter, OBSERVER)
    expect(observed[0]).toMatchObject({ type: 'skill:meleeObserved', died: true })
    for (const [, event] of r.h.sendToCharacter.mock.calls) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
  })

  it('공격자는 빈 막대를 받는다 — 되살아난 뒤의 체력이 아니다', () => {
    const r = lethal()

    r.exec()

    const revived = r.h.liveRegistry.get(VICTIM)?.character
    if (revived === undefined) throw new Error('피해자 엔트리 없음')
    expect(revived.hpCurrent).toBe(resolveEffectiveHpMax(revived, NOW))
    expect(receivedBy(r.h.sendToCharacter, ACTOR)[0]).toMatchObject({
      died: true,
      targetHealth: { cells: 0, tier: 'red' },
    })
    const others = receivedByOthers(r.h.sendToCharacter, ACTOR)
    expect(others.length).toBeGreaterThan(0)
    expect(JSON.stringify(others)).not.toContain('targetHealth')
  })

  it('수신자 간 순서 — 피해자 Received → 관찰자 Observed → 공격자 result → firePvpDeath', () => {
    const r = lethal()

    r.exec()

    const { calls, invocationCallOrder } = r.h.sendToCharacter.mock
    const orderOf = (id: string, type: ServerEvent['type']): number => {
      const index = calls.findIndex(([to, event]) => to === id && event.type === type)
      expect(index, `${id} ${type}`).toBeGreaterThanOrEqual(0)
      return invocationCallOrder[index] ?? -1
    }
    const order = [
      orderOf(VICTIM, 'skill:meleeReceived'),
      orderOf(OBSERVER, 'skill:meleeObserved'),
      orderOf(ACTOR, 'skill:meleeResult'),
      orderOf(ACTOR, 'character:stats'),
      r.firePvpDeath.mock.invocationCallOrder[0] ?? -1,
    ]
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('사망 공지 처치자는 공격자 이름이다(killerId)', () => {
    const r = lethal()

    r.exec()

    const notice = receivedBy(r.h.sendToCharacter, OBSERVER).find((e) => e.type === 'chat:notice')
    expect(notice).toEqual({
      type: 'chat:notice',
      notice: { kind: 'died', name: '홍길동', killer: { kind: 'player', name: '공격자' } },
    })
  })

  it('공격자 재조회 실패여도 피해자 사망 처리를 실행한다(격리)', () => {
    const r = lethal()
    const live = r.h.liveRegistry.get(ACTOR)
    r.h.liveGet.mockImplementation((id) =>
      id === ACTOR ? undefined : r.h.liveRegistry.list().find((e) => e.character._id === id),
    )

    const events = r.exec(live === undefined ? {} : { live })

    expect(events).toBeUndefined()
    expect(r.firePvpDeath).toHaveBeenCalledTimes(1)
    // 공격자 몫은 error{internal} 하나 — 뒤따르는 것은 사망 통지(공지·퇴장·방 뷰)다.
    expect(receivedBy(r.h.sendToCharacter, ACTOR)[0]).toMatchObject({
      type: 'error',
      code: 'internal',
      correlationId: 'cmd-1',
    })
    expect(receivedBy(r.h.sendToCharacter, VICTIM).at(-1)).toMatchObject({
      type: 'character:stats',
    })
    expect(r.h.logger.error).toHaveBeenCalledWith(
      { attackerId: ACTOR },
      '기술 PvP 사망 갈래: 공격자 라이브 엔트리 없음',
    )
  })
})
