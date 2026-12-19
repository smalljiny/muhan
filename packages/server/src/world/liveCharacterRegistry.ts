import type { Character, ObjectInstance } from 'shared'

/**
 * 라이브 캐릭터 상태 레지스트리 — character._id 키의 인메모리 저장소.
 *
 * 이 레지스트리는 combatRegistry와 **분리한다**(결정 D-A). 이 토픽은 장비·유효 스탯을 다루지
 * 않으므로 `PlayerCombatState`(유효 스탯 컨텍스트·장비 해석을 요구)를 파생할 수 없고,
 * 전투상태는 `liveWorldWiring`이 진입 시 `LiveCharacter`에서 `PlayerCombatState`를 파생해
 * combatRegistry에 따로 등록한다(ws/liveWorldWiring.ts). 두 레지스트리를 나눠 두어도 통합 재설계가
 * 필요하지 않다. 이 모듈은
 * `combat/`에서 아무것도 import하지 않는다.
 */

/**
 * 라이브 캐릭터 엔트리 — 세션에 부착된 가변 Character 문서.
 *
 * 방 위치의 단일 출처는 `character.currentRoom`이며, LiveCharacter에 별도 방 필드를 두지
 * 않는다(D-A1). 같은 원칙을 소유 계정에도 적용한다 — 소유 계정은 `character.accountId`(필수 FK,
 * character.ts:64)로 역참조하고 별도 `accountId` 필드를 복제하지 않는다(같은 값의 출처가 둘이 되어
 * 분기하는 것을 구조적으로 막는다). `character`는 라이브 가변 문서로, `currentRoom`은 in-place
 * 갱신하고 나머지 필드(HP·MP·spells·realm·gold·statusEffects)는 각 writer(명령 핸들러·tick 라운드·
 * health-pulse·사망 seam 등)가 새 문서로 `register` 교체한다.
 *
 * `inventory`는 소유 아이템 인스턴스의 라이브 사본이다. **필수 필드로 둔다** — optional이면
 * 로드를 빠뜨린 엔트리가 조용히 "빈 인벤"으로 관측되어, 소지품이 있는 캐릭터가 아무것도 못 찾는
 * 상태가 타입 검사를 통과한다. 필수로 두면 엔트리를 만드는 모든 경로가 인벤 출처를 진술하게 된다.
 *
 * 인스턴스만 담고 템플릿(objmon 스탯·이름)은 담지 않는다 — 결합은 `items/objectPairing`이
 * `objnum`으로 그때그때 수행한다(같은 값의 출처가 둘로 갈리지 않게 한다).
 */
export interface LiveCharacter {
  readonly character: Character
  readonly inventory: readonly ObjectInstance[]
}

/**
 * 라이브 캐릭터 레지스트리 API — character._id 키로 라이브 엔트리를 관리한다.
 */
export interface LiveCharacterRegistry {
  /** 라이브 엔트리를 character._id 키로 등록한다(참조 보유). */
  register(live: LiveCharacter): void
  /** characterId로 등록된 라이브 엔트리 참조를 조회한다. 미등록이면 undefined. */
  get(characterId: string): LiveCharacter | undefined
  /** characterId로 등록된 라이브 엔트리를 제거한다. */
  remove(characterId: string): void
  /** characterId 등록 여부. */
  has(characterId: string): boolean
  /** 등록된 모든 엔트리의 스냅샷 배열을 반환한다. */
  list(): LiveCharacter[]
}

/**
 * 새 라이브 캐릭터 레지스트리를 만든다. 반환 객체가 Map을 클로저로 소유하므로 인스턴스 간
 * 상태를 공유하지 않는다(전역 싱글턴 미조회).
 */
export function createLiveCharacterRegistry(): LiveCharacterRegistry {
  const entries = new Map<string, LiveCharacter>()
  return {
    register(live) {
      entries.set(live.character._id, live)
    },
    get(characterId) {
      return entries.get(characterId)
    },
    remove(characterId) {
      entries.delete(characterId)
    },
    has(characterId) {
      return entries.has(characterId)
    },
    list() {
      return [...entries.values()]
    },
  }
}
