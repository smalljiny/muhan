import type { ExitEdge } from 'shared'

/**
 * 문·열쇠 상태머신 — 출구 플래그 조합으로 open/close/lock/unlock 전이를 구현하는 순수 로직.
 *
 * 오라클 `docs/notes/game-analysis-20260625/a4-movement-rooms.md` §2·§3 이식:
 *   문은 별도 엔티티가 아니라 출구의 플래그 조합이다. 상태 2비트(XCLOSD·XLOCKD)와
 *   능력 3비트(XCLOSS·XLOCKS·XUNPCK)로 상태머신을 이룬다(command6.c:365–722).
 *
 * 가변성(immutability) carve-out — 프로젝트 CRITICAL immutability 규칙의 의도된 예외:
 *   전이 함수는 라이브 문 상태(`exit.flags` 바이트 + `exit.ltime`)를 in-place로 변경한다.
 *   worldGraph 타입 주석(ExitEdge.flags+ltime은 라이브 가변)과 일치하는 설계다.
 *   그 외 어떤 입력도 변형하지 않는다 — 열쇠도 읽기만 한다(소모는 아이템 저장 경로가 맡는다).
 *
 * 범위 경계: 전이 함수(open/close/lock/unlock/picklock)와 따기 확률·자격 술어(picklockChance·
 *   canPickLock)는 순수 로직이다. 판정 순서(클래스·출구 해석·실명·잠김·대기)와 굴림·WS 연결·
 *   인벤토리 조회는 호출자(명령 핸들러) 몫이다. `now`(현재 실초)는 인자 주입 seam이다.
 *
 * 계층 규약: `world/`는 `combat/`을 import하지 않는다. 클래스 값은 `DOOR_CLASS` 로컬 사본을 쓰고
 *   테스트가 `combat/constants.ts` 값과 같음을 단언한다(stealth.ts `STEALTH_CLASS` 선례).
 *
 * 이 파일은 문 상태머신과 함께 **출구 플래그 어휘 전체 + `number[]` 비트 헬퍼**를 담당한다
 * (몬스터·아이템·플레이어 비트 어휘가 hexFlags.ts에 모인 것과 대칭). 따라서 전이 함수가 읽지
 * 않는 표시 전용 비트(XSECRT·XINVIS)도 여기 산다 — 소비자는 roomView·tryMove 등 다른 모듈이다.
 */

// ── 출구 플래그 비트 상수 (오라클 a4 §2, 오라클 검증 완료) ────────────────────
// 상태 2비트 + 능력 3비트 + 표시·통행 가시성 비트. XSECRT·XINVIS는 표시 전용(roomView가 소비),
// XNOSEE는 표시+통행 양쪽 게이트(§2, tryMove도 읽는다).
/** 비밀 출구(표시 전용) — F_ISSET bit 0. 방 표시 목록에서 제외되나 통행은 가능하다. */
export const XSECRT = 0
/** 투명 출구(표시 전용) — F_ISSET bit 1. 방 표시 목록에서 제외되나 통행은 가능하다. */
export const XINVIS = 1
/** 잠김(상태) — F_ISSET bit 2. */
export const XLOCKD = 2
/** 닫힘(상태) — F_ISSET bit 3. */
export const XCLOSD = 3
/** 잠글 수 있음(능력) — F_ISSET bit 4. */
export const XLOCKS = 4
/** 닫을 수 있음(능력) — F_ISSET bit 5. */
export const XCLOSS = 5
/** 자물쇠 못 땀(능력) — F_ISSET bit 6, picklock 확률 0. */
export const XUNPCK = 6
/** 못 봄/못 씀(가시성+통행) — F_ISSET bit 19. */
export const XNOSEE = 19

/** KEY 아이템 타입 값(오라클 a8 §items). 열쇠는 obj.type===KEY로 식별. */
export const KEY = 11

/**
 * 열쇠 아이템의 door 로컬 최소 shape.
 *
 * 라이브 아이템(`ItemInstance`)은 이 shape을 구조적으로 만족하므로 핸들러가 그대로 넘긴다.
 * 문 상태머신은 매칭 규칙만 다루고 열쇠를 읽기만 한다 — 사용 횟수 소모·부서짐은 핸들러가
 * 아이템 저장 경로(새 문서로 교체 → 더티 마킹)로 처리한다.
 */
