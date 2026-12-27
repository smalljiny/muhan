import type { ServerEvent } from 'shared'
import type { AccountIdentity, SessionAuthPort } from '../../auth/sessionAuthPort.js'
import type { SessionLiveWorld } from './liveWorldEntry.js'

/**
 * 연결 상태 — 원작 `io->fn`이 가리키던 상태별 처리기를 enum으로 대체한다.
 *
 * characterSelect: 핸드셰이크 완료 직후 진입점. 캐릭터 목록을 제시하고 선택·만들기·삭제를 받는다.
 * command: 월드 진입 후 명령 라우팅 상태. 이 상태의 프레임은 셸이 라우터(dispatch)로 위임한다.
 */
export enum ConnectionState {
  characterSelect = 'characterSelect',
  command = 'command',
}

/**
 * StateHandler가 포트 호출·이벤트 발생에 쓰는 세션 컨텍스트.
 *
 * `account`는 게이트가 확정한 계정 신원(핸들러 최상단에서 셸이 1회 narrow해 non-null 보장).
 * `sessionAuth`는 캐릭터 목록·생성·소유권 포트. `emit`은 주입된 이벤트 수집 콜백 — 핸들러는 소켓을 직접
 * 만지지 않고 이 콜백으로만 이벤트를 내보낸다. 셸은 `emit = (e) => safeSend(socket, e)`로, 테스트는
 * 배열 push로 연결한다.
 */
export interface SessionContext {
  readonly account: AccountIdentity
  readonly sessionAuth: SessionAuthPort
  readonly emit: (event: ServerEvent) => void
  // 진행 데드라인 seam(Story 6) — emit을 미러한 주입 부수효과 콜백. required(optional 금지)라 주입 누락 시
  // 컴파일에서 걸린다(silent DoS 방지: 주입을 빠뜨리면 데드라인이 설정되지 않아 미진행 연결이 영구 잔존).
  // 셸은 createDeadline 핸들의 rearm/clear로, 테스트는 vi.fn() 스파이로 연결한다. 상태 전이·만들기와
  // 삭제의 응답마다 rearmDeadline이, command(in-world) 도달 시 clearDeadline이 호출된다.
  readonly rearmDeadline: () => void
  readonly clearDeadline: () => void
  // 월드 진입 등록 seam(Story 5, emit·rearmDeadline 미러). enterCommand가 이 콜백으로 세션 레지스트리에
  // 등록/재연결하고 그 outcome으로 발생시킬 이벤트를 고른다. 셸은 createSessionLifecycle.enterWorld를 이 ctx에
  // 바인딩해 주입하고, 테스트는 vi.fn()으로 연결한다. required(optional 금지)라 주입 누락 시 컴파일에서 걸린다
  // (연결을 빠뜨리면 월드 진입이 레지스트리에 등록되지 않아 재연결·evict가 무력화된다).
  readonly enterWorld: (characterId: string) => 'entered' | 'resumed'
  // 연결 close 여부 조회 seam(Story 4 async 마이그레이션). 포트 호출이 async가 되며 handleInput이 포트 await로
  // 멈춘 사이 소켓이 닫힐 수 있다 — 재개 후 command 진입(enterWorld 등록 + command 상태 대입) 전에 이 콜백으로
  // 죽은 연결을 감지해 부수효과 없이 bail한다(좀비 registry 바인딩·형제 세션 evict·유령 idle 타이머 방지). 셸은
  // `() => ctx.closed`로, 테스트는 제어 가능한 함수로 연결한다. required(optional 금지)라 주입 누락 시 컴파일에서 걸린다.
  readonly isClosed: () => boolean
  /**
   * 라이브 월드 진입 seam(Story 4) — 캐릭터를 로드해 저장된 방에 배치하고 방 요약을 파생한다.
   *
   * **atomic single optional**(all-or-nothing): 콜백들을 하나의 옵셔널 객체로 묶는다. 개별 옵셔널이면
   * 일부만 주입된 half-wired 상태(예: place는 있고 roomSummary는 없음)가 표현 가능해지지만, 이 코드베이스는
   * seam을 required-with-noop이나 번들로 묶어 miswiring을 구조적으로 잡는다 — 하나의 옵셔널 객체는
   * 전부-or-전무라 그 어긋남이 불가능하다. 미주입(undefined)은 T4.5의 정상 상태다: 라이브 월드 의존이
   * 연결되지 않은 환경(핸드셰이크 전 어댑터·기존 테스트)에서는 hydrate/place/world:room을 통째로 건너뛰어
   * 기존 동작을 그대로 보존한다. 셸(buildSession)이 주입된 liveCharacterEntry+월드 그래프로 연결하고,
   * 테스트는 스파이 객체로 연결한다.
   *
   * 책임 분리(D-G):
   *  - `hydrate`는 **부수효과 없는 비동기 로드**(D-G 2)다. 레지스트리 등록·occupants 변경을 하지 않고
   *    `LiveCharacter`만 조립해 돌려준다 — 그래서 hydrate 뒤 isClosed 가드에서 bail해도 롤백할 상태가 없다.
   *  - `place`는 동기·멱등(D-G 1)이다. 재연결(resumed)·재-배치는 이미 점유 중이면 no-op이라, 옛 세션 종결이
   *    새 배치를 지우는 레이스에서 register→place 순서로 place가 이긴다(enterCommand가 순서를 담당).
   *  - `isFresh`·`captureRelease`는 옛 세션의 변경을 잃지 않게 한다(#421). 읽는 사이 종결이 있었으면 다시 읽고,
   *    등록이 옛 세션을 종결하면 그 세션의 마지막 엔트리를 배치한다.
   *  - `roomSummary`는 world:room emit용 방 요약을 `live.character.currentRoom`과 **독립적으로**(place 실행
   *    여부와 무관하게) 월드 그래프에서 파생한다 — resumed에서 place가 no-op이어도 위치 통지가 나가야 한다(D-C).
   *    미해석 방이면 undefined를 돌려 world:room을 생략한다.
   */
  readonly liveWorld?: SessionLiveWorld
}

/** applyTransition·enterInitialState가 변이하는 최소 컨텍스트. ConnectionContext가 구조적으로 충족한다. */
export interface FsmContext {
  state: ConnectionState
}

/**
 * 상태별 처리기 — 전이 부수효과를 onEnter 콜백에 담는다(디스패치 루프 인라인 금지).
 *
 * `onEnter`는 상태 진입 시(applyTransition·enterInitialState) 1회 실행돼 초기 이벤트를 발생시킨다.
 * `handleInput`은 그 상태에서 받은 프레임을 처리하고 다음 상태를 반환한다(같은 상태 반환=유지).
 */
export interface StateHandler {
  onEnter?(session: SessionContext): Promise<void>
  handleInput(session: SessionContext, frame: unknown): Promise<ConnectionState>
}
