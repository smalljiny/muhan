import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeChatEvent } from './describeChatEvent'
import { describeSocialEvent } from './describeSocialEvent'

/**
 * 감정표현 결과 문구(social-actions-and-world-notices 스펙 D7·§3.4).
 *
 * 기대값은 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/action.c | sed -n '106,274p'` 출력에서 직접 옮겼다.
 * 문구 표 모듈을 import해 만들지 않는다(독립 기대값). `line`은 action.c의 갈래 줄 범위다.
 * 고정 입력: 행위자 `철수`, 플레이어 대상 `영희`, 기본 부사(`modifier` 없음).
 * `%M이`는 `철수님이`, 플레이어 `%M`은 `영희님`, `%j`는 "3"이면 `을`·"2"면 `과`로 확정된다.
 */

type ActedEvent = Extract<ServerEvent, { type: 'chat:acted' }>
type Action = ActedEvent['action']
type Perspective = ActedEvent['perspective']
type Target = NonNullable<ActedEvent['target']>

function acted(
  action: Action,
  perspective: Perspective,
  opts: { actorName?: string | null; target?: Target; modifier?: string } = {},
): ActedEvent {
  const actorName = opts.actorName === undefined ? '철수' : opts.actorName
  return {
    type: 'chat:acted',
    action,
    perspective,
    actorCharacterId: actorName === null ? null : 'c-actor',
    actorName,
    ...(opts.target !== undefined ? { target: opts.target } : {}),
    ...(opts.modifier !== undefined ? { modifier: opts.modifier } : {}),
  }
}

const 영희: Target = { kind: 'player', name: '영희' }
const 고블린: Target = { kind: 'creature', name: '고블린' }
const 나래: Target = { kind: 'creature', name: '나래' }
const 가림: Target = { kind: 'player', name: null }

type Row = {
  verb: Action
  line: string
  ta?: string // 대상 갈래 — 행위자
  tt?: string // 대상 갈래 — 대상
  to?: string // 대상 갈래 — 관찰자
  ua: string // 무대상 갈래 — 행위자
  uo: string // 무대상 갈래 — 관찰자
}

const DANCE = "'대구.부산.찍고~광주.턴!'"

