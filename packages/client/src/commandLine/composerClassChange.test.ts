// composer 직업전환 갈래 전이 표 테스트(class-change-command 스펙 §3.6·D17·D18). 원본은 command7.c
// change_class_ok(:1175-1196)의 확인 줄 판정이다. 기대 문자열은 리터럴로 적는다 — 구현 상수
// (CLASS_CHANGE_TEXT)를 import해 기대값을 만들지 않는다. 모든 경로는 composer.ts 진입점을 거친다.
import { clientCommandSchema, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { composerHint, composerPrompt, feedLine, resetComposer, startComposer } from './composer.js'
import type { ComposerState } from './composerState.js'

// command7.c:1193-1194 — 마침표 없는 원문(D18).
const CANCELLED = '직업전환이 되지 않았습니다'

const IDLE: ComposerState = { kind: 'idle' }
const CLASS_CHANGE_COMPOSING: ServerEvent = { type: 'progress:classChangeComposing' }
const FORGE_COMPOSING: ServerEvent = {
  type: 'forge:composing',
  variant: 'forge',
  classBarred: false,
}

function opened(): ComposerState {
  return startComposer(IDLE, CLASS_CHANGE_COMPOSING)
}

describe('직업전환 갈래 시작', () => {
  it('idle에서 progress:classChangeComposing이 classChange 갈래를 연다', () => {
    const state = opened()
    expect(state).toEqual({ kind: 'classChange' })
    expect(composerPrompt(state)).toBe(': ')
    expect(composerHint(state)).toBe('')
  })
})

describe('확인 줄 판정(D17)', () => {
  it.each([
    // command7.c:1189-1190 — 줄이 '예'로 시작하면 확정
    ['K1 command7.c:1189-1190 예', '예'],
    ['K1 command7.c:1189-1190 예스', '예스'],
    ['K1 command7.c:1189-1190 예아니오', '예아니오'],
  ])('%s → progress:classChange 하나를 보내고 idle', (_name, line) => {
    const step = feedLine(opened(), line)
    expect(step.effects).toEqual([{ kind: 'send', command: { type: 'progress:classChange' } }])
    expect(step.state).toEqual(IDLE)
    expect(step.consumed).toBe(true)
  })

  it.each([
    // command7.c:1193-1194 — 그 밖의 줄은 모두 취소
    ['K2 command7.c:1193-1194 앞 공백', ' 예'],
    ['K2 command7.c:1193-1194 아니오', '아니오'],
    ['K2 command7.c:1193-1194 빈 줄', ''],
    ['K2 command7.c:1193-1194 네', '네'],
  ])('%s → 취소 안내 하나, 송신 없이 idle', (_name, line) => {
    const step = feedLine(opened(), line)
    expect(step.effects).toEqual([{ kind: 'notice', message: CANCELLED }])
    expect(step.state).toEqual(IDLE)
    expect(step.consumed).toBe(true)
  })

  it('send의 명령이 clientCommandSchema를 통과한다', () => {
    const [effect] = feedLine(opened(), '예').effects
    if (effect?.kind !== 'send') throw new Error('send effect가 없다')
    expect(clientCommandSchema.safeParse(effect.command).success).toBe(true)
  })
})

describe('전 흐름', () => {
  it('forge 갈래 진행 중 progress:classChangeComposing이 갈래를 덮는다', () => {
    const forge = feedLine(startComposer(IDLE, FORGE_COMPOSING), '1').state
    expect(forge.kind).toBe('forge')
    expect(startComposer(forge, CLASS_CHANGE_COMPOSING)).toEqual({ kind: 'classChange' })
  })

  it('classChange 갈래 진행 중 forge:composing이 갈래를 덮는다', () => {
    const next = startComposer(opened(), FORGE_COMPOSING)
    expect(next.kind).toBe('forge')
  })

  it('시작 이벤트가 아니면 classChange 상태를 그대로 둔다', () => {
    const state = opened()
    expect(startComposer(state, { type: 'progress:classChanged' })).toBe(state)
  })

  it('확정 뒤 idle에서 다음 줄은 받지 않는다', () => {
    const after = feedLine(opened(), '예').state
    const step = feedLine(after, '예')
    expect(step).toEqual({ state: IDLE, effects: [], consumed: false })
  })

  it('resetComposer 뒤 idle이다', () => {
    const state = resetComposer()
    expect(state).toEqual(IDLE)
    expect(composerPrompt(state)).toBe('')
    expect(composerHint(state)).toBe('')
  })
})
