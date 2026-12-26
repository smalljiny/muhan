import { describe, it, expect } from 'vitest'
import { CHARACTER_NAME_MAX, serverEventSchema } from 'shared'
import { CREATE_PROMPT_IDS, decideCreateInput, type CreateProgress } from './sessionFsm.js'

/**
 * 생성 이름 규칙 교차 검증 — 캐릭터 생성(checkCharacterName)과 chat:said.speakerName이 같은 이름에
 * 같은 판정을 내는지 강제한다. 생성에서 통과한 이름이 채팅 화자 이름 계약에서 거부되거나 그 반대면
 * 저장된 캐릭터가 말할 때 아웃바운드 계약을 깬다. 모든 입력은 앞뒤 일반 공백이 없다(trim 차이 배제).
 *
 * 예외는 안쪽 공백과 넷 이상 이어진 결합 문자다 — 생성은 거부하고 화자 이름 계약은 이미 있는 이름을 위해 받는다.
 * 만들 수 있는 이름은 모두 화자 이름으로 쓸 수 있다는 관계는 그대로다. 공백은 createNameRule.space.test.ts가, 결합
 * 문자의 생성 판정은 sessionFsm.stackedMarks.test.ts가 맡으므로 표에 넣지 않는다.
 */

// 본문 금지 집합 전부 + `\p{Cc}` 대표 + 이름에서만 금지되는 ZWNJ·ZWJ.
// 패키지 경계 때문에 shared `chatText.test.ts`의 표를 가져오지 못한다 — 금지 집합이 바뀌면 그 표와 같이 갱신한다.
const FORBIDDEN_CHARS: readonly (readonly [string, string])[] = [
  // `\p{Cc}` 대표(C0·DEL·C1)
  ['U+0000', '\u0000'],
  ['\\t', '\t'],
  ['\\n', '\n'],
  ['\\r', '\r'],
  ['U+001F', '\u001F'],
  ['U+007F', '\u007F'],
  ['U+0085', '\u0085'],
  ['U+009F', '\u009F'],
  // `\p{Bidi_Control}`
  ['U+061C', '\u061C'],
  ['U+200E', '\u200E'],
  ['U+200F', '\u200F'],
  ['U+202A', '\u202A'],
  ['U+202B', '\u202B'],
  ['U+202C', '\u202C'],
  ['U+202D', '\u202D'],
  ['U+202E', '\u202E'],
  ['U+2066', '\u2066'],
  ['U+2067', '\u2067'],
  ['U+2068', '\u2068'],
  ['U+2069', '\u2069'],
  // 줄·문단 구분자
  ['U+2028', '\u2028'],
  ['U+2029', '\u2029'],
  // 폭 0 서식 문자
  ['U+00AD', '\u00AD'],
  ['U+180E', '\u180E'],
  ['U+200B', '\u200B'],
  ['U+2060', '\u2060'],
  ['U+2061', '\u2061'],
  ['U+2062', '\u2062'],
  ['U+2063', '\u2063'],
  ['U+2064', '\u2064'],
  ['U+FEFF', '\uFEFF'],
  // 한글 채움 문자
  ['U+115F', '\u115F'],
  ['U+1160', '\u1160'],
  ['U+3164', '\u3164'],
  ['U+FFA0', '\uFFA0'],
  // 이름에서만 금지
  ['U+200C', '\u200C'],
  ['U+200D', '\u200D'],
]

const CASES: readonly (readonly [string, string])[] = [
  ['정상 한글 이름', '가람'],
  ...FORBIDDEN_CHARS.flatMap(([label, ch]): (readonly [string, string])[] => [
    [`${label} 앞`, `${ch}가람`],
    [`${label} 가운데`, `가${ch}람`],
    [`${label} 뒤`, `가람${ch}`],
  ]),
  ['채움 문자만(U+3164)', '\u3164'],
  ['채움 문자만(U+3164 ×2)', '\u3164\u3164'],
  ['채움 문자만(U+FFA0)', '\uFFA0'],
  ['40자 이름', '가'.repeat(CHARACTER_NAME_MAX)],
  ['41자 이름', '가'.repeat(CHARACTER_NAME_MAX + 1)],
]

function createAdvances(name: string): boolean {
  const progress: CreateProgress = { step: 'name', collected: {} }
  const decision = decideCreateInput(progress, {
    type: 'session:reply',
    promptId: CREATE_PROMPT_IDS.name,
    value: name,
  })
  return decision.kind === 'advance'
}

function speakerNameAccepted(name: string): boolean {
  return serverEventSchema.safeParse({
    type: 'chat:said',
    channel: 'say',
    speakerCharacterId: 'char-1',
    speakerName: name,
    text: '안녕',
  }).success
}

describe('생성 이름·chat:said.speakerName 판정 일치(안쪽 공백·이어진 결합 문자 제외)', () => {
  it('입력 표는 정상·거부 판정을 모두 포함한다', () => {
    const verdicts = CASES.map(([, name]) => createAdvances(name))
    expect(verdicts).toContain(true)
    expect(verdicts).toContain(false)
  })

  it.each(CASES)('%s: 생성 advance 여부와 speakerName 통과 여부가 같다', (_label, name) => {
    expect(createAdvances(name)).toBe(speakerNameAccepted(name))
  })
})
