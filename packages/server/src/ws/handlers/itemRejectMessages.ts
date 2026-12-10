/**
 * 아이템 명령 거부 문구 중 **여러 핸들러가 같은 게이트 키로 공유하는** 오라클 원문(command2.c)과 공유 내부 오류 문구.
 *
 * 같은 게이트 키라도 오라클 경로가 다르면 문구가 다르다 — 넣기(`drop` 2인자)와 꺼내기(`get` 2인자)의 컨테이너
 * 게이트가 그렇다. 그래서 경로별 표로 나누고, 단일·`모두` 핸들러가 같은 표를 펼쳐 쓴다. 한 핸들러에만 있는
 * 문구는 그 핸들러에 둔다.
 */

/** 컨테이너 지목 게이트 키(`resolvePutContainer`·`resolveTakeContainer` 공통). */
type ContainerGateKind = 'container-not-found' | 'not-container'

/** 넣기(단일·`모두`) 컨테이너 게이트 — 오라클 `drop` 2인자 분기. */
export const PUT_CONTAINER_REJECT_MESSAGES: Readonly<Record<ContainerGateKind, string>> = {
  // command2.c:1368
  'container-not-found': '그런 물건은 없습니다.',
  // command2.c:1373
  'not-container': '그것은 담을수 있는것이 아닙니다.',
}

/** 꺼내기(단일·`모두`) 컨테이너 게이트 — 오라클 `get` 2인자 분기. */
export const TAKE_CONTAINER_REJECT_MESSAGES: Readonly<Record<ContainerGateKind, string>> = {
  // command2.c:841
  'container-not-found': '그런것은 보이지 않습니다.',
  // command2.c:846
  'not-container': '그것은 담는 종류가 아닙니다.',
}

/** 임무·이벤트 아이템 게이트 — 버리기(1306·1310)와 넣기(1400·1404)가 같은 원문이다. */
export const QUEST_EVENT_REJECT_MESSAGES: Readonly<Record<'quest' | 'event', string>> = {
  // command2.c:1306·1400
  quest: '임무 아이템은 버리지 못합니다.',
  // command2.c:1310·1404
  event: '이벤트 아이템은 버리지 못합니다.',
}

/** 넣은 새 컨테이너 문서가 저장 스키마 밖일 때의 `error{internal}` 문구 — 포트 전용, 단일·`모두` 넣기 공유. */
export const PUT_STORE_FAILED_MESSAGE = '넣은 물건을 컨테이너에 담을 수 없습니다'
