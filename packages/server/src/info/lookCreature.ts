/**
 * 봐 생물 판정 — 원본 `look`의 생물 갈래(command2.c:162-266)와 `consider`(creature.c:668-712)를
 * 부수효과 없는 순수 함수로 옮긴다. 문구는 클라이언트가 그린다.
 *
 * 원본의 `hpmax*N/10`은 C 정수 나눗셈이라 `Math.trunc`로 절사한다.
 */

export type LookWound = 'light' | 'several' | 'many' | 'serious' | 'dying'
export type LookGlow = 'red' | 'blue'

// consider 포화 범위(creature.c:677-678 `MAX(-4, diff)`·`MIN(4, diff)`).
const CONSIDER_MIN = -4
const CONSIDER_MAX = 4
// consider 레벨 단위(creature.c:676 `level/4`).
const CONSIDER_LEVEL_STEP = 4
// 사람 갈래 광채 범위(command2.c:254 `alignment>=-100 && alignment<101`).
const PLAYER_GLOW_MIN = -100
const PLAYER_GLOW_MAX_EXCLUSIVE = 101

/** C `a*n/10` 정수 나눗셈. */
function tenths(hpmax: number, n: number): number {
  return Math.trunc((hpmax * n) / 10)
}

/**
 * 몬스터·자신 부상(command2.c:201-215). 각 갈래는 양 끝을 뺀 열린 구간이라 문턱과 같은 hp는 null이다.
 */
export function computeMonsterWound(hp: number, hpmax: number): LookWound | null {
  const t9 = tenths(hpmax, 9)
  const t8 = tenths(hpmax, 8)
  const t6 = tenths(hpmax, 6)
  const t4 = tenths(hpmax, 4)
  const t2 = tenths(hpmax, 2)
  if (hp < t9 && hp > t8) return 'light'
  if (hp < t8 && hp > t6) return 'several'
  if (hp < t6 && hp > t4) return 'many'
  if (hp < t4 && hp > t2) return 'serious'
  if (hp < t2) return 'dying'
  return null
}

/** 사람 부상(command2.c:262) — `hp < hpmax*3/10`일 때만 가벼운 상처다. */
export function computePlayerWound(hp: number, hpmax: number): LookWound | null {
  return hp < tenths(hpmax, 3) ? 'light' : null
}

/** 난이도 차(creature.c:676-678) — `clamp(o/4 − t/4, −4, 4)`, 나눗셈은 C 정수 절사. */
export function computeConsider(observerLevel: number, targetLevel: number): number {
  const diff =
    Math.trunc(observerLevel / CONSIDER_LEVEL_STEP) - Math.trunc(targetLevel / CONSIDER_LEVEL_STEP)
  // `+ 0`으로 절사가 만든 -0을 0으로 맞춘다.
  return Math.min(CONSIDER_MAX, Math.max(CONSIDER_MIN, diff)) + 0
}

/**
 * 거울 판정(command2.c:168 `strncmp(crt->name, ply->name, strlen(crt->name))`) — 관찰자 이름이
 * 생물 이름으로 시작하면 참이다. 빈 생물 이름은 비교 길이 0이라 늘 참이다.
 */
export function isMirrorName(creatureName: string, observerName: string): boolean {
  return observerName.startsWith(creatureName)
}

/** 몬스터·자신 광채(command2.c:193-200) — PKNOWA이고 성향이 0이 아니면 음수 red, 양수 blue. */
export function monsterGlow(alignment: number, knowsAura: boolean): LookGlow | null {
  if (!knowsAura || alignment === 0) return null
  return alignment < 0 ? 'red' : 'blue'
}

/**
 * 사람 광채(command2.c:254-261) — PKNOWA이고 `−100 ≤ 성향 < 101`이면 blue다. 원본 안쪽 `< -100`
 * 갈래는 바깥 조건 때문에 도달하지 않아 red가 나오지 않는다(스펙 D7 쿼크 보존).
 */
export function playerGlow(alignment: number, knowsAura: boolean): LookGlow | null {
  if (!knowsAura) return null
  return alignment >= PLAYER_GLOW_MIN && alignment < PLAYER_GLOW_MAX_EXCLUSIVE ? 'blue' : null
}
