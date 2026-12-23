import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { HouseDirectory } from '../house/houseDirectory.js'
import type { HouseInviteStore } from '../repo/houseRepository.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

type HouseCastDeps = Pick<
  CastHandlerDeps,
  'liveRegistry' | 'resolveRoom' | 'sendToCharacter' | 'logger'
>
type InviteDirectory = Pick<HouseDirectory, 'houseIdOf' | 'invitesOf' | 'replaceInvites'>

/** 초대 명령 의존 묶음(private-house-invite 스펙 §3.4). 라우터 모듈을 import하지 않는다(순환 방지). */
export type HouseHandlerDeps = HouseCastDeps & {
  /** 사유지 게이트가 보는 것과 같은 표. */
  readonly directory: InviteDirectory
  readonly store: HouseInviteStore
  /** 키가 집 번호인 직렬 레인 — 한 집의 명단을 고치는 명령이 하나씩 돈다. */
  readonly lane: BankLane
  readonly nowDate: () => Date
}

/** 초대 명령 묶음을 조립한다. 표나 명단 저장소가 없으면 `undefined`(명령 미등록). */
export function assembleHouseDeps(
  { liveRegistry, resolveRoom, sendToCharacter, logger }: HouseCastDeps,
  directory: InviteDirectory | undefined,
  store: HouseInviteStore | undefined,
): HouseHandlerDeps | undefined {
  if (directory === undefined || store === undefined) return undefined
  const lane = createBankLane({
    onTaskError: (err, houseId) => {
      logger.error({ err, houseId }, 'house lane: 초대 작업이 예상 밖 오류로 끝났다')
    },
  })
  return {
    liveRegistry,
    resolveRoom,
    sendToCharacter,
    logger,
    directory,
    store,
    lane,
    nowDate: () => new Date(),
  }
}
