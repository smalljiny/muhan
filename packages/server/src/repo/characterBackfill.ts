import { computeHpMax, computeMpMax, neededExp, type EffectiveStatContext } from 'shared'
import { fullHealDailyMax } from '../magic/dailyLimit.js'

/**
 * 현재 Character 스키마 버전. 성향(alignment)을 원본 스칼라(-1000..1000)로 되돌린 v8이 최신이다.
 * v1 문서(vitals·level 없음)는 backfillCharacterV2가, v2 문서(experience 없음)는
 * backfillCharacterV3가, v3 문서는 backfillCharacterV4가, v4 문서(spells·realm 없음)는
 * backfillCharacterV5가, v5 문서(alignment 없음)는 backfillCharacterV6가, v6 문서(dailyUses 없음)는
 * backfillCharacterV7이, v7 문서(alignment가 생성 선택 코드·sentinel)는 backfillCharacterV8이 load 직전
 * 순차 올린다(합성 체인 V8∘V7∘V6∘V5∘V4∘V3∘V2). 생성 경로(createCharacter)와 이 상수를 공유해 버전
 * 드리프트를 차단한다.
 *
 * stepwise 마이그레이션 규약: 각 스텝 함수(V2·V3·V4·V5·V6·V7·V8)의 진입 가드와 출구 스탬프는 자기 리터럴
 * 버전에 매인다(CURRENT 참조 금지). CURRENT가 다음 버전으로 오르면 이전 스텝이 자기 대상
 * 문서를 지나쳐 vitals/level/spells/alignment/dailyUses를 silent 클로버하는 회귀를 막는 불변식이다.
 */
export const CURRENT_CHARACTER_SCHEMA_VERSION = 8

/**
 * computeHpMax/computeMpMax는 characterClass·level만 읽지만 EffectiveStatContext는
 * 8필드 required다. 읽지 않는 6필드는 더미(숫자 0, protection: false)로 채운다.
 */
function vitalsContext(characterClass: number, level: number): EffectiveStatContext {
  return {
    effectiveDexterity: 0,
    effectiveStrength: 0,
    equipArmor: 0,
    protection: false,
    characterClass,
    level,
    weaponAdjustment: 0,
    weaponProficiency: 0,
  }
}

/**
 * class·level로 최대치 기준 vitals 시드를 계산한다. 생성 경로(createCharacter)와 v1 backfill이
 * 공유하는 단일 산술 출처 — 현재 HP/MP를 최대치로 시딩한다(신규 문서와 버전을 올린 문서는 만피/만마).
 */
export function seedVitals(
  characterClass: number,
  level: number,
): { hpCurrent: number; mpCurrent: number } {
  const context = vitalsContext(characterClass, level)
  return { hpCurrent: computeHpMax(context), mpCurrent: computeMpMax(context) }
}

/**
 * spell store 시드 — 빈 지식 비트마스크(uint8[16]=128비트, 전 0)와 realm 누적경험치[4]=[0,0,0,0].
 * 생성 경로(createCharacter)와 v4→v5 backfill이 공유하는 단일 시드 출처(seedVitals 선례) — 신규 문서와 버전을 올린
 * 문서가 동일한 빈 store로 출발해 버전 드리프트를 차단한다. buffs는 선택 필드라 시딩하지 않는다.
 */
export function seedSpellStore(): {
  spells: number[]
  realm: [number, number, number, number]
} {
  return { spells: new Array<number>(16).fill(0), realm: [0, 0, 0, 0] }
}

/**
 * 일일 횟수 카운터 시드 — 완치(fullHeal)를 level 기준 최대치로 채우고 lastReset은 0으로 둔다.
 * 생성 경로(createCharacter)·개발 시드(buildDevSeedCharacterDoc)·v6→v7 backfill이 공유하는 단일
 * 시드 출처(seedSpellStore 선례)다. lastReset 0은 첫 판정의 날짜 비교에서 반드시 리셋되므로, 기존
 * 캐릭터도 손해 없이 꽉 찬 카운터로 출발한다. 호출마다 새 객체를 만들어 문서 간 별칭을 남기지 않는다.
 */
