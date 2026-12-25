import { neededExp, resolveEffectiveHpMax, resolveEffectiveMpMax, type Character } from 'shared'
import { clearDisease, clearPoison } from '../combat/statusEffects.js'
import { lowerProficiencyOnDeath } from './proficiencyLoss.js'

/**
 * progression/death — PvE 사망 페널티(applyPlayerDeath)와 부활 방 존재 확인(assertReviveRoom).
 * applyPlayerDeath는 플레이어 사망 seam(assembleDeathSeams.firePlayerDeath)이 호출하는 순수
 * 소비자다. assertReviveRoom은 부팅(index.ts)이 월드 그래프 로드 직후 호출해 부활 방이 없으면
 * fail-fast로 중단시킨다(D9) — 런타임 부활 방 조회 실패를 조립 오류로 좁힌다.
 *
 * 오라클 creature.c:371-466 PLAYER 사망 분기(PvE·자살) 담당 부분:
 *   1. exp 손실 — level<20: 5%(exp/20), level≥20: exp/15(10만 캡). 이후 max(0, exp).
 *   2. 숙련 손실 — 숙련 합이 손실·하한을 적용한 경험치 + 1024를 넘는 만큼 줄인다(:415-454). 대련장(RSUVIV)에서
 *      죽었거나 전쟁 중인 상대 패거리원에게 죽었으면(`check_war`) 건너뛴다. 판정은 호출자가 한다.
 *   3. 부활·회복 — 몬스터 피살은 hp/mp 풀회복, 독/질병 해제(실명은 유지, creature.c:468-469), reviveRoom 이동.
 *
 * ## PvP 갈래 — `killedBy: 'player'` (creature.c:378·461-462)
 * 사람에게 죽으면 오라클은 exp 손실 블록(`if(att_ptr->type != PLAYER || att_ptr == crt_ptr)`, :378)을
 * 건너뛰고, 회복은 `hpcur = hpmax; mpcur = MAX(mpcur, mpmax/10)`이다(:461-462). 이 갈래는 exp 손실·하한
 * 클램프를 건너뛰고 mp를 `max(현재 mp, trunc(유효 최대 mp / 10))`로 둔다. 숙련 손실·hp 풀회복·독/질병 해제·
 * 부활 방 이동은 PvE와 같다. 현재 mp는 입력 문서의 값이므로 호출자(PvP 사망 seam)가 전투상태 mp를 먼저 얹어 넘긴다.
 * class·level·race·stats·gold 등 정체성 필드는 불변이다.
 *
 * ## ★ 플랜 D7 의도된 차이 — down_level 미호출, 레벨 유지
 * 오라클은 사망 시 `down_level`을 호출해 레벨을 강등하지만(creature.c: `while(level>n) down_level`),
 * 본 이식은 A7 §11 근거로 **레벨을 유지**한다. `level` 필드는 절대 변경하지 않고, 깎인 exp가 현재
 * 레벨 임계 아래로 내려가면 하한 `expFloor(level)`로 되끌어올려 레벨 일치를 흉내낸다. 결과적으로
 * 레벨 강등(down_level)이 발생하지 않는다.
 *
 * ## 잠력격발 미해제(#249 D15)
 * 오라클은 레벨 강등의 `down_level`이 PUPDMG를 푼다. 본 이식은 레벨을 유지하므로 `upDmg`를 건드리지
 * 않는다. 부활 풀회복은 `now` 기준 유효 최대치(활성이면 기본 +100)까지다.
 *
 * ## immutability
 * 입력 char를 변형하지 않는다 — 새 Character(distinct 참조)를 반환한다(train.ts·levelUp.ts 선례).
 */

/** 사망 후 부활 방 기본값(D8). opts.reviveRoom 미지정 시·부팅 검증(D9)에 사용한다. */
export const DEFAULT_REVIVE_ROOM = 1008

/** level≥20 사망 exp 손실 상한(creature.c:383-384 — 10만 캡). */
const HIGH_LEVEL_EXP_LOSS_CAP = 100_000

/** applyPlayerDeath 옵션 — reviveRoom을 주입 상수로 받는다(기본 1008). */
export interface PlayerDeathOptions {
  /** 부활 방 번호(자연키). 미지정 시 DEFAULT_REVIVE_ROOM(1008). 방 0은 유효하므로 ??로 존중한다. */
  readonly reviveRoom?: number
  /** 처치자 종류. `'player'`면 PvP 갈래(경험치 무손실·mp 하한 회복)를 쓴다. 미지정이면 PvE·자살 경로다. */
  readonly killedBy?: 'player'
  /** 대련장(RSUVIV)에서 죽었거나 전쟁 상대에게 죽었으면 참 — 숙련 손실만 건너뛴다. 경험치 손실은 그대로다. */
  readonly survivalRoom?: boolean
}

