import { describe, expect, it } from 'vitest'
import {
  addCharm,
  addPlayerCharm,
  forgetCharmOnKill,
  isCharmed,
  isPlayerCharmRefused,
  removeCharm,
  removePlayerCharm,
} from './charmList.js'
import type { PlayerCombatState } from './playerState.js'

describe('addCharm', () => {
  it('없는 이름을 끝에 추가한 새 배열을 반환한다', () => {
    expect(addCharm(['고블린'], '오크')).toEqual(['고블린', '오크'])
  })

  it('빈 목록에 추가한다', () => {
    expect(addCharm([], '오크')).toEqual(['오크'])
  })

  it('이미 있는 이름은 무시한다(내용 동일)', () => {
    expect(addCharm(['고블린', '오크'], '오크')).toEqual(['고블린', '오크'])
  })

  it('입력 배열을 변형하지 않고 항상 새 배열을 반환한다', () => {
    const input = Object.freeze(['고블린'])
    const added = addCharm(input, '오크')
    const dup = addCharm(input, '고블린')
    expect(input).toEqual(['고블린'])
    expect(added).not.toBe(input)
    expect(dup).not.toBe(input)
  })
})

describe('isCharmed', () => {
  it('이름이 있으면 true, 없으면 false', () => {
    expect(isCharmed(['고블린'], '고블린')).toBe(true)
    expect(isCharmed(['고블린'], '오크')).toBe(false)
    expect(isCharmed([], '오크')).toBe(false)
  })
})

describe('removeCharm', () => {
  it('첫 일치 하나만 제거한다', () => {
    expect(removeCharm(['오크', '고블린', '오크'], '오크')).toEqual(['고블린', '오크'])
  })

  it('없는 이름을 제거하면 내용이 같은 새 배열을 반환한다', () => {
    const input = Object.freeze(['고블린'])
    const out = removeCharm(input, '오크')
    expect(out).toEqual(['고블린'])
    expect(out).not.toBe(input)
  })

  it('입력 배열을 변형하지 않는다', () => {
    const input = Object.freeze(['고블린', '오크'])
    removeCharm(input, '고블린')
    expect(input).toEqual(['고블린', '오크'])
  })
})

describe('forgetCharmOnKill', () => {
  /** 헬퍼는 charmList만 읽고 쓴다. */
  const killerWith = (charmList: readonly string[]): Pick<PlayerCombatState, 'charmList'> => ({
    charmList,
  })

  it('처치자 목록에서 죽은 몬스터 이름 하나를 지운다(creature.c die()의 del_charm_crt)', () => {
    const killer = killerWith(['오크', '고블린', '오크'])

    forgetCharmOnKill(killer, { name: '오크' })

    expect(killer.charmList).toEqual(['고블린', '오크'])
  })

  it('목록에 없는 이름이면 내용이 같다', () => {
    const killer = killerWith(['고블린'])

    forgetCharmOnKill(killer, { name: '오크' })

    expect(killer.charmList).toEqual(['고블린'])
  })

  it('이전 배열을 변형하지 않고 필드에 새 배열을 재대입한다', () => {
    const before = Object.freeze(['고블린'])
    const killer = killerWith(before)

    forgetCharmOnKill(killer, { name: '고블린' })

    expect(before).toEqual(['고블린'])
    expect(killer.charmList).toEqual([])
    expect(killer.charmList).not.toBe(before)
  })
})

describe('플레이어 매혹', () => {
  const NOW = 1000
  const ATTACKER_ID = 'char-a'
  const attacker = (charmedUntil: number) => ({ characterId: ATTACKER_ID, charmedUntil })
  const victim = (charmedPlayers: readonly string[]) => ({ charmedPlayers })

  describe('isPlayerCharmRefused', () => {
    it.each([
      ['charmedUntil = now면 매혹이다(만료 경계 포함)', NOW, [ATTACKER_ID], true],
      ['charmedUntil = now - 1이면 만료돼 매혹이 아니다', NOW - 1, [ATTACKER_ID], false],
      ['피해자 목록에 공격자 id가 없으면 거짓', NOW + 10, [], false],
      ['피해자 목록에 다른 id만 있으면 거짓', NOW + 10, ['char-x', 'char-y'], false],
      ['공격자 charmedUntil = 0(매혹 아님)이면 거짓', 0, [ATTACKER_ID], false],
      ['다른 id 사이에 공격자 id가 있으면 참', NOW + 10, ['char-x', ATTACKER_ID], true],
    ] as const)('%s', (_name, charmedUntil, charmedPlayers, expected) => {
      expect(isPlayerCharmRefused(attacker(charmedUntil), victim(charmedPlayers), NOW)).toBe(
        expected,
      )
    })
  })

  describe('addPlayerCharm', () => {
    it('없는 id를 끝에 추가한다', () => {
      expect(addPlayerCharm(['char-x'], 'char-y')).toEqual(['char-x', 'char-y'])
    })

    it('이미 있는 id는 중복 추가하지 않는다', () => {
      expect(addPlayerCharm(['char-x', 'char-y'], 'char-x')).toEqual(['char-x', 'char-y'])
    })

    it('입력 배열을 변형하지 않고 새 배열을 돌려준다', () => {
      const input = Object.freeze(['char-x'])
      const out = addPlayerCharm(input, 'char-y')
      const dup = addPlayerCharm(input, 'char-x')
      expect(input).toEqual(['char-x'])
      expect(out).not.toBe(input)
      expect(dup).not.toBe(input)
    })
  })

  describe('removePlayerCharm', () => {
    it('첫 일치 하나만 제거한다', () => {
      expect(removePlayerCharm(['char-x', 'char-y', 'char-x'], 'char-x')).toEqual([
        'char-y',
        'char-x',
      ])
    })

    it('없는 id면 내용이 같은 새 배열이다', () => {
      const input = Object.freeze(['char-x'])
      const out = removePlayerCharm(input, 'char-z')
      expect(out).toEqual(['char-x'])
      expect(out).not.toBe(input)
    })

    it('입력 배열을 변형하지 않는다', () => {
      const input = Object.freeze(['char-x', 'char-y'])
      removePlayerCharm(input, 'char-x')
      expect(input).toEqual(['char-x', 'char-y'])
    })
  })
})
