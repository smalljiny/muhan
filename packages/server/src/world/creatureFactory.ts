import type { CreatureInstance, ItemInstance } from 'shared'
import { F_ISSET, MNRGLD } from './hexFlags.js'
import { toItemInstance, type RawItem } from './itemInstance.js'

/**
 * 크리처 인스턴스 팩토리 — 몬스터 템플릿/embedded 몬스터를 라이브 `CreatureInstance`를 생성한다.
 *
 * 두 출처(spec §2, 플랜 T2.2):
 *   (a) `fromEmbedded` — 방 파일에 박힌 완전한 creature 구조체(빌더 커스터마이즈, `templateId=null`).
 *       방 파일에 저장된 소지품(`inventory`)을 중첩 내용물까지 아이템 인스턴스로 바꿔 그대로 싣는다
 *       (굴림·인챈트 없음, id `${instanceId}:i<n>`, 중첩은 `.<m>`을 잇는다).
 *   (b) `fromTemplate` — `creatures.json`을 id로 조회(perm/random 스폰·MSUMMO 소환용, `templateId`=id).
 *
 * instanceId는 결정적(`${roomId}:c${idx}`, Math.random/Date.now 미사용, ItemInstance instanceId 선례).
 * 굴림은 두 seam으로 위임한다(A9 §17):
 *   - 금화 seam `CreatureRng` — 기본 stub은 결정적 identity, 실 굴림은 `world/worldRng.ts`의 `creatureRng`.
 *   - 소지품 seam `CarryRoller` — 템플릿 스폰만 쓰며 기본은 빈손, 실 굴림은 `items/carryRoll.ts`의
 *     `createCarryRoller`. 호출 순서는 소지품 → 금화다(오라클 room.c·update.c·creature.c와 같은 mrand 순서).
 */

/**
 * 인스턴스 생성 입력 소스의 최소 shape. 방 embedded 몬스터(rooms.json `monsters[]`, T2.0 전체 필드)와
 * 몬스터 템플릿(creatures.json 엔트리)이 모두 구조적으로 이 타입을 만족한다(추가 필드 무시).
 *
 * `CreatureInstance`와 겹치는 8개 스탯 필드는 `Pick`으로 파생해 자동 동기화한다 — 인스턴스 쪽
 * 필드 이름/타입이 바뀌면 이 입력 타입도 함께 이동해 구조적 호환 계약이 컴파일 시점에 유지된다.
 */
export type CreatureSource = Pick<
  CreatureInstance,
  | 'name'
  | 'level'
  | 'hpmax'
  | 'mpmax'
  | 'dexterity'
  | 'gold'
  | 'special'
  | 'armor'
  | 'thaco'
  | 'ndice'
  | 'sdice'
  | 'pdice'
  | 'flags'
  // 마법 읽기 필드(Story 2) — 소스 JSON에 존재하는 4개만 Pick한다. realm은 소스에 없으므로
  // 제외하고 materialize가 상수 기본값을 채운다(아래 주석 참조).
  | 'spells'
  | 'class'
  | 'intelligence'
  | 'piety'
  // 사망 분배 읽기 필드(Story 6) — creatures.json / rooms.json monsters[]에 항상 존재한다.
  // CreatureInstance에서 optional이라 Pick 결과도 optional이지만, 소스는 항상 값을 보유하므로
  // materialize가 실값을 옮긴다. Story 7 사망 처리가 킬 경험치·성향 변동에 읽는다.
  | 'experience'
  | 'alignment'
  // 이름 매칭용 별칭(Story 4) — creatures.json / rooms.json monsters[]에 항상 존재한다(별칭이
  // 없으면 빈 배열). CreatureInstance에서 optional이라 Pick 결과도 optional이며, materialize가
  // 없으면 빈 배열로 정규화한다.
  | 'keys'
  // 묘사(info-look-target D5) — creatures.json / rooms.json monsters[]에 존재한다. CreatureInstance에서
  // optional이라 Pick 결과도 optional이며, materialize가 없으면 빈 문자열로 정규화한다.
  | 'description'
  // 기본 대화 문구(monster-keyword-talk D15) — `description`과 같은 선택 필드다.
  | 'talk'
  // 처치 임무 번호(monster-kill-quests §3.1) — `talk`과 같은 선택 필드다.
  | 'questnum'
>

/**
 * 금화 굴림 seam. base gold(템플릿/embedded 값)를 받아 실제 소지 gold를 반환한다.
 * 기본 stub은 결정적 identity(base 그대로) — 단위 테스트가 결정적으로 통과한다.
 *
 * 호출 여부는 rollGold가 MNRGLD·gold>0으로 정한다(seam은 굴림만). 오라클
 * `if(!F_ISSET(crt, MNRGLD) && crt->gold)` 게이트(update.c:186·room.c:378·creature.c:881)를
 * 팩토리가 재현하므로, 고정 금화(MNRGLD) 몬스터와 금화 0 몬스터에는 이 함수가 호출되지 않는다.
 * 템플릿 스폰에서는 소지품 seam(`CarryRoller`)을 부른 뒤에 불린다.
 */
