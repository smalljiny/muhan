import type { Character } from 'shared'
import { characterPatchSchema } from '../repo/characterSchemas.js'

/**
 * characters 컬렉션 markDirty의 단일 계약 지점 — 라이브 캐릭터를 **전체 문서 스냅샷**으로 기록한다.
 *
 * ## 왜 전체 문서인가
 * DirtyTracker는 `collection:id` 키로 마지막 스냅샷만 남기는 LWW 레지스트리다. 호출처마다 서로 다른
 * 부분 스냅샷(`{currentRoom}`·`{gold}`)을 넣으면 나중 mark가 앞선 mark의 필드를 통째로 밀어내
 * write-loss가 난다. 모든 호출처가 같은 전체 문서 형태를 넣으면 코얼레싱이 손실 없이 성립한다.
 * 인자를 `Character`로 좁혀 부분 스냅샷 리터럴을 **컴파일 단계에서** 거부한다.
 *
 * ## 강제 범위(과대 주장 금지)
 * 타입 강제는 이 헬퍼(`MarkCharacterDirty`)를 경유하는 라이브 경로에 한정된다 — 연결 계층
 * (`ws/liveWorldWiring.ts`)이 묶음당 인스턴스 1개를 만들어 이동·세션 종료·수련·전투·지원 효과·사망
 * 경로에 같은 인스턴스로 넘긴다. 금화가 빠지거나 임무 보상을 받는 캐릭터용으로 아이템 명령 묶음
 * (`ws/itemCommandDeps.ts`)이 꼬리 이동 원시 seam으로 만든 인스턴스(`markCharacterDirtyRelocating`)가 하나
 * 더 있고, 상점·금화 주기·제련·패거리·줍기·교환·대화가 받는다. 부팅(`index.ts`)도 패거리 소속 점검(`ws/familySweep.ts`)용으로 같은
 * seam의 인스턴스를 하나 만든다. 하위 원시 seam `SaveEngine.markDirty(collection, id, snapshot: unknown)`은
 * 여전히 열려 있다(현재 원시 seam을 직접 소비하는 characters writer는 없다). 즉
 * 계약은 "이 헬퍼를 경유하는 코드"에서 타입으로 강제되고, 원시 seam을 직접 쓰는 신규 코드는 여전히
 * `markDirty('characters', id, {gold})` 같은 부분 스냅샷을 넣을 수 있다. characters 쓰기를 추가할
 * 때는 이 헬퍼를 경유하라.
 *
 * ## 복사 깊이 결정(characterSchema 기준, 필요한 깊이까지만)
 * 라이브 캐릭터는 in-place로 변이되므로(D-A1 carve-out) 스냅샷이 라이브 객체와 별칭을 공유하면
 * mark 이후 변이가 flush 값에 샌다. 반대로 스냅샷은 **변이 시점마다**(이동 1회·연마 1회·세션 종료 1회)
 * 뜨므로 — flush 주기가 아니라 그보다 잦다 — 재귀 복제·`structuredClone`은 비용이 과하다. 그래서
 * **변이 가능한 컨테이너까지만** 끊는다:
 *  - top-level: 얕은 spread(`{...character}`).
 *  - 배열 필드 `stats`(튜플[5])·`spells`(int[16])·`realm`(튜플[4]): 원소가 number라 1단 복사로 충분.
 *  - 객체 필드 `buffs`(주문번호 → `{until}`)·`statusEffects`(poison/disease → `{until, interval}`,
 *    blind → `{until}`): 컨테이너 + **각 엔트리 객체**를 복사한다. 엔트리는 만료 타이머라 in-place로
 *    갱신될 수 있어 컨테이너만 복사하면 별칭이 남는다.
 *  - 객체 필드 `dailyUses`(→ `fullHeal: {cur, lastReset}`): 컨테이너 + `fullHeal` 엔트리 객체를 복사한다.
 *    판정 경로는 카운터를 in-place로 바꾸지 않고 새 객체로 교체하지만, 스냅샷 계약은 쓰기 방식과
 *    무관하게 지킨다(엔트리가 number 두 개뿐이라 1단 spread로 충분하다).
 *  - 성격 플래그 객체 필드 `hidden`(`{until}`)·`wimpy`(`{threshold}`)·`family`(`{id}`): 값이 객체일 때만
 *    `{ ...value }` 새 참조로 복사한다(`buffs` 선례 — 원소가 number라 1단 spread로 충분하다).
 *    `null`(꺼짐, D3)은 rest spread가 그대로 싣는다. boolean `dmInvisible`·`chaos`는 원시값이라 rest
 *    spread로 충분해 별도 복사가 없다.
 *  - 잠력격발 객체 필드 `upDmg`(`{until, readyAt}`): 값이 객체일 때만 `{ ...value }` 새 참조로 복사한다
 *    (원소가 number·null이라 1단 spread로 충분하다). `null`은 rest spread가 그대로 싣는다.
 *  - 자기 강화 기술 객체 필드 `selfBuffs`(기술 → `{until, readyAt}`): `upDmg`보다 한 단 깊게 복사한다 —
 *    값이 있으면 컨테이너 + **각 엔트리 객체**를 새 참조로 복사한다(엔트리 원소는 number·null이라 1단
 *    spread로 충분하다). 키 부재(undefined)와 값이 undefined인 엔트리는 키를 만들지 않는다.
 *  - 경계 객체 필드 `trapPrepare`(`{active, readyAt}`): `upDmg`와 같이 값이 객체일 때만 `{ ...value }` 새
 *    참조로 복사한다(원소가 boolean·number라 1단 spread로 충분하다). `null`은 rest spread가 그대로 싣는다.
 *  - 줄임말 배열 필드 `aliases`(`{name, body}[]`): 값이 있으면 배열 + **각 엔트리 객체**를 새 참조로
 *    복사한다(엔트리 원소가 string이라 1단 spread로 충분하다). 키 부재는 키를 만들지 않는다.
 *  - 완료한 임무 번호 배열 필드 `completedQuests`(number[]): 값이 있으면 1단 복사한다. 키 부재는 키를 만들지 않는다.
 *  - 무기 숙련 튜플 필드 `weaponProficiency`(튜플[5]): `completedQuests`와 같다.
 *  - `deletedAt`(Date)은 **참조를 그대로 둔다** — soft-delete 시각이라 라이브 경로가 in-place로
 *    변이하지 않고(삭제 시 새 Date를 대입한다) 매 flush마다 Date를 재생성할 이유가 없다.
 *
 * ## `status`는 싣지 않는다 — 라이브가 소유하지 않는 필드
 * 규칙: **라이브가 소유하지 않는 필드는 라이브 값으로 싣지 않는다.** (스냅샷 시점이 소유하는
 * `lastSeenTick`은 `now`가 주입되면 라이브 값 대신 `now()`로 덮어써 이 규칙을 따른다. `now` 미주입이면
 * 라이브 값을 그대로 싣는 예외가 있다 — 아래 D4 절.)
 * `status`는 soft-delete 경로
 * (`characterRepository.softDelete`)가 단독으로 소유하는 권한 필드이고, 라이브 경로는 이 값을 변이하지
 * 않는다. 라이브 스냅샷이 `status`를 실으면 LWW에서 **라이브가 삭제 경로를 되돌린다** — 세션이 살아 있는
 * 동안 형제 세션이 그 캐릭터를 삭제하면(계정당 다중 소켓이 허용되고 `assertOwnership`은 라이브 레지스트리를
 * 조회하지 않는다), 뒤이은 이동·종료 flush가 `$set {status:'active'}`로 무덤을 되살려 `findByAccount`의
 * `status: {$ne:'deleted'}` 필터를 다시 통과시킨다. 이는 이 헬퍼가 봉쇄하려는 write-loss의 정확한
 * 역방향이므로, `characterRepository`의 `status.removeDefault()` 방어와 같은 편에 서도록 키를 제외한다.
 *
 * 같은 soft-delete 짝인 `deletedAt`은 **제외하지 않는다** — 위 "복사 깊이" 결정대로 참조를 그대로 싣는다.
 * `status`와 갈리는 이유는 되돌림 가능 여부다: `status`는 스키마 default(`'active'`)가 있어 스냅샷이
 * 실으면 무덤을 **되살리는** 값이 되지만, `deletedAt`은 라이브 스냅샷이 지울 수 없다(라이브 객체에 없으면
 * 키가 `$set`에 실리지 않아 저장 값이 보존된다). 게다가 삭제된 캐릭터는 hydrate되지 않으므로 라이브
 * 객체가 `deletedAt`을 들고 있는 경로 자체가 실질적으로 없다. 따라서 제외 규칙의 대상은 "라이브가
 * 소유하지 않으면서 **실리면 권한 경로의 write를 되돌리는** 필드"이고, 현재 그 유일한 원소가 `status`다.
 *
 * ## `lastSeenTick`은 스냅샷 시점이 소유한다 — 라이브가 아니다(D4)
 * `lastSeenTick`(마지막 접속 틱)은 `now`가 주입되면 라이브 값을 스냅샷 기준으로 쓰지 않고 **스냅샷을 뜨는
 * 시점**의 `now()`로 덮어쓴다(라이브 객체도 hydrate가 진입 시점 `now`로 맞춘 값을 들지만 저장 기준은 스냅샷
 * 시점이다). 오라클은
 * `update_ply`마다 `lasttime[LT_HOURS].ltime`을 갱신하는데, 포트에는 접속자 주기 저장이 없으므로 변이·세션
 * 종료 스냅샷이 가장 가까운 지점이다. 팩토리가 `now`를 주입받으면 갓 만든 스냅샷 로컬에만
 * `lastSeenTick = now()`를 대입하고 라이브 객체는 건드리지 않는다(라이브에 키가 없으면 계속 없고, 있으면 그
 * 값이 유지된다). 그래서 저장되는 `(until들, lastSeenTick)`은 항상 같은 스냅샷에서 나온 짝이다(§3.3).
 * `now`를 주입하지 않으면(단위 테스트·1인자 호출처) 라이브 값을 rest spread로 그대로 싣는다 — 라이브에
 * 키가 없으면 스냅샷에도 키가 없다. 운영 연결(`liveWorldWiring`)은 묶음의 단일 `now`를 넘긴다.
 *
 * ## 전체 문서라서 함께 실리는 필드(호출처 주의)
 * 부분 스냅샷과 달리 `schemaVersion`도 매 flush마다 `$set`된다. 라이브 캐릭터는 load 시 backfill 체인으로
 * 현재 버전(`CURRENT_CHARACTER_SCHEMA_VERSION`)까지 올라가 있으므로, 첫 flush가 구버전 저장 문서를 현재
 * 버전으로 영구히 올린다(migration-on-save). backfill이 시딩한 필드(예 v7의 `dailyUses`)도 함께 실린다.
 *
 * ## optional 키 형태 보존
 * 스냅샷은 `updateById` patch로 `$set`에 실리므로, 원본에 없는 키를 `undefined`로 만들면 문서 형태가
 * 바뀐다. `buffs`·`statusEffects`는 값이 있을 때만 대입하고(얕은 spread는 원본에 없는 키를 만들지
 * 않는다), 엔트리 값이 `undefined`인 키도 스냅샷에 만들지 않는다. 성격 플래그 `hidden`·`wimpy`·`family`도
 * 같다 — 원본에 키가 없으면 스냅샷에도 키가 없고, `null`이면 `null`을, 객체면 새 참조를 싣는다. 끄기 값
 * `null`/`false`를 지우지 않고 싣는 것은 `$set`만 쓰는 flush가 꺼짐을 저장하는 유일한 경로이기 때문이다(D3).
 * 잠력격발 `upDmg`도 같다 — 키 부재는 키 없음, `null`은 `null`, 객체는 새 참조이고, 끄기 값 `until: null`이
 * 담긴 객체도 그대로 실어야 flush가 정리 상태를 저장한다.
 * 경계 `trapPrepare`도 같다 — 끄기 값 `active: false`가 담긴 객체를 그대로 실어야 flush가 꺼짐을 저장한다.
 */

