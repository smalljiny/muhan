import type { Character, ClientCommand, ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { setWimpy } from '../../character/personalityFlags.js'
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
 *
 * ## 확정 (D6)
 * 두 명령 모두 새 문서를 라이브 `register` → `markCharacterDirty` 1회 순서로 확정한다. 전투상태는 다시
 * 조립하지 않는다 — deps에 전투 레지스트리가 없다. PWIMPY는 `resolveActorFlags` 라이브 합성으로 읽히므로
 * 저장한 값이 다음 판정부터 효력을 낸다(선공 `currentFlags` 선례).
 * vitals(hp·mp)는 라운드 통지기 되쓰기에 맡긴다(D6) — 이 핸들러는 라이브 문서의 vitals를 전투상태로 갱신하지 않는다.
 *
 * ## 출력 범위 (D8)
 * 설정 목록은 머리와 도망수치 줄만 그린다(클라이언트 문구). 이벤트는 도망수치 하나만 싣고, 다른 키는 #206이
 * `optionKeySchema`와 이벤트 필드를 늘린다.
 *
 * 반환:
 *   - 설정 → `[character:options{wimpy}]`, 해제 → `[character:optionCleared{option}]`(상태 이벤트라
 *     correlationId 없음). `wimpy`는 확정 문서에서 읽는다(`threshold ?? null`).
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

/** 갱신한 캐릭터를 새 라이브 엔트리로 register한 뒤 1회 마킹한다. */
function commit(deps: OptionsHandlerDeps, live: LiveCharacter, updated: Character): void {
  deps.liveRegistry.register({ ...live, character: updated })
  deps.markCharacterDirty(updated._id, updated)
}

/** `character:setOption` — 도망수치를 해석해 켜고 설정 목록을 돌려준다. */
export function createSetOptionHandler(deps: OptionsHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 character:setOption에만 이 핸들러를 연결한다.
    if (command.type !== 'character:setOption') return undefined
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)

    switch (command.option) {
      case 'wimpy': {
        const updated = setWimpy(live.character, resolveWimpyThreshold(command.value))
        commit(deps, live, updated)
        return [{ type: 'character:options', wimpy: updated.wimpy?.threshold ?? null }]
      }
      default:
        return assertNeverOption(command.option)
    }
  }
}

/** `character:clearOption` — 도망수치를 끄고 해제 결과를 돌려준다. 이전 상태는 보지 않는다. */
export function createClearOptionHandler(deps: OptionsHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 character:clearOption에만 이 핸들러를 연결한다.
    if (command.type !== 'character:clearOption') return undefined
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)

    switch (command.option) {
      case 'wimpy':
        commit(deps, live, setWimpy(live.character, null))
        return [{ type: 'character:optionCleared', option: command.option }]
      default:
        return assertNeverOption(command.option)
    }
  }
}
