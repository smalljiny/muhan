// 명명·기억 입력란 해석 표 테스트(item-rename-stone-memory 스펙 §3.6) — 원본 command8.c chg_name(:1021-1103)·
// moon_set(:1105-1147)에서 대상 해석보다 앞서는 인자 수 판정과 와이어가 받지 못하는 서수만 로컬 거부하고,
// 나머지는 와이어 명령으로 보낸다. 명명은 원문 줄을 원본(:1043-1083)대로 다시 읽어 서수·이름을 정한다.
import { clientCommandSchema, RENAME_REMEMBER_TEXT, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { parseRenameLine } from './interpretRenameRememberCommand.js'

/** 입력란 진입점 결과가 정확히 이 명령이고 와이어 스키마도 통과한다. */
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

const { renameUsage, rememberUsage, noSuchObject } = RENAME_REMEMBER_TEXT

describe('명명 — 인자 수(로컬 거부)', () => {
  it.each([
    // command8.c:1036-1040
    ['N1 command8.c:1036-1040 동사만', '명명'],
    // command8.c:1036-1040
    ['N1 command8.c:1036-1040 대상만', '검 명명'],
    // command8.c:1036-1040 — 숫자 조각은 대상의 서수라 인자가 하나다
    ['N1 command8.c:1036-1040 대상과 서수만', '검 2 명명'],
  ])('%s: %s → 사용법', (_name, line) => {
    expectReject(line, '어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명')
    expect(renameUsage).toBe('어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명')
  })
})

describe('명명 — 원문 재해석 서수·이름', () => {
  it.each<[string, string, ClientCommand]>([
    // command8.c:1051-1053 — 둘째 단어의 숫자를 서수로 읽는다
    [
      'N3 command8.c:1051-1053 서수 2',
      '검 2 새이름 명명',
      { type: 'item:rename', target: '검', ordinal: 2, name: '새이름' },
    ],
    // command8.c:1051-1053 — 원문 첫 단어가 `검#2`라 서수는 1(생략)이다
    [
      'N3 command8.c:1051-1053 #서수는 버림',
      '검#2 새이름 명명',
      { type: 'item:rename', target: '검', name: '새이름' },
    ],
    // command8.c:1051-1053 — `3검`의 숫자 열이 서수, 나머지가 이름
    [
      'N3 command8.c:1051-1053 숫자로 시작하는 이름',
      '검 3검 명명',
      { type: 'item:rename', target: '검', ordinal: 3, name: '검' },
    ],
    // command8.c:1051-1053 — atoi는 앞 0을 읽어 넘긴다
    [
      'N3 command8.c:1051-1053 앞 0',
      '검 007 x 명명',
      { type: 'item:rename', target: '검', ordinal: 7, name: 'x' },
    ],
    [
      'N3 command8.c:1051-1053 서수 99',
      '검 99 x 명명',
      { type: 'item:rename', target: '검', ordinal: 99, name: 'x' },
    ],
    [
      'N3 command8.c:1051-1053 서수 1은 생략',
      '검 1 x 명명',
      { type: 'item:rename', target: '검', name: 'x' },
    ],
  ])('%s: %s', (_name, line, expected) => {
    expectCommand(line, expected)
  })

  it.each([
    // command8.c:1080-1083 — 숫자·공백을 건너뛰고 안쪽·끝 공백(마지막 공백 앞 공백)은 남긴다
    ['N7 command8.c:1080-1083 안쪽·끝 공백 보존', '검 3  새 이름  명명', 3, '새 이름 '],
    // command8.c:1044-1049 — 앞 공백을 건너뛴 뒤 첫 단어를 읽는다
    ['N7 command8.c:1044-1049 앞 공백 줄', '  검 x 명명', 1, 'x'],
    // 토크나이저는 공백·#로만 나누지만 재해석은 C isspace로 숫자 뒤 탭도 건너뛴다
    // command8.c:1080-1083 — 숫자 뒤 isspace(탭 포함)를 건너뛴다
    ['N7 command8.c:1080-1083 숫자 뒤 탭', '검 5\tx 명명', 5, 'x'],
  ])('%s: %j', (_name, line, ordinal, name) => {
    const result = interpretCommandLine(line)
    expect(result.kind).toBe('command')
    if (result.kind !== 'command' || result.command.type !== 'item:rename') return
    expect(result.command.ordinal ?? 1).toBe(ordinal)
    expect(result.command.name).toBe(name)
  })

  it.each([
    ['서수 0', '검 0 x 명명'],
    ['서수 100', '검 100 x 명명'],
    ['서수 거대', '검 99999999999999999999 x 명명'],
  ])('%s: %s → 그런 물건은 없어요.', (_name, line) => {
    expectReject(line, '그런 물건은 없어요.')
    expect(noSuchObject).toBe('그런 물건은 없어요.')
  })

  it('이름은 원문 대소문자를 보존하고 대상은 소문자화된 첫 인자다', () => {
    expectCommand('Sword NewName 명명', { type: 'item:rename', target: 'sword', name: 'NewName' })
  })

  it('대상은 32자로 자른다', () => {
    expectCommand(`${'가'.repeat(40)} x 명명`, {
      type: 'item:rename',
      target: '가'.repeat(32),
      name: 'x',
    })
  })

  it('이름 금지 문자를 지우고 금지 문자만 있던 이름은 빈 이름으로 보낸다(D6)', () => {
    expectCommand('검 새\u200E이름 명명', { type: 'item:rename', target: '검', name: '새이름' })
    expectCommand('검 \u200D\u200E 명명', { type: 'item:rename', target: '검', name: '' })
  })

  // 원본은 :1046이 cut_command가 만든 NUL을 지나 읽는다(정의되지 않은 동작) — 포트는 빈 이름으로 고정한다.
  it('첫 단어 뒤에 원문이 없으면 빈 이름이다', () => {
    expectCommand('검#x 명명', { type: 'item:rename', target: '검', name: '' })
  })
})

describe('명명 — 이름 바이트 폭 79(N9)', () => {
  it.each([
    // command8.c:1093-1094 — strncpy 80 + name[79]=0, 넘치는 글자는 통째로 버린다(D7)
    ['N9 command8.c:1093-1094 ASCII 78', 'a'.repeat(78), 'a'.repeat(78)],
    ['N9 command8.c:1093-1094 ASCII 79', 'a'.repeat(79), 'a'.repeat(79)],
    ['N9 command8.c:1093-1094 ASCII 80', 'a'.repeat(80), 'a'.repeat(79)],
    ['N9 command8.c:1093-1094 한글 78', '가'.repeat(39), '가'.repeat(39)],
    ['N9 command8.c:1093-1094 한글 80', '가'.repeat(40), '가'.repeat(39)],
    ['N9 command8.c:1093-1094 혼합 79', `a${'가'.repeat(39)}`, `a${'가'.repeat(39)}`],
    ['N9 command8.c:1093-1094 혼합 80', `aa${'가'.repeat(39)}`, `aa${'가'.repeat(38)}`],
    ['N9 command8.c:1093-1094 혼합 경계', `${'가'.repeat(39)}a`, `${'가'.repeat(39)}a`],
  ])('%s', (_name, rawName, name) => {
    expectCommand(`검 ${rawName} 명명`, { type: 'item:rename', target: '검', name })
  })
})

describe('parseRenameLine — 원문 재해석', () => {
  it.each([
    ['검 2 새이름 명명', { ordinal: 2, rawName: '새이름' }],
    ['검 3  새 이름  명명', { ordinal: 3, rawName: '새 이름 ' }],
    ['검 x', { ordinal: 1, rawName: '' }],
    ['명명', { ordinal: 1, rawName: '' }],
    ['검 12ab cd 명명', { ordinal: 12, rawName: 'ab cd' }],
  ])('%j', (line, expected) => {
    expect(parseRenameLine(line)).toStrictEqual(expected)
  })
})

describe('기억', () => {
  it('M1 command8.c:1114-1118 인자 없음 → 사용법', () => {
    // command8.c:1114-1118
    expectReject('기억', '무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억')
    expect(rememberUsage).toBe('무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억')
  })

  it.each<[string, ClientCommand]>([
    ['초인 기억', { type: 'item:remember', target: '초인' }],
    ['돌 2 기억', { type: 'item:remember', target: '돌', ordinal: 2 }],
    ['돌#3 기억', { type: 'item:remember', target: '돌', ordinal: 3 }],
    // 둘째 이후 인자는 읽지 않는다(사용법의 <이름>도 원본은 읽지 않는다)
    ['돌 새이름 기억', { type: 'item:remember', target: '돌' }],
  ])('%s', (line, expected) => {
    expectCommand(line, expected)
  })

  it.each([['돌 100 기억'], ['돌 0 기억']])('%s → 서수 범위 밖 그런 물건은 없어요.', (line) => {
    expectReject(line, '그런 물건은 없어요.')
  })
})

describe('두 동사는 passthrough가 아니다', () => {
  it.each([['명명'], ['검 x 명명'], ['기억'], ['초인 기억']])('%s', (line) => {
    expect(interpretCommandLine(line).kind).not.toBe('passthrough')
  })
})
