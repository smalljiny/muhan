// 명령 줄 해석 진입점 표 테스트(스펙 §3.6) — `!` 줄·말하기·비아이템 동사는 passthrough,
// 줍기·버리기 동사는 아이템 해석으로 간다.
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'
import { resolveVerb } from './resolveVerb.js'

describe('interpretCommandLine', () => {
  it.each([
    ['!'],
    ['!사과 버려'],
    ['!잡담'],
    ['사과 버려.'],
    ['사과 버려 '],
    ['사과 버려?'],
    ['hello'],
    ['hello-e2e'],
    ['주문'],
    ['화염 주문'],
    ['북'],
    [''],
    // 줄임말(ply_aliases)은 하위 토픽 command-aliases 몫이라 아직 해석하지 않는다(D15).
    ['줄임말'],
    ['줄'],
    ['ls 줄임말'],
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

  it('따라(follow)와 따(picklock)를 정확 일치 우선으로 서로 다른 핸들러로 해석한다', () => {
    // 표에서 따라(follow)가 따(picklock)보다 앞이라 접두 일치만 보면 `따`가 follow로 갔을 것이다.
    expect(resolveVerb('따라')).toBe('follow')
    expect(resolveVerb('따')).toBe('picklock')
    expect(interpretCommandLine('무한도사 따라')).toStrictEqual({ kind: 'passthrough' })
    expect(interpretCommandLine('문 따')).toStrictEqual({
      kind: 'command',
      command: { type: 'world:door', action: 'pick', exit: '문' },
    })
  })

  it('상점 동사(품목·사·가격)를 item:shop 명령으로 해석한다', () => {
    expect(interpretCommandLine('품목')).toStrictEqual({
      kind: 'command',
      command: { type: 'item:shop', action: 'list' },
    })
    // 물건 이름이 동사와 같은 글자로 시작해도 마지막 단어가 동사다.
    expect(interpretCommandLine('사과 사')).toStrictEqual({
      kind: 'command',
      command: { type: 'item:shop', action: 'buy', target: '사과' },
    })
    expect(interpretCommandLine('칼 가격')).toStrictEqual({
      kind: 'command',
      command: { type: 'item:shop', action: 'value', target: '칼' },
    })
  })

  it('가르쳐(teach)를 passthrough가 아닌 progress:teach 명령으로 해석한다', () => {
    expect(resolveVerb('가르쳐')).toBe('teach')
    expect(interpretCommandLine('철수 회복 가르쳐')).toStrictEqual({
      kind: 'command',
      command: { type: 'progress:teach', target: '철수', spell: '회복' },
    })
    expect(interpretCommandLine('가르쳐')).toStrictEqual({
      kind: 'reject',
      message: '누구에게 비법을 전수시키실겁니까?',
    })
  })

  it('resolves 가 to go rather than get', () => {
    expect(interpretCommandLine('사과 가')).toStrictEqual({ kind: 'passthrough' })
  })

  it.each([
    ['누구', { type: 'info:query', action: 'who', long: false }],
    ['l 누구', { type: 'info:query', action: 'who', long: true }],
    ['철수 사용자검색', { type: 'info:query', action: 'whois', target: '철수' }],
  ])('누구·사용자검색 %j를 info:query 명령으로 해석한다', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })

  it.each([
    ['귀환', { type: 'world:recall' }],
    ['귀', { type: 'world:recall' }],
    ['경계', { type: 'world:prepare' }],
    ['눌러', { type: 'world:push' }],
    ['밀어', { type: 'world:push' }],
  ])('이동 확장 동사 %j를 passthrough가 아닌 명령으로 해석한다', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })
})
