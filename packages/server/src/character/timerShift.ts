import { type Character } from 'shared'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'

/**
 * character/timerShift — 오프라인 경과 틱(`delta`)만큼 캐릭터의 **영속 만료 타이머**를 미는 순수 함수.
 *
 * 로그인 hydrate가 `delta = now - lastSeenTick > 0`일 때 호출해, 접속하지 않은 동안 버프·상태이상·
 * 은신이 흘러가지 않게 한다(오라클 `lasttime[LT_HOURS].ltime` 보정 대응). `delta` 계산과 `lastSeenTick`
 * 유무·`delta <= 0` 분기는 호출자가 맡고, 이 모듈은 필드별 이동 규칙만 정한다(양의 정수가 아닌
 * `delta`는 방어적으로 무보정 처리한다).
 *
 * ## 대상
 *  - `buffs`의 모든 엔트리 `until`.
 *  - `statusEffects`의 다섯 효과(`poison`·`disease`·`blind`·`silence`·`fear`) `until`.
 *  - `hidden.until`(값이 객체일 때만 — `null`은 꺼짐이라 그대로 싣는다).
 *  - `upDmg.until`(null이 아닐 때만 — `null`은 꺼짐)과 `upDmg.readyAt`(값이 객체일 때만 — `upDmg: null`은
 *    그대로 싣는다). 잠력격발의 잔여 효과·재사용 대기를 보존한다.
 *  - `selfBuffs`의 엔트리마다 `until`(null이 아닐 때만 — `null`은 꺼짐)과 `readyAt`. 자기 강화 기술의
 *    잔여 효과·재사용 대기를 `upDmg`와 같은 규칙으로 보존한다.
 *  - `trapPrepare.readyAt`(값이 객체일 때만 — `trapPrepare: null`은 그대로 싣는다). 경계 대기를 보존한다.
 *
 * ## 비대상
 *  - `poison`·`disease`의 `interval` — 만료 시각이 아니라 주기라 오프라인 경과와 무관하다.
 *  - `dailyUses`(`fullHeal.lastReset`) — 일일 리셋은 별도 시계 규칙을 따른다(D9).
 *  - `lastSeenTick`을 포함한 그 밖의 모든 필드 — 그대로 복사한다.
 *
 * ## 센티널·만료 규칙
 *  - `until === INDEFINITE_UNTIL`(무기한)은 시각이 아니라 "만료 없음"이므로 밀지 않는다(D11). 더하면
 *    `MAX_SAFE_INTEGER`를 넘어 스키마 `z.int()` 검증과 `=== INDEFINITE_UNTIL` 판정이 깨진다.
 *  - 센티널이 아닌 `until + delta`는 `INDEFINITE_UNTIL - 1`로 **상한만** 클램프한다. 넘치면 스키마
 *    `z.int()` 위반으로 저장·hydrate가 실패해 접속할 수 없게 되고, 센티널과 같아지면 무기한으로 오인된다.
 *  - 오라클의 `MIN(t, ltime)` 하한 클램프는 옮기지 않고(D6), 이미 만료된 엔트리도 똑같이 민다(D7) —
 *    밀어도 `now` 이전이라 되살아나지 않는다.
 *
 * ## 불변성·optional 키 형태 보존
 * 입력을 바꾸지 않고 새 객체를 돌려준다. 이동한 컨테이너와 엔트리는 새 참조다. 원본에 없는 키는 결과에도
 * 만들지 않는다 — `buffs`·`statusEffects`·`hidden`·`upDmg`·`selfBuffs`·`trapPrepare` 키가 없으면 결과에도 없고, 값이 `undefined`인 엔트리
 * 키도 만들지 않는다(`world/markCharacterDirty.ts`의 optional 키 규약과 같다).
 *
 * ## 의존 방향 — 연결 계층만 소비한다
 * `shared`와 `combat/statusEffects.ts`(`INDEFINITE_UNTIL`)만 import한다. `combat/`·`magic/` 프로덕션 소스는
 * 이 모듈을 역참조하지 않는다(`character/flags.ts` 규약). `world/liveCharacterEntry.ts`도 직접 import하지
 * 않고 seam으로 주입받는다 — 연결 계층(`ws/`)만 이 모듈을 소비한다.
 */

type Buffs = NonNullable<Character['buffs']>
type StatusEffects = NonNullable<Character['statusEffects']>
type StatusEffectName = keyof StatusEffects
type SelfBuffs = NonNullable<Character['selfBuffs']>
type SelfBuffEntry = NonNullable<SelfBuffs[keyof SelfBuffs]>

/** 센티널이 아닌 `until`이 밀려 닿을 수 있는 상한 — 센티널 바로 아래 값이다. */
const MAX_FINITE_UNTIL = INDEFINITE_UNTIL - 1

/** 단일 `until` 이동 — 무기한 센티널은 그대로 두고(D11), 그 밖에는 상한으로 클램프한다. */
function shiftUntil(until: number, delta: number): number {
  return until === INDEFINITE_UNTIL ? until : Math.min(until + delta, MAX_FINITE_UNTIL)
}

/** buffs 컨테이너의 모든 엔트리 `until`을 민 새 컨테이너를 만든다. 값이 undefined인 키는 만들지 않는다. */
function shiftBuffs(buffs: Buffs, delta: number): Buffs {
  const entries: [string, { until: number }][] = []
  for (const [spellNo, entry] of Object.entries(buffs)) {
    if (entry !== undefined)
      entries.push([spellNo, { ...entry, until: shiftUntil(entry.until, delta) }])
  }
  return Object.fromEntries(entries)
}

