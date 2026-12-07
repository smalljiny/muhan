import {
  neededExp,
  upLevel,
  classifyPrestige,
  invinciblePrestige,
  caretakerPrestige,
  type Character,
} from 'shared'
import { hasFlag } from '../world/door.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'

/**
 * progression/train — `연마` 명령 핸들러. 3게이트 판정(location→exp→gold) → prestige 우선
 * 분기 → gold 차감 배치 upLevel(D6)을 결정적 순수 로직으로 옮긴다.
 *
 * 원본 `command7.c:530-650`(train 명령)의 progression 담당 부분을 이식한다. shared 순수 함수
 * (neededExp·upLevel·classifyPrestige·invinciblePrestige·caretakerPrestige)를 소비하고, room
 * flag는 `hasFlag`(F_ISSET 이식), 영속화는 `markCharacterDirty` seam을 주입 소비한다. class·level·
 * experience·vitals 전이는 shared가 담당하고, train은 3게이트·gold 차감·배치 시퀀싱만 담당한다.
 *
 * ## immutability
 * 입력 char/room을 변형하지 않는다. 성공 시 새 Character를 반환하고, 같은 값을
 * `markCharacterDirty`에 넘긴다 — 스냅샷 distinct화는 그 헬퍼가 단독으로 담당한다.
 *
 * ## gold 쓰기경로 조정 — named deferred dependency (미해결)
 * train은 성공 시 최종 Character 스냅샷(gold 포함)을 markDirty로 write-behind에 흘린다. 같은
 * characters 문서가 bank 트랜잭션 경로(bankTransactionService)로도 gold를 직접 쓰면, 커밋 이후
 * 도착한 train 스냅샷 flush가 gold를 되돌릴 수 있다(조용한 revert). 이는 bankTransactionService
 * 상단 "쓰기 경로 조정 계약"과 동형 문제(X1/X2/X3 조정 패턴)이며, 여전히 해결되지 않았다.
 *
 * 현 상태: train은 이제 라이브 command dispatcher에 연결돼 있다(`progress:train` →
 * `ws/handlers/train.ts`) — 즉 이 경로의 gold 쓰기는 실제로 일어난다. 충돌 자체가 아직 도달
 * 불가한 이유는 **반대편이 dormant**하기 때문이다: 은행 명령은 `clientCommandSchema`에 variant가
 * 없고 `bankTransactionService`의 non-test caller가 0건이라, 두 경로가 동시에 같은 문서의 gold를
 * 쓰는 상황이 아직 성립하지 않는다. 은행 명령을 연결하는 토픽에서 두 경로를 조정한다.
 */

/**
 * 베이스 훈련방 플래그 비트(mtype.h:307 RTRAIN=3). class-bit 서브매칭은 RTRAIN+3-i(역순,
 * i=0→bit6·i=1→bit5·i=2→bit4)로 대조한다. help/rflags의 4는 off-by-one이라 무시한다.
 */
export const RTRAIN = 3

/** INVINCIBLE(무적) class 인덱스(mtype.h 원본). class>8 판정 경계. */
const INVINCIBLE = 9

/** CARETAKER(초인) class 인덱스. 초인은 수련 금지(command7.c:530). */
const CARETAKER = 10

/** normal(class<9) 레벨 상한 — 배치 루프가 정확히 이 레벨에서 정지한다. */
const NORMAL_LEVEL_CAP = 100

/** exp 레벨 배열 크기(mtype.h MAXALVL=128). goldneeded clamp 경계. */
const MAXALVL = 128

/**
 * 연마 gold 비용을 반환한다 — `trunc(neededExp(min(level, MAXALVL-1)) / 20)`.
 *
 * 오라클 command7.c:595-596: `level<MAXALVL`이면 `(expneeded/10)/2`(=trunc(neededExp(level)/20)),
 * `level>=MAXALVL(128)`이면 `(needed_exp[MAXALVL-2]/10)/2`(=trunc(neededExp(127)/20)=5,000,000)로
 * clamp한다. `min(level, 127)`로 두 분기를 합성한다 — level≥128은 127로 눌러 clamp 값을 얻는다.
 * exp 게이트의 expNeeded(neededExp(level))는 clamp 없이 선형 확장하므로 별개다.
 *
 * export하는 이유: 테스트가 `Math.trunc(neededExp(level)/20)`으로 임계를 재유도하면 같은 값의 출처가
 * 둘이 되어 드리프트하고(특히 L≥128 clamp 분기는 재유도본이 통째로 빠뜨린다), 게이트 경계 픽스처가
 * 조용히 어긋난다. 소비자는 이 함수를 호출한다(같은 파일 RTRAIN export가 선례).
 */
export function goldToTrain(level: number): number {
  return Math.trunc(neededExp(Math.min(level, MAXALVL - 1)) / 20)
}

/** train 성공/거부를 구별하는 Result. 거부는 사유를, 성공은 새 Character·상승폭·승급을 담는다. */
export type TrainResult =
  | {
      ok: false
      reason:
        | 'not-training-room'
        | 'class-mismatch'
        | 'caretaker-forbidden'
        | 'insufficient-exp'
        | 'insufficient-gold'
    }
  | {
      ok: true
      character: Character
      levelsGained: number
      prestige: 'invincible' | 'caretaker' | 'none'
    }

