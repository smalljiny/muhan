import type { Character, ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { setChannelRefusal, setFamilyRecall, setWimpy } from '../../character/personalityFlags.js'
import { resolveWimpyThreshold } from '../../character/wimpyThreshold.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * 설정·해제 명령 핸들러 — `character:setOption`·`character:clearOption`(#198 G2).
 *
 * ## 오라클 대응
 *   - `설정 도망수치 [N]`(command5.c:937-942): PWIMPY를 켜고 도망수치를 해석해 저장한다. 해석(1·생략 → 10,
 *     short 잘림, 최소 2)은 `character/wimpyThreshold.ts` `resolveWimpyThreshold`가 맡는다. 원본은 이어서
 *     설정 목록 `flag_list()`(command5.c:843-883)를 출력한다 — 여기서는 `character:options` 이벤트로 투영한다.
 *   - `해제 도망수치`(command5.c:1021-1024): PWIMPY를 끄고 "도망수치 설정이 해제되었습니다."를 출력한다.
 *     원본 clear()는 이전 상태를 보지 않으므로 이미 꺼져 있어도 같은 결과를 돌려주고 같은 확정을 한다.
 *   - `설정` 무인자·미지정 키(command5.c:920-923·967): 설정 목록만 출력한다 — option 생략, 확정 없음(D6).
 *   - `설정 패거리귀환`: 패거리원(PFAMIL ≡ `family != null`)이면 PFRTUN을 켜고, 아니면 거부 문구를 낸다. 두 경우
 *     모두 이어서 설정 목록을 낸다. `해제 패거리귀환`은 이전 상태와 무관하게 끄고 확정한다(D7).
 *   - `설정`·`해제 수동공격`: 원본에서 PNOAAT를 읽는 곳이 없어 문구만 내고 상태를 남기지 않는다(D9).
 *   - `설정 이야기듣기|잡담듣기|환호듣기`(command5.c:901-903·926-935): PIGNOR·PNOBRD·PNOBR2를 토글하고
 *     설정 목록을 낸다(chat-channels-and-tell D12). `해제 이야기듣기거부|잡담듣기거부`
 *     (command5.c:1045-1048·993-996)는 이전 상태와 무관하게 끄고 확정한다. 환호 해제 키는 원본에 없다
 *     (command5.c:1062 else).
 *
 * ## 확정 (#198 D6)
 * 상태를 바꾸는 갈래(도망수치·패거리귀환·수신 거부 토글·해제)는 새 문서를 라이브 `register` → `markCharacterDirty` 1회 순서로
 * 확정한다. 전투상태는 다시 조립하지 않는다 — deps에 전투 레지스트리가 없다. PWIMPY는 `resolveActorFlags` 라이브 합성으로 읽히므로
 * 저장한 값이 다음 판정부터 효력을 낸다(선공 `currentFlags` 선례).
 * vitals(hp·mp)는 라운드 통지기 되쓰기에 맡긴다(D6) — 이 핸들러는 라이브 문서의 vitals를 전투상태로 갱신하지 않는다.
 *
 * ## 출력 범위 (D6·D7·D9·D10)
 * 설정 목록은 도망수치·패거리귀환 두 줄과 수신 거부 세 줄(이야기듣기·잡담듣기·환호듣기 — `tells`·`broadcast`·
 * `cheer`, 듣는 중이면 true)을 싣는다(D10, chat-channels-and-tell G5). 나머지 원본 키는 소비자가 생기는 토픽이
 * 키와 목록 줄을 함께 더한다. 해제 무인자·미지정 키는 클라이언트가 로컬 거부해 서버에 오지 않는다(D6). 패거리 탈퇴·해체 때
 * PFRTUN을 끄지 않으므로(D7) 목록은 남은 값을 그대로 싣는다.
 *
 * 반환(상태 이벤트라 correlationId 없음, 목록 값은 확정 뒤 문서에서 읽는다):
 *   - 설정 도망수치·무인자·수신 거부 토글 → `[character:options]`
 *   - 설정 패거리귀환·수동공격 → `[character:optionSet{option, outcome}, character:options]`(순서 고정)
 *   - 해제 → `[character:optionCleared{option}]`
 *   - 라이브 미등록 → `error{internal}`(id 있으면 correlationId 반향), 확정하지 않는다.
 */

/**
 * 설정·해제 핸들러 의존 seam. 조립은 `ws/liveWorldWiring.ts`가 맡고 레지스트리·마킹은 다른 명령 deps와
 * **같은 인스턴스**다(#3). 전투 레지스트리를 두지 않는 것이 재조립 없음(D6)의 구조적 보장이다.
 */
export interface OptionsHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
}

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'