export type KeyLike = {
  /** 아이템 타입. KEY(11)여야 열쇠로 인정된다. */
  readonly type: number
  /** 주사위 수 필드를 열쇠 ID로 전용(오라클 §3). exit.key와 숫자로 대조한다. */
  readonly ndice: number
  /** 잔여 사용 횟수. 전이 함수는 읽지도 바꾸지도 않는다(소모·0 판정은 핸들러 몫). */
  readonly shotscur: number
}

/** 따기 판정이 읽는 class 값(mtype.h). combat/constants.ts의 로컬 사본. */
export const DOOR_CLASS = {
  THIEF: 8,
  INVINCIBLE: 9,
} as const

// ── 비트 연산 헬퍼 (원본 F_ISSET 이식) ───────────────────────────────────────

/**
 * 플래그 배열에서 지정 비트가 세팅됐는지 판정한다.
 *
 * 원본 `F_ISSET(p,f) = flags[f/8] & (1<<(f%8))`(mtype.h:566) 이식. flags는 바이트당
 * 한 원소(0–255)인 number[]다. 인덱스가 배열 범위 밖이면 `?? 0`으로 false를 반환한다(안전 가드).
 */
export function hasFlag(flags: readonly number[], bit: number): boolean {
  const idx = Math.floor(bit / 8)
  return ((flags[idx] ?? 0) & (1 << (bit % 8))) !== 0
}

/**
 * 플래그 배열의 해당 비트를 세팅한다(in-place).
 *
 * carve-out: 라이브 문 상태 변경은 의도된 mutation 예외다. 전이 함수가 flags를 갱신한다.
 */
export function setFlag(flags: number[], bit: number): void {
  const idx = Math.floor(bit / 8)
  flags[idx] = (flags[idx] ?? 0) | (1 << (bit % 8))
}

/**
 * 플래그 배열의 해당 비트를 해제한다(in-place).
 *
 * carve-out: 라이브 문 상태 변경은 의도된 mutation 예외다. 전이 함수가 flags를 갱신한다.
 */
export function clearFlag(flags: number[], bit: number): void {
  const idx = Math.floor(bit / 8)
  flags[idx] = (flags[idx] ?? 0) & ~(1 << (bit % 8))
}

// ── 열쇠 매칭 predicate ──────────────────────────────────────────────────────

/**
 * 열쇠가 출구에 맞는지 판정한다 — 이름이 아니라 숫자 매칭.
 *
 * 오라클 §3: `obj->type == KEY && obj->ndice == exit->key`(command6.c:512,598).
 * shotscur 소모는 전이 함수도 하지 않는다 — 핸들러가 아이템 저장 경로로 처리한다(순수 predicate 유지).
 */
export function keyMatch(obj: KeyLike, exit: ExitEdge): boolean {
  return obj.type === KEY && obj.ndice === exit.key
}

// ── 문 상태 전이 함수 ────────────────────────────────────────────────────────

/**
 * 문 열기. `XLOCKD`(잠김)면 거부, 아니면 `XCLOSD` 해제 + `ltime` 리셋 후 true.
 *
 * 오라클 §3: openexit는 XLOCKD면 거부, XCLOSD 해제, ltime.ltime=now(타이머 리셋).
 * 거부 경로는 부수효과 없이 false만 반환한다.
 */
export function openexit(exit: ExitEdge, now: number): boolean {
  if (hasFlag(exit.flags, XLOCKD)) return false
  clearFlag(exit.flags, XCLOSD)
  exit.ltime = now // 타이머 리셋 — 다음 재닫힘/재잠금 기준점
  return true
}

/**
 * 문 닫기. `XCLOSS`(닫을 수 있음) 능력이 없으면 거부, 있으면 `XCLOSD` 설정 후 true.
 *
 * 오라클 §3: closeexit는 XCLOSS 능력 필요, XCLOSD 설정. 타이머는 리셋하지 않는다.
 */
export function closeexit(exit: ExitEdge): boolean {
  if (!hasFlag(exit.flags, XCLOSS)) return false
  setFlag(exit.flags, XCLOSD)
  return true
}

