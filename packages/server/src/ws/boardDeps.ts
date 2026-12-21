import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { BoardStore } from '../board/boardStore.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 게시판 명령 의존 묶음(room-bulletin-boards 계획 Story 5, `mailDeps.ts` 관례).
 *
 * - 라이브 registry·방 리졸버·flags·이름 리졸버·송신기·로거는 시전 deps 인스턴스다(#3). 비동기 결과는
 *   `sendToCharacter`로, 관찰자 통지는 `sendToRoom`으로 보낸다.
 * - `store`는 라이브 월드 묶음의 `boardStore` 그대로다.
 * - `lane`은 조립 때 한 번 만든 게시판 전용 직렬 레인이다 — 은행 레인(`createBankLane`)을 재사용하되
 *   인스턴스는 따로 둔다(계획 "스펙과 다르게 판단한 점" 4). 명령 경로와 `봐` 분기가 같은 인스턴스를 쓴다.
 * - `nowDate`는 글 올린 시각이다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */
export type BoardHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'resolveActorFlags'
  | 'resolveCharacterName'
  | 'sendToRoom'
  | 'sendToCharacter'
  | 'logger'
> & {
  readonly store: BoardStore
  readonly lane: BankLane
  readonly nowDate: () => Date
}

/** 게시판 명령 묶음을 조립한다. 저장소가 없으면 `undefined`(게시판 명령 미등록). */
export function assembleBoardDeps(
  castDeps: CastHandlerDeps,
  store: BoardStore | undefined,
): BoardHandlerDeps | undefined {
  if (store === undefined) return undefined
  const { logger } = castDeps
  // 작업 하나의 throw·reject는 레인을 멈추지 않는다 — 흔적만 남긴다(글 본문은 싣지 않는다).
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'board lane: 게시판 작업이 예상 밖 오류로 끝났다')
    },
  })
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveActorFlags: castDeps.resolveActorFlags,
    resolveCharacterName: castDeps.resolveCharacterName,
    sendToRoom: castDeps.sendToRoom,
    sendToCharacter: castDeps.sendToCharacter,
    logger,
    store,
    lane,
    nowDate: () => new Date(),
  }
}
