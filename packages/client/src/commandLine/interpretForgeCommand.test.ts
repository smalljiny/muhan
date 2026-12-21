// 제련·무기만들기 입력란 해석 표 테스트(smithy-forge-commands 스펙 §3.4) — 원본 command7.c forge(:669)·
// newforge(:871)는 cmnd 인자를 읽지 않으므로 인자와 무관하게 forge:open{variant}로 보내고 로컬 거부가 없다.
import { describe, expect, it } from 'vitest'
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { interpretForgeCommand } from './interpretForgeCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'

/** 진입점(interpretCommandLine)으로 command 결과를 정확히 단언하고 와이어 스키마 통과도 확인한다. */
function expectCommand(line: string, expected: ClientCommand): void {
  const result = interpretCommandLine(line)
  expect(result).toStrictEqual({ kind: 'command', command: expected })
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  }
}

describe('interpretCommandLine — 제련·무기만들기 와이어 명령', () => {
  it.each<[string, ClientCommand]>([
    ['제련', { type: 'forge:open', variant: 'forge' }],
    ['무기만들기', { type: 'forge:open', variant: 'newforge' }],
    // 인자는 모두 버린다(SOV — 마지막 단어가 동사).
    ['아무거나 제련', { type: 'forge:open', variant: 'forge' }],
    ['검 하나 무기만들기', { type: 'forge:open', variant: 'newforge' }],
    ['사과 2 칼 0 제련', { type: 'forge:open', variant: 'forge' }],
  ])('%s', (line, expected) => {
    expectCommand(line, expected)
  })
})

describe('interpretForgeCommand — 직접 호출', () => {
  it.each(['forge', 'newforge'] as const)('%s → forge:open, 거부 없음', (variant) => {
    expect(interpretForgeCommand(variant)).toStrictEqual({
      kind: 'command',
      command: { type: 'forge:open', variant },
    })
  })
})
