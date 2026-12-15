import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { spellCooldownSeconds } from '../magic/castCooldown.js'

/** 대기시간 기록 의존 — 반영 뒤 등록 상태 조회. */
export interface StampSpellCooldownDeps {
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
}

/**
 * 시전 성공 대기시간 기록 — 등록 상태에 `nextCastAt = now + spellCooldownSeconds(class)`를 쓴다(magic1.c:103-112,
 * 원본은 주문 함수가 0이 아닌 값을 돌려줄 때만 `lasttime[LT_SPELL]`을 건다). 대기시간은 비영속이다(D6).
 *
 * ## 규칙 — 실행기는 succeeded를 돌려주고, CAST 래퍼가 대기시간을 쓴다
 * 게이트 뒤 실행기(`handlers/executeOffensiveSpell.ts` 등)는 효과 성공 여부(`succeeded`)만 돌려주고 대기시간을
 * 건드리지 않는다. CAST 래퍼가 `succeeded`일 때 반영이 끝난 등록 상태에 이 함수로 대기시간을 쓴다. 공격·지원·
 * 버프·디버프 4계열 모두 이 규칙을 따른다. 아이템 사용 명령 중 마셔·읽어는 시전 대기를 걸지 않는다(읽어는 별도
 * 읽기 대기). zap은 같은 `nextCastAt`을 쓰지만 이 함수를 부르지 않는다 — 원본은 효과 성공과 무관하게 실행 전에
 * 직업 무관 고정 3초를 걸고(magic1.c:758-759), 미등록이면 조립·등록한 뒤 쓴다(`handlers/itemUseZap.ts`
 * `stampZapCooldown`).
 *
 * 등록 상태는 호출 시점에 **다시 읽는다** — 반영 중 재조립(`refreshCombatState`)이나 사망 seam이 등록 객체를
 * 교체했을 수 있다. 재조립은 `toCarry`로 nextCastAt을 이어 나르므로 재조립 앞·뒤 어느 시점에 써도 결과가
 * 같다. 미등록이면 실행에 쓴 `executed`에 써서 대기시간이 우회되지 않게 한다. 간격은 `executed.class`로 정한다.
 *
 * ## in-place carve-out
 * 등록 전투상태의 `nextCastAt` 직접 쓰기는 combat carve-out이다(레지스트리가 참조를 보유한다).
 */
export function stampSpellCooldown(
  deps: StampSpellCooldownDeps,
  casterId: string,
  executed: PlayerCombatState,
  now: number,
): void {
  const registeredState = deps.combatRegistry.get(casterId) ?? executed
  registeredState.nextCastAt = now + spellCooldownSeconds(executed.class)
}
