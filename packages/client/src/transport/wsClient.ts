// WebSocket 전송 레이어 — 순수 TS(프레임워크 비의존). React UI는 subscribe/getSnapshot을
// useSyncExternalStore로 소비한다. 송신 전 clientCommandSchema 검증, 수신 후 serverEventSchema parse,
// hello→ready 버전 협상, 세션 상태(phase·characterList·activePrompt·lastError·본인 characterId)와
// 방 상태(room) 노출, selectCharacter/createCharacter/deleteCharacter/replyPrompt/move 사용자 조작 기반 명령, attack/getItem/dropItem/removeItem/drinkItem/readItem/useItem/cast/train/flee/hide/upDmg
// 게임 명령, debug:echo 송신을 제공한다. 송신은 소켓이 OPEN일 때만 하고, 실패는 false + errors 기록으로 알린다.
// 방 상태는 world:room 스냅샷으로 교체되고, 그 사이 world:presence 델타가 점유자를 고친다.
// 스탯 상태(stats)는 character:stats 스냅샷으로만 통째로 교체되고, 재연결 중에도 직전 값을 유지한다.
// 본인 인벤 상태(inventory)는 inventory:snapshot으로 통째로 교체되고, inventory:added가 index 위치에 끼우며
// progress:studied가 소비 항목을, inventory:removed가 나열한 항목을 빼고, inventory:updated가 같은 id 항목을
// 제자리 교체한다(inventoryState.ts). 재연결 중에도 직전 값을 유지한다.
// lastError 수명: transient 오류는 해제 집합 이벤트(errorLifetime.ts의 CLEARS_TRANSIENT_ERROR, refresh 표지가 붙은
// world:room 제외) 처리 뒤 지우고,
// sticky 오류(unauthorized·forbidden)는 새 transient 오류로 덮어쓰지 않고 dismissError()로만 지운다.
// holdNotice로 건 알림은 transient처럼 새 오류로 바뀌지만 성공 이벤트로는 남고, session:entered·resumed나
// clearHeldNotice()·dismissError()로 지운다.
// 본인 설정(options)과 설정 목록을 로그에 그리는 방법은 이벤트를 기록할 때 함께 정한다(optionsState.ts).
// 배운 주문(knownSpells)도 이벤트를 기록할 때 함께 바꾼다(knownSpellsState.ts).
// 줄임말 표(aliases)는 진입·재개 때 비운 뒤 alias:list{sync}로 다시 받고, alias:table마다 통째로 교체된다.
// 명령 기록(commands)은 logCommand가 적은 내 명령, logNotice가 적은 클라이언트의 알림, logTip이 적은 처음 생긴 일의 안내다. 보내지 않고 로그에만 남기며, 이벤트와 같은 번호를 이어 써 순서를 잇는다.
// 로그 상한: events와 commands는 seq를 매긴 최근 EVENT_LOG_LIMIT건씩, errors는 최근 TRANSPORT_ERROR_LIMIT건만 유지한다.
// events에서 밀려난 사람의 말은 olderChat에 최근 OLDER_CHAT_LIMIT건까지 따로 둔다(olderChat.ts).

import {
  clientCommandSchema,
  type AliasEntry,
  serverEventSchema,
  PROTOCOL_VERSION,
  type CharacterSummary,
  type ClientCommand,
  type NameRejectReason,
  type PromptKind,
  type PromptOption,
  type ServerEvent,
  type ServerEventPayload,
} from 'shared/protocol'
import { aliasesFromTable } from './aliasState.js'
import { appendBounded } from './appendBounded.js'
import { clearsLastErrorOn, isStickyError, type LastError } from './errorLifetime.js'
import { insertAt, removeById, replaceById, type InventoryState } from './inventoryState.js'
import { nextKnownSpells, type KnownSpells } from './knownSpellsState.js'
import { nextOlderChat } from './olderChat.js'
import {
  nextOptions,
  optionsDisplayOf,
  type OptionsDisplay,
  type OptionsState,
} from './optionsState.js'
import { applyPresence } from './presence.js'
import type { RoomState } from './roomState.js'

/** 스냅샷 events와 commands가 저마다 유지하는 최근 건수 상한. */
export const EVENT_LOG_LIMIT = 200

/** 스냅샷 errors가 유지하는 최근 전송 오류 건수 상한. */
export const TRANSPORT_ERROR_LIMIT = 50

/** WebSocket.OPEN과 같은 값 — 이 readyState일 때만 송신한다. */
const SOCKET_OPEN = 1

