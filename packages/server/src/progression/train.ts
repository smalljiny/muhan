import {
  neededExp,
  upLevel,
  classifyPrestige,
  invinciblePrestige,
  caretakerPrestige,
  isUpDmgActive,
  resolveHpMax,
  resolveMpMax,
  type Character,
} from 'shared'
import { hasFlag } from '../world/door.js'
import { F_ISSET, PBLIND } from '../world/hexFlags.js'

/**
 * progression/train — `연마` 명령 판정. 초인 거부 → 실명 거부 → 잠력격발 해제 → location(RTRAIN·클래스
 * 비트) → exp → gold 게이트 → prestige 우선 분기 → gold 차감 배치 upLevel(D6)을 결정적 순수 로직으로 옮긴다.
 *
 * 원본 `command7.c:530-650`(train 명령)의 progression 담당 부분을 이식한다. shared 순수 함수
 * (neededExp·upLevel·classifyPrestige·invinciblePrestige·caretakerPrestige·isUpDmgActive)를 소비하고, room
 * flag는 `hasFlag`(F_ISSET 이식), 플레이어 PBLIND는 호출자가 넘긴 합성 플래그 hex로 읽는다. 플래그 합성
 * (`composeCharacterFlags`)은 연결 계층(ws/) 계약이라 여기서 import하지 않는다. class·level·experience·vitals
 * 전이는 shared가 담당하고, train은 게이트·해제·gold 차감·배치 시퀀싱만 담당한다.
 *
 * ## immutability · 마킹은 핸들러가 한다
 * 입력 char/room을 변형하지 않는다. 결과 문서(성공의 `character`, 해제 동반 거부의 `released`)만 새 객체로
 * 돌려주고 저장 대기열에 마킹하지 않는다. 마킹은 핸들러(`ws/handlers/train.ts`)가 전투상태 재조립·라이브
 * register 뒤에 한다 — 재조립이 실패하면 응답(`error{internal}`)과 저장 결과가 함께 불변이어야 하기 때문이다(D13).
 *
 * ## gold 쓰기경로 조정 — named deferred dependency (미해결)
 * 연마 핸들러는 성공 시 최종 Character 스냅샷(gold 포함)을 markDirty로 write-behind에 흘린다. 같은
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

/**
 * train 성공/거부를 구별하는 Result. 거부는 사유를, 성공은 새 Character·상승폭·승급을 담는다.
 *
 * 거부 갈래의 `released`는 활성 잠력격발을 해제한 뒤 뒤 게이트가 거부한 경우에만 실린다 — 원본은 해제를
 * 게이트보다 먼저 하고 되돌리지 않으므로, 거부돼도 해제 문서는 확정 대상이다. 해제가 없던 거부에는 키가 없다.
 */
export type TrainResult =
  | {
      ok: false
      reason:
        | 'not-training-room'
        | 'class-mismatch'
        | 'caretaker-forbidden'
        | 'blind'
        | 'insufficient-exp'
        | 'insufficient-gold'
      released?: Character
    }
  | {
      ok: true
      character: Character
      levelsGained: number
      prestige: 'invincible' | 'caretaker' | 'none'
    }

/**
 * 잠력격발 해제(command7.c:559-565) — 활성(`isUpDmgActive`)이면 `until`을 null로, `readyAt`은 유지하고 hp·mp를
 * 기본 최대치로 **대입**한 새 문서를 돌려준다(클램프 아님). 원본의 pdice·최대치 되돌리기는 포트에서 투영이라 따로
 * 되돌릴 것이 없다. 활성이 아니면(키 부재·null·`until: null`·정리 전 만료값 `until < now`) undefined —
 * 정리 전 만료값의 정리·통지는 만료 정리 루틴 몫이다.
 */
function releaseUpDmg(char: Character, now: number): Character | undefined {
  if (!isUpDmgActive(char, now) || char.upDmg == null) return undefined
  return {
    ...char,
    upDmg: { until: null, readyAt: char.upDmg.readyAt },
    hpCurrent: resolveHpMax(char),
    mpCurrent: resolveMpMax(char),
  }
}

