// 직업 전투 기술(기습·교란·맹공·차기, melee-attack-skills D12) 입력란 해석 — `<대상>[ 서수] <동사>`(SOV)를
// skill:melee로 푼다. 인자 없음·서수 범위 밖은 기술별 원문으로 로컬 거부한다. 기대 문구는 원본 리터럴이다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import fc from 'fast-check'
import { COMMAND_ORDINAL_MAX, clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretMeleeSkillCommand } from './interpretMeleeSkillCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

type MeleeSkill = 'backstab' | 'circle' | 'bash' | 'kick'

const VERB: Readonly<Record<MeleeSkill, string>> = {
  backstab: '기습',
  circle: '교란',
  bash: '맹공',
  kick: '차기',
}

function interpret(skill: MeleeSkill, line: string) {
  return interpretMeleeSkillCommand(skill, tokenizeCommandLine(line))
}

describe('interpretMeleeSkillCommand', () => {
  it.each<[MeleeSkill, string, ClientCommand]>([
    ['backstab', '고블린 기습', { type: 'skill:melee', skill: 'backstab', target: '고블린' }],
    ['bash', '고블린 2 맹공', { type: 'skill:melee', skill: 'bash', target: '고블린', ordinal: 2 }],
    ['kick', '철수 차기', { type: 'skill:melee', skill: 'kick', target: '철수' }],
    ['circle', '고블린 1 교란', { type: 'skill:melee', skill: 'circle', target: '고블린' }],
    [
      'kick',
      `고블린 ${COMMAND_ORDINAL_MAX} 차기`,
      { type: 'skill:melee', skill: 'kick', target: '고블린', ordinal: COMMAND_ORDINAL_MAX },
    ],
    // 둘째 이후 인자는 버린다 — 원본은 str[1]·val[1]만 읽는다.
    ['bash', '고블린 오크 맹공', { type: 'skill:melee', skill: 'bash', target: '고블린' }],
  ])('%s %j → 명령', (skill, line, expected) => {
    expect(interpret(skill, line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('대상을 와이어 상한 32자로 잘라 보낸다', () => {
    expect(interpret('backstab', `${'ㄱ'.repeat(40)} 기습`)).toStrictEqual({
      kind: 'command',
      command: { type: 'skill:melee', skill: 'backstab', target: 'ㄱ'.repeat(32) },
    })
  })

  it.each<{ line: string; skill: MeleeSkill; message: string }>([
    { line: 'command7.c:358', skill: 'backstab', message: '누구를 기습하시려구요?' },
    { line: 'command8.c:353', skill: 'circle', message: '누구를 교란시키려구요?' },
    { line: 'command8.c:500', skill: 'bash', message: '누굴 때립니까?' },
    { line: 'command8.c:1170', skill: 'kick', message: '누굴 공격합니까?' },
  ])('인자 없음은 $skill 원문으로 로컬 거부한다($line)', ({ skill, message }) => {
    expect(interpret(skill, VERB[skill])).toStrictEqual({ kind: 'reject', message })
  })

  it.each<{ line: string; skill: MeleeSkill; message: string }>([
    { line: 'command7.c:379', skill: 'backstab', message: '그런건 여기 없어요.' },
    { line: 'command8.c:376', skill: 'circle', message: '그런것은 여기 없습니다.' },
    { line: 'command8.c:523', skill: 'bash', message: '그런 것은 여기 없습니다.' },
    { line: 'command8.c:1193', skill: 'kick', message: '그런 것은 여기 없습니다.' },
  ])(
    '서수가 와이어 범위 밖이면 $skill 대상 없음 원문으로 거부한다($line)',
    ({ skill, message }) => {
      for (const ordinal of [0, -1, COMMAND_ORDINAL_MAX + 1]) {
        expect(interpret(skill, `고블린 ${ordinal} ${VERB[skill]}`)).toStrictEqual({
          kind: 'reject',
          message,
        })
      }
    },
  )

  it('명령 결과는 임의 대상 단어·서수에서도 clientCommandSchema를 통과한다', () => {
    const skillArb = fc.constantFrom<MeleeSkill>('backstab', 'circle', 'bash', 'kick')
    const wordArb = fc.string({ minLength: 1, maxLength: 40 }).filter((w) => !/\s/u.test(w))
    const ordinalArb = fc.integer({ min: -5, max: COMMAND_ORDINAL_MAX + 5 })
    fc.assert(
      fc.property(skillArb, wordArb, ordinalArb, (skill, word, ordinal) => {
        const result = interpret(skill, `${word} ${ordinal} ${VERB[skill]}`)
        if (result.kind === 'command') {
          expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
          expect(result.command).toMatchObject({ type: 'skill:melee', skill })
        } else {
          expect(result.kind).toBe('reject')
        }
      }),
    )
  })
})
