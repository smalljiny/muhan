import {
  SECONDS_PER_AGE_YEAR,
  activeSelfBuffs,
  addPlayedSeconds,
  effectiveStatsAt,
  type Character,
  type ObjectInstance,
  type RoomNode,
  type SelfBuffSkill,
  type ServerEvent,
} from 'shared'
import { setChaos } from '../../character/personalityFlags.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { THIEF } from '../../combat/constants.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { relocateOccupant } from '../../world/tryMove.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { commitRefreshedCharacter } from '../commitRefreshedCharacter.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { liveMissingError } from '../writeBackCaster.js'
import { roomViewFor } from './itemObservers.js'

/**
 * 특수 물약(OSPECI, magic1.c:540-600, D6) — pdice로 효과를 고르고, 효과 유무와 무관하게 통지·소비한 뒤 끝난다.
 * 마셔 6~17단계(충전·방 플래그·분류·성향·직업·은신 해제·실행)를 타지 않는다.
 *
 * | pdice | 원본 | 포트 |
 * |---|---|---|
 * | 1 주안과 | 누적 플레이 시간 -1일 | 누적 접속 시간 −1일(하한 0, `addPlayedSeconds`) |
 * | 2 성향과 | PCHAOS 토글 | `chaos` 토글 |
 * | 3 노안과 | 누적 플레이 시간 +1일 | 누적 접속 시간 +1일(상한 포화, `addPlayedSeconds`) |
 * | 4 약병 | 능력치 합이 상한+3 이하면 다섯 능력치 +1 | 같음(OQ2 — 유효 능력치 합·활성 기술 상한 가산) |
 * | 5 초인의 돌 | 아이템 `value` 방으로 이동(레벨 제한) | 같음(OQ3 — 이동 수단은 아래) |
 * | 6 | PPOISN 설정 | 데이터 0개라 이식하지 않는다(D6, 실데이터 테스트가 고정) |
 *
 * 소비: pdice 5만 충전을 줄이고 1 미만이면 파괴, 나머지는 즉시 파괴(:592-598). 본인 반환은 `[...효과 이벤트,
 * item:consumed{drink}, inventory:removed | inventory:updated]`, 관찰자는 효과 뒤 시전자가 있는 방에서
 * `item:observed{drink}`를 받는다(원본 `broadcast_rom`이 이동 뒤 `rom_num`을 읽는다).
 *
 * ## OQ2 — 약병 상한의 PHASTE·PPOWER·PMEDIT·PPRAYD (닫힘, class-self-buff-skills D10)
 * 원본은 기술이 능력치 필드 자체를 바꾸므로 `pstat`이 가산된 값의 합이다. 포트는 영속 `stats`가 base라 `pstat`을
 * 통지 시점의 유효 능력치 합(`effectiveStatsAt`)으로 계산하고, 상한 `total_st`에 활성 기술별 가산
 * (`SPECIAL_POTION_CAP_BONUS` — 활보법 15·기공집결 3·참선 3·신원법 3)을 더한다. 신원법은 효과 가산(+5)과 상한
 * 가산(+3)이 달라 규칙 표를 재사용하지 않는다. 성장분(+1)은 base 능력치에 쓴다.
 *
 * ## OQ3 — 초인의 돌 방 이동 수단
 * 공용 재배치(`relocateOccupant`, world/tryMove.ts)를 출구 없는 문맥으로 쓴다 — 순서(leave 방송 → 점유 제거 →
 * onRoomLeft → 점유 추가 → join 방송 → onRoomEntered)는 이동·도망과 같고, 방송은 `exited`·`entered`다. 원본 대응:
 * 출발은 무음이다(`del_ply_rom` — 문구 없음 = `exited`, announce 없음). 도착은 `add_ply_rom`(room.c:37-40)의
 * "%M%j 도착하였습니다."(PDMINV·PHIDDN이면 억제)이고, 이것이 `entered`의 announce 문구다. 본인에게는 이동처럼 도착
 * 방 `world:room`을 돌려준다. 데이터상 대상은 충전 0인 1개뿐이다.
 *
 * 도착 방 입장 게이트(인원 제한·전용방 등)는 원본처럼 적용하지 않고 hilevel/lolevel만 본다. 현재 데이터의 돌이 가리키는
 * 방은 모두 레벨 제한 0이고 특수 플래그가 없다(`itemUseSpecialPotion.realData.test.ts`가 고정).
 *
 * 재배치 뒤 문서 확정에서 라이브 엔트리가 없으면 `error{internal}`만 돌려주고 소비·통지하지 않는다 — 재배치는 이미
 * 끝난 부분 반영 상태다(attack 선례).
 *
 * ## 문서 확정
 * 효과는 라이브 엔트리를 다시 읽고, 등록 전투상태가 있으면 그 hp·mp를 문서에 얹은(`applyVitals`) 뒤 바꾼다. 확정은
 * `commitRefreshedCharacter`(재조립 → hp·mp 동기 → 등록 → 마킹)다 — 세션 중 hp·mp의 진실인 전투상태가 낡은 문서
 * 값으로 저장되지 않게 한다.
 */

