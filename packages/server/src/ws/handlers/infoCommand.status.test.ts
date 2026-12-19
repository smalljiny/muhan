import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO } from 'shared'
import { INFO_MESSAGES } from '../../info/messages.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { MINVIS } from '../../world/hexFlags.js'
import { flagsHex, makeCreature } from '../../world/roomFixtures.testutil.js'
import { NOW, ruleError, setupInfo } from './infoCommand.testutil.js'

/**
 * info:query 상태(status) — 원본 `enemy_status`(command8.c:1339). 게이트 순서(계획 "다층 guard 테스트"):
 * 라이브·방 해석 → 실명(PBLIND) → 인자 없음 → 방 몬스터 해석(`resolveRoomCreature`, 투명 필터 포함).
 * 각 거부 테스트는 앞선 게이트를 모두 통과하는 입력을 쓴다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const BLINDED = { statusEffects: { blind: { until: NOW + 10 } } }
const DETECT_INVISIBLE = { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } }

function orc(instanceId: string, hpcur: number, hpmax = 100) {
  return makeCreature(instanceId, '오크', { hpcur, hpmax })
}

describe('상태 status — 거부', () => {
  it('실명이면 인자가 없어도 실명 문구로 거부한다(실명이 인자 검사보다 먼저)', () => {
    const h = setupInfo({ character: BLINDED, creatures: [orc('crt-1', 81)] })

    expect(h.run({ action: 'status', target: '' })).toEqual([ruleError(INFO_MESSAGES.statusBlind)])
  })

  it('실명이면 방 몬스터 이름이 맞아도 실명 문구로 거부한다', () => {
    const h = setupInfo({ character: BLINDED, creatures: [orc('crt-1', 81)] })

    expect(h.run({ action: 'status', target: '오크' })).toEqual([
      ruleError(INFO_MESSAGES.statusBlind),
    ])
  })

  it('실명이 아니고 인자가 없으면 누구의 상태인지 묻는다', () => {
    const h = setupInfo({ creatures: [orc('crt-1', 81)] })

    expect(h.run({ action: 'status', target: '' })).toEqual([ruleError(INFO_MESSAGES.statusNoArg)])
  })

  it('실명이 아니고 방 몬스터에 없는 이름이면 여기에 없다고 거부한다', () => {
    const h = setupInfo({ creatures: [orc('crt-1', 81)] })

    expect(h.run({ action: 'status', target: '고블린' })).toEqual([
      ruleError(INFO_MESSAGES.statusNotFound),
    ])
  })

  it('MINVIS 몬스터는 은둔감지 없는 관찰자에게 여기에 없다', () => {
    const h = setupInfo({
      creatures: [
        makeCreature('crt-1', '오크', { hpcur: 81, hpmax: 100, flags: flagsHex(MINVIS) }),
      ],
    })

    expect(h.run({ action: 'status', target: '오크' })).toEqual([
      ruleError(INFO_MESSAGES.statusNotFound),
    ])
  })

  it('방에 이름이 맞는 사람만 있으면 여기에 없다(D2, 방 몬스터만 찾는다)', () => {
    const h = setupInfo({ others: [makeCharacter({ _id: 'char-2', name: '오크' })] })

    expect(h.run({ action: 'status', target: '오크' })).toEqual([
      ruleError(INFO_MESSAGES.statusNotFound),
    ])
  })
})

describe('상태 status — 결과', () => {
  it('서수 2로 두 번째 오크(hp 81/100)를 지목해 13칸·cyan을 싣는다', () => {
    const h = setupInfo({ creatures: [orc('crt-1', 10), orc('crt-2', 81)] })

    expect(h.run({ action: 'status', target: '오크', ordinal: 2 })).toEqual([
      { type: 'info:result', action: 'status', name: '오크', cells: 13, tier: 'cyan' },
    ])
  })

  it('서수 없이 첫 번째 오크(hp 10/100)를 지목해 2칸·red를 싣는다', () => {
    const h = setupInfo({ creatures: [orc('crt-1', 10), orc('crt-2', 81)] })

    expect(h.run({ action: 'status', target: '오크' })).toEqual([
      { type: 'info:result', action: 'status', name: '오크', cells: 2, tier: 'red' },
    ])
  })

  it('은둔감지 중인 관찰자는 MINVIS 몬스터의 상태를 본다', () => {
    const h = setupInfo({
      character: DETECT_INVISIBLE,
      creatures: [
        makeCreature('crt-1', '오크', { hpcur: 100, hpmax: 100, flags: flagsHex(MINVIS) }),
      ],
    })

    expect(h.run({ action: 'status', target: '오크' })).toEqual([
      { type: 'info:result', action: 'status', name: '오크', cells: 15, tier: 'cyan' },
    ])
  })
})