/** characters 컬렉션 이름 — 라이브 markDirty 호출처가 공유하는 단일 리터럴. */
export const CHARACTERS_COLLECTION = 'characters'

/** 라이브 markDirty seam(원시). 헬퍼가 감싸는 하위 레이어다. */
export type RawMarkDirty = (collection: string, id: string, snapshot: unknown) => void

/**
 * 타입 좁힌 characters markDirty seam. 인자가 전체 `Character`라 부분 스냅샷은 타입 에러다.
 */
export type MarkCharacterDirty = (id: string, character: Character) => void

type Buffs = NonNullable<Character['buffs']>
type StatusEffects = NonNullable<Character['statusEffects']>
type StatusEffectName = keyof StatusEffects
type DailyUses = Character['dailyUses']

/** 라이브 스냅샷 형태 — `status`를 제외한 전체 Character 문서(파일 상단 "`status`는 싣지 않는다" 참조). */
export type CharacterSnapshot = Omit<Character, 'status'>

/** buffs 컨테이너 + 각 엔트리 객체를 복사한다. 값이 undefined인 키는 스냅샷에 만들지 않는다. */
function copyBuffs(buffs: Buffs): Buffs {
  const entries: [string, { until: number }][] = []
  for (const [spellNo, entry] of Object.entries(buffs)) {
    if (entry !== undefined) entries.push([spellNo, { ...entry }])
  }
  return Object.fromEntries(entries)
}

