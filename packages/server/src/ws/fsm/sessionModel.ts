import type { ServerEvent } from 'shared'
import type { AccountIdentity, SessionAuthPort } from '../../auth/sessionAuthPort.js'
import type { SessionLiveWorld } from './liveWorldEntry.js'

/**
 * 연결 상태 — 원작 `io->fn`이 가리키던 상태별 처리기를 enum으로 대체한다.
 *
 * characterSelect: 핸드셰이크 완료 직후 진입점. 캐릭터 목록·선택 prompt를 제시하고 선택을 받는다.
 * create: 캐릭터 생성 다단 대화(이름→성별→직업→능력치→주력무기→성향→종족→확인 서브상태). 서브상태는 `ctx.createProgress`에 산다.
 * command: 월드 진입 후 명령 라우팅 상태. 이 상태의 프레임은 셸이 라우터(dispatch)로 위임한다.
 */
export enum ConnectionState {
  characterSelect = 'characterSelect',
  create = 'create',
  delete = 'delete',
  command = 'command',
}

/** characterSelect 단계의 결정적 promptId. */
export const SELECT_CHARACTER_PROMPT_ID = 'session:select-character'

/**
 * characterSelect의 select prompt에 대한 "새 캐릭터 생성" 신호값. 클라가 select prompt에
 * `session:reply{promptId: SELECT_CHARACTER_PROMPT_ID, value: CREATE_SENTINEL}`로 답하면 create로 전이한다.
 */
export const CREATE_SENTINEL = 'create'

/**
 * characterSelect의 select prompt에 대한 "캐릭터 삭제"(자살/suicide) 신호값. 클라가 select prompt에
 * `session:reply{promptId: SELECT_CHARACTER_PROMPT_ID, value: DELETE_SENTINEL}`로 답하면 delete로 전이한다.
 * CREATE_SENTINEL과 구별되는 별도 매직값이라 생성/삭제 진입이 섞이지 않는다.
 */
export const DELETE_SENTINEL = 'delete'

/**
 * delete 서브플로우 1단계 promptId — 삭제 대상 선택 prompt(kind selectCharacter)의 식별자.
 * 아웃바운드 prompt에만 실리고 인바운드 session:selectCharacter 프레임은 promptId를 싣지 않는다
 * (그 프레임 타입에 promptId 필드가 없다) — 1단계/2단계 판별은 promptId가 아니라 deleteProgress===null로 한다.
 */
export const DELETE_SELECT_PROMPT_ID = 'session:delete-select'

/** delete 서브플로우 2단계 promptId — 「찐짜로」 확인 입력 prompt(kind createField)의 식별자. */
export const DELETE_CONFIRM_PROMPT_ID = 'session:delete-confirm'

/**
 * 삭제 확정 승인 값 — 원작 command5.c suicide의 재확인 문구 "찐짜로? (찐짜로/뻥으로)"에서
 * 정확히 「찐짜로」만 삭제를 확정한다(원작 strcmp 충실 이식). trim 없이 raw 정확 일치라 「찐짜로 」
 * (뒤 공백)·「찐짜」 같은 근사값은 취소로 처리된다. 그 외 값(「뻥으로」 포함)은 재시도가 아니라 취소다.
 */
export const DELETE_CONFIRM_VALUE = '찐짜로'

/** confirm 단계의 승인 값. 클라가 confirm prompt에 이 값으로 답해야 캐릭터 생성이 확정된다. */
export const CREATE_CONFIRM_VALUE = 'yes'

/**
 * create 서브상태별 고정 promptId 규약 — create_ply 8단계 선형 흐름
 * (이름→성별→직업→능력치→주력무기→성향→종족→확인)이라 counter 없이 step→promptId 고정 맵으로 충분하다.
 * `ctx.createProgress.step`을 저장하고 여기서 기대 promptId를 파생한다(step만 저장, promptId는 파생 —
 * derivable-state 중복 저장 금지). reply.promptId가 현재 step의 promptId와 불일치하면(미일치·지나간 step의
 * stale reply) 거부한다. 원작 create_ply의 암호 단계는 Firebase가 담당하므로 제외하고, 이름은 원작 로그인
 * 단계에서 인터뷰 앞으로 옮겼다(재설계).
 */
export const CREATE_PROMPT_IDS = {
  name: 'create:name',
  gender: 'create:gender',
  class: 'create:class',
  stats: 'create:stats',
  weapon: 'create:weapon',
  alignment: 'create:alignment',
  race: 'create:race',
  confirm: 'create:confirm',
} as const

/** create 대화의 서브상태 단계. CREATE_PROMPT_IDS 키와 1:1 대응한다. */
export type CreateStep = keyof typeof CREATE_PROMPT_IDS

