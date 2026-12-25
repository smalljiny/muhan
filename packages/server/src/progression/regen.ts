import {
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  clampVital,
  bonusOf,
  StatIndex,
  effectiveStatsAt,
  type Character,
} from 'shared'
import { hasFlag } from '../world/door.js'
import { RHEALR } from '../world/roomFlags.js'

/**
 * progression/regen — HP/MP 재생 산술. 순수 함수 `regenVitals`만 제공한다.
 *
 * 원본 충실: player.c:588-604의 재생 본문을 이식한다. shared 순수 함수(resolveEffectiveHpMax·
 * resolveEffectiveMpMax·clampVital·bonusOf)를 소비하고, room flag는 hasFlag(F_ISSET 이식)로 읽는다.
 * 클램프 상한은 `now` 기준 유효 최대치다 — 활성 잠력격발이면 기본 +100(오라클 `player.c:603`, #249).
 *
 * ## guard·주기는 health-pulse 담당
 * 오라클 outer guard(`!RPHARM && !ill && !PPOISN`)와 다음 `LT_HEALS.interval`(5, RHEALR이면 `/=3`)은
 * `combat/healthPulse.ts`의 `resolveHealthPulse`가, 케이던스 판정·플레이어 순회·영속화(markDirty)는
 * `ws/healthPulseWiring.ts`(#189에서 추가)가 맡는다. 이 모듈은 guard를 통과한 뒤의 재생량 계산만
 * 담당하며, RHEALR의 +100 가산만 재현한다.
 *
 * ## immutability
 * regenVitals는 순수 함수로 입력 char를 변형하지 않고 새 Character를 반환한다.
 *
 * ## 쓰기경로 조정 — named deferred dependency (미해결, train.ts 동형)
 * 재생 호출자가 최종 Character 스냅샷 전체를 markDirty로 흘리면, dirtyTracker는 키당 full 스냅샷
 * last-write-wins 교체이고 SaveEngine은 characters를 patch(`$set`)로 적용하므로, 이 스냅샷은 hp/mp만이
 * 아니라 라이브 char의 전 필드(gold·currentRoom·status 등)를 함께 쓴다. 라이브 인메모리 객체가
 * 기준 소스인 현 모델에서는 정합적이지만(스냅샷=최신 라이브 상태), bank 직접 write나 #82 이중 홈(X3)
 * 같은 out-of-band DB write가 라이브 객체를 우회하면, 이후 flush가 그 write를 조용한 revert할 수
 * 있다. 부분 스냅샷({hpCurrent,mpCurrent})은 해가 아니다 — last-write-wins 교체가 형제 writer의 full
 * 스냅샷을 evict해 오히려 durability를 깬다. 정답은 field-ownership/versioning 병합 계약(#43 담당, 결정은
 * 은행 명령 연결 #275 스펙에서)이다. X1~X3은 #82 combat-resolve 접합 조정점(`docs/specs/progression.md`)이고
 * 이 계약에 그 범위가 포함되지 않는다. health-pulse(#189)는 5초 주기 반복 writer로 이미 연결돼 이 위험 창이
 * 상시 열려 있다.
 */

/** BARBARIAN(권법가) class 인덱스(mtype.h:92-105). HP 재생에 +2 보너스. */
export const BARBARIAN = 2

/** MAGE(도술사) class 인덱스(mtype.h:92-105). MP 재생에 +2 보너스. */
export const MAGE = 5

/** RHEALR 방의 HP/MP 재생 가산량(player.c:592-593). */
const HEALER_ROOM_BONUS = 100

/** 재생 최소 바닥(player.c:589-590 MAX(4,…)). */
const REGEN_FLOOR = 4

/**
 * 한 플레이어의 HP/MP를 재생 공식으로 올려 새 Character를 반환한다(순수 — 입력 무변이).
 *
 * player.c:589-599 이식. 정상 재생 → RHEALR 방이면 +100 → 최종 클램프 순서로 적용한다(클램프는
 * RHEALR 가산 뒤 1회만). hpGain/mpGain은 각각 MAX(4,…) 바닥을 가진다. `now`는 잠력격발 활성 판정
 * 틱이다(유효 최대치 클램프). 지식은 같은 `now`의 유효 능력치(`effectiveStatsAt`, 참선 가산)를
 * 읽는다.
 */
export function regenVitals(char: Character, room: { flags: number[] }, now: number): Character {
  // con=stats[2], int=stats[3] — 기준 StatIndex enum(shared/stats/tables.ts)으로 인덱싱.
  // 맷집은 base, 지식은 유효값(`effectiveStatsAt`)을 읽는다.
  const con = char.stats[StatIndex.constitution]
  const int = effectiveStatsAt(char, now)[StatIndex.intelligence]

  // player.c:589 hpcur += MAX(4, 5 + bonus[con] + (class==BARBARIAN ? 2:0))
  const hpGain = Math.max(REGEN_FLOOR, 5 + bonusOf(con) + (char.class === BARBARIAN ? 2 : 0))
  // player.c:590 mpcur += MAX(4, 5 + (int>17 ? 1:0) + (class==MAGE ? 2:0))
  const mpGain = Math.max(REGEN_FLOOR, 5 + (int > 17 ? 1 : 0) + (char.class === MAGE ? 2 : 0))

  let hp = char.hpCurrent + hpGain
  let mp = char.mpCurrent + mpGain

  // player.c:592-596 RHEALR 방: +100 가산(/=3 케이던스 가속은 combat/healthPulse.ts 담당).
  if (hasFlag(room.flags, RHEALR)) {
    hp += HEALER_ROOM_BONUS
    mp += HEALER_ROOM_BONUS
  }

  // player.c:597-598 최종 클램프(정상재생·RHEALR 가산을 모두 반영한 뒤 1회).
  return {
    ...char,
    hpCurrent: clampVital(hp, resolveEffectiveHpMax(char, now)),
    mpCurrent: clampVital(mp, resolveEffectiveMpMax(char, now)),
  }
}
