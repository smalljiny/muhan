// `지도`는 원본에 없는 명령이라 명령표에 넣지 않고 따로 푼다(region-map-exploration 스펙 §3.6).
import { describe, expect, it } from 'vitest'

import { unknownVerbOf } from './commandCorrections.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'

describe('interpretCommandLine 지도', () => {
  it.each(['지도', ' 지도'])('`%s`는 지금 있는 지역의 지도를 청한다', (line) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command: { type: 'map:view' } })
  })

  it('모르는 명령이라고 하지 않는다', () => {
    expect(unknownVerbOf('지도')).toBeNull()
  })

  it('명령표에 `지도`로 시작하는 동사가 없다', () => {
    // 생기면 여기서 가로채는 원본 명령이 있다는 뜻이다.
    expect(ORACLE_VERB_TABLE.filter(({ verb }) => verb.startsWith('지도'))).toEqual([])
  })

  it.each(['상가 지도', '지도 2', '지', '지도를', '!지도'])(
    '`%s`는 지도를 청하지 않는다',
    (line) => {
      expect(interpretCommandLine(line)).not.toMatchObject({ command: { type: 'map:view' } })
    },
  )

  it.each(['지도 ', '지도.', '지도?'])('`%s`는 원본처럼 방에 하는 말이다', (line) => {
    expect(interpretCommandLine(line)).toMatchObject({
      command: { type: 'chat:message', channel: 'say' },
    })
  })
})