export function seedDailyUses(level: number): { fullHeal: { cur: number; lastReset: number } } {
  return { fullHeal: { cur: fullHealDailyMax(level), lastReset: 0 } }
}

/**
 * v1 raw 문서를 v2로 올리는 순수 스텝 헬퍼 — characterSchema.parse 직전 합성 체인의 첫 단계다.
 *
 * strict parse는 hpCurrent/mpCurrent/level이 없는 v1 문서를 거부하므로, load 경로(findById·
 * findByAccount)는 parse 이전에 raw 문서를 이 헬퍼로 올린다. schemaVersion>=2 문서는 재계산
 * 없이 그대로 반환한다(passthrough). 원본을 변형하지 않고 스프레드로 새 객체를 반환한다.
 *
 * 진입 가드·출구 스탬프는 리터럴 2에 매인다(CURRENT 참조 금지) — CURRENT가 3으로 오른 뒤에도
 * 이 스텝은 v2 문서를 통과시켜(재시딩·level 클로버 없이) V3에 넘겨야 하기 때문이다.
 */
export function backfillCharacterV2(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version >= 2) return raw

  const characterClass = typeof raw.class === 'number' ? raw.class : 0
  const level = 1
  return {
    ...raw,
    level,
    ...seedVitals(characterClass, level),
    schemaVersion: 2,
  }
}

/**
 * v2 raw 문서를 v3로 올리는 순수 스텝 헬퍼 — 합성 체인의 두 번째 단계다.
 *
 * strict parse는 experience가 없는 v2 문서를 거부하므로 parse 이전에 experience를 시딩한다.
 * level에 맞춘 시딩: level L 도달 최소 누적 exp = neededExp(L-1)이므로 `level<=1 ? 0 : neededExp(level-1)`.
 * needed_exp 테이블은 다시 옮겨 적지 않고 shared의 neededExp 함수를 단일 출처로 소비한다.
 *
 * 진입 가드·출구 스탬프는 리터럴 3에 매인다. schemaVersion>=3 문서는 experience 재계산 없이
 * 그대로 반환한다(passthrough — 이미 승급으로 갱신된 실제 exp를 neededExp로 덮어쓰지 않는다).
 * 원본을 변형하지 않고 스프레드로 새 객체를 반환한다. level은 V2 통과 후 항상 존재하지만,
 * 직접 호출·malformed 입력 방어를 위해 V2의 class 읽기와 대칭으로 typeof 가드를 둔다.
 */
export function backfillCharacterV3(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version >= 3) return raw

  const level = typeof raw.level === 'number' ? raw.level : 1
  const experience = level <= 1 ? 0 : neededExp(level - 1)
  return {
    ...raw,
    experience,
    schemaVersion: 3,
  }
}

/**
 * v3 raw 문서를 v4로 올리는 순수 스텝 헬퍼 — 합성 체인의 세 번째 단계다.
 *
 * v4는 statusEffects(poison·disease·blind 등 상태이상 트랙)를 도입했지만 이 필드는 스키마상
 * 선택(optional)이라 버전을 올릴 때 시딩하지 않는다. strict parse가 statusEffects가 없는 문서를 거부하지
 * 않으므로 재시딩이 불필요하며, V4는 버전 스탬프만 3→4로 올린다(V2·V3의 필드 시딩과 대조).
 *
 * 진입 가드·출구 스탬프는 리터럴 4에 매인다(CURRENT 참조 금지) — CURRENT가 5로 오른 뒤에도
 * 이 스텝은 v4 문서를 통과시켜(재스탬프 없이) 다음 스텝에 넘겨야 하기 때문이다. schemaVersion>=4
 * 문서는 그대로 반환한다(passthrough). 원본을 변형하지 않고 스프레드로 새 객체를 반환한다.
 */
