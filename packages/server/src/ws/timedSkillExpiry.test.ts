import { describe, expect, it } from 'vitest'
import { SELF_BUFF_EXPIRY_ORDER, type Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  TIMED_EFFECT_EXPIRY_ORDER,
  clearTimedExpiries,
  pendingTimedExpiries,
  timedExpiryEvent,
} from './timedSkillExpiry.js'

/**
 * 시간제 기술 만료의 순수 계산(class-self-buff-skills D9, §3.5) — 잠력격발과 자기 강화 기술 다섯의
 * 정리 전 만료값 수집·정리·이벤트 매핑.
 */

const NOW = 1000

describe('TIMED_EFFECT_EXPIRY_ORDER', () => {
  it('원본 update_ply 순서(활보법 → 기공집결 → 잠력격발 → 살기충전 → 참선 → 신원법)다', () => {
    expect(TIMED_EFFECT_EXPIRY_ORDER).toEqual([
      'haste',
      'power',
      'upDmg',
      'accurate',
      'meditate',
      'pray',
    ])
  })

  it('upDmg를 뺀 순서가 shared SELF_BUFF_EXPIRY_ORDER와 같다', () => {
    expect(TIMED_EFFECT_EXPIRY_ORDER.filter((key) => key !== 'upDmg')).toEqual([
      ...SELF_BUFF_EXPIRY_ORDER,
    ])
  })
})

describe('pendingTimedExpiries', () => {
  it('정리 전 만료값(until != null && now > until)인 효과만 순서대로 돌려준다', () => {
    const character = makeCharacter({
      upDmg: { until: NOW - 1, readyAt: 2000 },
      selfBuffs: {
        pray: { until: NOW - 5, readyAt: 3000 },
        haste: { until: NOW - 1, readyAt: 3000 },
        power: { until: NOW, readyAt: 3000 }, // now === until → 아직 활성
        accurate: { until: null, readyAt: 3000 }, // 이미 꺼짐
        // meditate 부재
      },
    })

    expect(pendingTimedExpiries(character, NOW)).toEqual(['haste', 'upDmg', 'pray'])
  })

  it('활성·until null·부재만 있으면 빈 배열이다', () => {
    const character = makeCharacter({
      upDmg: { until: null, readyAt: 2000 },
      selfBuffs: { haste: { until: NOW + 10, readyAt: 3000 } },
    })

    expect(pendingTimedExpiries(character, NOW)).toEqual([])
  })

  it('upDmg·selfBuffs 키가 모두 없으면 빈 배열이다', () => {
    expect(pendingTimedExpiries(makeCharacter({}), NOW)).toEqual([])
  })

  it('upDmg가 null이어도 selfBuffs만 만료된 효과를 돌려준다', () => {
    const character = makeCharacter({
      upDmg: null,
      selfBuffs: { meditate: { until: NOW - 1, readyAt: 3000 } },
    })

    expect(pendingTimedExpiries(character, NOW)).toEqual(['meditate'])
  })
})

describe('clearTimedExpiries', () => {
  const character = (): Character =>
    makeCharacter({
      hpCurrent: 77,
      mpCurrent: 33,
      upDmg: { until: NOW - 1, readyAt: 2000 },
      selfBuffs: {
        haste: { until: NOW - 1, readyAt: 3000 },
        power: { until: NOW + 50, readyAt: 3100 },
        pray: { until: null, readyAt: 3200 },
      },
    })

  it('대상 엔트리만 { until: null, readyAt: 유지 }로 바꾸고 나머지는 그대로 둔다', () => {
    const input = character()

    const result = clearTimedExpiries(input, ['haste', 'upDmg'])

    expect(result.upDmg).toEqual({ until: null, readyAt: 2000 })
    expect(result.selfBuffs).toEqual({
      haste: { until: null, readyAt: 3000 },
      power: { until: NOW + 50, readyAt: 3100 },
      pray: { until: null, readyAt: 3200 },
    })
    expect(result.hpCurrent).toBe(77)
    expect(result.mpCurrent).toBe(33)
    expect(result).toEqual({
      ...input,
      upDmg: { until: null, readyAt: 2000 },
      selfBuffs: { ...input.selfBuffs, haste: { until: null, readyAt: 3000 } },
    })
  })

  it('입력 문서를 변형하지 않고 새 문서를 돌려준다', () => {
    const input = character()
    const before = structuredClone(input)

    const result = clearTimedExpiries(input, ['haste', 'upDmg'])

    expect(input).toEqual(before)
    expect(result).not.toBe(input)
    expect(result.selfBuffs).not.toBe(input.selfBuffs)
  })

  it('기술만 대상이면 upDmg 참조를 그대로 둔다', () => {
    const input = character()

    const result = clearTimedExpiries(input, ['haste'])

    expect(result.upDmg).toBe(input.upDmg)
    expect(result.selfBuffs?.haste).toEqual({ until: null, readyAt: 3000 })
  })

  it('upDmg만 대상이면 selfBuffs 참조를 그대로 둔다', () => {
    const input = character()

    const result = clearTimedExpiries(input, ['upDmg'])

    expect(result.selfBuffs).toBe(input.selfBuffs)
    expect(result.upDmg).toEqual({ until: null, readyAt: 2000 })
  })

  it('upDmg가 없는 문서에서 기술만 정리해도 upDmg 키를 만들지 않는다', () => {
    const input = makeCharacter({ selfBuffs: { pray: { until: NOW - 1, readyAt: 3000 } } })

    const result = clearTimedExpiries(input, ['pray'])

    expect('upDmg' in result).toBe('upDmg' in input)
    expect(result.selfBuffs).toEqual({ pray: { until: null, readyAt: 3000 } })
  })
})

describe('timedExpiryEvent', () => {
  it('upDmg → combat:upDmgExpired', () => {
    expect(timedExpiryEvent('upDmg')).toEqual({ type: 'combat:upDmgExpired' })
  })

  it.each(SELF_BUFF_EXPIRY_ORDER)('%s → skill:selfBuffExpired{skill}', (skill) => {
    expect(timedExpiryEvent(skill)).toEqual({ type: 'skill:selfBuffExpired', skill })
  })
})
