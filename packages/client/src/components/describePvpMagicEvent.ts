// 공격 주문·디버프 PvP 통지(magic:pvpReceived·magic:pvpObserved·magic:debuffReceived)의 문구
// (pvp-spell-debuff-opening 스펙 §3.7, D18). describeEvent.ts가 상한에 가까워 따로 둔다.
// magic:* 이벤트 관례대로 오라클 원문 문장을 쓴다(근접 PvP의 `[전투]` 요약 관례는 쓰지 않는다).
// 변환 규칙은 디버프 문구(describeEvent.ts 머리말)와 같다 — 원문의 `\n` 조각은 앞뒤 공백을 다듬어 공백 하나로
// 잇고, `%M`은 이름, 이름 바로 뒤 조사 `이`·`을`은 받침에 맞춰 `이/가`·`을/를`에서 고른다. 그 밖 낱말·띄어쓰기·마침표는
// 원문 그대로다. 시전자가 투명(actor: null)이면 주어를 `누군가가`로 쓴다(magic:received 선례, #229 D20).
// - magic:pvpReceived: `<시전자>이/가 <주문> 주술로 당신에게 <N>만큼의 피해를 주었습니다.` (magic1.c:1249-1250)
// - magic:pvpObserved: `<시전자>이/가 <주문> 주문을 <대상>에게 외웁니다.` (magic1.c:1138-1139),
//   died면 `<시전자>이/가 <대상>을/를 죽여버렸습니다.`를 잇는다(magic1.c:1259-1260)
// - magic:debuffReceived: effect별 대상 문구 원문, 반탄은 이혼대법만(magic8.c:754). 백치술은 손실량 문장
//   (magic7.c:516)을 잇는다. 반탄 원문이 없는 effect의 resisted:true(스키마 refine이 막는다)는 원시 JSON이다.
// 세 이벤트 모두 방 상태를 고치지 않는다 — 피해자 퇴장은 뒤이어 오는 presence·world:room이 반영한다.
import { withJosa } from 'shared/naming'
import type { DebuffEffectKind, ServerEvent } from 'shared/protocol'

type DebuffReceivedEvent = Extract<ServerEvent, { type: 'magic:debuffReceived' }>
type PvpActor = DebuffReceivedEvent['actor']

// 대상 문구의 적용·반탄 원문 — 인자는 주어(조사 포함)다. resisted가 null이면 반탄 원문이 없다.
// 효과별 Record라 효과 종류가 늘면 키 누락이 컴파일 오류로 드러난다.
export const DEBUFF_RECEIVED_TEXT: Readonly<
  Record<
    DebuffEffectKind,
    {
      readonly applied: (subject: string) => string
      readonly resisted: ((subject: string) => string) | null
    }
  >
> = {
  // magic3.c:799
  befuddle: {
    applied: (s) =>
      joinSentences([
        `${s} 흑기를 땅에 꼿으며 혼동술의 일종인 흑안법을 당신에게 걸었습니다.`,
        '주술을 걸자 갑자기 흑기에서 검은기류가 피어올라 당신의 정신을 혼수상태에 빠뜨립니다.',
      ]),
    resisted: null,
  },
  // magic8.c:280
  blind: {
    applied: (s) =>
      joinSentences([
        `${s} 손가락을 당신의 눈을 향하고서 실명 주문를 외웁니다.`,
        '검은안개같은 기운이 손가락에서 나와 당신의 눈을 찌르자 괴성을 지릅니다. 악~~ 내눈..',
        '당신의 앞이 눈이 감겨서 보이질 않습니다.',
      ]),
    resisted: null,
  },
  // magic8.c:412
  fear: {
    applied: (s) =>
      joinSentences([
        `${s} 당신에게 지옥구슬을 던졌습니다.`,
        '갑자기 당신이 무서워하던 것들이 나타나 당신을 둘러쌉니다.',
        '"악~~~ 저리가~~" 당신은 괴성을 지르며 공포에 떨기 시작합니다.',
      ]),
    resisted: null,
  },
  // magic8.c:545
  silence: {
    applied: (s) =>
      joinSentences([
        `${s} 잽싸게 쫓아와 당신의 목을 치면서 봉합구 주문을 외웁니다.`,
        '당신은 입을 벌려 말을 하려 하지만 목소리가 들이지 않습니다.',
      ]),
    resisted: null,
  },
  // 적용 magic8.c:764, 반탄 magic8.c:754
  charm: {
    applied: (s) =>
      joinSentences([
        `${s} 당신에게 거울을 비추며 이혼대법을 겁니다.`,
        '괜히 기분이 좋아지면서 맞아도 황홀한 기분이 듭니다. 나 좀 때려줘..',
      ]),
    resisted: (s) => `${s} 당신에게 이혼대법을 걸으려 합니다.`,
  },
  // magic7.c:514 — 손실량 문장(magic7.c:516)은 describeDebuffReceived가 잇는다.
  drainExp: {
    applied: (s) =>
      joinSentences([
        `${s} 당신에게 백치술의 주문을 외웁니다.`,
        '당신은 갑자기 멍청해지면서 지금까지 싸워왔던 경험들이 생각나지 않습니다.',
        '!!악~~~ 경험치가 얼마인지도 모르겠다.!!',
      ]),
    resisted: null,
  },
}

/** 주문 PvP 통지면 문구 한 줄, 아니면 undefined. */
export function describePvpMagicEvent(event: ServerEvent): string | undefined {
  if (event.type === 'magic:pvpReceived') {
    return `${actorSubject(event.actor)} ${event.spellName} 주술로 당신에게 ${event.damage}만큼의 피해를 주었습니다.`
  }
  if (event.type === 'magic:pvpObserved') {
    const actor = event.actor.name
    const target = event.target.name
    return joinSentences([
      `${withJosa(actor, '이/가')} ${event.spellName} 주문을 ${target}에게 외웁니다.`,
      event.died
        ? `${withJosa(actor, '이/가')} ${withJosa(target, '을/를')} 죽여버렸습니다.`
        : null,
    ])
  }
  if (event.type === 'magic:debuffReceived') {
    return describeDebuffReceived(event)
  }
  return undefined
}

function describeDebuffReceived(event: DebuffReceivedEvent): string {
  const entry = DEBUFF_RECEIVED_TEXT[event.effect]
  const text = event.resisted ? entry.resisted : entry.applied
  if (text === null) return JSON.stringify(event)
  const lossSentence =
    event.expLoss === undefined ? null : `당신은 ${event.expLoss}만큼의 경험들이 생각나지 않습니다.`
  return joinSentences([text(actorSubject(event.actor)), lossSentence])
}

// 피해자 통지의 주어 — null이면 시전자가 수신자에게 투명하다는 뜻이라 `누군가가`로 쓴다.
function actorSubject(actor: PvpActor): string {
  return actor === null ? '누군가가' : withJosa(actor.name, '이/가')
}

// 여러 문장을 공백 하나로 이어 한 줄로 만든다(null은 건너뛴다).
function joinSentences(sentences: readonly (string | null)[]): string {
  return sentences.filter((s): s is string => s !== null).join(' ')
}