export type CreatureRng = (baseGold: number) => number

/** 결정적 기본 rng — gold를 랜덤화하지 않고 그대로 둔다. 실 굴림은 `world/worldRng.ts`의 `creatureRng`. */
export const defaultCreatureRng: CreatureRng = (baseGold) => baseGold

/**
 * 템플릿 스폰 소지품의 값 변동 방식. `'fixed'` = perm 리스폰(값 그대로, 오라클 room.c),
 * `'jitter'` = random 배회·소환(값 ±10%, 오라클 update.c·creature.c).
 */
export type CarryValueMode = 'fixed' | 'jitter'

/** 소지품 굴림 입력 — 템플릿 `carry[10]`, 몬스터 flags(MNRGLD 판정), 소지품 id 앞부분, 값 변동 방식. */
export interface CarryRollInput {
  readonly carry: readonly number[]
  readonly creatureFlags: string
  readonly creatureInstanceId: string
  readonly valueMode: CarryValueMode
}

/**
 * 템플릿 스폰 소지품 굴림 seam. 구현(`items/carryRoll.ts`)은 아이템 템플릿 인덱스와 `mrand`를 쥔다.
 * 타입을 팩토리에 두어 팩토리가 `items/`를 import하지 않게 한다(`CreatureRng`와 같은 방식).
 */
export type CarryRoller = (input: CarryRollInput) => ItemInstance[]

/** 결정적 기본 소지품 굴림기 — 난수를 쓰지 않고 빈손을 돌려준다. */
export const defaultCarryRoller: CarryRoller = () => []

/** 템플릿 스폰 소지품 옵션 — 굴림기와 값 변동 방식(perm `'fixed'`, random·소환 `'jitter'`). */
export interface CarrySpawn {
  readonly roller: CarryRoller
  readonly valueMode: CarryValueMode
}

/** 몬스터 템플릿 입력 — `CreatureSource`에 소지 슬롯 `carry[10]`(objnum, 0 = 빈칸)을 더한다. */
export type TemplateCreatureSource = CreatureSource & { readonly carry?: readonly number[] }

/**
 * embedded 몬스터 입력 — `CreatureSource`에 방 파일에 저장된 소지품(raw 아이템 트리)과 판매 목록
 * `carry[10]`(objnum, 0 = 빈칸)을 더한다. `inventory` 키가 없으면 빈손, `carry` 키가 없으면 빈 판매 목록이다.
 */
export type EmbeddedCreatureSource = CreatureSource & {
  readonly inventory?: readonly RawItem[]
  readonly carry?: readonly number[]
}

/** 결정적 instanceId 생성 — 방 id + 방 내 인덱스. 방 id가 유일하고 idx가 방 내 유일해 전역 유일. */
function creatureInstanceId(roomId: number, idx: number): string {
  return `${roomId}:c${idx}`
}

/**
 * 금화 랜덤화 게이트(오라클 update.c:186·room.c:378·creature.c:881) — 고정 금화(MNRGLD)
 * 몬스터와 금화 0 몬스터는 rng를 호출하지 않고 소스 금화를 그대로 쓴다.
 */
function rollGold(src: CreatureSource, rng: CreatureRng): number {
  return !F_ISSET(src.flags, MNRGLD) && src.gold > 0 ? rng(src.gold) : src.gold
}

/**
 * 공통 인스턴스 생성 — 소스 스탯을 라이브 인스턴스로 옮긴다. hpcur=hpmax·mpcur=mpmax(스폰 시 만신),
 * enemies는 빈 배열(E6 전투가 채우는 seam), 타이머 필드는 미설정(next-action 큐가 세팅).
 * instanceId·소지품·금화는 호출측이 정해 넘긴다(소지품 id가 instanceId를 앞부분으로 쓰므로).
 * `src.carry`는 판매 목록 소스 값이다(템플릿·embedded 공통, 소지품 굴림과 별개).
 */