// prettier-ignore
const ROWS: Row[] = [
  { verb: '보아', line: ':109-113', ta: '당신은 영희님을 봅니다.', tt: '철수님이 당신을 봅니다.', to: '철수님이 영희님을 봅니다.', ua: '당신은 봅니다.', uo: '철수님이 봅니다.' },
  { verb: '감정표현', line: ':106-108', ua: "당신은 '감정표현 도움'이라 치는게 좋을겁니다.", uo: '철수님이 감정표현을 연구합니다.' },
  { verb: '노려봐', line: ':114-118', ta: '당신은 영희님을 뱁새눈을 하고 노려 봅니다.', tt: '철수님이 당신을 뱁새눈을 하고 노려 봅니다.', to: '철수님이 영희님을 뱁새눈을 하고 노려 봅니다.', ua: '당신은 허공을 뚫어져라 노려 봅니다.', uo: '철수님이 허공을 뚫어져라 노려 봅니다.' },
  { verb: '끄덕', line: ':119-123', ta: '당신은 영희님에게 고개를 끄덕거립니다.', tt: '철수님이 당신에게 고개를 끄덕거립니다.', to: '철수님이 영희님에게 고개를 끄덕거립니다.', ua: '당신은 고개를 끄덕거립니다.', uo: '철수님이 고개를 끄덕거립니다.' },
  { verb: '응', line: ':119-123', ta: '당신은 영희님에게 고개를 끄덕거립니다.', tt: '철수님이 당신에게 고개를 끄덕거립니다.', to: '철수님이 영희님에게 고개를 끄덕거립니다.', ua: '당신은 고개를 끄덕거립니다.', uo: '철수님이 고개를 끄덕거립니다.' },
  { verb: '아니', line: ':124-128', ta: '당신은 영희님에게 고개를 가로 젓습니다.', tt: '철수님이 당신에게 고개를 가로젓습니다.', to: '철수님이 영희님에게 고개를 가로젓습니다.', ua: '당신은 고개를 가로젓습니다.', uo: '철수님이 고개를 가로젓습니다.' },
  { verb: '감', line: ':129-133', ta: '당신은 영희님에게 진심으로 감사해 합니다.', tt: '철수님이 당신에게 진심으로 감사해 합니다.', to: '철수님이 영희님에게 진심으로 감사해 합니다.', ua: '당신은 진심으로 감사해 합니다.', uo: '철수님이 진심으로 감사해 합니다.' },
  { verb: '감사', line: ':129-133', ta: '당신은 영희님에게 진심으로 감사해 합니다.', tt: '철수님이 당신에게 진심으로 감사해 합니다.', to: '철수님이 영희님에게 진심으로 감사해 합니다.', ua: '당신은 진심으로 감사해 합니다.', uo: '철수님이 진심으로 감사해 합니다.' },
  { verb: '미소', line: ':134-138', ta: '당신은 영희님에게 미소를 보냅니다.', tt: '철수님이 당신에게 미소를 짓습니다.', to: '철수님이 영희님에게 미소를 짓습니다.', ua: '당신은 밝은 미소를 짓습니다.', uo: '철수님이 밝은 미소를 짓습니다.' },
  { verb: '청혼', line: ':154-158', ta: '당신은 영희님에게 청혼을 합니다.', tt: '철수님이 당신에게 청혼을 합니다.', to: '철수님이 영희님에게 청혼을 합니다.', ua: '당신은 혼자서 청혼을 합니다.', uo: '철수님이 혼자서 청혼을 합니다.' },
  { verb: '떨어', line: ':139-143', ta: '당신은 영희님을 보고 무서워서 벌벌 떱니다.', tt: '철수님이 당신을 보고 무서워서 벌벌 떱니다.', to: '철수님이 영희님을 보고 무서워서 벌벌 떱니다.', ua: '당신은 무서워서 벌벌 떱니다.', uo: '철수님이 무서워서 벌벌 떱니다.' },
  { verb: '해', line: ':144-148', ta: '당신은 영희님을 보며 심심해 합니다.', tt: '철수님이 당신을 보며 심심해 합니다.', to: '철수님이 영희님을 보며 심심해 합니다.', ua: '당신은 심심해 합니다.', uo: '철수님이 심심해 합니다.' },
  { verb: '하품', line: ':149-153', ta: '당신은 영희님을 보고 하품을 합니다. 아함~', tt: '철수님이 당신을 보고 하품을 합니다. 아함~', to: '철수님이 영희님을 보고 하품을 합니다. 아함~', ua: '당신은 자지러지게 하품을 합니다.', uo: '철수님이 자지러지게 하품을 합니다.' },
  { verb: '웃어', line: ':159-163', ta: '당신은 영희님을 보며 생긋 웃습니다.', tt: '철수님이 당신을 보며 생긋 웃습니다.', to: '철수님이 영희님을 보며 생긋 웃습니다.', ua: '당신은 생긋 웃습니다.', uo: '철수님이 생긋 웃습니다.' },
  { verb: '미안', line: ':164-168', ta: '당신은 영희님에게 미안해 합니다.', tt: '철수님이 당신에게 미안해 합니다.', to: '철수님이 영희님에게 미안해 합니다.', ua: '당신은 미안해 합니다.', uo: '철수님이 미안해 합니다.' },
  { verb: '악수', line: ':169-173', ta: '당신은 영희님과 악수를 합니다.', tt: '철수님이 당신과 악수를 합니다.', to: '철수님이 영희님과 악수를 합니다.', ua: '당신은 손을 내밀어 악수를 청합니다.', uo: '철수님이 손을 내밀어 악수를 청합니다.' },
  { verb: '하이파이브', line: ':174-178', ta: '당신은 영희님과 손을 높이들어 하이파이브를 합니다.', tt: '철수님이 당신과 손을 높이들어 하이파이브를 합니다.', to: '철수님이 영희님과 하이파이브를 합니다.', ua: '당신은 손을 들어 허공에다 휘젓습니다.', uo: '철수님이 손을 들어 허공에다 휘젓습니다.' },
  { verb: '박수', line: ':179-183', ta: '당신은 영희님에게 박수를 칩니다. 짝짝~', tt: '철수님이 당신에게 박수를 칩니다. 짝짝~', to: '철수님이 영희님에게 박수를 칩니다. 짝짝~', ua: '당신은 박수를 칩니다. 짝짝~', uo: '철수님이 박수를 칩니다. 짝짝~' },
  { verb: '흡연', line: ':184-188', ta: '당신은 영희님에게 담배를 권합니다.', tt: '철수님이 당신에게 담배를 권합니다.', to: '철수님이 영희님에게 담배를 권합니다.', ua: '당신은 담배를 뻐금뻐금 피웁니다. 푸우~~~~', uo: '철수님이 담배를 뻐금뻐금 피웁니다. 푸우~~' },
  { verb: '담배', line: ':184-188', ta: '당신은 영희님에게 담배를 권합니다.', tt: '철수님이 당신에게 담배를 권합니다.', to: '철수님이 영희님에게 담배를 권합니다.', ua: '당신은 담배를 뻐금뻐금 피웁니다. 푸우~~~~', uo: '철수님이 담배를 뻐금뻐금 피웁니다. 푸우~~' },
  { verb: '절', line: ':189-193', ta: '당신은 영희님에게 공손히 절을 합니다.', tt: '철수님이 당신에게 공손히 절을 합니다.', to: '철수님이 영희님에게 공손히 절을 합니다.', ua: '당신은 공손히 절을 합니다.', uo: '철수님이 공손히 절을 합니다.' },
  { verb: '찔러', line: ':194-198', ta: '당신은 영희님을 쿡쿡 찌릅니다.', tt: '철수님이 당신을 쿡쿡 찌릅니다.', to: '철수님이 영희님을 쿡쿡 찌릅니다.', ua: '당신은 손을 올려 허공을 쿡쿡 찌릅니다.', uo: '철수님이 손을 올려 허공을 쿡쿡 찌릅니다.' },
  { verb: '춤', line: ':199-203', ta: `당신은 영희님과 신나게 춤을 춥니다. ${DANCE}`, tt: `철수님이 당신과 신나게 춤을 춥니다. ${DANCE}`, to: `철수님이 영희님과 신나게 춤을 춥니다. ${DANCE}`, ua: `당신은 혼자서 춤을 춥니다. ${DANCE}`, uo: `철수님이 혼자서 춤을 춥니다. ${DANCE}` },
  { verb: '노래', line: ':204-208', ta: '당신은 영희님을 위해 즐겁게 노래를 부릅니다.', tt: '철수님이 당신을 위해 즐겁게 노래를 부릅니다.', to: '철수님이 영희님을 위해 즐겁게 노래를 부릅니다.', ua: '당신은 즐겁게 노래를 부릅니다.', uo: '철수님이 즐겁게 노래를 부릅니다.' },
  { verb: '울어', line: ':209-213', ta: '당신은 영희님에게 눈물을 보입니다.', tt: '철수님이 당신에게 눈물을 보입니다.', to: '철수님이 영희님에게 눈물을 보입니다.', ua: '당신은 슬프게 웁니다. 아앙~', uo: '철수님이 슬프게 웁니다. 아앙~' },
  { verb: '달래', line: ':214-218', ta: '당신은 영희님을 달래 줍니다.', tt: '철수님이 당신을 달래 줍니다.', to: '철수님이 영희님을 달래 줍니다.', ua: '당신은 자신을 달래 줍니다.', uo: '철수님이 자신을 달래 줍니다.' },
  { verb: '당황', line: ':219-223', ta: '당신은 영희님을 보고 당황해 합니다.', tt: '철수님이 당신을 보고 당황해합니다.', to: '철수님이 영희님을 보고 당황해 합니다.', ua: '당신은 당황해 합니다.', uo: '철수님이 당황해 합니다.' },
  { verb: '생각', line: ':254-256', ua: '당신은 조심스럽게 생각합니다.', uo: '철수님이 조심스럽게 생각합니다.' },
  { verb: '부끄러', line: ':257-259', ua: '당신은 얼굴이 빨개져 부끄러워 합니다.', uo: '철수님이 얼굴이 빨개져 부끄러워 합니다.' },
  { verb: '놀려', line: ':249-253', ta: '당신은 영희님을 약오르게 놀립니다. 메롱메롱~~', tt: '철수님이 당신을 약오르게 놀립니다. 메롱메롱~~', to: '철수님이 영희님을 보고 약오르게 놀립니다. 메롱메롱~~', ua: '당신은 약오르게 놀립니다. 메롱메롱~~', uo: '철수님이 약오르게 놀립니다. 메롱메롱~~' },
  { verb: '설레', line: ':244-248', ta: '당신은 영희님을 보고 마음이 설레입니다.', tt: '철수님이 당신을 보고 당황해합니다.', to: '철수님이 영희님을 보고 마음이 설레입니다.', ua: '당신은 마음이 설레입니다.', uo: '철수님이 마음이 설레입니다.' },
  { verb: '잘가', line: ':234-238', ta: '당신은 영희님에게 작별인사를 합니다.', tt: '철수님이 당신에게 작별인사를 합니다.', to: '철수님이 영희님에게 작별인사를 합니다.', ua: '당신은 작별인사를 합니다.', uo: '철수님이 작별인사를 합니다.' },
  { verb: '바이', line: ':234-238', ta: '당신은 영희님에게 작별인사를 합니다.', tt: '철수님이 당신에게 작별인사를 합니다.', to: '철수님이 영희님에게 작별인사를 합니다.', ua: '당신은 작별인사를 합니다.', uo: '철수님이 작별인사를 합니다.' },
  { verb: '안녕', line: ':239-243', ta: '당신은 영희님에게 인사를 합니다. "안녕하세요~"', tt: '철수님이 당신에게 인사를 합니다. "안녕하세요~"', to: '철수님이 영희님에게 인사를 합니다. "안녕하세요~"', ua: '당신은 인사를 합니다. "안녕하세요~"', uo: '철수님이 인사를 합니다. "안녕하세요~"' },
  { verb: '뽀뽀', line: ':229-233', ta: '당신은 영희님에게 뽀뽀를 합니다.', tt: '철수님이 당신에게 뽀뽀를 합니다.', to: '철수님이 영희님에게 뽀뽀를 합니다.', ua: '당신은 자기 손바닥에다 뽀뽀를 합니다.', uo: '철수님이 자기 손바닥에다 뽀뽀를 합니다.' },
  { verb: '윙크', line: ':224-228', ta: '당신은 영희님에게 윙크를 합니다.', tt: '철수님이 당신에게 윙크를 합니다.', to: '철수님이 영희님에게 윙크를 합니다.', ua: '당신은 윙크를 합니다.', uo: '철수님이 윙크를 합니다.' },
  { verb: '구걸', line: ':260-264', ta: '당신은 영희님에게 구걸합니다. "한푼줍쇼~~"', tt: '철수님이 당신에게 구걸합니다. "한푼줍쇼~~"', to: '철수님이 영희님에게 구걸합니다. "한푼줍쇼~~"', ua: '당신은 바닥에 엎드려 구걸합니다. "한푼줍쇼~~"', uo: '철수님이 바닥에 엎드려 구걸합니다. "한푼줍쇼~~"' },
  { verb: '구박', line: ':265-269', ta: '당신은 영희님을 마구 구박합니다.', tt: '철수님이 당신을 마구 구박합니다.', to: '철수님이 영희님을 마구 구박합니다.', ua: '당신은 스스로를 마구 구박합니다.', uo: '철수님이 스스로를 마구 구박합니다.' },
  { verb: '안아', line: ':270-274', ta: '당신은 영희님을 꼭 껴안습니다.', tt: '철수님이 당신을 꼭 껴안습니다.', to: '철수님이 영희님을 꼭 껴안습니다.', ua: '당신은 허공을 껴안으려 애를 씁니다.', uo: '철수님이 허공을 껴안으려 애를 쓰고 있습니다.' },
  { verb: '껴안아', line: ':270-274', ta: '당신은 영희님을 꼭 껴안습니다.', tt: '철수님이 당신을 꼭 껴안습니다.', to: '철수님이 영희님을 꼭 껴안습니다.', ua: '당신은 허공을 껴안으려 애를 씁니다.', uo: '철수님이 허공을 껴안으려 애를 쓰고 있습니다.' },
]

