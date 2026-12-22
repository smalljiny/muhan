import type { GroupNotice } from 'shared'
import { createFollowRegistry, type FollowRegistry } from '../group/followRegistry.js'
import { isolateCall, safeLogError } from './isolate.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import type { SessionEndContext } from './sessionLifecyclePort.js'

/**
 * 추종 저장소 소유와 접속 종료 정리(follow-group-commands 스펙 §3.7, D2·D7) — `createLiveWorldWiring` 결과를 감싸
 * 저장소를 1회 만들어 묶음 필드 `followRegistry`로 내보낸다. 명령·이동·귀환·세션 종료가 같은 참조를 쓴다.
 *
 * 원본 `uninit_ply`(player.c:283-314)는 추종을 정리한 뒤 퇴장 공지(:326-327)를 보낸다. 그래서 이 래퍼는
 * `withWorldNotices`의 **안쪽**에 둔다.
 *
 * 세션 종료 순서:
 * 1. 내부 종료가 라이브 엔트리를 지우므로 떠나는 사람의 이름·PDMINV를 먼저 읽고, 관계를 양방향으로 끊는다.
 * 2. 내부 종료를 부른다. 예외는 그대로 전파한다.
 * 3. 내부가 던져도 남은 사람에게 알린다. `shutdown`은 모든 소켓을 닫는 중이라 알리지 않는다.
 *
 * 유예 안 재연결(rebind)은 세션 종료가 아니라 관계가 남는다. 사망·순간이동도 관계를 건드리지 않는다.
 */
export function withFollowGroups(
  wiring: LiveWorldWiring,
): LiveWorldWiring & { readonly followRegistry: FollowRegistry } {
  const { castDeps, lifecyclePort: innerPort } = wiring
  const followRegistry = createFollowRegistry()
  const logError = safeLogError(castDeps.logger)

  const notify = (recipientId: string, notice: GroupNotice): void => {
    const fields = { characterId: recipientId, kind: notice.kind }
    isolateCall(logError, fields, '접속 종료 추종 통지 송신 실패', () =>
      castDeps.sendToCharacter(recipientId, { type: 'group:notice', notice }),
    )
  }

  const onSessionEnd = (ctx: SessionEndContext): void => {
    const leaving = castDeps.liveRegistry.get(ctx.characterId)?.character
    const { leaderId, followerIds } = followRegistry.release(ctx.characterId)
    try {
      innerPort.onSessionEnd(ctx)
    } finally {
      if (ctx.reason !== 'shutdown' && leaving !== undefined) {
        const { name } = leaving
        // player.c:286 — 대장이 PDMINV여도 알린다. 원본 `%s`라 이름을 가리지 않는다.
        for (const followerId of followerIds) notify(followerId, { kind: 'leaderLeft', name })
        // player.c:311-313
        if (leaderId !== undefined && leaving.dmInvisible !== true) {
          notify(leaderId, { kind: 'followerLeft', name })
        }
      }
    }
  }

  return { ...wiring, followRegistry, lifecyclePort: { onSessionEnd } }
}