/**
 * train이 소비하는 영속화 seam. 성공 경로에서만 전체 Character를 1회 전달한다.
 *
 * 원시 markDirty(`snapshot: unknown`)가 아니라 타입 좁힌 `markCharacterDirty`를 요구한다 — 원시 seam을
 * 쓰면 characters 스냅샷 계약(전체 문서)이 타입으로 강제되지 않는다.
 */
export type TrainDeps = {
  markCharacterDirty: MarkCharacterDirty
}

/**
 * location gate — 초인 금지 → base RTRAIN → class-bit 역순 매칭(class>8 서브매칭 면제).
 *
 * 오라클 command7.c:530-585. base RTRAIN은 무적(class>8)도 필수다 — class>8의 fail=0은
 * class-bit 서브매칭만 면제하고 base 검사는 통과해야 한다. class 비트는 (class-1)의 하위 3비트,
 * 방 비트는 RTRAIN+3-i(역순). 각 i에서 불일치면 mismatch.
 */
function checkLocation(
  char: Character,
  room: { flags: number[] },
): 'not-training-room' | 'class-mismatch' | 'caretaker-forbidden' | null {
  if (char.class === CARETAKER) return 'caretaker-forbidden'
  if (!hasFlag(room.flags, RTRAIN)) return 'not-training-room'
  if (char.class >= INVINCIBLE) return null // 무적: class-bit 서브매칭 면제(base RTRAIN는 위에서 통과)
  const idx = char.class - 1
  for (let i = 0; i < 3; i++) {
    const classBit = (idx & (1 << i)) !== 0
    const roomBit = hasFlag(room.flags, RTRAIN + 3 - i)
    if (classBit !== roomBit) return 'class-mismatch'
  }
  return null
}

/**
 * `연마` 명령을 처리한다 — 3게이트 판정 → prestige 우선 분기 → gold 차감 배치 upLevel.
 *
 * 성공 시 새 Character를 반환하고 markDirty로 스냅샷을 1회 기록한다. 입력 char/room은 무변이.
 *
 * ## 오라클 상태 guard 미구현 (전체 생략, regen/death 보류 클래스 동형)
 * 오라클 train(command7.c:551-565)은 PBLIND(장님 → 수련 불가)·PUPDMG(버프 해제·hp/mp/주사위 조정)
 * guard를 가진다. 본 이식은 두 guard를 통째로 생략한다(regen·DoT의 상태 guard는 #189 health-pulse가
 * 이식했으나 이 guard는 보류). PUPDMG guard는 #204 담당이다. PBLIND guard는 statusEffects 합성
 * (`composeCharacterFlags`)으로 지금 판정할 수 있으나 담당 이슈 미등록이다.
 */
export function train(char: Character, room: { flags: number[] }, deps: TrainDeps): TrainResult {
  // ── Gate 1: location ──────────────────────────────────────────────────────
  const locationReject = checkLocation(char, room)
  if (locationReject !== null) return { ok: false, reason: locationReject }

  // ── Gate 2·3: exp·gold ────────────────────────────────────────────────────
  // expNeeded는 clamp 없이 선형 확장(exp 게이트), goldNeeded는 L≥128에서 오라클 clamp(goldToTrain).
  const expNeeded = neededExp(char.level)
  const goldNeeded = goldToTrain(char.level)
  if (char.experience < expNeeded) return { ok: false, reason: 'insufficient-exp' }
  if (char.gold < goldNeeded) return { ok: false, reason: 'insufficient-gold' }

  // ── prestige 우선 분기 (train 진입 시 1회 평가, 오라클 prestige if는 do-while 앞) ────
  const prestige = classifyPrestige(char)
  if (prestige !== 'none') {
    const paid = { ...char, gold: char.gold - goldNeeded }
    const promote = prestige === 'invincible' ? invinciblePrestige : caretakerPrestige
    return finalize(promote(paid), 0, prestige, deps)
  }

  // ── 배치 do-while 루프 (none 경로) ────────────────────────────────────────
  // experience는 배치 중 불변(train은 exp를 안 깎음 — 레벨만 오르고 임계가 올라가 결국 종료).
  // gold만 차감. upLevel은 char를 spread하므로 gold를 별도 추적해 최종에 덮어쓴다.
  let current = char
  let gold = char.gold
  let expNeed = expNeeded
  let goldNeed = goldNeeded
  let levelsGained = 0
  do {
    // normal(class<9)만 L100서 정지(루프 본문 최상단 → 정확히 100서 종료, 초과 안 함).
    // 무적(class9)은 여기 안 걸림 → exp/gold 소진까지 상승(caretaker는 다음 train).
    if (current.level === NORMAL_LEVEL_CAP && current.class < INVINCIBLE) break
    gold -= goldNeed
    current = upLevel(current)
    levelsGained += 1
    expNeed = neededExp(current.level)
    goldNeed = goldToTrain(current.level)
  } while (expNeed <= current.experience && goldNeed <= gold)

  return finalize({ ...current, gold }, levelsGained, 'none', deps)
}

/**
 * 성공 결과를 조립한다 — markCharacterDirty로 전체 Character를 1회 기록하고 Result를 반환한다.
 * 반환 character와 스냅샷의 분리(distinct 참조)는 markCharacterDirty가 담당하므로 여기서 복사하지 않는다.
 */
function finalize(
  character: Character,
  levelsGained: number,
  prestige: 'invincible' | 'caretaker' | 'none',
  deps: TrainDeps,
): TrainResult {
  deps.markCharacterDirty(character._id, character)
  return { ok: true, character, levelsGained, prestige }
}