describe('describeSocialEvent — action.c 40행 전사', () => {
  it('표는 40개 동사를 한 번씩 담는다', () => {
    expect(ROWS).toHaveLength(40)
    expect(new Set(ROWS.map((r) => r.verb)).size).toBe(40)
  })

  it.each(ROWS)('$verb (action.c$line) 무대상 갈래 행위자·관찰자 문구', (row) => {
    expect(describeSocialEvent(acted(row.verb, 'actor'))).toBe(row.ua)
    expect(describeSocialEvent(acted(row.verb, 'observer'))).toBe(row.uo)
  })

  it.each(ROWS.filter((r) => r.ta !== undefined))(
    '$verb (action.c$line) 대상 갈래 행위자·대상·관찰자 문구',
    (row) => {
      expect(describeSocialEvent(acted(row.verb, 'actor', { target: 영희 }))).toBe(row.ta)
      expect(describeSocialEvent(acted(row.verb, 'target', { target: 영희 }))).toBe(row.tt)
      expect(describeSocialEvent(acted(row.verb, 'observer', { target: 영희 }))).toBe(row.to)
    },
  )

  it('대상 갈래가 없는 갈래는 감정표현·생각·부끄러 셋뿐이다', () => {
    expect(ROWS.filter((r) => r.ta === undefined).map((r) => r.verb)).toEqual([
      '감정표현',
      '생각',
      '부끄러',
    ])
  })
})