/** dailyUses 컨테이너 + fullHeal 엔트리 객체를 복사한다. */
function copyDailyUses(dailyUses: DailyUses): DailyUses {
  return { ...dailyUses, fullHeal: { ...dailyUses.fullHeal } }
}

/** statusEffects 효과 하나를 원본에서 복사본으로 옮긴다(값이 없으면 키를 만들지 않는다). */
type StatusEffectCopier = (from: StatusEffects, to: StatusEffects) => void

/**
 * statusEffects 키별 복사기 목록. 효과마다 값 형태가 서로 달라(poison/disease는 interval 보유,
 * blind/silence/fear는 미보유) 인덱스 순회로는 타입이 좁혀지지 않으므로 키별 복사기로 나눈다.
 *
 * `satisfies Record<StatusEffectName, ...>`가 **exhaustive를 컴파일에서 강제**한다 — 스키마에 네 번째
 * 효과가 추가되면 이 리터럴에서 누락 프로퍼티 에러가 난다(조용한 스냅샷 누락 = stale write 재발 방지).
 * copyStatusEffects는 등록된 복사기를 전부 적용하므로 목록에 추가하는 것만으로 반영된다.
 */
const STATUS_EFFECT_COPIERS = {
  poison: (from, to) => {
    if (from.poison !== undefined) to.poison = { ...from.poison }
  },
  disease: (from, to) => {
    if (from.disease !== undefined) to.disease = { ...from.disease }
  },
  blind: (from, to) => {
    if (from.blind !== undefined) to.blind = { ...from.blind }
  },
  silence: (from, to) => {
    if (from.silence !== undefined) to.silence = { ...from.silence }
  },
  fear: (from, to) => {
    if (from.fear !== undefined) to.fear = { ...from.fear }
  },
} satisfies Record<StatusEffectName, StatusEffectCopier>

