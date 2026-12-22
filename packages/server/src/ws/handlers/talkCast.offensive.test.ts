import type { TalkActorAction } from 'shared'
import { describe, expect, it, vi } from 'vitest'
import { MDINVI, MINVIS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { callsOfType } from './attack.testutil.js'
import {
  APOLOGY,
  monster,
  MONSTER_NAME,
  NO_OUTPUT,
  OBSERVER_ID,
  player,
  PLAYER_ID,
  REVIVE_ROOM_ID,
  setupTalkCast,
} from './talkCast.testutil.js'

/** 대화 주문 실행기 — 공격 주문의 피해·무출력·지연 사망(monster-talk-cast §3.3, D7·D9·D12, Q8). */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

function damageOf(action: TalkActorAction | undefined): number {
  if (action?.kind !== 'cast' || action.result.kind !== 'offensive') {
    throw new Error('공격 주문 결과가 아니다')
  }
  return action.result.damage
}

describe('executeTalkCast — 공격 주문 생존', () => {
  it('뇌전 피해를 문서와 전투상태에 쓰고 stats를 응답 뒤 이벤트로 돌려준다', () => {
    const h = setupTalkCast({ creature: monster(['뇌전']) })
    const outcome = h.cast('뇌전')

    const damage = damageOf(outcome.actor)
    // 최소 굴림 dice(3,4,18) = 21에 보정이 더해진다.
    expect(damage).toBeGreaterThanOrEqual(21)
    expect(outcome.actor).toEqual({
      kind: 'cast',
      spellName: '뇌전',
      result: { kind: 'offensive', damage, died: false },
    })
    expect(outcome.seen).toEqual({
      kind: 'cast',
      spellName: '뇌전',
      result: { kind: 'offensive', died: false },
    })
    expect(outcome.trailing).toEqual([
      expect.objectContaining({ type: 'character:stats', hpCurrent: 60 - damage }),
    ])
    expect(outcome.afterResponse).toBeUndefined()
    expect(h.characterOf().hpCurrent).toBe(60 - damage)
    expect(h.stateOf().hpCurrent).toBe(60 - damage)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(h.creature.mpcur).toBe(85)
  })

  it('몬스터의 적 목록과 플래그(투명 포함)를 바꾸지 않는다 // D9·D12', () => {
    const flags = flagsHex(MINVIS, MDINVI)
    const creature = monster(['뇌전'], { flags })
    setupTalkCast({ creature }).cast('뇌전')
    expect(creature.enemies).toEqual([])
    expect(creature.flags).toBe(flags)
  })

  it('적 목록에 있어도 공격 주문은 거부하지 않는다 // command8.c:950-955', () => {
    const h = setupTalkCast({ creature: monster(['뇌전'], { enemies: [PLAYER_ID] }) })
    expect(h.cast('뇌전').actor?.kind).toBe('cast')
  })

  it('되쓰기가 던져도 격리하고 응답을 돌려준다', () => {
    const h = setupTalkCast({ creature: monster(['뇌전']) })
    const markCharacterDirty = vi.fn(() => {
      throw new Error('마킹 실패')
    })
    const outcome = h.cast('뇌전', { markCharacterDirty })
    expect(outcome.actor?.kind).toBe('cast')
    expect(outcome.trailing).toEqual([])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('executeTalkCast — 공격 주문 무출력', () => {
  it('권풍술은 도력이 모자라도 사과하지 않는다 // D7', () => {
    const h = setupTalkCast({ creature: monster(['권풍술'], { mpcur: 1 }) })
    expect(h.cast('권풍술')).toEqual(NO_OUTPUT)
    expect(h.creature.mpcur).toBe(1)
  })

  it('다른 공격 주문은 도력이 모자라면 사과한다', () => {
    const h = setupTalkCast({ creature: monster(['뇌전'], { mpcur: 1 }) })
    expect(h.cast('뇌전')).toEqual(APOLOGY)
  })

  it('마법사 전용 동설주는 class 0이면 도력만 쓴다', () => {
    const h = setupTalkCast({ creature: monster(['동설주']) })
    expect(h.cast('동설주')).toEqual(NO_OUTPUT)
    expect(h.creature.mpcur).toBe(75)
    expect(h.stateOf().hpCurrent).toBe(60)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('플레이어 전투상태가 없으면 내부 오류이고 도력을 쓰지 않는다', () => {
    const h = setupTalkCast({ creature: monster(['뇌전']), inCombatRegistry: false })
    expect(h.cast('뇌전')).toEqual({
      trailing: [expect.objectContaining({ type: 'error', code: 'internal' })],
    })
    expect(h.creature.mpcur).toBe(100)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('executeTalkCast — 공격 주문 사망', () => {
  const setupKill = () =>
    setupTalkCast({ creature: monster(['뇌전']), character: player({ hpCurrent: 1 }) })

  it('afterResponse를 부르기 전에는 사망 seam도 송신도 없다', () => {
    const h = setupKill()
    const outcome = h.cast('뇌전')
    expect(outcome.actor).toMatchObject({ result: { kind: 'offensive', died: true } })
    expect(outcome.seen).toEqual({
      kind: 'cast',
      spellName: '뇌전',
      result: { kind: 'offensive', died: true },
    })
    expect(outcome.trailing).toEqual([])
    expect(outcome.afterResponse).toBeDefined()
    expect(h.firePlayerDeath).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('afterResponse가 그 몬스터를 처치자로 사망 seam을 한 번 부르고 부활시킨다', () => {
    const h = setupKill()
    h.cast('뇌전').afterResponse?.()
    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    expect(h.firePlayerDeath.mock.calls[0]?.[1]).toBe(h.room)
    expect(h.firePlayerDeath.mock.calls[0]?.[3]).toBe(h.creature)
    expect(h.characterOf().currentRoom).toBe(REVIVE_ROOM_ID)
    expect(h.characterOf().hpCurrent).toBeGreaterThan(0)
  })

  it('전 서버 사망 공지의 처치자가 몬스터 이름이다', () => {
    const h = setupKill()
    h.cast('뇌전').afterResponse?.()
    const notices = callsOfType(h.sendToCharacter, 'chat:notice')
    expect(notices.map(([to]) => to).sort()).toEqual([PLAYER_ID, OBSERVER_ID])
    for (const [, event] of notices) {
      const killer = { kind: 'creature', name: MONSTER_NAME }
      expect(event).toMatchObject({ notice: { kind: 'died', killer } })
    }
    expect(h.sentTypes()[0]).toBe('chat:notice')
    expect(h.sentTypes().at(-1)).toBe('character:stats')
  })
})
