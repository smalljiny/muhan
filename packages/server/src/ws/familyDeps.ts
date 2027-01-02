import type { BankLane } from '../bank/bankLane.js'
import type { FamilyStore } from '../family/familyStore.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { ResolveConnection } from './chatSessionState.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createLoggedLane } from './loggedLane.js'
import type { WorldNoticeCooldown } from './worldNoticeCooldown.js'

/**
 * 패거리 명령(`family:*`) 의존 묶음(family-guild-membership 스펙 §3.1).
 *
 * 라이브 registry·송신기·시계·플래그 리졸버·마킹·로거는 시전 deps 인스턴스다(#3). 라우터 모듈을 import하지
 * 않는다(순환 방지, `voteDeps.ts` 선례).
 */
type FamilyCastDeps = Pick<
  CastHandlerDeps,
  'liveRegistry' | 'sendToCharacter' | 'now' | 'resolveActorFlags' | 'markCharacterDirty' | 'logger'
>

interface FamilyItemDeps {
  /** 가입보조금이 빠지는 두목의 마킹 — 받는 사람의 마킹 뒤로 옮긴다(금화 주기 선례). */
  readonly markCharacterDirtyRelocating: MarkCharacterDirty
}

export type FamilyHandlerDeps = FamilyCastDeps &
  FamilyItemDeps & {
    /** 캐릭터의 live 연결 — 패거리누구가 끊긴 사람을 뺄 때 쓴다(W5). */
    readonly resolveConnection: ResolveConnection
    readonly store: FamilyStore
    /**
     * 사람별 직렬 레인. 키는 캐릭터 id다. 패거리말을 뺀 모든 명령이 먼저 들어간다
     * (family-membership-hardening 스펙 §3.6).
     */
    readonly personLane: BankLane
    /** 패거리별 직렬 레인. 키는 거울의 패거리 번호다. 소속이나 공지를 바꾸는 명령만 사람 레인에서 들어온다. */
    readonly lane: BankLane
    /** 신청·허가 시각 — `now`는 월드 틱이라 저장소에 쓰지 못한다(`boardDeps.ts` 선례). */
    readonly nowDate: () => Date
    /** 전체 공지의 대기시간 — 선포, 취소, 수락이 본다(world-notice-cooldown 스펙 §3.1). */
    readonly noticeCooldown: WorldNoticeCooldown
  }

/** 조립이 읽는 라이브 월드 묶음 필드. */
export interface FamilyWiring {
  readonly castDeps: FamilyCastDeps
  readonly itemDeps: FamilyItemDeps
  readonly familyStore?: FamilyStore
}

/** 패거리 명령 묶음을 조립한다. 저장소가 없으면 `undefined`(명령 미등록). */
export function assembleFamilyDeps(
  { castDeps, itemDeps, familyStore }: FamilyWiring,
  resolveConnection: ResolveConnection,
  noticeCooldown: WorldNoticeCooldown,
): FamilyHandlerDeps | undefined {
  if (familyStore === undefined) return undefined
  const { logger } = castDeps
  // 작업 하나의 throw·reject는 레인을 멈추지 않는다.
  const personLane = createLoggedLane(
    logger,
    'family person lane: 패거리 명령이 예상 밖 오류로 끝났다',
  )
  const lane = createLoggedLane(
    logger,
    'family lane: 패거리 작업이 예상 밖 오류로 끝났다',
    'familyId',
  )
  return {
    liveRegistry: castDeps.liveRegistry,
    sendToCharacter: castDeps.sendToCharacter,
    now: castDeps.now,
    resolveActorFlags: castDeps.resolveActorFlags,
    markCharacterDirty: castDeps.markCharacterDirty,
    logger,
    markCharacterDirtyRelocating: itemDeps.markCharacterDirtyRelocating,
    resolveConnection,
    store: familyStore,
    personLane,
    lane,
    nowDate: () => new Date(),
    noticeCooldown,
  }
}
