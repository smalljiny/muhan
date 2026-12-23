import { withFamilyEntry } from './familyEntryWiring.js'
import { withFollowGroups } from './followGroupWiring.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { withMailNotice } from './mailNoticeWiring.js'
import { withWorldNotices } from './worldNoticeWiring.js'

/**
 * 접속 처리의 조립(ws-plugin-split 스펙 §3.2) — `createLiveWorldWiring` 결과의 라이브 배치(`entry.place`)와 세션
 * 종결(`lifecyclePort.onSessionEnd`)을 감싸는 순서를 이 함수 하나가 정한다. 감싸개마다 안쪽을 먼저 부른 뒤
 * 자기 알림을 보내므로, 동기로 보내는 알림은 안쪽 것이 먼저 나간다.
 *
 * 안쪽부터:
 * 1. 추종·그룹(`withFollowGroups`) — 원본 `uninit_ply`는 추종을 정리한 뒤(`player.c:283-314`) 퇴장을 공지한다
 *    (`:326-327`). 그래서 공지보다 안쪽이다.
 * 2. 입장·퇴장 공지(`withWorldNotices`) — 원본 `init_ply`는 입장 공지(`player.c:87-88`)를 메모·편지보다 먼저 보낸다.
 *    공지는 배치 안에서 동기로 나간다.
 * 3. 패거리(`withFamilyEntry`) — 배치와 같은 동기 구간에서 소속을 미확인으로 표시하고, 정리와 패거리 공지는 배치
 *    뒤 비동기로 한다. 그래서 이 자리가 메모·편지 알림과의 순서를 정하지는 않는다.
 * 4. 메모·편지(`withMailNotice`) — 원본은 메모(`player.c:243-248`) 다음에 편지(`:251-253`)를 알린다. 둘의 순서는
 *    이 감싸개가 안에서 지킨다.
 */
export function withEntryWirings(wiring: LiveWorldWiring): LiveWorldWiring {
  const withFollow = withFollowGroups(wiring)
  const withNotices = withWorldNotices(withFollow)
  const withFamily = withFamilyEntry(withNotices)
  return withMailNotice(withFamily)
}