/**
 * selfBuffs 컨테이너의 엔트리마다 `until`(null 제외)·`readyAt`을 민 새 컨테이너를 만든다.
 * 값이 undefined인 엔트리 키는 만들지 않는다.
 */
function shiftSelfBuffs(selfBuffs: SelfBuffs, delta: number): SelfBuffs {
  const entries: [string, SelfBuffEntry][] = []
  for (const [skill, entry] of Object.entries(selfBuffs)) {
    if (entry !== undefined) {
      entries.push([
        skill,
        {
          until: entry.until === null ? null : shiftUntil(entry.until, delta),
          readyAt: shiftUntil(entry.readyAt, delta),
        },
      ])
    }
  }
  return Object.fromEntries(entries)
}

/** statusEffects 효과 하나를 민 엔트리로 옮긴다(값이 없으면 키를 만들지 않는다). */
type StatusEffectShifter = (from: StatusEffects, to: StatusEffects, delta: number) => void

/**
 * statusEffects 키별 이동기 목록. 효과마다 값 형태가 달라(poison/disease는 interval 보유) 키별로 나눈다.
 * `interval`은 spread로 그대로 옮기고 `until`만 덮어쓴다.
 *
 * 리터럴 끝의 `satisfies`(키 집합 = StatusEffectName)가 exhaustive를 컴파일에서 강제한다 — 스키마에 효과가
 * 추가되면 이 리터럴에서 누락 프로퍼티 에러가 나서, 새 효과의 타이머가 조용히 밀리지 않는 일을 막는다.
 */
const STATUS_EFFECT_SHIFTERS = {
  poison: (from, to, delta) => {
    if (from.poison !== undefined) {
      to.poison = { ...from.poison, until: shiftUntil(from.poison.until, delta) }
    }
  },
  disease: (from, to, delta) => {
    if (from.disease !== undefined) {
      to.disease = { ...from.disease, until: shiftUntil(from.disease.until, delta) }
    }
  },
  blind: (from, to, delta) => {
    if (from.blind !== undefined) {
      to.blind = { ...from.blind, until: shiftUntil(from.blind.until, delta) }
    }
  },
  silence: (from, to, delta) => {
    if (from.silence !== undefined) {
      to.silence = { ...from.silence, until: shiftUntil(from.silence.until, delta) }
    }
  },
  fear: (from, to, delta) => {
    if (from.fear !== undefined) {
      to.fear = { ...from.fear, until: shiftUntil(from.fear.until, delta) }
    }
  },
} satisfies Record<StatusEffectName, StatusEffectShifter>

/** 이동기 목록을 모듈 로드 시 1회 파생한다. */
const STATUS_EFFECT_SHIFTER_LIST: readonly StatusEffectShifter[] =
  Object.values(STATUS_EFFECT_SHIFTERS)

/** statusEffects 컨테이너의 등록된 효과를 전부 민 새 컨테이너를 만든다. */
function shiftStatusEffects(effects: StatusEffects, delta: number): StatusEffects {
  // 갓 만든 로컬 컨테이너에만 대입한다 — 입력 객체는 건드리지 않는다.
  const shifted: StatusEffects = {}
  for (const shifter of STATUS_EFFECT_SHIFTER_LIST) shifter(effects, shifted, delta)
  return shifted
}

/**
 * `character`의 영속 만료 타이머(buffs·statusEffects 5종·hidden·upDmg·selfBuffs·trapPrepare)를 `delta`만큼 민 새 `Character`를 돌려준다.
 * 대상·비대상·센티널 규칙은 파일 상단 참조. 입력은 바꾸지 않는다.
 * `delta`가 양의 정수가 아니면(0·음수·소수·NaN) 타이머를 밀지 않고 입력과 같은 내용을 돌려준다 —
 * 호출자 분기가 빠져도 `until`이 음수·소수가 되어 스키마를 어기는 일이 없게 하는 방어다.
 */
export function shiftCharacterTimers(character: Character, delta: number): Character {
  if (!Number.isInteger(delta) || delta <= 0) return { ...character }
  return {
    ...character,
    ...(character.buffs !== undefined && { buffs: shiftBuffs(character.buffs, delta) }),
    ...(character.statusEffects !== undefined && {
      statusEffects: shiftStatusEffects(character.statusEffects, delta),
    }),
    // hidden — 키가 없으면(undefined) 만들지 않고, null(꺼짐)은 위 spread가 이미 실었다.
    ...(character.hidden != null && {
      hidden: { ...character.hidden, until: shiftUntil(character.hidden.until, delta) },
    }),
    // upDmg — 키가 없으면 만들지 않고, null은 위 spread가 이미 실었다. until null(꺼짐)은 그대로 둔다.
    // INDEFINITE_UNTIL 값은 밀지 않지만 upDmg에서는 도달 불가다 — 성공 확정이 now+120·now+1200만 쓴다.
    ...(character.upDmg != null && {
      upDmg: {
        until: character.upDmg.until === null ? null : shiftUntil(character.upDmg.until, delta),
        readyAt: shiftUntil(character.upDmg.readyAt, delta),
      },
    }),
    // selfBuffs — 키가 없으면 만들지 않는다. 엔트리마다 upDmg와 같은 규칙(until null은 그대로)으로 민다.
    ...(character.selfBuffs !== undefined && {
      selfBuffs: shiftSelfBuffs(character.selfBuffs, delta),
    }),
    // trapPrepare — 키가 없으면 만들지 않고, null은 위 spread가 이미 실었다. active는 그대로 두고 readyAt만 민다.
    ...(character.trapPrepare != null && {
      trapPrepare: {
        ...character.trapPrepare,
        readyAt: shiftUntil(character.trapPrepare.readyAt, delta),
      },
    }),
  }
}