export function backfillCharacterV4(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version >= 4) return raw

  return {
    ...raw,
    schemaVersion: 4,
  }
}

/**
 * v4 raw 문서를 v5로 올리는 순수 스텝 헬퍼 — 합성 체인의 네 번째 단계다.
 *
 * v5는 spell store(spells 비트마스크·realm 누적경험치)를 required로 도입했다. strict parse가
 * spells/realm이 없는 문서를 거부하므로 V2·V3의 필드 시딩과 대칭으로 seedSpellStore()로 빈 store를 시딩한다
 * (spells=16바이트 0, realm=[0,0,0,0]). buffs는 선택 필드라 시딩하지 않는다(V4 statusEffects 선례).
 *
 * 진입 가드·출구 스탬프는 리터럴 5에 매인다(CURRENT 참조 금지) — CURRENT가 6으로 오른 뒤에도
 * 이 스텝은 v5 문서를 통과시켜(실 지식·숙련을 빈값으로 재시딩하지 않고) 다음 스텝에 넘겨야 하기
 * 때문이다. schemaVersion>=5 문서는 그대로 반환한다(passthrough). 원본을 변형하지 않고 스프레드로
 * 새 객체를 반환한다.
 */
export function backfillCharacterV5(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version >= 5) return raw

  return {
    ...raw,
    ...seedSpellStore(),
    schemaVersion: 5,
  }
}

/**
 * v5 raw 문서를 v6로 올리는 순수 스텝 헬퍼 — 합성 체인의 다섯 번째 단계다.
 *
 * v6는 alignment를 선택에서 required로 올렸다. strict parse가 alignment가 없는 문서를 거부하므로
 * V2·V3·V5의 필드 시딩과 대칭으로 중립 sentinel 0을 시딩한다(v4의 statusEffects·v5의 buffs는
 * 선택 필드라 무시딩했던 것과 대조 — 필수로 올린 필드만 시딩한다는 기준이다). silence·fear는
 * statusEffects 하위의 선택 키라 여기서도 시딩하지 않는다(V4 선례).
 *
 * 시딩은 조건부다 — v5에서 alignment가 선택이었으므로 v5 문서 중 일부는 이미 1(선)·2(악) 실값을
 * 갖는다(이 값은 성향 스칼라가 아니라 생성 선택 코드라 뒤 스텝 backfillCharacterV8이 0으로
 * 되돌린다). V5의 무조건 시딩(v4엔 spells가 존재할 수 없었다)과 달리 값 보유 문서를 0으로
 * 클로버하면 안 된다. 가드는 `typeof raw.alignment === 'number'`다 — `=== undefined` 비교는 Mongo가 null로
 * 저장한 값을 통과시켜 z.int() parse를 깨뜨린다(V2의 raw.class, V3의 raw.level과 동일 관용).
 *
 * 진입 가드·출구 스탬프는 리터럴 6에 매인다(CURRENT 참조 금지) — CURRENT가 7로 오른 뒤에도
 * 이 스텝은 v6 문서를 통과시켜(실 성향을 0으로 재시딩하지 않고) 다음 스텝에 넘겨야 하기 때문이다.
 * schemaVersion>=6 문서는 그대로 반환한다(passthrough). 원본을 변형하지 않고 스프레드로 새 객체를
 * 반환한다.
 */
export function backfillCharacterV6(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version >= 6) return raw

  return {
    ...raw,
    // Number.isInteger는 typeof보다 좁다 — null·undefined뿐 아니라 NaN·1.5도 "값이 아님"으로 보고
    // 재시딩한다. typeof만 쓰면 손상 문서의 NaN이 그대로 보존돼 z.int() parse에서 hard throw하고
    // 그 캐릭터가 영구히 로드 불가가 된다(자가 치유 없음). 값 범위 위반(예 5)은 시딩 대상이 아니라
    // parse 에러로 드러나야 하므로 여기서 범위는 보지 않는다.
    ...(Number.isInteger(raw.alignment) ? {} : { alignment: 0 }),
    schemaVersion: 6,
  }
}