function materialize(
  src: CreatureSource & { readonly carry?: readonly number[] },
  instanceId: string,
  templateId: number | null,
  inventory: ItemInstance[],
  gold: number,
): CreatureInstance {
  return {
    instanceId,
    templateId,
    name: src.name,
    level: src.level,
    hpmax: src.hpmax,
    hpcur: src.hpmax,
    mpmax: src.mpmax,
    mpcur: src.mpmax,
    dexterity: src.dexterity,
    gold,
    special: src.special,
    // 전투 스탯(D6) — 소스에서 그대로 옮긴다(콘텐츠 불변). embedded는 templateId=null이라 재조회 불가.
    armor: src.armor,
    thaco: src.thaco,
    ndice: src.ndice,
    sdice: src.sdice,
    pdice: src.pdice,
    // 마법 읽기 필드(Story 2) — spells·class·intelligence·piety는 소스에서 그대로 옮긴다(콘텐츠 불변).
    // realm은 소스 JSON에 없으므로 상수 [0,0,0,0]을 기본값으로 채운다 — port readCrt가 offset 380
    // realm을 추출하지 않아 기준 값이 전 몬스터 0이며, 이 기본값은 추출 결과와 byte-identical이다.
    // 실 realm 추출·성장 write(addrealm)는 #85가 담당한다.
    spells: src.spells,
    class: src.class,
    intelligence: src.intelligence,
    piety: src.piety,
    realm: [0, 0, 0, 0],
    // 사망 분배 읽기 필드(Story 6) — 소스에서 그대로 옮긴다(콘텐츠 불변). 소스 JSON이 항상
    // 두 키를 보유하므로 실값을 채운다(Story 7 킬 경험치·성향 변동 입력).
    experience: src.experience,
    alignment: src.alignment,
    // 이름 매칭용 별칭(Story 4) — 소스에서 옮긴다(콘텐츠 불변). 소스에 없어도 빈 배열로
    // 정규화한다(undefined 금지 — 대상 매처가 두 경우를 따로 처리하지 않도록). 배열은 인스턴스마다
    // 복사한다 — 같은 템플릿에서 스폰된 전 인스턴스가 한 배열을 공유하지 않게(realm 선례).
    keys: [...(src.keys ?? [])],
    // 판매 목록(monster-shop-purchase) — 소스 carry를 인스턴스마다 새 배열로 옮긴다(keys 선례).
    // 소스에 없으면 빈 배열로 정규화한다(P1: 타입은 선택 필드지만 라이브 값은 항상 배열).
    carry: [...(src.carry ?? [])],
    // 묘사(info-look-target D5) — 소스에서 옮긴다(콘텐츠 불변). 소스에 없으면 빈 문자열로 정규화한다
    // (팩토리가 항상 채운다 — `봐` 핸들러가 undefined를 따로 처리하지 않도록).
    description: src.description ?? '',
    // 기본 대화 문구(monster-keyword-talk D15) — 소스에서 옮기고, 없으면 빈 문자열로 정규화한다.
    talk: src.talk ?? '',
    // 처치 임무 번호(monster-kill-quests §3.1) — 소스에서 옮기고, 없으면 0(임무 없음)으로 정규화한다.
    questnum: src.questnum ?? 0,
    flags: src.flags,
    enemies: [],
    // inventory는 라이브 가변 배열(scavenge 회수분·Story 5 드롭 출처). embedded는 방 파일 소지품을
    // 그대로 싣고, 템플릿 스폰은 fromTemplate이 소지품 seam으로 굴린 결과를 싣는다.
    inventory,
  }
}

/**
 * (a) 방 embedded 몬스터를 라이브 인스턴스를 생성한다. `templateId=null`(인라인 데이터라
 * 템플릿 링크 없음). embedded 스탯은 빌더 커스터마이즈로 템플릿과 다를 수 있으므로 그대로 쓴다.
 * 저장된 소지품은 `${instanceId}:i<n>` id로 중첩까지 변환해 싣는다(굴림·인챈트 없음).
 */
export function fromEmbedded(
  src: EmbeddedCreatureSource,
  roomId: number,
  idx: number,
  rng: CreatureRng = defaultCreatureRng,
): CreatureInstance {
  const instanceId = creatureInstanceId(roomId, idx)
  const inventory = (src.inventory ?? []).map((item, n) =>
    toItemInstance(item, instanceId, `i${n}`),
  )
  return materialize(src, instanceId, null, inventory, rollGold(src, rng))
}

/**
 * (b) 템플릿 번호로 `creaturesById`를 조회해 인스턴스를 생성한다(perm/random 스폰·MSUMMO 소환).
 * 알 수 없는 id면 undefined(호출측이 스폰을 건너뛴다). `templateId`=조회 id.
 * `carry` 옵션이 있고 템플릿에 `carry`가 있으면 소지품을 먼저 굴린 뒤 금화를 굴린다. 둘 중 하나라도
 * 없으면 빈손이고 소지품 난수를 쓰지 않는다(침공은 옵션을 넘기지 않는다).
 */
export function fromTemplate(
  templateId: number,
  roomId: number,
  idx: number,
  rng: CreatureRng,
  creaturesById: ReadonlyMap<number, TemplateCreatureSource>,
  carry?: CarrySpawn,
): CreatureInstance | undefined {
  const src = creaturesById.get(templateId)
  if (src === undefined) return undefined
  const instanceId = creatureInstanceId(roomId, idx)
  const inventory =
    src.carry === undefined || carry === undefined
      ? []
      : carry.roller({
          carry: src.carry,
          creatureFlags: src.flags,
          creatureInstanceId: instanceId,
          valueMode: carry.valueMode,
        })
  // 소지품을 만든 뒤에 금화를 굴린다 — 같은 mrand를 쓸 때 오라클 굴림 순서와 맞춘다.
  return materialize(src, instanceId, templateId, inventory, rollGold(src, rng))
}
