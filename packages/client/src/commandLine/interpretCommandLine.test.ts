// 명령 줄 해석 진입점 표 테스트(스펙 §3.6) — `!` 줄·말하기·비아이템 동사는 passthrough,
// 줍기·버리기 동사는 아이템 해석으로 간다.
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine', () => {
  it.each([
    ['!'],
    ['!사과 버려'],
    ['사과 버려.'],
    ['사과 버려 '],
    ['사과 버려?'],
    ['hello'],
    ['hello-e2e'],
    ['주문'],
    ['화염 주문'],
    ['북'],
    [''],
  ])('passes %j through', (line) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'passthrough' })
  })

  it.each([
    [' !사과 버려', { type: 'item:drop', target: '!사과' }],
    ['모두 0 버려', { type: 'item:drop', all: true }],
    ['보따리 모든모두 꺼내', { type: 'item:take', all: true, containerTarget: '보따리' }],
    ['모든모두 보따리 넣어', { type: 'item:put', all: true, containerTarget: '보따리' }],
    ['SAGWA 버려', { type: 'item:drop', target: 'sagwa' }],
    ['사과 버', { type: 'item:drop', target: '사과' }],
    ['사과 꺼', { type: 'item:get', target: '사과' }],
    ['보따리 사과 주워', { type: 'item:take', target: '사과', containerTarget: '보따리' }],
    ['사과 넣어', { type: 'item:drop', target: '사과' }],
  ])('interprets %j as an item command', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })

  it.each([
    ['버려', '무엇을 버리실려구요?'],
    ['주워', '뭘 주우시게요?'],
    ['3 버려', '무엇을 버리실려구요?'],
  ])('rejects %j locally with the oracle message', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('resolves 가 to go rather than get', () => {
    expect(interpretCommandLine('사과 가')).toStrictEqual({ kind: 'passthrough' })
  })
})