/**
 * v6 raw 문서를 v7로 올리는 순수 스텝 헬퍼 — 합성 체인의 여섯 번째 단계다.
 *
 * v7은 완치 일일 카운터 dailyUses를 required로 도입했다. strict parse가 dailyUses가 없는 문서를
 * 거부하므로 V5·V6의 필수 필드 시딩과 대칭으로 seedDailyUses(level)로 시딩한다. v6 이하에는
 * dailyUses가 존재할 수 없었으므로 V5처럼 무조건 시딩한다(V6의 조건부 시딩과 대조).
 *
 * level은 `Number.isInteger`로 읽는다(V6 alignment 관용) — null·NaN·1.5 같은 손상 값은 level 1
 * 기준으로 시딩한다. level 값 자체의 오류는 여기서 고치지 않고 parse 에러로 드러나게 둔다.
 *
 * 진입 가드·출구 스탬프는 리터럴 7에 매인다(CURRENT 참조 금지) — CURRENT가 8로 오른 뒤에도
 * 이 스텝은 v7 문서를 통과시켜(차감된 카운터를 최대치로 재시딩하지 않고) 다음 스텝에 넘겨야 하기
 * 때문이다. schemaVersion>=7 문서는 그대로 반환한다(passthrough). 원본을 변형하지 않고 스프레드로
 * 새 객체를 반환한다.
 */
export function backfillCharacterV7(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version >= 7) return raw

  // Number.isInteger는 타입 가드가 아니라 typeof로 number를 먼저 좁힌다.
  const level = typeof raw.level === 'number' && Number.isInteger(raw.level) ? raw.level : 1
  return {
    ...raw,
    dailyUses: seedDailyUses(level),
    schemaVersion: 7,
  }
}

/**
 * v7 raw 문서를 v8로 올리는 순수 스텝 헬퍼 — 합성 체인의 일곱 번째 단계다.
 *
 * v8은 alignment를 원본 성향 스칼라(`short alignment`, -1000..1000)로 되돌렸다. v7 이하 문서의
 * alignment는 생성 인터뷰의 선악 선택 코드(1|2)나 backfill sentinel 0뿐이고, 이 값들은 몬스터 처치
 * 적립으로 쌓인 성향이 아니다(원본은 생성 시 0에서 출발한다, command1.c:217). 그래서 값을 보지 않고
 * **무조건 0**으로 되돌린다(스펙 §3.1, D3) — 1|2를 스칼라로 해석해 남기면 "거의 중립"인 의미 없는
 * 값이 되고, 선택 코드를 다른 스케일로 옮기는 매핑은 원본에 근거가 없다.
 *
 * chaos는 건드리지 않는다(D4) — 생성 선택을 PvP 동의로 옮기는 것은 신규 생성 경로의 몫이고, 기존
 * 문서의 동의 여부를 옛 선택 코드로 추정해 켜면 사용자가 동의하지 않은 PvP를 열 수 있다. 부재·true·
 * false 모두 입력 그대로 둔다.
 *
 * 진입 가드·출구 스탬프는 리터럴 8에 매인다(CURRENT 참조 금지) — CURRENT가 9로 오른 뒤에도 이 스텝은
 * v8 문서를 통과시켜(적립된 실 성향을 0으로 클로버하지 않고) 다음 스텝에 넘겨야 하기 때문이다.
 * schemaVersion>=8 문서는 그대로 반환한다(passthrough). 원본을 변형하지 않고 스프레드로 새 객체를
 * 반환한다.
 */
export function backfillCharacterV8(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version >= 8) return raw

  return {
    ...raw,
    alignment: 0,
    schemaVersion: 8,
  }
}