/** 옵션 키 망라성 검사 — `optionKeySchema`에 키가 늘면(#206) 처리 누락이 컴파일 오류로 드러난다. */
function assertNeverOption(option: never): never {
  throw new Error(`처리하지 않은 옵션 키: ${String(option)}`)
}

/** 설정 목록 이벤트 — 원본 flag_list()의 도망수치·패거리귀환·수신 거부 줄 투영. 키 부재는 꺼짐이다. */
function optionsEvent(c: Character): ServerEvent {
  return {
    type: 'character:options',
    wimpy: c.wimpy?.threshold ?? null,
    familyRecall: c.familyRecall === true,
    tells: c.noTells !== true,
    broadcast: c.noBroadcast !== true,
    cheer: c.noCheer !== true,
  }
}

/** 수신 거부 키 → 캐릭터 문서 필드. 설정(토글)·해제가 같은 표를 쓴다. */
const REFUSAL_FIELD = {
  tells: 'noTells',
  broadcast: 'noBroadcast',
  cheer: 'noCheer',
} as const

type OptionSetEvent = Extract<ServerEvent, { type: 'character:optionSet' }>

/** 설정 결과 원문 줄 뒤에 설정 목록을 잇는다 — 순서(optionSet → options)를 이 한 곳에서 고정한다. */
function optionSetReply(
  option: OptionSetEvent['option'],
  outcome: OptionSetEvent['outcome'],
  c: Character,
): ServerEvent[] {
  return [{ type: 'character:optionSet', option, outcome }, optionsEvent(c)]
}

/** 갱신한 캐릭터를 새 라이브 엔트리로 register한 뒤 1회 마킹한다. */
function commit(deps: OptionsHandlerDeps, live: LiveCharacter, updated: Character): void {
  deps.liveRegistry.register({ ...live, character: updated })
  deps.markCharacterDirty(updated._id, updated)
}

/** `character:setOption` — 키별 갈래를 처리하고 설정 목록을 돌려준다. 키 생략은 목록만이다(D6). */
export function createSetOptionHandler(deps: OptionsHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 character:setOption에만 이 핸들러를 연결한다.
    if (command.type !== 'character:setOption') return undefined
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)

    // 키를 따로 꺼내 둔다 — 모든 키를 망라하면 TS가 command 자체를 never로 좁혀 default에서 읽을 수 없다.
    const option = command.option
    switch (option) {
      case undefined:
        return [optionsEvent(live.character)]
      case 'wimpy': {
        const updated = setWimpy(live.character, resolveWimpyThreshold(command.value))
        commit(deps, live, updated)
        return [optionsEvent(updated)]
      }
      case 'familyRecall': {
        if (live.character.family == null) {
          return optionSetReply(option, 'notInFamily', live.character)
        }
        const updated = setFamilyRecall(live.character, true)
        commit(deps, live, updated)
        return optionSetReply(option, 'set', updated)
      }
      case 'manualAttack':
        return optionSetReply(option, 'set', live.character)
      case 'tells':
      case 'broadcast':
      case 'cheer': {
        // 원본 set()은 세 키를 토글한다(D12) — 켜져 있으면 끄고, 꺼져 있거나 부재면 켠다.
        const field = REFUSAL_FIELD[option]
        const updated = setChannelRefusal(live.character, field, live.character[field] !== true)
        commit(deps, live, updated)
        return [optionsEvent(updated)]
      }
      default:
        return assertNeverOption(option)
    }
  }
}

/** `character:clearOption` — 키를 끄고 해제 결과를 돌려준다. 이전 상태는 보지 않는다. */
export function createClearOptionHandler(deps: OptionsHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 character:clearOption에만 이 핸들러를 연결한다.
    if (command.type !== 'character:clearOption') return undefined
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)

    const option = command.option
    switch (option) {
      case 'wimpy':
        commit(deps, live, setWimpy(live.character, null))
        break
      case 'familyRecall':
        commit(deps, live, setFamilyRecall(live.character, false))
        break
      case 'manualAttack':
        // 상태가 없다(D9) — 확정 없이 문구만 낸다.
        break
      case 'tells':
      case 'broadcast':
        commit(deps, live, setChannelRefusal(live.character, REFUSAL_FIELD[option], false))
        break
      default:
        return assertNeverOption(option)
    }
    return [{ type: 'character:optionCleared', option }]
  }
}
