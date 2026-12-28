import { isolateCall, type SafeLogError } from './isolate.js'

/** 사망 seam(`assembleDeathSeams.ts`)의 단계 격리 — 단계 이름, 로그에 싣는 사망 지점, 격리 함수. */

/** seam별로 격리하는 단계 이름(I5 로그의 `step`) — 파일 상단 각 절의 격리 대상 목록과 같다. */
interface DeathSteps {
  readonly fireCreatureDeath:
    | 'applyKillQuest'
    | 'register'
    | 'syncCombatAlignment'
    | 'syncCombatProficiency'
    | 'markCharacterDirty'
    | 'onCreatureDeathAwards'
    | 'placeDrops'
    | 'onCreatureDeath'
  readonly firePlayerDeath:
    | 'prepareDeathDrops'
    | 'assembleRevivedCombat'
    | 'placeDeathDrops'
    | 'onRoomLeft'
    | 'onRoomEntered'
    | 'markCharacterDirty'
    | 'markObjectDirty'
    | 'markObjectDeleted'
}

/**
 * 격리 로그에 싣는 사망 지점(I5) — 어느 seam인지와 식별자. `seam`은 메시지 접두사로만 쓰고, 나머지
 * 필드가 단계 이름·예외와 함께 로그 context 한 건으로 남는다. 몬스터 사망은 `creatureInstanceId`(기여자
 * 단위 단계면 `characterId`도), 플레이어 사망은 `characterId`(objects 문서 단위 마킹이면 `objectId`도)를 싣는다.
 * `roomId`는 사망한 방이다.
 */
type StepSite =
  | {
      readonly seam: 'fireCreatureDeath'
      readonly creatureInstanceId: string
      readonly roomId: number
      readonly characterId?: string
    }
  | {
      readonly seam: 'firePlayerDeath'
      readonly characterId: string
      readonly roomId: number
      readonly objectId?: string
      /** PvP 사망(`firePvpDeath`)이면 처치자 캐릭터 id. */
      readonly killerId?: string
    }

export type CreatureStepSite = Extract<StepSite, { readonly seam: 'fireCreatureDeath' }>
export type PlayerStepSite = Extract<StepSite, { readonly seam: 'firePlayerDeath' }>

/**
 * 사망 seam 확정 단계의 외부 호출 하나를 격리한다(#197 스펙 §3.2-3). 던지면 `{ err, step, ...식별자 }`
 * 로그 1건을 남기고 삼켜 다음 단계가 계속 실행되게 한다(I5). 격리 자체는 공용 `isolateCall`이 한다.
 *
 * @returns `work`가 끝까지 실행됐으면 `true`, 던져서 삼켰으면 `false`.
 */
export function isolateStep<S extends StepSite>(
  logError: SafeLogError,
  site: S,
  step: DeathSteps[S['seam']],
  work: () => void,
): boolean {
  const { seam, ...fields } = site
  return isolateCall(
    logError,
    { step, ...fields },
    `${seam}: 단계 실패(${step}) — 나머지 단계를 계속한다`,
    work,
  )
}