/**
 * 레벨대별 exp 손실을 적용한 값을 반환한다(레벨 유지 — level 인자는 손실 공식 분기에만 쓴다).
 *
 * - level<20: `exp - trunc(exp/20)` (5% 손실).
 * - level≥20: `exp - min(trunc(exp/15), 100000)` (exp/15, 10만 캡). 오라클
 *   `if(exp/15>100000) exp-=100000; else exp-=exp/15;`와 항등이다.
 * - 이후 `max(0, exp)`. Math.trunc는 C integer division과 일치(입력 exp≥0이라 실질 음수는 없다).
 */
function applyExpLoss(experience: number, level: number): number {
  const loss =
    level < 20
      ? Math.trunc(experience / 20)
      : Math.min(Math.trunc(experience / 15), HIGH_LEVEL_EXP_LOSS_CAP)
  return Math.max(0, experience - loss)
}

/**
 * 레벨 유지용 exp 하한을 반환한다(플랜 D7). `expFloor(level) = level<=2 ? 0 : neededExp(level-2)`.
 *
 * neededExp(level-2) = 원본 needed_exp[level-3]. level≤2에서 level-2≤0이면 인덱스 OOB이므로
 * 하한을 0으로 가드한다(neededExp를 음수/0 인자로 호출하지 않는다).
 */
function expFloor(level: number): number {
  if (level <= 2) return 0
  return neededExp(level - 2)
}

/**
 * 사망 페널티를 적용한 새 Character를 반환한다 — exp 손실·레벨 유지·하한 클램프·숙련 손실·부활·풀회복.
 *
 * 입력 char는 변형하지 않는다(순수). 플레이어 사망 seam(firePlayerDeath)이 호출한다. `now`는
 * 잠력격발 활성 판정 틱이다(부활 풀회복의 유효 최대치).
 */
export function applyPlayerDeath(
  char: Character,
  now: number,
  opts?: PlayerDeathOptions,
): Character {
  const reviveRoom = opts?.reviveRoom ?? DEFAULT_REVIVE_ROOM
  const killedByPlayer = opts?.killedBy === 'player'

  // 1. exp 손실 → 하한 클램프(레벨 강등 대신 exp를 하한으로 고정, D7). 사람에게 죽으면 건너뛴다(creature.c:378).
  const experience = killedByPlayer
    ? char.experience
    : Math.max(applyExpLoss(char.experience, char.level), expFloor(char.level))
  const mpMax = resolveEffectiveMpMax(char, now)

  // 2. 숙련 손실 — 위에서 정한 경험치를 기준으로 센다. 사람에게 죽어도 적용한다(creature.c:415-454).
  const penalized = { ...char, experience }
  const lowered = opts?.survivalRoom === true ? penalized : lowerProficiencyOnDeath(penalized)

  // 3. 부활·회복 — 몬스터 피살은 hp/mp 풀회복(#83 플랜 D4 예외). class/level 불변이라 최대치는 기존 값 기준
  //    (활성 잠력격발이면 유효 최대치 +100, D15).
  //    독·질병은 statusEffects에서 해제한다(#189 D4, 오라클 F_CLR PPOISN·PDISEA). 실명(blind)은 오라클이
  //    사망 시 지우지 않으므로(creature.c:468-469) 그대로 둔다.
  const revived: Character = {
    ...lowered,
    currentRoom: reviveRoom,
    hpCurrent: resolveEffectiveHpMax(char, now),
    // 사람에게 죽으면 mp는 하한 회복이다(creature.c:462 `MAX(mpcur, mpmax/10)`).
    mpCurrent: killedByPlayer ? Math.max(char.mpCurrent, Math.trunc(mpMax / 10)) : mpMax,
  }
  return clearDisease(clearPoison(revived))
}

/**
 * 부활 방이 월드 그래프에 존재하는지 확인한다(D9). 없으면 방 번호를 담은 메시지로 throw한다.
 *
 * 부팅 시 그래프 로드 직후 호출해 실패를 기존 boot fail-fast 경로로 넘긴다. 그래프는 `has`만
 * 필요하므로 Map 대신 최소 구조 타입으로 받는다.
 */
export function assertReviveRoom(
  rooms: { has(roomId: number): boolean },
  reviveRoom = DEFAULT_REVIVE_ROOM,
): void {
  if (!rooms.has(reviveRoom)) {
    throw new Error(`부활 방 ${reviveRoom}번이 월드 그래프에 없습니다`)
  }
}
