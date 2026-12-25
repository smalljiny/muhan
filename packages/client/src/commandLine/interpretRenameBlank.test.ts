// 명명 입력란의 공백 이름 테스트(name-invisible-char-hardening 스펙 §3.6, D7) — 이름 금지 문자를 지우고
// 79바이트로 자른 뒤 공백만 남으면 빈 이름으로 보낸다. 보이는 글자가 있으면 공백을 그대로 둔다.
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

/** 입력란 결과가 이 이름의 명명 명령이고 와이어 스키마도 통과한다. */
function expectRenameTo(line: string, name: string): void {
  const command = { type: 'item:rename', target: '검', name }
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command })
  expect(clientCommandSchema.safeParse(command).success).toBe(true)
}

describe('명명 — 공백만 남는 이름', () => {
  it.each([
    ['U+200E를 지우면 공백만 남는다', '검 \u200E  명명'],
    ['전각 공백만 있다', '검 \u3000 명명'],
    ['점자 빈칸만 있다', '검 \u2800 명명'],
    ['이형 선택자만 있다', '검 \uFE0F 명명'],
    ['폭으로 자른 뒤 공백만 남는다', `검 \u200E${' '.repeat(80)}가 명명`],
  ])('%s → 빈 이름', (_label, line) => {
    expectRenameTo(line, '')
  })
})

describe('명명 — 보이는 글자가 있는 이름', () => {
  it.each([
    ['안쪽 공백', '검 새 이름 명명', '새 이름'],
    ['끝 공백', '검 새이름  명명', '새이름 '],
    ['금지 문자를 지우고 남은 앞 공백', '검 \u200E 가 명명', ' 가'],
    ['폭 79에 딱 드는 끝 글자', `검 \u200E${' '.repeat(78)}a 명명`, `${' '.repeat(78)}a`],
  ])('%s → 보존', (_label, line, name) => {
    expectRenameTo(line, name)
  })
})