/** 특수 물약 입력 — 마셔 핸들러가 명령당 1회 읽은 값. */
export interface SpecialPotionInput {
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly now: number
  readonly object: ObjectInstance
  readonly correlationId: string | undefined
}

/** 효과 결과 — 본인 효과 이벤트와 관찰 통지를 보낼 방(이동했으면 도착 방). 통지·소비는 마셔 핸들러가 한다. */
export interface SpecialEffect {
  readonly ok: true
  readonly events: readonly ServerEvent[]
  readonly room: RoomNode
}

/** 효과 확정 실패 — 마셔 핸들러는 이 오류만 돌려주고 소비·통지하지 않는다. */
export interface SpecialEffectFailure {
  readonly ok: false
  readonly error: ServerEvent
}

/** pdice별 효과를 적용한다. 효과가 없으면 빈 이벤트와 원래 방을 돌려준다. */
export function applySpecialPotion(
  deps: ItemUseDeps,
  input: SpecialPotionInput,
): SpecialEffect | SpecialEffectFailure {
  const { live, room, object } = input
  const none: SpecialEffect = { ok: true, events: [], room }
  switch (object.pdice) {
    case 1:
      // :542-545 — 누적 접속 시간 하루 감소(하한 0).
      return commitCharacter(deps, input, (c) => ({
        ...c,
        playedSeconds: addPlayedSeconds(c.playedSeconds, -SECONDS_PER_AGE_YEAR),
      }))
    case 2:
      // :547-550 — PCHAOS 토글.
      return commitCharacter(deps, input, (c) => setChaos(c, !c.chaos))
    case 3:
      // :551-553 — 누적 접속 시간 하루 증가(상한 포화).
      return commitCharacter(deps, input, (c) => ({
        ...c,
        playedSeconds: addPlayedSeconds(c.playedSeconds, SECONDS_PER_AGE_YEAR),
      }))
    case 4: {
      const raised = raisedStats(live.character, input.now)
      if (raised === undefined) return none
      return commitCharacter(deps, input, (c) => ({ ...c, stats: raised }))
    }
    case 5:
      return relocateByStone(deps, input) ?? none
    default:
      // pdice 6은 데이터에 없다.
      return none
  }
}

/**
 * 캐릭터 문서 변경 확정 — 라이브 엔트리·등록 전투상태를 다시 읽어 hp·mp를 얹은 문서에 `change`를 적용하고
 * `commitRefreshedCharacter`로 확정한다. 본인 `character:stats`를 돌려준다. 라이브 엔트리가 없으면(조립 오류)
 * undefined.
 */
function commitCharacterDoc(
  deps: ItemUseDeps,
  characterId: string,
  now: number,
  change: (character: Character) => Character,
): { readonly live: LiveCharacter; readonly character: Character } | undefined {
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return undefined
  const registered = deps.combatRegistry.get(characterId)
  const base = registered === undefined ? live.character : applyVitals(live.character, registered)
  const character = change(base)
  commitRefreshedCharacter(deps, live, character, now)
  return { live, character }
}

/**
 * 능력치·성향 변경 확정 → 본인 `character:stats`. 라이브 엔트리가 없으면(세션 종료 경합) pdice 5와 같이
 * 실패를 돌려줘 소비·통지를 막는다.
 */