/**
 * 문 잠그기. `XLOCKS`(잠글 수 있음) + `XCLOSD`(먼저 닫힘) + 열쇠 일치 전부 충족 시
 * `XLOCKD` 설정 후 true, 아니면 false.
 *
 * 오라클 §3: lock은 XLOCKS + XCLOSD + 열쇠 → XLOCKD 설정. 타이머 리셋 없음
 * (openexit/unlock만 리셋). 거부 경로는 부수효과 없이 false만 반환한다.
 */
export function lock(exit: ExitEdge, key: KeyLike): boolean {
  if (!hasFlag(exit.flags, XLOCKS)) return false
  if (!hasFlag(exit.flags, XCLOSD)) return false
  if (!keyMatch(key, exit)) return false
  setFlag(exit.flags, XLOCKD)
  return true
}

/**
 * 문 열쇠로 잠금 해제. `XLOCKD`(잠김) + 열쇠 일치 시 `XLOCKD` 해제 + `ltime` 리셋 후 true,
 * 아니면 false.
 *
 * 오라클 §3은 이 자리에서 XLOCKD 해제·열쇠 shotscur--·타이머 리셋을 함께 한다.
 * 포트는 열쇠 소모(shotscur--)와 0 소진 처리를 여기서 하지 않는다 — 라이브 아이템은 불변 문서라
 * 핸들러가 아이템 write-behind 경로(새 문서로 교체 → 더티 마킹 → 인벤토리 갱신)로 소모한다.
 * 열쇠 판정(`keyMatch`)은 핸들러 판정 뒤의 방어선으로 남긴다. 거부 경로는 부수효과 없이 false만 반환한다.
 */
export function unlock(exit: ExitEdge, key: KeyLike, now: number): boolean {
  if (!hasFlag(exit.flags, XLOCKD)) return false
  if (!keyMatch(key, exit)) return false
  clearFlag(exit.flags, XLOCKD)
  exit.ltime = now // 타이머 리셋
  return true
}

/**
 * 자물쇠 따기 성공 전이. `XLOCKD`(잠김)면 `XLOCKD`만 해제하고 true, 아니면 부수효과 없이 false.
 *
 * 오라클 command6.c:704 `F_CLR(ext_ptr, XLOCKD)` — unlock과 달리 ltime을 리셋하지 않는다.
 * 확률 굴림·클래스·실명·대기 판정은 호출자 몫이고, 이 함수는 굴림이 성공한 뒤에만 부른다.
 */
export function picklock(exit: ExitEdge): boolean {
  if (!hasFlag(exit.flags, XLOCKD)) return false
  clearFlag(exit.flags, XLOCKD)
  return true
}

// ── 자물쇠 따기 자격·확률 ────────────────────────────────────────────────────

/**
 * 따기 자격 클래스 술어 — 오라클 command6.c:653
 * `if(class != THIEF && class < INVINCIBLE)` 거부의 부정. THIEF 또는 INVINCIBLE 이상이면 true.
 */
export function canPickLock(cls: number): boolean {
  return cls === DOOR_CLASS.THIEF || cls >= DOOR_CLASS.INVINCIBLE
}

/** 따기 확률 입력. `dexBonus`는 호출자가 유효 민첩(`effectiveStatsAt`)을 `bonusOf`로 변환한 값이다. */
export interface PicklockInput {
  readonly class: number
  readonly level: number
  readonly dexBonus: number
}

/**
 * 따기 성공 확률(백분율) — 오라클 command6.c:692-697.
 *
 * `(THIEF ? 10 : 5) × trunc((level+3)/4) + bonus[dex]×2`, 출구가 XUNPCK면 0.
 * 상·하한 클램프는 없다(오라클 그대로). 호출자는 `mrand(1,100) <= chance`면 성공으로 본다.
 */
export function picklockChance(input: PicklockInput, exitFlags: number[]): number {
  if (hasFlag(exitFlags, XUNPCK)) return 0
  const perTier = input.class === DOOR_CLASS.THIEF ? 10 : 5
  return perTier * Math.trunc((input.level + 3) / 4) + input.dexBonus * 2
}
