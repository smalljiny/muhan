import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { emitEntryView, type SessionLiveWorld } from './liveWorldEntry.js'
import { ConnectionState, type SessionContext } from './sessionModel.js'

/** 캐릭터를 읽고 월드에 들어가는 한 갈래. 선택과 만들기의 처리기가 함께 쓴다. */

/** 배치할 라이브 엔트리와 그것을 읽은 seam — 함께 있어야만 배치가 성립한다. */
interface LoadedEntry {
  readonly liveWorld: SessionLiveWorld
  readonly live: LiveCharacter
}

/**
 * 월드 진입 — session:entered를 발생시키고 command 상태를 반환한다.
 *
 * characterSelect의 기존 캐릭터 선택과 만들기 명령이 공유하는 단일 진입 지점이다(진입 이벤트·목적
 * 상태의 단일 출처). 향후 command 진입 부수효과(존재 등록 등)가 늘면 여기 한 곳만 고친다. 단, 진행
 * 데드라인 clear는 상태 대입과 순서가 맞아야 하므로 여기가 아니라 enterState의 command 분기에 있다
 * (enterCommand는 상태 대입 전에 실행되고, clear는 대입 시점에 일어난다).
 *
 * `enterWorld`를 **emit보다 먼저** 호출해 세션 레지스트리 등록/재연결을 확정한 뒤 이벤트를 발생시킨다
 * (등록 상태 확정 후 이벤트). outcome이 'resumed'(link-dead 재연결 rebind)면 session:resumed를,
 * 'entered'(신규 등록)면 session:entered를 발생시킨다. 만들기 명령도 이 함수를 공유하며 신규
 * 캐릭터는 link-dead일 수 없어 항상 'entered'다.
 *
 * 라이브 배치(Story 4): `loaded`가 주어지면(`hydrateAndEnter`가 로드) `enterWorld` **직후** place한다 —
 * register→place 순서를 이 함수가 담당해, caller가 순서를 어겨 옛 세션 종결(register가 트리거)이 새 배치를
 * 지우는 레이스를 만들 수 없게 한다(D-G 3). 등록이 옛 세션을 종결했으면 hydrate 결과가 아니라 그 세션이 정산한
 * 마지막 엔트리(`released`)를 배치한다(#421) — 저장 표시한 문서와 같은 진행이라 다시 읽지 않는다. place는 멱등이라
 * resumed·재-배치에서 no-op이다(D-G 1). 진입 뷰(world:room·inventory:snapshot·character:spells·character:stats·
 * combat:state)는 place가 돌려준 **유효 엔트리**에서 투영한다 — 등록된 엔트리가 있으면 그것이 진실이다(`emitEntryView`).
 * entered·resumed **양쪽 모두** 진입 뷰를 발생시킨다 — 재연결 클라도 command 상태에 진입해 자기 위치·인벤·배운
 * 주문·스탯·싸움 상태가 필요하기 때문이다(D-C, 완료 기준은 진입 시점만 요구하나 resumed도 의도적으로 포함). 소켓 프레임 순서는
 * `session:* → world:room → inventory:snapshot → character:spells → character:stats → combat:state`이다
 * (#222 §3.5, 주문 목록은 known-spells-event 스펙 §3.3, 싸움 상태는 combat-state-notice 스펙 §3.3).
 */
function enterCommand(
  session: SessionContext,
  characterId: string,
  loaded?: LoadedEntry,
): ConnectionState {
  const register = (): 'entered' | 'resumed' => session.enterWorld(characterId)
  const { result: outcome, released } =
    loaded === undefined
      ? { result: register(), released: undefined }
      : loaded.liveWorld.captureRelease(characterId, register)
  const placed = loaded?.liveWorld.place(released ?? loaded.live)
  session.emit(
    outcome === 'resumed'
      ? { type: 'session:resumed', characterId }
      : { type: 'session:entered', characterId },
  )
  if (loaded !== undefined && placed !== undefined) emitEntryView(loaded.liveWorld, placed, session.emit)
  return ConnectionState.command
}

/** 한 번의 진입에서 읽기 상한 — 정상이면 한 번 더 읽어 끝난다. 무한 반복을 막는 안전장치다. */
const MAX_HYDRATE_ATTEMPTS = 5

/**
 * 라이브 캐릭터를 읽고 월드에 들어간다 — 캐릭터 선택과 생성 완료가 공유한다. 소유가 확정된 **뒤**에만 부른다.
 *
 * hydrate는 부수효과가 없어(D-G 2) 읽은 결과를 그냥 버려도 된다. 읽는 사이 소켓이 닫혔으면 등록 없이 `stay`(현재
 * 상태)를 돌려준다 — 좀비 바인딩·형제 세션 evict를 막고 applyTransition도 no-op이 된다. 읽는 사이 같은 캐릭터의
 * 세션이 끝났으면 그 변경을 모르는 결과이므로 다시 읽는다(#421). 상한까지 낡았으면 던지고, 셸의 방어 catch가
 * error{internal}을 보낸다. 낡음 확인부터 place까지 await를 두지 않는다 — 두면 그 틈에 다른 세션이 끼어든다.
 * liveWorld 미주입이면 등록만 한다(T4.5).
 */
export async function hydrateAndEnter(
  session: SessionContext,
  characterId: string,
  stay: ConnectionState,
): Promise<ConnectionState> {
  const { liveWorld } = session
  if (liveWorld === undefined) return session.isClosed() ? stay : enterCommand(session, characterId)
  for (let attempt = 0; attempt < MAX_HYDRATE_ATTEMPTS; attempt += 1) {
    const live = await liveWorld.hydrate(characterId)
    if (session.isClosed()) return stay
    if (liveWorld.isFresh(live)) return enterCommand(session, characterId, { liveWorld, live })
  }
  throw new Error(`월드 진입: ${MAX_HYDRATE_ATTEMPTS}번 읽는 동안 계속 세션 종결이 끼어들었다: ${characterId}`)
}
