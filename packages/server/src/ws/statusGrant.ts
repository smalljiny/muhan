import type { Character } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { CombatRoundReport } from '../combat/index.js'
import type { SpecialAttackResult } from '../combat/specialAttack.js'
import { grantBlind, grantDisease, grantPoison, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { refreshCombatState, type RefreshCombatStateDeps } from './refreshCombatState.js'

/**
 * 특수공격 상태 부여(스펙 §3.4, G2) — 라운드 통지기 0단계(되쓰기 앞)에서 보고서 하나를 받아, 표적이 받은
 * 몬스터 근접의 `specialAttack` 마커(poison·disease·blind)를 라이브 문서 `statusEffects`에 부여한다.
 *
 * - 지속시간은 무기한(`INDEFINITE_UNTIL`, D3). 오라클 `F_SET`은 지속시간이 없고 해독·사망으로만 풀린다.
 *   `interval`은 0이다 — DoT 주기는 health-pulse가 오라클 공식으로 매번 계산한다.
 * - 그 라운드에 사망한 표적은 건너뛴다(D13). 사망 seam이 부활·해제를 끝냈으므로 부여하면 부활한 플레이어가
 *   다시 독에 걸린다. 시전 행동·마커 없음도 아무것도 하지 않는다.
 * - 재부여는 생략한다. 이미 무기한으로 걸린 마커는 다시 세팅하지 않고, 새로 걸 마커가 하나도 없으면 재조립·
 *   등록·마킹을 하지 않는다(`dot.ts` `hasIndefinitePoison`과 대칭).
 * - 부여한 문서로 `refreshCombatState`가 전투상태를 재조립한다(flags 재합성 + carry 보존) — 다음
 *   라운드부터 PBLIND 명중 페널티 등이 걸린다.
 * - 재조립 상태의 hp·mp를 `applyVitals`로 얹은 문서 **하나**를 라이브 레지스트리에 등록하고 같은 문서로
 *   영속 마킹한다(등록·마킹 문서 일치 — 통지기 writeBack·attack.ts와 같은 규칙). 표적이 이번 라운드 되쓰기
 *   대상이 아닐 수도 있어(피해 0 명중) statusEffects 영속을 이 지점이 보장한다.
 *
 * 표적 라이브 엔트리가 없으면 아무것도 하지 않는다(표적이 되쓰기 대상이면 되쓰기 단계가 같은 원인을 로그로
 * 남긴다). 예외 격리는 호출자(통지기 `isolate`) 몫이다.
 */

/** 상태 부여 의존 — 재조립 의존에 라이브 레지스트리·시계·영속 마킹을 더한다. */
export interface StatusGrantDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
}

/** 이미 무기한으로 걸린 상태인가(재부여 생략 판정). */
function isIndefinite(entry: { readonly until: number } | undefined): boolean {
  return entry?.until === INDEFINITE_UNTIL
}

/**
 * 마커별 무기한 부여를 적용한 새 문서. 입력을 변형하지 않는다. 이미 무기한인 마커는 건너뛰므로, 새로 건
 * 마커가 없으면 입력과 같은 참조를 반환한다(호출자의 무변경 판정).
 */
function applyMarkers(character: Character, special: SpecialAttackResult): Character {
  const effects = character.statusEffects
  let next = character
  if (special.poison && !isIndefinite(effects?.poison)) {
    next = grantPoison(next, INDEFINITE_UNTIL, 0)
  }
  if (special.disease && !isIndefinite(effects?.disease)) {
    next = grantDisease(next, INDEFINITE_UNTIL, 0)
  }
  if (special.blind && !isIndefinite(effects?.blind)) {
    next = grantBlind(next, INDEFINITE_UNTIL)
  }
  return next
}

/** 부여할 마커. 근접이 아니거나, 마커가 없거나, 표적이 이번 라운드에 죽었으면 null. */
function grantableSpecial(report: CombatRoundReport): SpecialAttackResult | null {
  if (report.incoming.kind !== 'melee') return null
  const special = report.incoming.outcome.specialAttack
  if (special === null) return null
  if (!special.poison && !special.disease && !special.blind) return null
  if (report.playerDeaths.includes(report.targetId)) return null
  return special
}

/** 라운드 보고서 하나를 받아 표적에게 특수공격 상태를 부여하는 함수를 만든다(통지기 0단계에 꽂는다). */
export function createStatusGrant(deps: StatusGrantDeps): (report: CombatRoundReport) => void {
  return (report) => {
    const special = grantableSpecial(report)
    if (special === null) return
    const live = deps.liveRegistry.get(report.targetId)
    if (live === undefined) return
    const marked = applyMarkers(live.character, special)
    if (marked === live.character) return
    const granted = { ...live, character: marked }
    const state = refreshCombatState(deps, granted, deps.now())
    const persisted =
      state === undefined ? granted.character : applyVitals(granted.character, state)
    deps.liveRegistry.register({ ...live, character: persisted })
    deps.markCharacterDirty(report.targetId, persisted)
  }
}