/**
 * 기록된 수신 이벤트 — seq는 WsClient 인스턴스 단위로 0부터 단조 증가하며 재연결에도 이어진다.
 * 명령 기록과 번호를 함께 써서 이웃한 이벤트의 번호가 건너뛸 수 있다.
 * 상한으로 앞 항목이 빠져도 남은 항목의 seq·참조는 바뀌지 않아 렌더 키로 쓸 수 있다.
 */
export interface LoggedEvent {
  readonly seq: number
  readonly event: ServerEvent
  /**
   * world:room을 받기 직전의 방. 앞의 world:room이 상한으로 빠진 뒤에도 방을 옮긴 것인지 알 수 있다.
   * 받은 방이 처음이거나 다른 이벤트면 없다.
   */
  readonly previousRoom?: Pick<RoomState, 'roomId' | 'obscured'>
  /** character:options를 그리는 방법. 앞의 이벤트가 상한으로 빠져도 이미 그린 것이 바뀌지 않게 받을 때 정한다. */
  readonly optionsDisplay?: OptionsDisplay
}

/** 처음 생긴 일의 안내의 종류. 글과 함께 보일 탭은 components/firstTimeTips.ts가 정한다. */
export type TipKind = 'fight' | 'tell' | 'mail' | 'item' | 'train'

/**
 * 로그에 남긴 내 명령, 클라이언트의 알림이나 안내. seq는 LoggedEvent와 같은 번호를 이어 써서 번호 순서가 곧 로그의 순서다.
 */
export interface LoggedCommand {
  readonly seq: number
  readonly text: string
  /** 친 명령이 아니라 클라이언트가 더한 알림이면 참이다. */
  readonly notice?: true
  /** 처음 생긴 일의 안내면 그 종류다. */
  readonly tip?: TipKind
}

/** 연결 라이프사이클 상태. ready = echo 가능(session:entered/resumed 도달). */
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'negotiating' | 'ready'

/** 세션 진입 단계 — status(전송 라이프사이클)와 독립적으로 갱신되는 파생 필드. */
type SessionPhase =
  'connecting' | 'negotiating' | 'selecting' | 'creating' | 'entered' | 'resumed'

/** 진행 중 prompt 요약 — 캐릭터 선택·생성 필드 입력 대화의 활성 질문. */
interface ActivePrompt {
  promptId: string
  kind: PromptKind
  options?: readonly PromptOption[]
}

/** 만들기 명령에 싣는 내용. */
export type CreateCharacterRequest = Omit<
  Extract<ClientCommand, { type: 'session:createCharacter' }>,
  'type' | 'id'
>

/** 서버가 이름을 거부한 까닭. 같은 까닭이어도 거부마다 새 객체다. */
export interface NameRejection {
  readonly reason: NameRejectReason
}

/** 세션 진입 서브상태 — phase·characterList·activePrompt·lastError·본인 characterId. */
export interface SessionState {
  phase: SessionPhase
  characterList: readonly CharacterSummary[]
  activePrompt: ActivePrompt | null
  /**
   * 마지막 서버 error 이벤트나 로컬 거부·알림. transient 코드는 해제 집합 이벤트(본인 조작 성공·진입 대화의 새 단계)가
   * 오면 null로 돌아가고, sticky 코드(unauthorized·forbidden)는 dismissError() 전까지 남는다.
   * sticky가 걸려 있는 동안 새 transient 오류는 무시되고, 새 sticky 오류는 교체된다.
   * heldOnSuccess 표시가 붙은 로컬 알림(holdNotice)은 transient 코드지만 성공 이벤트로 지워지지 않는다.
   */
  lastError: LastError | null
  /**
   * 들어가기, 만들기, 삭제의 답을 기다리는 중인지. 한 번에 하나만 보내므로 상관 키를 싣지 않고, 어떤 오류든 답으로 본다.
   */
  awaitingReply: boolean
  /** 마지막 만들기의 이름 거부. 다시 보내거나 게임에 들어가면 null이고, 재연결해도 남는다. */
  nameRejection: NameRejection | null
  /** 본인 캐릭터 id — session:entered·resumed로 확정된다. 진입 전에는 null. */
  characterId: string | null
}

/**
 * 스탯 서브상태 — character:stats 페이로드(`ServerEventPayload`)를 그대로 쓰는 계약 파생 타입이다.
 * 와이어 계약이 바뀌면 패널 쪽 사용처가 함께 타입 에러로 드러난다.
 */
export type StatsState = ServerEventPayload<'character:stats'>

/** 브라우저 WebSocket과 호환되는 최소 인터페이스 — 테스트가 fake를 주입할 수 있게 한다. */
export interface SocketLike {
  /** WebSocket readyState — 0 CONNECTING, 1 OPEN, 2 CLOSING, 3 CLOSED. */
  readonly readyState: number
  send(data: string): void
  close(): void
  onopen: ((ev: Event) => void) | null
  onclose: ((ev: CloseEvent) => void) | null
  onmessage: ((ev: MessageEvent) => void) | null
  onerror: ((ev: Event) => void) | null
}