/** create 진행 중 누적되는 필드(서버가 기준 — 클라 reply로 왕복시키지 않는다). */
export interface CreateCollected {
  name?: string
  gender?: number
  class?: number
  // 포인트바이 raw 배분 [힘,민첩,맷집,지식,신앙심] — 종족 보정 전 값(어댑터가 finalize 시 보정 적용).
  stats?: [number, number, number, number, number]
  weapon?: number
  // 선악 선택 코드(1=선/2=악) — PCHAOS 동의 선택이고 성향 스칼라가 아니다(command1.c:302-316).
  alignment?: number
  race?: number
}

/** create 서브상태 — 현재 단계와 지금까지 누적한 필드. `ctx.createProgress`에 산다(create 밖에선 null). */
export interface CreateProgress {
  step: CreateStep
  collected: CreateCollected
}

/**
 * StateHandler가 포트 호출·이벤트 발생에 쓰는 세션 컨텍스트.
 *
 * `account`는 게이트가 확정한 계정 신원(핸들러 최상단에서 셸이 1회 narrow해 non-null 보장).
 * `sessionAuth`는 캐릭터 목록·생성·소유권 포트. `emit`은 주입된 이벤트 수집 콜백 — 핸들러는 소켓을 직접
 * 만지지 않고 이 콜백으로만 이벤트를 내보낸다. 셸은 `emit = (e) => safeSend(socket, e)`로, 테스트는
 * 배열 push로 연결한다. 대화 상태(createProgress)는 여기 두지 않는다 — 셸이 매 프레임 재조립하므로
 * 소켓 수명 동안 유지되는 `FsmContext`에 둔다.
 */
export interface SessionContext {
  readonly account: AccountIdentity
  readonly sessionAuth: SessionAuthPort
  readonly emit: (event: ServerEvent) => void
  // 진행 데드라인 seam(Story 6) — emit을 미러한 주입 부수효과 콜백. required(optional 금지)라 주입 누락 시
  // 컴파일에서 걸린다(silent DoS 방지: 주입을 빠뜨리면 데드라인이 설정되지 않아 미진행 연결이 영구 잔존).
  // 셸은 createDeadline 핸들의 rearm/clear로, 테스트는 vi.fn() 스파이로 연결한다. 상태 전이·create 서브상태
  // 전진·만들기와 삭제의 응답마다 rearmDeadline이, command(in-world) 도달 시 clearDeadline이 호출된다.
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

/**
 * applyTransition·enterInitialState·서브스텝 진행이 변이하는 최소 컨텍스트. ConnectionContext가 구조적으로
 * 충족한다. `state`는 FSM 현재 상태, `createProgress`는 create 대화 서브상태(create 밖에선 null)다. 소켓 수명 동안 산다.
 */
export interface FsmContext {
  state: ConnectionState
  createProgress: CreateProgress | null
  // delete(자살) 서브플로우의 대상 슬롯 — 대상 선택(1단계) 후 확인(2단계) 전까지만 채워진다.
  // delete 밖에선 null(delete.onExit가 정리) — createProgress와 동일한 "서브상태는 자기 상태 밖에서 null" 불변식.
  deleteProgress: DeleteProgress | null
  // 다음 선택 화면에서 목록과 물음 뒤에 보낼 오류. characterSelect.onEnter가 들어오자마자 꺼내 비운다.
  pendingSelectError?: ServerEvent | undefined
}

/** delete 서브플로우 진행 — 선택된 삭제 대상 캐릭터 id. `ctx.deleteProgress`에 산다(delete 밖에선 null). */
export interface DeleteProgress {
  targetId: string
}

/**
 * 상태별 처리기 — 전이 부수효과를 enter/exit 콜백에 담는다(디스패치 루프 인라인 금지).
 *
 * `onEnter`는 상태 진입 시(applyTransition·enterInitialState) 1회 실행돼 초기 이벤트를 발생시킨다.
 * `handleInput`은 그 상태에서 받은 프레임을 처리하고 다음 상태를 반환한다(같은 상태 반환=유지).
 * `onExit`은 상태 이탈 시 실행된다(create가 createProgress를 정리한다). 모든 콜백은 `FsmContext`를 받아
 * 대화 상태에 접근한다 — characterSelect는 onEnter에서 `pendingSelectError`만 읽고, command는 ctx를 읽지 않는다.
 */
export interface StateHandler {
  onEnter?(ctx: FsmContext, session: SessionContext): Promise<void>
  handleInput(ctx: FsmContext, session: SessionContext, frame: unknown): Promise<ConnectionState>
  onExit?(ctx: FsmContext, session: SessionContext): Promise<void>
}