/** 복사기 목록을 모듈 로드 시 1회 파생한다 — flush 경로에서 호출마다 배열을 재생성하지 않는다. */
const STATUS_EFFECT_COPIER_LIST: readonly StatusEffectCopier[] =
  Object.values(STATUS_EFFECT_COPIERS)

/** statusEffects 컨테이너 + 각 엔트리 객체를 복사한다(등록된 복사기 전부 적용). */
function copyStatusEffects(effects: StatusEffects): StatusEffects {
  const copy: StatusEffects = {}
  for (const copier of STATUS_EFFECT_COPIER_LIST) copier(effects, copy)
  return copy
}

/**
 * 라이브 캐릭터에서 별칭 없는 스냅샷을 만든다(복사 깊이는 파일 상단 결정 참조).
 * `status`는 라이브가 소유하지 않는 필드라 구조분해로 떨궈 스냅샷에 넣지 않는다.
 */
function snapshotCharacter(character: Character): CharacterSnapshot {
  // 구조분해 rest가 이미 distinct 객체다 — 다시 spread하면 전 필드를 두 번 복사하게 되므로,
  // 갓 만든 이 로컬에 가변 컨테이너만 덮어쓴다(변이 시점마다 도는 경로라 복사 1회로 줄인다).
  const { status: _status, ...snapshot } = character
  snapshot.stats = [...character.stats]
  snapshot.spells = [...character.spells]
  snapshot.realm = [...character.realm]
  snapshot.dailyUses = copyDailyUses(character.dailyUses)
  if (character.buffs !== undefined) snapshot.buffs = copyBuffs(character.buffs)
  if (character.statusEffects !== undefined) {
    snapshot.statusEffects = copyStatusEffects(character.statusEffects)
  }
  // 성격 플래그 객체 필드 — undefined는 키를 만들지 않고 null은 rest spread가 이미 실었다.
  if (character.hidden != null) snapshot.hidden = { ...character.hidden }
  if (character.wimpy != null) snapshot.wimpy = { ...character.wimpy }
  if (character.family != null) snapshot.family = { ...character.family }
  // 잠력격발 — undefined는 키를 만들지 않고 null은 rest spread가 이미 실었다.
  if (character.upDmg != null) snapshot.upDmg = { ...character.upDmg }
  // 자기 강화 기술 — 컨테이너 + 엔트리 2단 복사. undefined는 키를 만들지 않는다.
  if (character.selfBuffs !== undefined) {
    snapshot.selfBuffs = Object.fromEntries(
      Object.entries(character.selfBuffs).flatMap(([skill, entry]) =>
        entry === undefined ? [] : [[skill, { ...entry }]],
      ),
    )
  }
  // 경계 — undefined는 키를 만들지 않고 null은 rest spread가 이미 실었다.
  if (character.trapPrepare != null) snapshot.trapPrepare = { ...character.trapPrepare }
  // 줄임말 — 배열 + 각 엔트리 새 참조. undefined는 키를 만들지 않는다.
  if (character.aliases !== undefined)
    snapshot.aliases = character.aliases.map((entry) => ({ ...entry }))
  // 완료한 임무 번호 — 배열 새 참조. undefined는 키를 만들지 않는다.
  if (character.completedQuests !== undefined)
    snapshot.completedQuests = [...character.completedQuests]
  // 무기 숙련 — 튜플 새 참조. undefined는 키를 만들지 않는다.
  if (character.weaponProficiency !== undefined)
    snapshot.weaponProficiency = [...character.weaponProficiency]
  return snapshot
}

