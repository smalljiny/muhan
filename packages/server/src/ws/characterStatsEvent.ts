import {
  effectiveStatsAt,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
  type ServerEvent,
} from 'shared'
import { emittedTitle } from '../character/titleDescription.js'

/** `character:stats` 이벤트 — 와이어 계약에서 파생한다(수기 재선언 금지, `RoomView` 선례). */
export type CharacterStatsEvent = Extract<ServerEvent, { type: 'character:stats' }>

/**
 * 캐릭터 문서를 `character:stats` 스냅샷 이벤트로 변환한다. 입력을 변형하지 않는 순수 함수다.
 *
 * ## 왜 핸들러가 아니라 별도 모듈인가
 * 이 이벤트는 전투 전용이 아니라 **스탯이 바뀌는 모든 명령**(공격·훈련·연마)이 공유하는 통일
 * 통지 경로다(스펙 D10). 첫 소비자인 attack 핸들러 안에 두면 다음 소비자가 그 핸들러를 import하게
 * 되어(명령 핸들러끼리 결합) 연결 그래프가 꼬이거나, 결합을 피하려고 각자 변환을 복사해 같은
 * 이벤트의 파생 규칙이 갈린다. 생산자를 여기 하나로 둔다. 진입·재접속 진입 뷰(`fsm/liveWorldEntry.ts`)와
 * 금화 줍기(`handlers/get.ts`)도 같은 생산자를 쓴다.
 *
 * ## 발생 규약 — 금화·능력치를 바꾸는 경로
 * 클라이언트 스탯 패널은 이 이벤트 **하나만** 보고 이름·칭호·체력·도력·레벨·경험치·능력치·금화를 갱신하고,
 * 클라이언트는 지금의 직업도 이 이벤트로 안다. 따라서
 * 금화나 능력치(또는 이 이벤트가 싣는 다른 값)를 바꾸는 경로를 새로 더하면(예: 사망 시 금화 손실, 상점
 * 거래), 그 경로는 **같은 응답에 이 함수로 만든 `character:stats`를 덧붙여야 한다** — 갱신 이후 문서로.
 * 빠뜨리면 다른 통지(예: `item:gotGold.gold`)는 새 값을 싣는데 패널만 다음 스탯 통지까지 옛 값에 머문다.
 *
 * ## 문서 값과 파생 값
 * `hpCurrent`·`mpCurrent`·`experience`·`level`·`gold`·`class`·`name`은 캐릭터 문서에서
 * 그대로 옮긴다. `title`은 고른 칭호를 `emittedTitle`로 거른 값이고, 없으면 `null`이다.
 * `stats`는 통지 시점 `now`의 유효 능력치(`effectiveStatsAt` — base + 활성 자기 강화 기술의 가산)다
 * (class-self-buff-skills D4). 원본 점수 화면이 가산된 능력치 필드를 보이는 것과 같다. 반면 `hpMax`·`mpMax`는 문서에 없다 — `progression/maxResolvers`의 compute-on-read
 * 계약대로 `class`·`level`에서 매번 파생한다(저장하지 않는다). 닫힌 식과 CARETAKER 오버라이드는
 * 그 모듈이 단독으로 담당하므로 여기서 산술을 재구현하지 않는다. 활성 잠력격발(`isUpDmgActive`)이면
 * 유효 최대치 래퍼(`resolveEffectiveHpMax`·`resolveEffectiveMpMax`)가 기본 최대치에 +100을 더한다 —
 * 활성 여부는 호출자가 넘기는 **통지 시점 `now`** 로 판정한다(hydrate 보정값이 아니다). 만료 직후
 * `hpCurrent > hpMax`가 될 수 있으나 클램프하지 않고 문서 값을 그대로 싣는다(스펙 D6).
 *
 * ⚠ **호출자가 넘기는 문서가 곧 이벤트의 진실이다.** 상태를 바꾼 뒤 갱신 **이전** 문서를 넘기면
 * 클라이언트는 한 박자 뒤처진 스냅샷을 받는다. 델타가 아니라 스냅샷이라 다음 통지에서 수렴하지만,
 * 그 사이 화면은 틀린 값을 보여준다.
 */
export function characterStatsEvent(character: Character, now: number): CharacterStatsEvent {
  return {
    type: 'character:stats',
    hpCurrent: character.hpCurrent,
    hpMax: resolveEffectiveHpMax(character, now),
    mpCurrent: character.mpCurrent,
    mpMax: resolveEffectiveMpMax(character, now),
    experience: character.experience,
    level: character.level,
    // 유효값의 새 튜플이라 라이브 문서의 배열을 공유하지 않는다(이후 문서 변경이 이벤트에 새지 않게).
    stats: effectiveStatsAt(character, now),
    gold: character.gold,
    class: character.class,
    name: character.name,
    title: emittedTitle(character) ?? null,
  }
}
