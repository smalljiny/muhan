/**
 * 매혹 목록(charm list) 순수 연산 — 원본 `add_charm_crt`·`is_charm_crt`·`del_charm_crt`의 이식이다.
 *
 * 목록은 플레이어 전투상태(`PlayerCombatState.charmList`)에 세션 단위로 들고, 몬스터 이름을 키로 쓴다.
 * 어떤 연산도 입력 배열을 변형하지 않는다 — 추가·제거는 언제나 새 배열을 돌려주고, 호출부(또는 처치 정리
 * 헬퍼 `forgetCharmOnKill`)가 등록 전투상태 필드에 재대입한다(가변 carve-out은 필드 재대입까지만이다).
 *
 * 플레이어 매혹(스펙 D12)은 몬스터 이름 목록과 분리한다. 원본 `is_charm_crt`·`add_charm_crt`·`del_charm_crt`
 * (creature.c:715-800)의 목록은 "매혹한 사람이 매혹당한 사람을 담는" 방향이다 — 이혼대법 시전자의
 * `charmedPlayers`에 피해자 characterId가 들어가고, 피해자는 매혹 만료 시각 `charmedUntil`(원본 PCHARM·
 * `LT_CHRMD`)을 든다. 거부 판정은 "공격자가 매혹돼 있고 피해자가 공격자를 매혹했는가"다.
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

/**
 * 플레이어 매혹 거부 판정 — 공격자가 매혹 중(`charmedUntil >= now`, 원본 F_ISSET(PCHARM))이고 피해자가
 * 공격자를 매혹한 사람(피해자 `charmedPlayers`에 공격자 id, 원본 `is_charm_crt(공격자 이름, 피해자)`)이면 참.
 * 근접 command5.c:121-128, 공격 주문 magic1.c:1080-1084. `charmedUntil = 0`은 매혹 아님이다.
 */
export function isPlayerCharmRefused(
  attacker: Pick<PlayerCombatState, 'charmedUntil' | 'characterId'>,
  victim: Pick<PlayerCombatState, 'charmedPlayers'>,
  now: number,
): boolean {
  if (attacker.charmedUntil === 0 || attacker.charmedUntil < now) return false
  return isCharmed(victim.charmedPlayers, attacker.characterId)
}

/**
 * 매혹한 사람 목록에 characterId를 중복 없이 끝에 더한 새 배열 — 원본 `add_charm_crt`.
 * 원본은 목록 머리에 넣지만(creature.c:766-767) 중복이 없어 판정·삭제 결과가 같으므로 끝에 붙인다.
 */
export function addPlayerCharm(list: readonly string[], characterId: string): readonly string[] {
  return addCharm(list, characterId)
}

/** 매혹한 사람 목록에서 첫 일치 하나를 뺀 새 배열 — 원본 `del_charm_crt`. */
export function removePlayerCharm(list: readonly string[], characterId: string): readonly string[] {
  return removeCharm(list, characterId)
}
