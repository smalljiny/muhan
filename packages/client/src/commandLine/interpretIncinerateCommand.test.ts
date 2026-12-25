// 태워·소각 입력란 해석 표 테스트(item-burn-appraise 스펙 §3.4·D12) — 원본 command2.c burn(:1692-1754)의
// 로컬 거부 문구와 와이어 명령 형태를 행마다 고정한다.
import { describe, expect, it } from 'vitest'
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import {
  INCINERATE_LOCAL_REJECT,
  interpretIncinerateCommand,
} from './interpretIncinerateCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

/** 진입점(interpretCommandLine)으로 command 결과를 정확히 단언하고 와이어 스키마 통과도 확인한다. */
function expectCommand(line: string, expected: ClientCommand): void {
  const result = interpretCommandLine(line)
  expect(result).toStrictEqual({ kind: 'command', command: expected })
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  }
}

function expectReject(line: string, message: string): void {
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
}

describe('INCINERATE_LOCAL_REJECT — 원본 문구', () => {
  it('문구 표가 원본 리터럴과 같다', () => {
    expect(INCINERATE_LOCAL_REJECT).toStrictEqual({
      // command2.c:1704
      noTarget: '무엇을 태우시려구요?',
      // command2.c:1721
      notCarried: '당신은 그런것을 갖고 있지 않습니다.',
    })
  })
})

describe('interpretCommandLine — 태워·소각 로컬 거부', () => {
  it.each(['태워', '소각'])('인자 0개 %s → "무엇을 태우시려구요?"', (line) => {
    expectReject(line, '무엇을 태우시려구요?')
  })

  it.each(['사과 0 태워', '사과 0 소각', '사과 100 태워', '사과 -1 태워'])(
    '서수 범위 밖 %s → "당신은 그런것을 갖고 있지 않습니다."',
    (line) => {
      expectReject(line, '당신은 그런것을 갖고 있지 않습니다.')
    },
  )

  it('첫 인자 서수만 본다 — 둘째 인자의 범위 밖 서수는 버린다', () => {
    expectCommand('사과 칼 0 태워', { type: 'item:incinerate', target: '사과' })
  })
})

describe('interpretCommandLine — 태워·소각 와이어 명령', () => {
  it.each<[string, ClientCommand]>([
    ['사과 태워', { type: 'item:incinerate', target: '사과' }],
    ['사과 소각', { type: 'item:incinerate', target: '사과' }],
    ['사과 2 소각', { type: 'item:incinerate', target: '사과', ordinal: 2 }],
    ['사과 2 태워', { type: 'item:incinerate', target: '사과', ordinal: 2 }],
    // 서수 1은 생략 기본값과 같아 싣지 않는다.
    ['사과 1 태워', { type: 'item:incinerate', target: '사과' }],
    ['사과 99 태워', { type: 'item:incinerate', target: '사과', ordinal: 99 }],
    // 둘째 이후 인자는 버린다(원본 str[1]만 읽는다).
    ['사과 칼 방패 태워', { type: 'item:incinerate', target: '사과' }],
    // 원본에 전체 지목이 없어 `모두`·`모든X`도 이름으로 보낸다.
    ['모두 태워', { type: 'item:incinerate', target: '모두' }],
    ['모든사과 소각', { type: 'item:incinerate', target: '모든사과' }],
  ])('%s', (line, expected) => {
    expectCommand(line, expected)
  })

  it('33자 이상 이름은 32자로 자른다', () => {
    expectCommand(`${LONG_NAME} 태워`, { type: 'item:incinerate', target: TRUNCATED })
    expectCommand(`${LONG_NAME} 3 소각`, {
      type: 'item:incinerate',
      target: TRUNCATED,
      ordinal: 3,
    })
  })
})

describe('interpretIncinerateCommand — 직접 호출', () => {
  it('토크나이즈 결과의 첫 인자만 접는다', () => {
    expect(interpretIncinerateCommand(tokenizeCommandLine('사과 2 칼 태워'))).toStrictEqual({
      kind: 'command',
      command: { type: 'item:incinerate', target: '사과', ordinal: 2 },
    })
  })

  it('인자가 없으면 noTarget 거부다', () => {
    expect(interpretIncinerateCommand(tokenizeCommandLine('태워'))).toStrictEqual({
      kind: 'reject',
      message: INCINERATE_LOCAL_REJECT.noTarget,
    })
  })
})
