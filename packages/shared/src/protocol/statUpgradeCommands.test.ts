import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import {
  STAT_UPGRADE_TEXT,
  STAT_UPGRADE_WORDS,
  statUpgradeCommandSchema,
  statUpgradeTargetSchema,
} from './index.js'

/**
 * 향상 명령(stat-upgrade-purchase 스펙 §3.3). 대상은 열거뿐이라 자유 텍스트가 와이어에 없다.
 * 원문 기대값은 `iconv -f EUC-KR -t UTF-8 legacy/muhan/src/command11.c`(:942-1105)에서 옮겼다.
 */

const TARGETS = [
  'hp',
  'mp',
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'piety',
  'unknown',
]
const command = (over: object = {}) => ({ type: 'progress:statUpgrade', ...over })

describe('statUpgradeTargetSchema', () => {
  it('일곱 대상과 unknown만 열거한다', () => {
    expect(statUpgradeTargetSchema.options).toEqual(TARGETS)
  })
})

describe('progress:statUpgrade', () => {
  it.each([
    ...TARGETS.map((target) => [`target ${target}`, { target }] as const),
    ['target 키 없음(U2)', {}] as const,
    ['상관 키', { target: 'hp', id: 'cmd-1' }] as const,
  ])('%s을(를) 값 그대로 받는다', (_name, over) => {
    expect(statUpgradeCommandSchema.parse(command(over))).toEqual(command(over))
    expect(clientCommandSchema.parse(command(over))).toEqual(command(over))
  })

  it.each([
    ['한글 단어', { target: '체력' }],
    ['열거 밖 단어', { target: 'luck' }],
    ['빈 문자열', { target: '' }],
    ['null', { target: null }],
    ['숫자', { target: 1 }],
    ['여분 키', { target: 'hp', amount: 1 }],
    ['문자열이 아닌 id', { target: 'hp', id: 1 }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(statUpgradeCommandSchema.safeParse(command(over)).success).toBe(false)
    expect(clientCommandSchema.safeParse(command(over)).success).toBe(false)
  })
})

describe('STAT_UPGRADE_WORDS', () => {
  it('원본 일곱 단어를 갈래 순서대로 대상에 잇는다', () => {
    expect([...STAT_UPGRADE_WORDS]).toEqual([
      ['체력', 'hp'],
      ['도력', 'mp'],
      ['힘', 'strength'],
      ['민첩', 'dexterity'],
      ['맷집', 'constitution'],
      ['지식', 'intelligence'],
      ['신앙심', 'piety'],
    ])
  })

  it.each(['체', '힘센', '', 'hp', 'constructor', '__proto__'])(
    '정확히 일치하지 않는 %j에는 대상이 없다',
    (word) => {
      expect(STAT_UPGRADE_WORDS.get(word)).toBeUndefined()
    },
  )
})

describe('STAT_UPGRADE_TEXT', () => {
  it('원문 문구를 띄어쓰기·문장부호까지 그대로 담는다', () => {
    expect(STAT_UPGRADE_TEXT).toEqual({
      notCaretaker: '초인만이 가능합니다.',
      missingTarget: '"체력" 과 "도력" 중 어느 것을 올리시려고요?',
      insufficientExp: '당신의 경험치로는 능력치 향상을 할 수 없습니다.',
      insufficientGold: '당신이 가진 돈으로는 능력치 향상을 할 수 없습니다.',
      hpCapped: '더이상은 체력을 올릴수 없습니다.',
      mpCapped: '더이상은 도력을 올릴수 없습니다.',
      statInsufficientExp: '당신의 경험치로는 능력치를 올릴수 없습니다.',
      statCapped: '더이상 올릴수 없는 능력치입니다.',
      unknownTarget: '어떤 능력치를 올리시려고요?',
      notice: '### {name}님의 능력치가 향상이 되었습니다!',
      congrats: '축하합니다! 당신의 능력치가 올랐습니다!',
    })
  })
})