export type SocketFactory = (url: string) => SocketLike

/**
 * 시전 대상 — self는 대상 필드 없는 프레임(서버가 주문별 대상 생략 규칙을 적용), creature는 방 몬스터 instanceId,
 * player는 사람 characterId로 지목한다. 텍스트 지목(target·ordinal)은 두지 않는다.
 */
export type CastTarget =
  | { kind: 'self' }
  | { kind: 'creature'; instanceId: string }
  | { kind: 'player'; characterId: string }

/** 관측 가능한 오류 채널 — throw 대신 스냅샷의 errors에 누적한다. */
export type WsError =
  | { kind: 'send-validation'; message: string }
  | { kind: 'receive-validation'; message: string }
  | { kind: 'parse'; message: string }
  | { kind: 'not-connected'; message: string }
  | { kind: 'socket'; message: string }

/**
 * 불변 스냅샷 — 변경이 있을 때만 새 객체로 재할당해 참조 안정성을 보장한다.
 *
 * 층 경계: **최상위**는 전송 라이프사이클(`status`·`events`·`olderChat`·`errors`), 내 명령 기록(`commands`), 서버가 확정해 준
 * 월드 스냅샷(`room`)이고, **`session`**은 command 상태 도달까지의 진입 대화 서브상태다(`phase`·
 * `characterList`·`activePrompt`·`lastError`·`characterId` — 전부 핸드셰이크 산출물).
 * 후속 월드 상태(스탯·인벤·채팅)는 `session`이 아니라 최상위에 놓거나 최상위 `world` 그룹으로
 * 묶는다 — 진입 대화가 아니라 서버가 기준인 상태이기 때문이다.
 */
export interface WsClientSnapshot {
  status: ConnectionStatus
  /**
   * 수신 순서대로 기록한 최근 EVENT_LOG_LIMIT건. seq는 인스턴스 단위로 이어지며
   * connect·disconnect·reconnect로 초기화되지 않는다(로그도 비우지 않는다).
   */
  events: readonly LoggedEvent[]
  /**
   * events의 상한에 밀려난 사람의 말 최근 OLDER_CHAT_LIMIT건(적은 순서). 번호와 참조는 events에 있을 때와 같고,
   * 번호가 모두 events의 첫 번호보다 작다. events처럼 재연결이나 다른 캐릭터의 입장으로 비우지 않는다.
   */
  olderChat: readonly LoggedEvent[]
  /**
   * logCommand, logNotice, logTip으로 적은 최근 EVENT_LOG_LIMIT건(적은 순서). events가 상한에 차서 앞이 빠지면 남은 첫 이벤트보다
   * 앞선 명령도 빠진다. 결과 없는 명령이 로그 앞에 몰리지 않게 한다. events처럼 재연결로 비우지 않는다.
   */
  commands: readonly LoggedCommand[]
  /** 최근 TRANSPORT_ERROR_LIMIT건의 전송 오류(들어온 순서). */
  errors: readonly WsError[]
  session: SessionState
  /**
   * 마지막으로 통지받은 방. 방 상태가 없는 구간(서버가 이벤트 발생을 생략한 경우)은 null이다.
   * 같은 방의 world:presence 델타가 점유자 목록에 반영된다.
   */
  room: RoomState | null
  /**
   * 마지막으로 통지받은 본인 스탯. 진입 전에는 null이고, character:stats 수신마다 통째로 교체된다.
   * 다른 이벤트(progress:trained·item:gotGold 등)로는 고치지 않는다(출처는 character:stats 하나).
   * 재연결 구간에는 직전 값을 유지하고 새 진입 스냅샷의 character:stats가 교체한다(room 선례).
   * 그래서 다른 캐릭터로 재진입하면 진입 뷰의 character:stats가 도착할 때까지 이전 값이 잠깐 남는다.
   */
  stats: StatsState | null
  /**
   * 본인 소지품(착용품 포함). 진입 전에는 null이고, inventory:snapshot(entry·list·equipment·death) 수신마다 items 순서
   * 그대로 통째로 교체된다. inventory:added는 index 위치에 끼운 새 배열로(길이보다 크면 끝에 붙인다),
   * progress:studied는 consumedObjectId 항목을 뺀 새 배열로, inventory:updated는 같은 id 항목을 제자리 교체한
   * 새 배열로 고친다. null인 동안 델타는 무시한다 —
   * 진입 스냅샷이 곧 기준을 세운다. 재연결 구간에는 직전 값을 유지하고 새 진입 스냅샷이 교체한다(stats 선례).
   */
  inventory: InventoryState | null
  /**
   * 본인의 지금 설정. 모르면 null이다. character:options가 통째로 바꾸고, character:optionCleared는 아는 값만 고친다.
   * session:entered에서 비운다. session:resumed에서는 직전과 같은 캐릭터일 때만 두고, 다른 캐릭터면 비운다.
   */
  options: OptionsState | null
  /**
   * 본인이 배운 주문. 모르면 null이고, 배운 주문이 없으면 []이다. character:spells가 통째로 바꾼다.
   * session:entered·resumed에서 비우는 규칙은 options와 같다.
   */
  knownSpells: KnownSpells | null
  /**
   * 본인 줄임말 표(등록 순서). 처음에는 []이고, session:entered·resumed 때 []로 비운 뒤 alias:list{sync}를 보내며,
   * alias:table(sync·list·set·deleted) 수신마다 entries의 새 배열로 통째로 교체된다. 다른 캐릭터 표가 남지 않는다.
   */
  aliases: readonly AliasEntry[]
}

