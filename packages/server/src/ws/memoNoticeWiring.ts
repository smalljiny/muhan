import type { ServerEvent } from 'shared'
import { toMemoView } from '../memo/memoService.js'
import type { MemoStore } from '../memo/memoStore.js'
import { safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 접속 메모 전달(offline-memo-notes D7, 스펙 §3.4) — 원본 `init_ply`(`player.c:243-248`)가 접속 때 메모
 * 파일을 통째로 보여 주고 지우던 것을 옮긴다. 호출 시점과 편지 알림과의 순서는 `mailNoticeWiring.ts`가 정한다.
 *
 * - 남긴 순 목록을 `memo:delivered` 한 건으로 보낸 뒤 **보낸 `_id`만** 지운다. 조회 뒤 들어온 메모는 남는다.
 * - 조회가 풀린 때 같은 배치가 아니면 보내지도 지우지도 않는다 — 다음 배치가 다시 전달한다.
 * - 송신이 던지거나 true를 돌려주지 않으면(소켓 없음 등) 지우지 않는다. link-dead 유예 동안은 라이브 엔트리가 남아
 *   배치 판정만으로는 끊긴 연결을 가르지 못한다. 그래서 전달은 최소 한 번이다(드물게 중복).
 * - 알려진 한계: 소켓이 닫히는 중이거나 송신 버퍼 상한을 넘어 `safeSend`가 버린 이벤트는 알 수 없어 지운다.
 */

/** 메모 전달이 쓰는 의존. */
export interface MemoDeliveryDeps {
  readonly store: Pick<MemoStore, 'listForRecipient' | 'deleteDelivered'>
  /** 소켓에 넘겼으면 true. 묶음의 타입은 void라 결과를 `unknown`으로 받고, true가 아니면 못 보낸 것으로 본다. */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => unknown
  readonly logger: IsolateLogger
}

/**
 * 받는 사람의 메모를 한 번에 보내고 지운다. 동기 throw도 reject도 기록만 하고 밖으로 내지 않으므로
 * 호출자는 결과와 무관하게 다음 단계를 이을 수 있다. 로그에는 본문을 싣지 않는다.
 */
export async function deliverMemos(
  deps: MemoDeliveryDeps,
  characterId: string,
  isCurrentBatch: () => boolean,
): Promise<void> {
  const { store, sendToCharacter, logger } = deps
  try {
    const docs = await store.listForRecipient(characterId)
    if (docs.length === 0 || !isCurrentBatch()) return
    const sent = sendToCharacter(characterId, {
      type: 'memo:delivered',
      memos: docs.map(toMemoView),
    })
    if (sent !== true) return
    await store.deleteDelivered(
      characterId,
      docs.map((doc) => doc._id),
    )
  } catch (err) {
    safeLogError(logger)({ err, characterId }, '메모 전달 실패')
  }
}