/**
 * location gate — base RTRAIN → class-bit 역순 매칭(class>8 서브매칭 면제).
 *
 * 오라클 command7.c:567-585. 초인 거부는 train() 첫머리에서 먼저 판정한다(실명·해제보다 앞). base RTRAIN은
 * 무적(class>8)도 필수다 — class>8의 fail=0은 class-bit 서브매칭만 면제하고 base 검사는 통과해야 한다. class
 * 비트는 (class-1)의 하위 3비트, 방 비트는 RTRAIN+3-i(역순). 각 i에서 불일치면 mismatch.
 */
function checkLocation(
  char: Character,
  room: { flags: number[] },
): 'not-training-room' | 'class-mismatch' | null {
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
 * `연마` 명령을 판정한다 — 원본 순서대로 초인 거부 → 실명 거부 → 잠력격발 해제 → location → exp → gold →
 * prestige 우선 분기 → gold 차감 배치 upLevel.
 *
 * @param flags 호출자가 `now`로 합성한 플레이어 플래그 hex(`composeCharacterFlags`). PBLIND만 읽는다.
 * @param now 해제 판정(`isUpDmgActive`) 시각 — 플래그 합성과 같은 값이어야 두 판정이 만료 경계에서 갈리지 않는다.
 *
 * 실명이면 활성 잠력격발도 풀지 않고 거부한다(PBLIND가 해제보다 앞 — D13). 해제가 일어나면 이후 게이트·성장은
 * 해제된 문서를 입력으로 이어 가고, 뒤 게이트가 거부하면 `released`에 해제 문서를 싣는다. 결과 문서만 돌려주고
 * 마킹하지 않는다. 입력 char/room은 무변이.
 */
export function train(
  char: Character,
  room: { flags: number[] },
  flags: string,
  now: number,
): TrainResult {
  // ── Gate 0: 초인·실명 (command7.c:546-557) — 해제보다 앞이라 거부 시 문서 불변 ──
  if (char.class === CARETAKER) return { ok: false, reason: 'caretaker-forbidden' }
  if (F_ISSET(flags, PBLIND)) return { ok: false, reason: 'blind' }

  // ── 잠력격발 해제 (command7.c:559-565) — 이후 게이트가 거부해도 남는다 ──────────
  const released = releaseUpDmg(char, now)
  const subject = released ?? char
  const reject = (reason: Extract<TrainResult, { ok: false }>['reason']): TrainResult =>
    released === undefined ? { ok: false, reason } : { ok: false, reason, released }

  // ── Gate 1: location ──────────────────────────────────────────────────────
  const locationReject = checkLocation(subject, room)
  if (locationReject !== null) return reject(locationReject)

  // ── Gate 2·3: exp·gold ────────────────────────────────────────────────────
  // expNeeded는 clamp 없이 선형 확장(exp 게이트), goldNeeded는 L≥128에서 오라클 clamp(goldToTrain).
  const expNeeded = neededExp(subject.level)
  const goldNeeded = goldToTrain(subject.level)
  if (subject.experience < expNeeded) return reject('insufficient-exp')
  if (subject.gold < goldNeeded) return reject('insufficient-gold')

  return advance(subject, expNeeded, goldNeeded)
}

/** 게이트 통과 뒤 성장 — prestige 우선 분기, 아니면 gold 차감 배치 upLevel. */
function advance(char: Character, expNeeded: number, goldNeeded: number): TrainResult {
  // ── prestige 우선 분기 (train 진입 시 1회 평가, 오라클 prestige if는 do-while 앞) ────
  const prestige = classifyPrestige(char)
  if (prestige !== 'none') {
    const paid = { ...char, gold: char.gold - goldNeeded }
    const promote = prestige === 'invincible' ? invinciblePrestige : caretakerPrestige
    return { ok: true, character: promote(paid), levelsGained: 0, prestige }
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

  return { ok: true, character: { ...current, gold }, levelsGained, prestige: 'none' }
}