function commitCharacter(
  deps: ItemUseDeps,
  input: SpecialPotionInput,
  change: (character: Character) => Character,
): SpecialEffect | SpecialEffectFailure {
  const committed = commitCharacterDoc(deps, input.live.character._id, input.now, change)
  if (committed === undefined) return { ok: false, error: liveMissingError(input.correlationId) }
  return {
    ok: true,
    events: [characterStatsEvent(committed.character, input.now)],
    room: input.room,
  }
}

/**
 * 약병 상한 `total_st`의 활성 기술별 가산(magic1.c:554-575 — PHASTE 15·PPOWER 3·PMEDIT 3·PPRAYD 3). 살기충전은
 * 없다. 효과 가산(`SELF_BUFF_RULES`)과 값이 달라(신원법 3 대 5) 약병 전용 표로 둔다.
 */
const SPECIAL_POTION_CAP_BONUS: Readonly<Partial<Record<SelfBuffSkill, number>>> = {
  haste: 15,
  power: 3,
  meditate: 3,
  pray: 3,
}

/**
 * pdice 4 약병(:554-575) — `pstat > total_st + 3`이면 효과 없음(undefined), 아니면 base 다섯 능력치 +1.
 * `pstat`은 `now`의 유효 능력치 합, `total_st = 54 + trunc(level/4) + (class > THIEF ? 25 : 0)` + 활성 기술의
 * 상한 가산(OQ2 닫힘, class-self-buff-skills D10).
 */
function raisedStats(character: Character, now: number): Character['stats'] | undefined {
  const pstat = effectiveStatsAt(character, now).reduce((sum, value) => sum + value, 0)
  const capBonus = activeSelfBuffs(character, now).reduce(
    (sum, skill) => sum + (SPECIAL_POTION_CAP_BONUS[skill] ?? 0),
    0,
  )
  const totalSt =
    54 + Math.trunc(character.level / 4) + (character.class > THIEF ? 25 : 0) + capBonus
  if (pstat > totalSt + 3) return undefined
  // 튜플 순서는 StatIndex(힘·민첩·체력·지능·신앙)다 — 다섯 모두 1씩 올리므로 순서와 무관하다.
  const [str, dex, con, int, pie] = character.stats
  return [str + 1, dex + 1, con + 1, int + 1, pie + 1]
}

/**
 * pdice 5 초인의 돌(:576-582) — 목적지 방(`value`)이 없거나 레벨 제한(0은 무제한) 밖이면 효과 없음(undefined).
 * 출구 없는 공용 재배치(OQ3) → 문서 `currentRoom` 확정 → 본인 도착 방 `world:room`. 확정에서 라이브 엔트리가
 * 없으면 `error{internal}` 실패다.
 *
 * 목적지가 지금 방이면 효과 없음으로 둔다. 원본은 같은 방이어도 `del_ply_rom` → `add_ply_rom`으로 도착 방송과
 * 방 재표시를 낸다 — 포트는 점유 집합이 그대로라 이 방송·재표시를 생략한다(차이).
 */
function relocateByStone(
  deps: ItemUseDeps,
  input: SpecialPotionInput,
): SpecialEffect | SpecialEffectFailure | undefined {
  const { live, room, now } = input
  const to = deps.relocate.resolveRoom(input.object.value)
  if (to === undefined || to.roomId === room.roomId) return undefined
  const { level } = live.character
  const hilevel = to.hilevel ?? 0
  const lolevel = to.lolevel ?? 0
  if (hilevel !== 0 && level > hilevel) return undefined
  if (lolevel !== 0 && level < lolevel) return undefined

  const characterId = live.character._id
  relocateOccupant(
    deps.relocate,
    room,
    to,
    { characterId, currentRoomId: room.roomId },
    {
      exitless: true,
    },
  )
  const committed = commitCharacterDoc(deps, characterId, now, (c) => ({
    ...c,
    currentRoom: to.roomId,
  }))
  if (committed === undefined) return { ok: false, error: liveMissingError(input.correlationId) }
  return { ok: true, events: [roomViewFor(deps, to, characterId)], room: to }
}