describe('describeSocialEvent — 원문 결함 유지(D7)', () => {
  it('아니·하이파이브 대상 갈래 관찰자 문구에는 사용자 부사가 없다', () => {
    const opts = { target: 영희, modifier: '크게' }
    expect(describeSocialEvent(acted('아니', 'observer', opts))).toBe(
      '철수님이 영희님에게 고개를 가로젓습니다.',
    )
    expect(describeSocialEvent(acted('하이파이브', 'observer', opts))).toBe(
      '철수님이 영희님과 하이파이브를 합니다.',
    )
  })

  it('설레 대상 문구는 당황해합니다로 쓴다', () => {
    expect(describeSocialEvent(acted('설레', 'target', { target: 영희 }))).toBe(
      '철수님이 당신을 보고 당황해합니다.',
    )
  })

  it('흡연 무대상 관찰자 문구 꼬리는 푸우~~다', () => {
    expect(describeSocialEvent(acted('흡연', 'observer'))).toMatch(/피웁니다\. 푸우~~$/)
    expect(describeSocialEvent(acted('흡연', 'observer'))).not.toMatch(/푸우~~~$/)
  })
})

describe('describeSocialEvent — 치환 규칙', () => {
  it('사용자 부사는 {s} 자리에 부사와 공백으로 들어간다', () => {
    expect(describeSocialEvent(acted('웃어', 'actor', { target: 영희, modifier: '크게' }))).toBe(
      '당신은 영희님을 보며 크게 웃습니다.',
    )
    expect(describeSocialEvent(acted('웃어', 'observer', { modifier: '크게' }))).toBe(
      '철수님이 크게 웃습니다.',
    )
  })

  it('행위자가 가려지면(null) 누군가가로 쓴다', () => {
    expect(describeSocialEvent(acted('웃어', 'observer', { actorName: null }))).toBe(
      '누군가가 생긋 웃습니다.',
    )
    expect(describeSocialEvent(acted('웃어', 'target', { actorName: null, target: 영희 }))).toBe(
      '누군가가 당신을 보며 생긋 웃습니다.',
    )
  })

  it('플레이어 대상이 가려지면(null) %j는 누군가를·누군가와로 쓴다', () => {
    expect(describeSocialEvent(acted('보아', 'actor', { target: 가림 }))).toBe(
      '당신은 누군가를 봅니다.',
    )
    expect(describeSocialEvent(acted('악수', 'actor', { target: 가림 }))).toBe(
      '당신은 누군가와 악수를 합니다.',
    )
  })

  it('플레이어 대상 이름은 %j를 영희님을·영희님과로 쓴다', () => {
    expect(describeSocialEvent(acted('보아', 'observer', { target: 영희 }))).toBe(
      '철수님이 영희님을 봅니다.',
    )
    expect(describeSocialEvent(acted('악수', 'observer', { target: 영희 }))).toBe(
      '철수님이 영희님과 악수를 합니다.',
    )
  })

  it('몬스터 대상은 %j를 이름의 받침으로 고른다', () => {
    expect(describeSocialEvent(acted('보아', 'actor', { target: 고블린 }))).toBe(
      '당신은 고블린을 봅니다.',
    )
    expect(describeSocialEvent(acted('악수', 'observer', { target: 고블린 }))).toBe(
      '철수님이 고블린과 악수를 합니다.',
    )
    expect(describeSocialEvent(acted('보아', 'actor', { target: 나래 }))).toBe(
      '당신은 나래를 봅니다.',
    )
    expect(describeSocialEvent(acted('악수', 'observer', { target: 나래 }))).toBe(
      '철수님이 나래와 악수를 합니다.',
    )
  })

  it.each<[Action, Perspective, Target, string]>([
    ['떨어', 'actor', 나래, '당신은 나래를 보고 무서워서 벌벌 떱니다.'],
    ['떨어', 'observer', 나래, '철수님이 나래를 보고 무서워서 벌벌 떱니다.'],
    ['떨어', 'observer', 고블린, '철수님이 고블린을 보고 무서워서 벌벌 떱니다.'],
    ['해', 'actor', 나래, '당신은 나래를 보며 심심해 합니다.'],
    ['해', 'observer', 나래, '철수님이 나래를 보며 심심해 합니다.'],
    ['하품', 'actor', 나래, '당신은 나래를 보고 하품을 합니다. 아함~'],
    ['하품', 'observer', 고블린, '철수님이 고블린을 보고 하품을 합니다. 아함~'],
    ['하품', 'actor', 가림, '당신은 누군가를 보고 하품을 합니다. 아함~'],
  ])('원문이 조사를 고정한 %s %s 문구도 이름에 맞춘다: %j', (action, view, target, expected) => {
    expect(describeSocialEvent(acted(action, view, { target }))).toBe(expected)
  })

  it('떨어·하품 관찰자 문구는 원문의 고정 조사 `를` 대신 영희님을로 쓴다', () => {
    expect(describeSocialEvent(acted('떨어', 'observer', { target: 영희 }))).toContain('영희님을')
    expect(describeSocialEvent(acted('하품', 'observer', { target: 영희 }))).toContain('영희님을')
  })

  it('고정 조사 {대}에게는 원문 그대로 붙인다', () => {
    expect(describeSocialEvent(acted('끄덕', 'actor', { target: 영희 }))).toBe(
      '당신은 영희님에게 고개를 끄덕거립니다.',
    )
    expect(describeSocialEvent(acted('끄덕', 'actor', { target: 고블린 }))).toBe(
      '당신은 고블린에게 고개를 끄덕거립니다.',
    )
  })

  it('원문 앞뒤 줄바꿈은 버린다(노래·웃어)', () => {
    const song = describeSocialEvent(acted('노래', 'target', { target: 영희 }))
    expect(song).toBe('철수님이 당신을 위해 즐겁게 노래를 부릅니다.')
    expect(describeSocialEvent(acted('노래', 'observer'))).not.toMatch(/\n/)
    expect(describeSocialEvent(acted('웃어', 'observer', { target: 영희 }))).toBe(
      '철수님이 영희님을 보며 생긋 웃습니다.',
    )
    expect(describeSocialEvent(acted('웃어', 'target', { target: 영희 }))).not.toMatch(/^\n/)
  })
})

