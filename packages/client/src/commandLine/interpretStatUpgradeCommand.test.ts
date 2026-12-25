// 향상 입력란 해석(stat-upgrade-purchase 스펙 §3.6, D14). 단독 함수와, interpretCommandLine을 거쳐
// 동사 표의 `향상`이 고른 handler로 해석되는 경로를 함께 본다.
import { STAT_UPGRADE_WORDS } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretStatUpgradeCommand } from './interpretStatUpgradeCommand.js'
import { resolveVerbEntry } from './resolveVerb.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const WORD_ROWS = [
  ['체력', 'hp'],
  ['도력', 'mp'],
  ['힘', 'strength'],
  ['민첩', 'dexterity'],
  ['맷집', 'constitution'],
  ['지식', 'intelligence'],
  ['신앙심', 'piety'],
] as const

function statUpgrade(target: string) {
  return { kind: 'command', command: { type: 'progress:statUpgrade', target } }
}

const NO_TARGET = { kind: 'command', command: { type: 'progress:statUpgrade' } }

describe('interpretStatUpgradeCommand', () => {
  it('단어 표가 원본 일곱 단어와 같다', () => {
    expect([...STAT_UPGRADE_WORDS]).toEqual(WORD_ROWS)
  })

  it.each(WORD_ROWS)('%s → %s', (word, target) => {
    const line = `${word} 향상`
    expect(interpretStatUpgradeCommand(tokenizeCommandLine(line))).toStrictEqual(
      statUpgrade(target),
    )
    expect(interpretCommandLine(line)).toStrictEqual(statUpgrade(target))
  })

  // 원본은 strcmp 정확 일치라 접두·활용형도 모르는 단어다.
  it.each(['체', '힘센', '체력체력', 'hp', 'constructor', '__proto__'])(
    '그 밖의 단어 %s → unknown',
    (word) => {
      expect(interpretCommandLine(`${word} 향상`)).toStrictEqual(statUpgrade('unknown'))
    },
  )

  it.each(['향상', ' 향상', '   향상'])('인자가 없으면 target 키 없이 보낸다: "%s"', (line) => {
    expect(interpretStatUpgradeCommand(tokenizeCommandLine(line))).toStrictEqual(NO_TARGET)
    expect(interpretCommandLine(line)).toStrictEqual(NO_TARGET)
  })

  it.each([
    ['둘째 인자는 무시한다', '체력 도력 향상', 'hp'],
    ['첫 인자가 모르는 단어면 둘째를 보지 않는다', '사과 체력 향상', 'unknown'],
    ['인자 서수는 버린다', '체력#3 향상', 'hp'],
    ['동사 값은 버린다', '3 체력 향상', 'hp'],
  ])('%s', (_name, line, target) => {
    expect(interpretCommandLine(line)).toStrictEqual(statUpgrade(target))
  })

  // 원본 process_cmd는 표에서 앞선 접두 일치를 고른다. move는 입력한 글자를 그대로 방향으로 싣는다.
  it('`향` 한 글자는 표에서 앞선 `향로`(move)로 풀린다', () => {
    expect(resolveVerbEntry('향')).toEqual({ verb: '향로', handler: 'move' })
    expect(interpretCommandLine('향')).toStrictEqual({
      kind: 'command',
      command: { type: 'world:move', direction: '향' },
    })
  })
})