export interface WsClientOptions {
  url: string
  socketFactory?: SocketFactory
}

const defaultSocketFactory: SocketFactory = (url) => new WebSocket(url)

/** 들어가기, 만들기, 삭제의 답이 되는 이벤트. */
const REPLY_TYPES: ReadonlySet<ServerEvent['type']> = new Set([
  'session:characterList',
  'session:prompt',
  'session:nameRejected',
  'session:entered',
  'session:resumed',
  'error',
])

/** firstSeq보다 앞선 명령을 뺀다. 뺄 것이 없으면 같은 참조를 돌려줘 로그를 다시 계산하지 않게 한다. */
function commandsFrom(
  commands: readonly LoggedCommand[],
  firstSeq: number,
): readonly LoggedCommand[] {
  const first = commands[0]
  if (first === undefined || first.seq > firstSeq) return commands
  return commands.filter(({ seq }) => seq > firstSeq)
}

export class WsClient {
  private readonly url: string
  private readonly socketFactory: SocketFactory
  private socket: SocketLike | null = null
  private listeners: readonly (() => void)[] = []
  private unopenedListeners: readonly (() => void)[] = []
  /** 다음에 기록할 이벤트나 명령에 매길 seq — 인스턴스 수명 동안 단조 증가한다. */
  private nextSeq = 0
  private snapshot: WsClientSnapshot = {
    status: 'disconnected',
    events: [],
    olderChat: [],
    commands: [],
    errors: [],
    session: {
      phase: 'connecting',
      characterList: [],
      activePrompt: null,
      lastError: null,
      awaitingReply: false,
      nameRejection: null,
      characterId: null,
    },
    room: null,
    stats: null,
    inventory: null,
    options: null,
    knownSpells: null,
    aliases: [],
  }

  constructor(options: WsClientOptions) {
    this.url = options.url
    this.socketFactory = options.socketFactory ?? defaultSocketFactory
  }

  getSnapshot(): WsClientSnapshot {
    return this.snapshot
  }

  getStatus(): ConnectionStatus {
    return this.snapshot.status
  }

