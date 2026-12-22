import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { VoteStore } from '../repo/voteRepository.js'
import type { VoteServiceDeps } from '../vote/voteService.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 투표 명령 의존 묶음(vote-booth-ballot 스펙 §3.5.4, D17).
 *
 * - 라이브 registry·송신기·로거는 시전 deps 인스턴스다(#3). 비동기 결과는 `sendToCharacter`로 보낸다.
 * - `lane`은 조립 때 한 번 만든 투표 전용 직렬 레인이다 — 열기와 확정이 나눠 써 한 캐릭터의 순서를 지킨다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `fingerDeps.ts` 선례).
 */
type VoteCastDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'sendToCharacter' | 'logger'>

export type VoteHandlerDeps = VoteCastDeps & VoteServiceDeps & { readonly lane: BankLane }

/** 투표 명령 묶음을 조립한다. 저장소가 없으면 `undefined`(명령 미등록). */
export function assembleVoteDeps(
  castDeps: VoteCastDeps,
  store: VoteStore | undefined,
  resolveRoomById: VoteServiceDeps['resolveRoomById'],
): VoteHandlerDeps | undefined {
  if (store === undefined) return undefined
  const { liveRegistry, sendToCharacter, logger } = castDeps
  // 작업 하나의 throw·reject는 레인을 멈추지 않는다 — 행위자 id만 남긴다(투표 내용은 싣지 않는다).
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'vote lane: 투표 작업이 예상 밖 오류로 끝났다')
    },
  })
  return { liveRegistry, sendToCharacter, logger, resolveRoomById, store, lane }
}
