import type { Character, Realm } from 'shared'

/**
 * realmGrowth.ts — realm 숙련 성장량 공식 realmGrowthAmount(magic1.c:1122-1130, A6 §5)와
 * 그 성장량을 캐릭터 문서에 반영하는 applyRealmGrowth(#122 D13).
 *
 * 공격 주문으로 **몬스터(비-PLAYER)**에게 피해를 주면 시전자의 realm 숙련 경험치가 준 피해 비율만큼
 * 자란다. 오라클(magic1.c:1122-1130):
 *
 * ```
 * m = MIN(crt_ptr->hpcur, dmg);                                  // 저항 後·차감 前 오버킬 캡
 * addrealm = (m * crt_ptr->experience) / MAX(1, crt_ptr->hpmax); // 정수 버림
 * addrealm = MIN(addrealm, crt_ptr->experience);                 // 몬스터 exp 캡
 * if(crt_ptr->type != PLAYER) ply_ptr->realm[osp->realm-1] += addrealm;   // PvP는 성장 없음
 * ```
 *
 * ## combat exp 분배와 동형(A6 §5·§7) — delta만 반환(deathDistribution 선례 충실)
 * deathDistribution의 기여자 exp `expdiv = trunc(exp*dmg/MAX(hpmax,1))` 캡 exp와 **동일 base 공식**이다
 * (그룹킬 `+exp/10` 항은 realm 성장에 대응물이 없다 — base expdiv에만 동형). m=피해(기여), exp=몬스터
 * experience, hpmax=몬스터 최대 hp. deathDistribution이 exp delta(number)만 반환하듯 이 함수도 성장량
 * 스칼라만 반환한다 — PvE 가드(`crt->type != PLAYER`)는 호출자(offensiveSpell hook), realm 슬롯 적용
 * (`realm[osp.realm-1] += growth`)은 아래 `applyRealmGrowth`, 저장 마킹은 시전 핸들러 담당이다.
 *
 * @param m     준 피해(저항 後·오버킬 캡, offensiveSpell의 m=MIN(hpBefore,dmg)).
 * @param exp   대상 몬스터 experience(성장 상한 겸 비례 상수).
 * @param hpmax 대상 몬스터 최대 hp(분모, MAX(1,hpmax) 0가드).
 * @returns     이번 피해로 얻는 realm 숙련 경험치 성장량.
 */
export function realmGrowthAmount(m: number, exp: number, hpmax: number): number {
  return Math.min(Math.trunc((m * exp) / Math.max(1, hpmax)), exp)
}

/**
 * 성장량을 캐릭터 문서의 `realm[realm-1]` 슬롯에 더한 **새 문서**를 돌려준다(magic1.c:1128의
 * `ply_ptr->realm[osp->realm-1] += addrealm`을 불변 갱신으로 옮긴 것, #122 D13).
 *
 * 입력 문서와 그 realm 튜플은 변형하지 않는다 — 새 튜플을 만든 새 문서를 반환한다. growth가 0이면
 * 같은 문서 참조를 그대로 돌려준다. 호출부는 참조 동일성으로 "바뀐 것이 없음"을 판정해 저장 마킹·
 * 전투상태 재조립을 건너뛸 수 있다. 성장 대상 판정(몬스터 대상 명중만)은 호출부 책임이다.
 *
 * @param character 시전자 캐릭터 문서.
 * @param realm     시전한 주문의 realm(1-4, `osp.realm`).
 * @param growth    이번 시전 성장량(`realmGrowthAmount` 결과 — 0 이상 정수 전제).
 * @returns         realm 슬롯이 갱신된 새 문서, 또는 growth 0이면 입력 그대로.
 */
export function applyRealmGrowth(character: Character, realm: Realm, growth: number): Character {
  if (growth === 0) return character
  const [earth, wind, fire, water] = character.realm
  const slot = realm - 1
  const next: Character['realm'] = [
    slot === 0 ? earth + growth : earth,
    slot === 1 ? wind + growth : wind,
    slot === 2 ? fire + growth : fire,
    slot === 3 ? water + growth : water,
  ]
  return { ...character, realm: next }
}