  /** 상태 변경 구독 — useSyncExternalStore 호환. 해지 함수를 돌려준다. */
  subscribe(listener: () => void): () => void {
    this.listeners = [...this.listeners, listener]
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener)
    }
  }

  /**
   * 소켓이 한 번도 열리지 못하고 닫힌 것의 구독. 해지 함수를 돌려준다. 소켓마다 판단하므로 재연결한 소켓이 열리지
   * 못한 때도 알린다. 열렸다가 끊긴 것과 disconnect·reconnect로 스스로 닫은 것은 알리지 않는다.
   * 서버가 업그레이드를 거부했는지, 닿지 못했는지는 브라우저가 알려 주지 않는다.
   */
  subscribeUnopened(listener: () => void): () => void {
    this.unopenedListeners = [...this.unopenedListeners, listener]
    return () => {
      this.unopenedListeners = this.unopenedListeners.filter((l) => l !== listener)
    }
  }

  connect(): void {
    this.setStatus('connecting')
    const socket = this.socketFactory(this.url)
    this.socket = socket
    let opened = false
    socket.onopen = () => {
      opened = true
      this.setStatus('connected')
    }
    socket.onclose = () => {
      this.socket = null
      this.markDisconnected()
      if (!opened) for (const listener of this.unopenedListeners) listener()
    }
    socket.onerror = () => this.pushError({ kind: 'socket', message: 'socket error' })
    socket.onmessage = (ev) => this.handleMessage(ev)
  }

  disconnect(): void {
    const socket = this.socket
    this.socket = null
    if (socket) {
      this.detachHandlers(socket)
      socket.close()
    }
    this.markDisconnected()
  }

  /**
   * 소켓 핸들러를 떼어낸다. close()는 브라우저에서 onclose를 다음 틱에 실행하므로,
   * 떼어내지 않으면 reconnect 이후 도착한 구 소켓의 onclose가 새 소켓 참조·status를 오염시킨다.
   */
  private detachHandlers(socket: SocketLike): void {
    socket.onopen = null
    socket.onclose = null
    socket.onmessage = null
    socket.onerror = null
  }

  reconnect(): void {
    this.disconnect()
    this.connect()
  }

  /**
   * ClientCommand를 검증 후 송신한다.
   *
   * `true`는 "스키마 검증을 통과했고 브라우저 송신 호출이 예외 없이 끝났다"는 뜻이다. 서버 도달이나 처리 성공을
   * 뜻하지 않는다(결과·거부는 수신 이벤트로 온다). 다음 경우는 `false`를 돌려주고 errors에 기록한다.
   * - 검증 실패 → `send-validation`, 프레임 없음
   * - 소켓이 없거나 readyState가 OPEN이 아님(CONNECTING·CLOSING·CLOSED) → `not-connected`, 프레임 없음
   * - socket.send가 예외를 던짐 → `socket`
   */
  send(cmd: unknown): boolean {
    const parsed = clientCommandSchema.safeParse(cmd)
    if (!parsed.success) {
      this.pushError({ kind: 'send-validation', message: parsed.error.message })
      return false
    }
    const socket = this.socket
    if (!socket || socket.readyState !== SOCKET_OPEN) {
      this.pushError({ kind: 'not-connected', message: 'socket is not connected' })
      return false
    }
    try {
      socket.send(JSON.stringify(parsed.data))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'socket send failed'
      this.pushError({ kind: 'socket', message })
      return false
    }
    return true
  }

  /** debug:echo ClientCommand를 조립해 송신한다. 스키마가 받는 text는 1~512자라 빈 글과 더 긴 글은 차단된다. */
  sendEcho(text: string): boolean {
    const command: ClientCommand = { type: 'debug:echo', text }
    return this.send(command)
  }

  /**
   * 송신 없이 로컬 해석 거부를 서버 거부와 같은 배너에 보인다(#264 D4). lastError를 rule_rejected로 두므로
   * 서버 아이템 거부와 같은 transient 수명을 따르고, 걸려 있는 sticky 오류는 덮지 않는다.
   */
  rejectLocally(message: string): void {
    this.applyError({ code: 'rule_rejected', message })
  }

  /**
   * 앞선 명령이 성공해도 지우지 않을 로컬 알림을 배너에 보인다. 걸려 있는 sticky 오류는 덮지 않고, 새 오류가
   * 오면 바뀐다. clearHeldNotice·dismissError나 세션에 새로 들어간 이벤트(session:entered·resumed)로 지워진다.
   */
  holdNotice(message: string): void {
    this.applyError({ code: 'rule_rejected', message, heldOnSuccess: true })
  }

  /** holdNotice로 건 알림만 지운다. 다른 오류가 걸려 있거나 null이면 그대로 두고 통지하지 않는다. */
  clearHeldNotice(): void {
    if (this.snapshot.session.lastError?.heldOnSuccess !== true) return
    this.setSession({ lastError: null })
  }

  /** 내가 한 명령을 로그에 남긴다. 보내지 않고 글을 고치지도 않는다. 무엇을 언제 남길지는 호출자가 정한다. */
  logCommand(text: string): void {
    this.appendCommand({ seq: this.nextSeq++, text })
  }

  /** 서버를 거치지 않고 끝난 일을 로그에 알림으로 남긴다. 명령과 같은 순서와 상한을 따른다. */
  logNotice(text: string): void {
    this.appendCommand({ seq: this.nextSeq++, text, notice: true })
  }

  /** 처음 생긴 일의 안내를 로그에 남긴다. 명령과 같은 순서와 상한을 따른다. */
  logTip(kind: TipKind, text: string): void {
    this.appendCommand({ seq: this.nextSeq++, text, tip: kind })
  }

  private appendCommand(logged: LoggedCommand): void {
    this.snapshot = {
      ...this.snapshot,
      commands: appendBounded(this.snapshot.commands, logged, EVENT_LOG_LIMIT),
    }
    this.notify()
  }

  /** 캐릭터 선택 명령 송신. send 검증 경로를 재사용하며, characterId min(1) 위반은 차단된다. */
  selectCharacter(characterId: string): boolean {
    return this.request({ type: 'session:selectCharacter', characterId })
  }

  /** 캐릭터 만들기 명령 송신. 보냈으면 앞의 이름 거부를 지운다. */
  createCharacter(request: CreateCharacterRequest): boolean {
    const sent = this.request({ type: 'session:createCharacter', ...request })
    if (sent) this.setSession({ nameRejection: null })
    return sent
  }

  /** 캐릭터 삭제 명령 송신. 확인하는 글은 서버가 견주므로 받은 그대로 싣는다. */
  deleteCharacter(characterId: string, confirm: string): boolean {
    return this.request({ type: 'session:deleteCharacter', characterId, confirm })
  }

  /** prompt 응답 송신. value는 호출자가 넘긴 그대로 전달한다(sentinel·confirm 값 하드코딩 없음). */
  replyPrompt(promptId: string, value: string): boolean {
    return this.request({ type: 'session:reply', promptId, value })
  }

  /** 답을 기다리는 명령을 보낸다. 보내지 못했으면 기다리지 않는다. */
  private request(command: ClientCommand): boolean {
    const sent = this.send(command)
    if (sent) this.setAwaitingReply(true)
    return sent
  }

  /** lastError를 코드와 무관하게 지운다(사용자가 배너를 닫는 조작). 이미 null이면 통지하지 않는다. */
  dismissError(): void {
    if (this.snapshot.session.lastError === null) return
    this.setSession({ lastError: null })
  }

  /** 이동 명령 송신. send 검증 경로를 재사용하며, direction min(1)·max(32) 위반은 차단된다. */
  move(direction: string): boolean {
    return this.send({ type: 'world:move', direction })
  }

  /** 공격 명령 송신 — 방 몬스터를 instanceId로 지목한다. send 반환값 계약을 따른다. */
  attack(instanceId: string): boolean {
    return this.send({ type: 'combat:attack', instanceId })
  }

  /** 줍기 명령 송신 — 방 사물을 instanceId로 지목한다. send 반환값 계약을 따른다. */
  getItem(instanceId: string): boolean {
    return this.send({ type: 'item:get', instanceId })
  }

  /** 버리기 명령 송신 — 본인 소지품을 objectId로 지목한다(#224 D11). send 반환값 계약을 따른다. */
  dropItem(objectId: string): boolean {
    return this.send({ type: 'item:drop', objectId })
  }

  /** 벗기 명령 송신 — 본인 착용품을 objectId로 지목한다(D16). 프레임 형태는 dropItem과 같다. send 반환값 계약을 따른다. */
  removeItem(objectId: string): boolean {
    return this.send({ type: 'item:remove', objectId })
  }

  /** 마시기 명령 송신 — 소지품 물약을 objectId로 지목한다(#205 T12.2). 프레임 형태는 removeItem과 같다. */
  drinkItem(objectId: string): boolean {
    return this.send({ type: 'item:drink', objectId })
  }

  /** 읽기 명령 송신 — 소지품 두루마리를 objectId로 지목한다(#205 T12.2). 주문 대상은 싣지 않는다. */
  readItem(objectId: string): boolean {
    return this.send({ type: 'item:read', objectId })
  }

  /**
   * 사용 명령 송신 — 본인 소지품을 objectId로 지목한다(#205 T12.2, 패널 막대 `사용` 버튼). 종류별 위임(막대는 zap)은
   * 서버가 맡고 주문 대상은 싣지 않는다. 프레임 형태는 removeItem과 같다. send 반환값 계약을 따른다.
   */
  useItem(objectId: string): boolean {
    return this.send({ type: 'item:use', objectId })
  }

  /** 시전 명령 송신. 대상 종류에 맞는 id 필드 하나만 싣고, self면 대상 필드를 싣지 않는다. 빈 spell은 차단된다. */
  cast(spell: string, target: CastTarget): boolean {
    switch (target.kind) {
      case 'self':
        return this.send({ type: 'progress:cast', spell })
      case 'creature':
        return this.send({ type: 'progress:cast', spell, instanceId: target.instanceId })
      case 'player':
        return this.send({ type: 'progress:cast', spell, characterId: target.characterId })
    }
  }

  /** 수련 명령 송신(인자 없음). send 반환값 계약을 따른다. */
  train(): boolean {
    return this.send({ type: 'progress:train' })
  }

  /** 도망 명령 송신(인자 없음). 비전투 거부는 서버가 error{rule_rejected}로 알린다. send 반환값 계약을 따른다. */
  flee(): boolean {
    return this.send({ type: 'combat:flee' })
  }

  /** 숨어 명령 송신(인자 없음). 대기 중 거부는 서버가 error{rule_rejected}로 알린다. send 반환값 계약을 따른다. */
  hide(): boolean {
    return this.send({ type: 'world:hide' })
  }

  /** 잠력격발 명령 송신(인자 없음). 자격·사용 중·대기 거부는 서버가 error{rule_rejected}로 알린다. send 반환값 계약을 따른다. */
  upDmg(): boolean {
    return this.send({ type: 'combat:upDmg' })
  }

  private handleMessage(ev: MessageEvent): void {
    if (typeof ev.data !== 'string') {
      this.pushError({ kind: 'parse', message: 'frame data is not a string' })
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(ev.data)
    } catch {
      this.pushError({ kind: 'parse', message: 'frame is not valid JSON' })
      return
    }
    const result = serverEventSchema.safeParse(parsed)
    if (!result.success) {
      this.pushError({ kind: 'receive-validation', message: result.error.message })
      return
    }
    this.recordEvent(result.data)
    if (REPLY_TYPES.has(result.data.type)) this.setAwaitingReply(false)
    this.dispatch(result.data)
  }

  private dispatch(event: ServerEvent): void {
    switch (event.type) {
      case 'system:hello':
        this.send({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION })
        this.setStatus('negotiating')
        this.setSession({ phase: 'negotiating' })
        break
      case 'session:characterList':
        this.setSession({ characterList: event.characters })
        break
      case 'session:prompt':
        this.setSession({
          phase: event.kind === 'selectCharacter' ? 'selecting' : 'creating',
          activePrompt: { promptId: event.promptId, kind: event.kind, options: event.options },
        })
        break
      case 'session:nameRejected':
        if (this.snapshot.status === 'ready') break
        this.setSession({ nameRejection: { reason: event.reason } })
        break
      case 'session:entered':
        this.setStatus('ready')
        this.setSession({ phase: 'entered', characterId: event.characterId, nameRejection: null })
        this.setAliases([])
        this.send({ type: 'alias:list', purpose: 'sync' })
        break
      case 'session:resumed':
        this.setStatus('ready')
        this.setSession({ phase: 'resumed', characterId: event.characterId, nameRejection: null })
        this.setAliases([])
        this.send({ type: 'alias:list', purpose: 'sync' })
        break
      case 'world:room': {
        // 스냅샷이지 델타가 아니다 — 판별자만 떼고 방 전체를 통째로 교체한다. refresh 표지는 오류 해제
        // 판정(clearsLastErrorOn)에만 쓰는 전송 메타라 방 상태에 저장하지 않는다.
        const { type: _type, refresh: _refresh, ...room } = event
        this.setRoom(room)
        break
      }
      case 'world:presence': {
        // 방 상태가 없거나 다른 방의 늦은 통지(OQ2)는 무시한다 — 이벤트 기록은 이미 끝났다.
        const room = this.snapshot.room
        if (room === null || room.roomId !== event.roomId) break
        this.setRoom(applyPresence(room, event))
        break
      }
      case 'character:stats': {
        // 스냅샷이지 델타가 아니다 — 판별자만 떼고 스탯 전체를 통째로 교체한다.
        const { type: _type, ...stats } = event
        this.setStats(stats)
        break
      }
      case 'inventory:snapshot':
        // 스냅샷이지 델타가 아니다 — items 순서 그대로 통째로 교체한다.
        this.setInventory(event.items)
        break
      case 'inventory:added': {
        // 기준 상태가 없으면 무시한다 — 곧 올 진입 스냅샷이 기준을 세운다.
        const inventory = this.snapshot.inventory
        if (inventory === null) break
        this.setInventory(insertAt(inventory, event.item, event.index))
        break
      }
      case 'progress:studied': {
        // 소비 항목이 없으면 removeById가 같은 참조를 돌려준다 — 변화가 없으니 통지하지 않는다.
        const inventory = this.snapshot.inventory
        if (inventory === null) break
        const next = removeById(inventory, event.consumedObjectId)
        if (next !== inventory) this.setInventory(next)
        break
      }
      case 'inventory:removed': {
        // 나열한 id를 차례로 뺀다. 하나도 맞지 않으면 같은 참조라 통지하지 않는다(progress:studied 선례).
        const inventory = this.snapshot.inventory
        if (inventory === null) break
        const next = event.ids.reduce(removeById, inventory)
        if (next !== inventory) this.setInventory(next)
        break
      }
      case 'inventory:updated': {
        // 같은 id 항목을 제자리 교체한다. 모르는 id는 건너뛰고, 하나도 맞지 않으면 같은 참조라 통지하지 않는다.
        const inventory = this.snapshot.inventory
        if (inventory === null) break
        const next = event.items.reduce(replaceById, inventory)
        if (next !== inventory) this.setInventory(next)
        break
      }
      case 'alias:table':
        this.setAliases(aliasesFromTable(event))
        break
      case 'error':
        this.applyError({ code: event.code, message: event.message })
        break
      default:
        break
    }
    this.clearErrorOn(event)
  }

  /** 새 오류(서버 오류·로컬 거부·알림)를 저장한다 — sticky가 걸려 있으면 transient 오류로 덮어쓰지 않는다. */
  private applyError(next: LastError): void {
    const current = this.snapshot.session.lastError
    if (current !== null && isStickyError(current.code) && !isStickyError(next.code)) return
    this.setSession({ lastError: next })
  }

  /** 이 이벤트로 지울 lastError면 지운다. null이거나 남길 오류면 setSession을 호출하지 않아 참조를 보존한다. */
  private clearErrorOn(event: ServerEvent): void {
    const current = this.snapshot.session.lastError
    if (current === null || !clearsLastErrorOn(current, event)) return
    this.setSession({ lastError: null })
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.snapshot.status === status) return
    this.snapshot = { ...this.snapshot, status }
    this.notify()
  }

  /** 끊기면 답이 오지 않으므로 그만 기다린다. */
  private markDisconnected(): void {
    this.setAwaitingReply(false)
    this.setStatus('disconnected')
  }

  private setAwaitingReply(awaitingReply: boolean): void {
    if (this.snapshot.session.awaitingReply !== awaitingReply) this.setSession({ awaitingReply })
  }

  /** 세션 서브상태를 불변 재할당한다 — 변경된 키만 새 session 객체로 교체하고 나머지는 보존한다. */
  private setSession(partial: Partial<SessionState>): void {
    this.snapshot = {
      ...this.snapshot,
      session: { ...this.snapshot.session, ...partial },
    }
    this.notify()
  }

  /**
   * 방 서브상태를 불변 재할당한다. setStatus 같은 동등성 조기 반환은 두지 않는다 —
   * 방 페이로드는 매번 새 객체라 참조 비교가 의미 없고, 스킵하면 갱신이 누락된다.
   */
  private setRoom(room: RoomState): void {
    this.snapshot = { ...this.snapshot, room }
    this.notify()
  }

  /** 스탯 서브상태를 불변 재할당한다. 페이로드는 매번 새 객체라 동등성 조기 반환은 두지 않는다(setRoom 선례). */
  private setStats(stats: StatsState): void {
    this.snapshot = { ...this.snapshot, stats }
    this.notify()
  }

  /** 인벤 서브상태를 불변 재할당한다. 호출부가 매번 새 배열을 넘기므로 동등성 조기 반환은 두지 않는다(setStats 선례). */
  private setInventory(inventory: InventoryState): void {
    this.snapshot = { ...this.snapshot, inventory }
    this.notify()
  }

  /** 줄임말 표를 불변 재할당한다. 호출부가 매번 새 배열을 넘기므로 동등성 조기 반환은 두지 않는다(setInventory 선례). */
  private setAliases(aliases: readonly AliasEntry[]): void {
    this.snapshot = { ...this.snapshot, aliases }
    this.notify()
  }

  /** 받기 직전의 상태로만 알 수 있는 것을 이벤트에 붙인다. */
  private loggedEvent(event: ServerEvent): LoggedEvent {
    const { room, events, options } = this.snapshot
    const seq = this.nextSeq++
    if (event.type === 'world:room' && room !== null) {
      return { seq, event, previousRoom: { roomId: room.roomId, obscured: room.obscured } }
    }
    if (event.type === 'character:options') {
      return { seq, event, optionsDisplay: optionsDisplayOf(events.at(-1)?.event, options, event) }
    }
    return { seq, event }
  }

  /** 이벤트를 로그에 적는다. 설정과 배운 주문은 로그와 어긋난 채 그려지지 않게 같은 스냅샷에서 바꾼다. */
  private recordEvent(event: ServerEvent): void {
    const { events, olderChat, commands, options, knownSpells, session } = this.snapshot
    const logged = this.loggedEvent(event)
    const nextEvents = appendBounded(events, logged, EVENT_LOG_LIMIT)
    const dropped = events.length === EVENT_LOG_LIMIT ? events[0] : undefined
    this.snapshot = {
      ...this.snapshot,
      events: nextEvents,
      olderChat: nextOlderChat(olderChat, dropped),
      commands:
        dropped === undefined ? commands : commandsFrom(commands, nextEvents[0]?.seq ?? logged.seq),
      options: nextOptions(options, event, session.characterId),
      knownSpells: nextKnownSpells(knownSpells, event, session.characterId),
    }
    this.notify()
  }

  private pushError(error: WsError): void {
    this.snapshot = {
      ...this.snapshot,
      errors: appendBounded(this.snapshot.errors, error, TRANSPORT_ERROR_LIMIT),
    }
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }
}
