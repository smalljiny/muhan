// 대기 공유 직업 기술(혈도봉쇄·독살포·방혼술·흡성대법, turn-cooldown-skills D12) 입력란 해석 —
// `<대상>[ 서수] <동사>`(SOV)를 skill:turnCooldown으로 푼다. 인자 없음은 기술별 원문, 서수 범위 밖은
// 대상 없음 원문으로 로컬 거부한다. 기대 문구는 원본 리터럴이다. 생성 명령은 모두 shared
// clientCommandSchema를 통과해야 한다.
import fc from 'fast-check'
import { COMMAND_ORDINAL_MAX, clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretTurnCooldownSkillCommand } from './interpretTurnCooldownSkillCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

type TurnCooldownSkill = 'magic_stop' | 'poison_mon' | 'turn' | 'absorb'

const VERB: Readonly<Record<TurnCooldownSkill, string>> = {
  magic_stop: '혈도봉쇄',
  poison_mon: '독살포',
  turn: '방혼술',
  absorb: '흡성대법',
}

function interpret(skill: TurnCooldownSkill, line: string) {
  return interpretTurnCooldownSkillCommand(skill, tokenizeCommandLine(line))
}

describe('interpretTurnCooldownSkillCommand', () => {
  it.each<[TurnCooldownSkill, string, ClientCommand]>([
    ['turn', '해골 방혼술', { type: 'skill:turnCooldown', skill: 'turn', target: '해골' }],
    [
      'absorb',
      '해골 2 흡성대법',
      { type: 'skill:turnCooldown', skill: 'absorb', target: '해골', ordinal: 2 },
    ],
    [
      'magic_stop',
      '고블린 혈도봉쇄',
      { type: 'skill:turnCooldown', skill: 'magic_stop', target: '고블린' },
    ],
    [
      'poison_mon',
      '고블린 독살포',
      { type: 'skill:turnCooldown', skill: 'poison_mon', target: '고블린' },
    ],
    // 서수 1은 생략형과 같다(toArgNameForm).
    ['turn', '해골 1 방혼술', { type: 'skill:turnCooldown', skill: 'turn', target: '해골' }],
    [
      'absorb',
      `해골 ${COMMAND_ORDINAL_MAX} 흡성대법`,
      {
        type: 'skill:turnCooldown',
        skill: 'absorb',
        target: '해골',
        ordinal: COMMAND_ORDINAL_MAX,
      },
    ],
    // 둘째 이후 인자는 버린다 — 원본은 str[1]·val[1]만 읽는다(command7.c:1223-1224).
    [
      'poison_mon',
      '고블린 오크 독살포',
      { type: 'skill:turnCooldown', skill: 'poison_mon', target: '고블린' },
    ],
  ])('%s %j → 명령', (skill, line, expected) => {
    expect(interpret(skill, line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('대상을 와이어 상한 32자로 잘라 보낸다', () => {
    expect(interpret('turn', `${'ㄱ'.repeat(40)} 방혼술`)).toStrictEqual({
      kind: 'command',
      command: { type: 'skill:turnCooldown', skill: 'turn', target: 'ㄱ'.repeat(32) },
    })
  })

  it.each<{ line: string; skill: TurnCooldownSkill; message: string }>([
    // command7.c:1215
    { line: 'command7.c:1215', skill: 'magic_stop', message: '누구의 혈도를 봉쇄하실려구요?' },
    // command7.c:1320
    { line: 'command7.c:1320', skill: 'poison_mon', message: '누구를 중독시키시려고요?' },
    // magic3.c:169
    { line: 'magic3.c:169', skill: 'turn', message: '누구에게 주문을 거실려고요?' },
    // magic3.c:297
    { line: 'magic3.c:297', skill: 'absorb', message: '누구에게 주문을 거실려고요?' },
  ])('인자 없음은 $skill 원문으로 로컬 거부한다($line)', ({ skill, message }) => {
    expect(interpret(skill, VERB[skill])).toStrictEqual({ kind: 'reject', message })
  })

  it.each<{ line: string; skill: TurnCooldownSkill; message: string }>([
    // command7.c:1227
    { line: 'command7.c:1227', skill: 'magic_stop', message: '그런 괴물은 존재하지 않습니다.' },
    // command7.c:1333
    { line: 'command7.c:1333', skill: 'poison_mon', message: '그런 괴물은 존재하지 않습니다.' },
    // magic3.c:185
    { line: 'magic3.c:185', skill: 'turn', message: '그런 괴물은 존재하지 않습니다.' },
    // magic3.c:312
    { line: 'magic3.c:312', skill: 'absorb', message: '그런 괴물은 존재하지 않습니다.' },
  ])(
    '서수가 와이어 범위 밖이면 $skill 대상 없음 원문으로 거부한다($line)',
    ({ skill, message }) => {
      for (const ordinal of [0, -1, COMMAND_ORDINAL_MAX + 1]) {
        expect(interpret(skill, `해골 ${ordinal} ${VERB[skill]}`)).toStrictEqual({
          kind: 'reject',
          message,
        })
      }
    },
  )

  it('명령 결과는 임의 대상 단어·서수에서도 clientCommandSchema를 통과한다', () => {
    const skillArb = fc.constantFrom<TurnCooldownSkill>(
      'magic_stop',
      'poison_mon',
      'turn',
      'absorb',
    )
    const wordArb = fc.string({ minLength: 1, maxLength: 40 }).filter((w) => !/\s/u.test(w))
    const ordinalArb = fc.integer({ min: -5, max: COMMAND_ORDINAL_MAX + 5 })
    fc.assert(
      fc.property(skillArb, wordArb, ordinalArb, (skill, word, ordinal) => {
        const result = interpret(skill, `${word} ${ordinal} ${VERB[skill]}`)
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
          expect(result.command).toMatchObject({ type: 'skill:turnCooldown', skill })
        } else {
          expect(result.kind).toBe('reject')
        }
      }),
    )
  })
})
