/**
 * 매혹 목록(charm list) 순수 연산 — 원본 `add_charm_crt`·`is_charm_crt`·`del_charm_crt`의 이식이다.
 *
 * 목록은 플레이어 전투상태(`PlayerCombatState.charmList`)에 세션 단위로 들고, 몬스터 이름을 키로 쓴다.
 * 세 연산 모두 입력 배열을 변형하지 않는다 — 추가·제거는 언제나 새 배열을 돌려주고, 호출부가 등록
 * 전투상태 필드에 재대입한다(가변 carve-out은 필드 재대입까지만이다).
 */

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
