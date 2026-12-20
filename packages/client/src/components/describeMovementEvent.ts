// 귀환·경계 본인·관찰자 이벤트의 로그 한 행 문구를 만드는 순수 함수(movement-command-extensions 스펙 §3.7,
// OQ2). describeEvent.ts가 800줄 상한에 가까워 describeDoorEvent 선례대로 이 모듈로 뺐다. describeEvent는
// 위임만 한다. 거부(전투 중·이미 광장·경계 중·대기 등)는 이 이벤트가 아니라 error{rule_rejected, 원문}로 온다.
// 눌러는 성공 이벤트가 없다(D1).
//
// world:recalled(본인 귀환): 원문은 박탈 문구 끝에 줄바꿈이 있지만 로그 한 행이라 공백 하나로 잇는다(world:hid 선례).
// - 도력 박탈 `당신이 귀환하려하자 흑암의 세력이 당신의 도력을 뺏습니다. 당신이 "귀환!"이라고 외치자 …`
// - 박탈 없음 `당신이 "귀환!"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다.`
// world:recallObserved(출발·도착 방 관찰): `%M`은 "님"을 붙인다.
// - vanished `<actor>님이 갑자기 사라집니다!` / appeared `<actor>님이 갑자기 자욱한 연기와 함께 나타났습니다!`
// world:prepared(본인 경계) `당신은 이제부터 함정이 있나 살펴보며 갑니다.`
// world:prepareObserved(관찰) `<actor>님이 함정을 조심하며 갑니다.`
import type { ServerEvent } from 'shared/protocol'

type RecallObservedEvent = Extract<ServerEvent, { type: 'world:recallObserved' }>

const RECALL_DRAIN_TEXT = '당신이 귀환하려하자 흑암의 세력이 당신의 도력을 뺏습니다.'
const RECALL_TEXT = '당신이 "귀환!"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다.'
const PREPARED_TEXT = '당신은 이제부터 함정이 있나 살펴보며 갑니다.'

const RECALL_OBSERVED_VERB: Readonly<Record<RecallObservedEvent['phase'], string>> = {
  vanished: '갑자기 사라집니다!',
  appeared: '갑자기 자욱한 연기와 함께 나타났습니다!',
}

/** 귀환·경계 이벤트면 표시 문구, 아니면 undefined. */
export function describeMovementEvent(event: ServerEvent): string | undefined {
  if (event.type === 'world:recalled') {
    return event.mpDrained ? `${RECALL_DRAIN_TEXT} ${RECALL_TEXT}` : RECALL_TEXT
  }
  if (event.type === 'world:recallObserved') {
    return `${event.actor.name}님이 ${RECALL_OBSERVED_VERB[event.phase]}`
  }
  if (event.type === 'world:prepared') return PREPARED_TEXT
  if (event.type === 'world:prepareObserved') {
    return `${event.actor.name}님이 함정을 조심하며 갑니다.`
  }
  return undefined
}