/**
 * 원시 markDirty seam을 characters 전용 seam으로 좁힌다.
 *
 * 반환 함수는 호출 시점의 전체 문서 스냅샷을 떠서 `markDirty('characters', id, snapshot)`으로 넘긴다.
 * 호출처는 스냅샷 복사를 직접 하지 않는다 — distinct 참조 책임은 이 헬퍼가 단독으로 담당한다.
 * `now`(월드 틱)를 주면 스냅샷마다 `lastSeenTick: now()`를 싣는다(파일 상단 D4 절 참조).
 * `wallNowMs`(벽시계 epoch ms)를 주면 같은 규칙으로 `lastSeenAtMs`를 싣는다(사용자정보 "마지막 접속시간").
 */
export function createMarkCharacterDirty(
  markDirty: RawMarkDirty,
  now?: () => number,
  wallNowMs?: () => number,
): MarkCharacterDirty {
  return (id: string, character: Character): void => {
    const snapshot = snapshotCharacter(character)
    // 갓 만든 스냅샷 로컬에만 대입한다 — 라이브 객체는 변이하지 않는다.
    if (now !== undefined) snapshot.lastSeenTick = now()
    if (wallNowMs !== undefined) snapshot.lastSeenAtMs = wallNowMs()
    markDirty(CHARACTERS_COLLECTION, id, snapshot)
  }
}

/** 보류 스냅샷 gold 재마킹 seam — 검증 통과 시 마킹하고 true, 실패면 마킹 없이 false. */
export type RebaseCharacterSnapshotGold = (id: string, pending: unknown, gold: number) => boolean

/** 검증 실패를 남기는 최소 logger seam(console 금지). */
export interface RebaseLogger {
  error(context: Record<string, unknown>, message: string): void
}

/**
 * 라이브 엔트리가 없을 때 보류 스냅샷(`peekPending('characters', id)`)의 gold만 바꿔 재마킹하는 헬퍼를
 * 만든다(bank-write-behind-coordination 스펙 §3.4 기준 문서 규칙 — 라이브 없음·보류 스냅샷 있음 행).
 *
 * 보류 스냅샷은 원시 `markDirty`로 들어왔을 수 있으므로 hydrate overlay와 같은 스키마 인스턴스
 * (`characterPatchSchema`)로 검증한다. 검증 실패는 던지지 않고 error 1건을 남긴 뒤 마킹하지 않는다 —
 * 손상 스냅샷을 gold만 고쳐 다시 영속하면 손상이 그대로 남는다.
 *
 * 성공이면 원본 스냅샷의 키 형태를 그대로 두고 gold만 바꾼 **새 객체**를 마킹한다. 원본은 tracker가
 * 보관한 라이브 참조일 수 있어(`peekPending` 계약) 변이하지 않는다.
 */
export function createRebaseCharacterSnapshotGold(
  markDirty: RawMarkDirty,
  logger: RebaseLogger,
): RebaseCharacterSnapshotGold {
  return (id: string, pending: unknown, gold: number): boolean => {
    const parsed = characterPatchSchema.safeParse(pending)
    if (!parsed.success) {
      logger.error(
        { characterId: id, issues: parsed.error.issues },
        'rebaseCharacterSnapshotGold: 보류 캐릭터 스냅샷 검증 실패 — 재마킹하지 않는다',
      )
      return false
    }
    // safeParse 성공이면 pending은 객체다. 파싱 결과가 아니라 원본을 펼쳐 키 형태를 보존한다.
    markDirty(CHARACTERS_COLLECTION, id, { ...(pending as Record<string, unknown>), gold })
    return true
  }
}
