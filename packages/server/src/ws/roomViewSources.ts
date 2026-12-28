import { composeCharacterFlags } from '../character/flags.js'
import { createKnownRoomResolver, type KnownRoomResolverDeps } from '../exploration/knownPlaces.js'
import type { RoomViewSources } from '../world/roomView.js'
import { hasLight, type SightTraits } from '../world/roomSight.js'

/**
 * roomViewSources — 방 뷰 입력 묶음(`RoomViewSources`)을 라이브 레지스트리·시계·게임 시각으로 조립한다(D7).
 *
 * **1회 생성**해 모든 소비자가 같은 참조를 나눈다(단일 인스턴스 불변식 #3). 두 번 만들면 발생 경로마다
 * 서로 다른 클로저를 쓰게 되어 나중에 해석 규칙이 갈릴 수 있다.
 *
 * - `resolveCharacterName`: 점유자 이름 — 진입 seam(liveWorldBinding)·이동 seam(moveDeps)·presence 방송기가
 *   같은 참조를 쓴다. 미등록이면 undefined.
 * - `resolveActorFlags`: 라이브 문서로 P-flag를 합성한다(전투상태 조립과 같은 tick seam). 미등록이면 빈 hex
 *   (억제 없음)다. 방송기는 이 값으로 PHIDDN·PDMINV 억제(announce)를 판정하고, 방 뷰는 점유자 PHIDDN·PINVIS와
 *   관찰자 PDINVI를 읽는다(#247·#229). 만료된 `hidden`·`buffs`는 비트를 내지 않으므로 다음 스냅샷부터 자동으로
 *   다시 보인다.
 * - `resolveSightTraits`: 라이브 문서의 `race`·`class`와, 넘겨받은 합성 flags(PLIGHT)·착용 물건으로 낸
 *   `hasLight`. flags는 직접 합성하지 않는다 — 부르는 쪽이 같은 캐릭터의 `resolveActorFlags` 결과를 넘긴다.
 *   미등록이면 flags와 무관하게 `{ race: 0, charClass: 0, hasLight: false }`.
 * - `currentHour`: 주입한 게임 시각 함수를 그대로 싣는다.
 * - `resolveKnownRoom`: 라이브 문서의 가 본 방 기록과 지역 배치로 아는 방을 낸다. 배치가 없으면 아는 방이 없다.
 */
export interface RoomViewSourcesDeps extends KnownRoomResolverDeps {
  /** 현재 절대 틱 — flags 합성의 만료 판정 기준. */
  readonly now: () => number
  /** 현재 게임 시각(0~23). */
  readonly currentHour: () => number
}

const UNKNOWN_SIGHT: SightTraits = { race: 0, charClass: 0, hasLight: false }

/** 방 뷰 입력 묶음을 만든다. wiring에서 1회만 부른다. */
export function createRoomViewSources(deps: RoomViewSourcesDeps): RoomViewSources {
  const { liveRegistry, now, currentHour } = deps

  const resolveCharacterName = (characterId: string): string | undefined =>
    liveRegistry.get(characterId)?.character.name

  const resolveActorFlags = (characterId: string): string => {
    const live = liveRegistry.get(characterId)
    return live === undefined ? '' : composeCharacterFlags(live.character, now())
  }

  const resolveSightTraits = (characterId: string, flags: string): SightTraits => {
    const live = liveRegistry.get(characterId)
    if (live === undefined) return UNKNOWN_SIGHT
    return {
      race: live.character.race,
      charClass: live.character.class,
      hasLight: hasLight(
        flags,
        live.inventory.filter((obj) => obj.equipped),
      ),
    }
  }

  return {
    resolveCharacterName,
    resolveActorFlags,
    resolveSightTraits,
    currentHour,
    resolveKnownRoom: createKnownRoomResolver(deps),
  }
}
