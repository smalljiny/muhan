import { describe, it, expect } from 'vitest'
import { VOTE_QUESTION_MAX, VOTE_QUESTION_TEXT_MAX } from 'shared'
import { parseAgendaText } from './agendaText.js'

/** `1번`부터 이어지는 문항 count개. */
function questionLines(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${String(i + 1)}번 문항`)
}

function ok(questions: readonly string[], warnings: readonly string[] = []) {
  return { ok: true, questions, warnings }
}

function fail(error: string) {
  return { ok: false, error }
}

describe('parseAgendaText — 원본 ISSUE 형식(command11.c:184-388, 스펙 §3.4 해석 표)', () => {
  describe('줄 나누기', () => {
    it('첫 줄이 문항 수, 둘째 줄부터 한 줄이 한 문항이다(:225, :266-287)', () => {
      expect(parseAgendaText('2\n첫째\n둘째\n')).toEqual(ok(['첫째', '둘째']))
    })

    it('줄바꿈 없이 끝나는 마지막 문항도 읽는다(원본 feof 누락은 재현하지 않는다, D2)', () => {
      expect(parseAgendaText('2\n첫째\n둘째')).toEqual(ok(['첫째', '둘째']))
    })

    it('\\r\\n 줄 끝의 \\r을 지운다', () => {
      expect(parseAgendaText('2\r\n첫째\r\n둘째\r\n')).toEqual(ok(['첫째', '둘째']))
    })

    it('파일 끝의 빈 줄들(공백만 있는 줄 포함)은 버리고 경고하지 않는다', () => {
      expect(parseAgendaText('1\n첫째\n\n  \n\r\n')).toEqual(ok(['첫째']))
    })

    it('문항 앞뒤 공백을 보존한다(원본이 줄을 그대로 찍었다)', () => {
      expect(parseAgendaText('1\n  첫째 \t\n')).toEqual(ok(['  첫째 \t']))
    })
  })

  describe('첫 줄 — 문항 수(:225 sscanf "%d %s")', () => {
    it.each([
      ['빈 텍스트', ''],
      ['빈 첫 줄', '\n첫째\n'],
      ['숫자 아님', '문항\n첫째\n'],
      ['부호만', '-\n첫째\n'],
    ])('%s이면 문항 수가 없다는 오류다', (_name, text) => {
      expect(parseAgendaText(text)).toEqual(fail('첫 줄에 문항 수가 없습니다'))
    })

    it.each(['0', '-1', '-0'])('문항 수 %s은 1 이상이어야 한다는 오류다', (count) => {
      expect(parseAgendaText(`${count}\n첫째\n`)).toEqual(fail('문항 수는 1 이상이어야 합니다'))
    })

    it.each(['1', '  1', '+1', '01', '1  ', '\uFEFF1'])('첫 줄 %j은 문항 수 1로 읽는다', (head) => {
      expect(parseAgendaText(`${head}\n첫째\n`)).toEqual(ok(['첫째']))
    })

    it('둘째 낱말(직업 이름)은 경고하고 무시한다(V6, :229-246은 원본 주석)', () => {
      expect(parseAgendaText('1 무사\n첫째\n')).toEqual(
        ok(['첫째'], ['직업 제한은 원본에서도 쓰이지 않아 무시합니다']),
      )
    })

    it.each(['1\u2028무사', '1\u2029무사', '1 \r무사'])(
      '첫 줄 안에 줄 구분 문자가 있어도 문항 수를 읽는다: %j',
      (head) => {
        expect(parseAgendaText(`${head}\n첫째\n`)).toEqual(
          ok(['첫째'], ['직업 제한은 원본에서도 쓰이지 않아 무시합니다']),
        )
      },
    )
  })

  describe('문항 수와 줄 수', () => {
    it('79문항은 경고 없이 모두 쓴다(:242 MIN(79,number))', () => {
      const questions = questionLines(VOTE_QUESTION_MAX)
      expect(parseAgendaText(['79', ...questions].join('\n'))).toEqual(ok(questions))
    })

    it('T23 — 80문항 파일은 경고하고 79문항만 쓴다(:242)', () => {
      expect(parseAgendaText(['80', ...questionLines(80)].join('\n'))).toEqual(
        ok(questionLines(79), ['79문항까지만 씁니다']),
      )
    })

    it('문항 수가 줄 수보다 크면 있는 줄만 쓰고 경고한다', () => {
      expect(parseAgendaText('3\n첫째\n둘째\n\n')).toEqual(
        ok(['첫째', '둘째'], ['문항 줄이 2개뿐이라 2문항으로 줄입니다']),
      )
    })

    it('79를 넘는 문항 수에 줄이 79개보다 적으면 두 경고가 모두 나온다', () => {
      expect(parseAgendaText('100\n첫째\n')).toEqual(
        ok(['첫째'], ['79문항까지만 씁니다', '문항 줄이 1개뿐이라 1문항으로 줄입니다']),
      )
    })

    it('수로 표현할 수 없이 큰 문항 수도 79 상한과 줄 부족 경고로 처리한다', () => {
      expect(parseAgendaText(`${'9'.repeat(400)}\n첫째\n`)).toEqual(
        ok(['첫째'], ['79문항까지만 씁니다', '문항 줄이 1개뿐이라 1문항으로 줄입니다']),
      )
      expect(parseAgendaText(`-${'9'.repeat(400)}\n첫째\n`)).toEqual(
        fail('문항 수는 1 이상이어야 합니다'),
      )
    })

    it('줄이 79개 이상이면 줄 수가 문항 수보다 적어도 줄 부족 경고를 내지 않는다', () => {
      expect(parseAgendaText(['100', ...questionLines(80)].join('\n'))).toEqual(
        ok(questionLines(79), ['79문항까지만 씁니다']),
      )
    })

    it('줄 수가 문항 수보다 크면 남는 줄을 버리고 경고한다', () => {
      expect(parseAgendaText('1\n첫째\n둘째\n셋째\n')).toEqual(
        ok(['첫째'], ['뒤의 2줄은 쓰지 않습니다']),
      )
    })

    it('머리 줄만 있으면 문항이 없다는 오류다(원본은 머리 줄을 문항으로 찍었다)', () => {
      expect(parseAgendaText('3\n\n')).toEqual(fail('문항이 없습니다'))
    })
  })

  describe('문항 검사', () => {
    it.each([
      ['빈 줄', ''],
      ['공백만 있는 줄', ' \t '],
    ])('쓰는 문항 가운데 %s이 있으면 그 번호를 알리는 오류다', (_name, line) => {
      expect(parseAgendaText(`3\n첫째\n${line}\n셋째\n`)).toEqual(fail('2번 문항이 비었습니다'))
    })

    it('500자 문항은 받고 501자 문항은 오류다', () => {
      const longest = '가'.repeat(VOTE_QUESTION_TEXT_MAX)
      expect(parseAgendaText(`1\n${longest}\n`)).toEqual(ok([longest]))
      expect(parseAgendaText(`2\n첫째\n${longest}가\n`)).toEqual(
        fail('2번 문항이 500자를 넘습니다'),
      )
    })

    it.each(['\u0000', '\u0007', '\u001B', '\u001F', '\u007F', '\r'])(
      '제어 문자 %j가 든 문항은 오류다',
      (control) => {
        expect(parseAgendaText(`1\n첫${control}째\n`)).toEqual(
          fail('1번 문항에 제어 문자가 있습니다'),
        )
      },
    )

    it('탭은 허용한다', () => {
      expect(parseAgendaText('1\n첫\t째\n')).toEqual(ok(['첫\t째']))
    })

    it('쓰지 않는 줄은 검사하지 않는다', () => {
      expect(parseAgendaText('1\n첫째\n\n종\u0007\n')).toEqual(
        ok(['첫째'], ['뒤의 2줄은 쓰지 않습니다']),
      )
    })
  })
})
