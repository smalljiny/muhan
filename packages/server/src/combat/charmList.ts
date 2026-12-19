/**
 * 매혹 목록(charm list) 순수 연산 — 원본 `add_charm_crt`·`is_charm_crt`·`del_charm_crt`의 이식이다.
 *
 * 목록은 플레이어 전투상태(`PlayerCombatState.charmList`)에 세션 단위로 들고, 몬스터 이름을 키로 쓴다.
 * 어떤 연산도 입력 배열을 변형하지 않는다 — 추가·제거는 언제나 새 배열을 돌려주고, 호출부(또는 처치 정리
 * 헬퍼 `forgetCharmOnKill`)가 등록 전투상태 필드에 재대입한다(가변 carve-out은 필드 재대입까지만이다).
 */
import type { CreatureInstance } from 'shared'
import type { PlayerCombatState } from './playerState.js'

/** 이름이 없을 때만 끝에 추가한다. 이미 있으면 내용이 같은 새 배열을 돌려준다. */
export function addCharm(list: readonly string[], name: string): readonly string[] {
  return list.includes(name) ? [...list] : [...list, name]
}

/** 목록에 이름이 있는지 판정한다. */
export function isCharmed(list: readonly string[], name: string): boolean {
  return list.includes(name)
}

/** 첫 일치 하나만 제거한 새 배열을 돌려준다. 없으면 내용이 같은 새 배열이다. */
export function removeCharm(list: readonly string[], name: string): readonly string[] {
  const index = list.indexOf(name)
  const next = [...list]
  if (index >= 0) next.splice(index, 1)
  return next
}

/**
 * 몬스터 처치 시 처치자 목록에서 그 이름 하나를 지운다 — 원본 `creature.c` die()의 `del_charm_crt`.
 * 처치자를 아는 처치 지점(반격·오프너·공격 주문)이 등록 전투상태를 넘긴다. 필드 재대입만 한다.
 */
export function forgetCharmOnKill(
  killer: Pick<PlayerCombatState, 'charmList'>,
  dead: Pick<CreatureInstance, 'name'>,
): void {
  killer.charmList = removeCharm(killer.charmList, dead.name)
}