describe('describeSocialEvent — 위임', () => {
  it('chat:acted가 아닌 이벤트는 다루지 않는다(undefined)', () => {
    const event: ServerEvent = { type: 'chat:yellEchoed', text: '야' }
    expect(describeSocialEvent(event)).toBeUndefined()
  })

  it('describeChatEvent는 chat:acted를 감정표현 문구로 위임한다', () => {
    expect(describeChatEvent(acted('웃어', 'observer'))).toBe('철수님이 생긋 웃습니다.')
  })
})

/**
 * 전 서버 공지 문구(스펙 §1.1.2 원문, D19). 기대값은 원본 printf 문자열(player.c:87-90·326-329,
 * creature.c:499-506, command7.c:617-660)의 `%s`·`%d`·`%1m`을 고정 입력으로 확정한 것이다.
 * 플레이어 처치자는 `%1m`이라 "님"이 붙지 않고, 가려지면(null) `누군가`다.
 */
type NoticeEvent = Extract<ServerEvent, { type: 'chat:notice' }>

function noticeOf(n: NoticeEvent['notice']): NoticeEvent {
  return { type: 'chat:notice', notice: n }
}

describe('describeSocialEvent — chat:notice 공지', () => {
  it.each<[string, NoticeEvent['notice'], string]>([
    [
      '입장(검사)',
      { kind: 'arrived', name: '철수', characterClass: 4 },
      '### 검사 철수님이 들어오셨습니다.',
    ],
    [
      '입장(도둑)',
      { kind: 'arrived', name: '철수', characterClass: 8 },
      '### 도둑 철수님이 들어오셨습니다.',
    ],
    [
      '입장(자객)',
      { kind: 'arrived', name: '철수', characterClass: 1 },
      '### 자객 철수님이 들어오셨습니다.',
    ],
    ['퇴장', { kind: 'departed', name: '철수' }, '### 철수님이 나가셨습니다.'],
    [
      '자기 사망',
      { kind: 'died', name: '철수', killer: null },
      '### 애석하게도 철수님이 죽었습니다.',
    ],
    [
      '몬스터 처치자',
      { kind: 'died', name: '철수', killer: { kind: 'creature', name: '고블린' } },
      '### 애석하게도 철수님이 고블린에게 죽었습니다.',
    ],
    [
      '플레이어 처치자',
      { kind: 'died', name: '철수', killer: { kind: 'player', name: '영희' } },
      '### 애석하게도 철수님이 영희에게 죽었습니다.',
    ],
    [
      '가려진 플레이어 처치자',
      { kind: 'died', name: '철수', killer: { kind: 'player', name: null } },
      '### 애석하게도 철수님이 누군가에게 죽었습니다.',
    ],
    [
      '레벨 상승 1단계',
      { kind: 'levelUp', name: '철수', level: 12, levelsGained: 1 },
      '### 철수님이 12레벨로 올랐습니다!',
    ],
    [
      '레벨 상승 여러 단계',
      { kind: 'levelUp', name: '철수', level: 12, levelsGained: 3 },
      '### 철수님이 12레벨로 3단계 올랐습니다!',
    ],
    ['초인 승급', { kind: 'prestige', name: '철수' }, '### 철수님께서 초인이 되셨습니다!!'],
  ])('%s', (_label, n, expected) => {
    expect(describeSocialEvent(noticeOf(n))).toBe(expected)
  })

  it('describeChatEvent는 chat:notice를 공지 문구로 위임한다', () => {
    expect(describeChatEvent(noticeOf({ kind: 'departed', name: '철수' }))).toBe(
      '### 철수님이 나가셨습니다.',
    )
  })
})
