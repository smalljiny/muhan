import type { ServerEvent, ServerEventPayload } from 'shared/protocol'
import { describe, expect, expectTypeOf, it } from 'vitest'

import {
  nextOptions,
  OPTION_STATE_KEYS,
  optionsDisplayOf,
  type OptionsState,
  type OptionStateKey,
} from './optionsState'

// 지금의 설정과, 설정 목록을 로그에 그리는 방법(web-client-options-table 스펙 §3.1·§3.2).

const OPTIONS: OptionsState = {
  tells: false,
  broadcast: false,
  cheer: false,
  wimpy: 50,
  familyRecall: true,
}
const listed = (options: OptionsState): ServerEvent => ({ type: 'character:options', ...options })
type ClearedEvent = Extract<ServerEvent, { type: 'character:optionCleared' }>
const cleared = (option: ClearedEvent['option']): ClearedEvent => ({
  type: 'character:optionCleared',
  option,
})
const OPTION_SET: ServerEvent = {
  type: 'character:optionSet',
  option: 'familyRecall',
  outcome: 'set',
}

describe('OptionsState', () => {
  it('설정 목록에서 type만 뺀 것이고, 키 목록이 모든 설정을 담는다', () => {
    expectTypeOf<OptionsState>().toEqualTypeOf<Readonly<ServerEventPayload<'character:options'>>>()
    expectTypeOf<OptionStateKey>().toEqualTypeOf<keyof OptionsState>()
    expect(OPTION_STATE_KEYS).toEqual(['tells', 'broadcast', 'cheer', 'wimpy', 'familyRecall'])
  })
})

describe('nextOptions', () => {
  it('설정 목록을 받으면 다섯 값으로 바꾸고 type은 담지 않는다', () => {
    const next = { ...OPTIONS, tells: true, wimpy: null }
    expect(nextOptions(null, listed(OPTIONS))).toEqual(OPTIONS)
    expect(nextOptions(OPTIONS, listed(next))).toEqual(next)
  })

  it.each([
    ['wimpy', { wimpy: null }],
    ['familyRecall', { familyRecall: false }],
    ['tells', { tells: true }],
    ['broadcast', { broadcast: true }],
  ] as const)('%s를 해제하면 그 값만 바꾼다', (option, patch) => {
    expect(nextOptions(OPTIONS, cleared(option))).toEqual({ ...OPTIONS, ...patch })
  })

  it('수동공격을 해제하면 그대로다', () => {
    expect(nextOptions(OPTIONS, cleared('manualAttack'))).toBe(OPTIONS)
  })

  it.each(['wimpy', 'familyRecall', 'tells', 'broadcast', 'manualAttack'] as const)(
    '값을 모르면 %s를 해제해도 모른다',
    (option) => {
      expect(nextOptions(null, cleared(option))).toBeNull()
    },
  )

  it('캐릭터로 들어가면 모르고, 재개하면 같은 캐릭터일 때만 그대로다', () => {
    const resumed: ServerEvent = { type: 'session:resumed', characterId: 'c1' }
    expect(nextOptions(OPTIONS, { type: 'session:entered', characterId: 'c1' }, 'c1')).toBeNull()
    expect(nextOptions(OPTIONS, resumed, 'c1')).toBe(OPTIONS)
    expect(nextOptions(OPTIONS, resumed, 'c2')).toBeNull()
  })

  it('다른 이벤트로는 바꾸지 않는다', () => {
    expect(nextOptions(OPTIONS, OPTION_SET)).toBe(OPTIONS)
    expect(nextOptions(null, OPTION_SET)).toBeNull()
  })

  it('값이 같으면 같은 참조다', () => {
    const off = { ...OPTIONS, wimpy: null }
    expect(nextOptions(OPTIONS, listed({ ...OPTIONS }))).toBe(OPTIONS)
    expect(nextOptions(off, cleared('wimpy'))).toBe(off)
  })

  it('받은 값을 바꾸지 않는다', () => {
    const frozen = Object.freeze({ ...OPTIONS })
    nextOptions(frozen, cleared('wimpy'))
    expect(frozen).toEqual(OPTIONS)
  })
})

describe('optionsDisplayOf', () => {
  const ECHO: ServerEvent = { type: 'debug:echo:result', text: '퐁' }

  it('바로 앞이 설정 결과면 앞의 값과 상관없이 숨긴다', () => {
    const hidden = { kind: 'hidden' }
    expect(optionsDisplayOf(OPTION_SET, null, OPTIONS)).toEqual(hidden)
    expect(optionsDisplayOf(OPTION_SET, OPTIONS, OPTIONS)).toEqual(hidden)
    expect(optionsDisplayOf(OPTION_SET, { ...OPTIONS, wimpy: 2 }, OPTIONS)).toEqual(hidden)
  })

  it('앞의 값을 모르면 표다', () => {
    expect(optionsDisplayOf(ECHO, null, OPTIONS)).toEqual({ kind: 'table' })
    expect(optionsDisplayOf(undefined, null, OPTIONS)).toEqual({ kind: 'table' })
  })

  it.each([
    ['tells', { tells: true }],
    ['broadcast', { broadcast: true }],
    ['cheer', { cheer: true }],
    ['wimpy', { wimpy: 100 }],
    ['wimpy', { wimpy: null }],
    ['familyRecall', { familyRecall: false }],
  ] as const)('%s가 바뀌었으면 그것만 적는다', (key, patch) => {
    expect(optionsDisplayOf(ECHO, OPTIONS, { ...OPTIONS, ...patch })).toEqual({
      kind: 'changed',
      keys: [key],
    })
  })

  it('여럿이 바뀌었으면 표의 순서로 적는다', () => {
    const next = { familyRecall: false, wimpy: null, cheer: true, broadcast: false, tells: true }
    expect(optionsDisplayOf(ECHO, OPTIONS, next)).toEqual({
      kind: 'changed',
      keys: ['tells', 'cheer', 'wimpy', 'familyRecall'],
    })
  })

  it('앞의 값과 같으면 표다', () => {
    expect(optionsDisplayOf(ECHO, OPTIONS, { ...OPTIONS })).toEqual({ kind: 'table' })
    expect(optionsDisplayOf(undefined, OPTIONS, { ...OPTIONS })).toEqual({ kind: 'table' })
  })
})
