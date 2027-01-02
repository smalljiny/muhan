import type { Character, RoomNode, ServerEvent } from 'shared'
import { hasFlag } from '../world/door.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { EntryLogger } from '../world/entryLogger.js'
import { RSUVIV } from '../world/moveGates.js'
import { isInvisibleTo, type ResolveActorFlags } from '../world/occupantVisibility.js'
import { isolateCall, safeLogError, type SafeLogError } from './isolate.js'

/** 전 서버 공지 이벤트 — `chat:notice` 한 variant, 종류는 `notice.kind`로 가른다(스펙 §3.2·D10). */
export type ChatNoticeEvent = Extract<ServerEvent, { type: 'chat:notice' }>

/** 사망 공지 처치자 — null이면 자기 사망(DoT·낙상 등) 문구다. */
export type DiedNoticeKiller = Extract<ChatNoticeEvent['notice'], { kind: 'died' }>['killer']

/** fan-out 의존 — 라이브 접속자 목록·캐릭터 단위 송신기·절대 던지지 않는 error 로거. */
export interface WorldNoticeDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'list'>
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  readonly logError: SafeLogError
}

/** fan-out 선택지 — 잡담듣기 거부 필터 여부(D11)와 받지 않을 캐릭터 id. */
export interface WorldNoticeOptions {
  /** true면 `noBroadcast === true` 캐릭터를 뺀다(원본 `broadcast`의 PNOBRD — 입장·퇴장). */
  readonly refuseNoBroadcast: boolean
  readonly exclude?: string
}

/** 수신자 id를 받아 그 수신자에게 보낼 공지를 만든다(PvP 처치자 가림이 수신자별이다 — D19). */
export type BuildWorldNotice = (recipientId: string) => ChatNoticeEvent

/** 입장 공지 — 이름과 직업 인덱스(표시 이름은 클라이언트가 고른다). */
export function arrivedNotice(character: Pick<Character, 'name' | 'class'>): ChatNoticeEvent {
  return {
    type: 'chat:notice',
    notice: { kind: 'arrived', name: character.name, characterClass: character.class },
  }
}

/** 퇴장 공지. */
export function departedNotice(name: string): ChatNoticeEvent {
  return { type: 'chat:notice', notice: { kind: 'departed', name } }
}

/** 사망 공지 — 처치자 이름 가림은 호출자가 수신자별로 정해 넘긴다. */
export function diedNotice(name: string, killer: DiedNoticeKiller): ChatNoticeEvent {
  return { type: 'chat:notice', notice: { kind: 'died', name, killer } }
}

/** 레벨 상승 공지 — `levelsGained`는 1 이상이다(와이어 하한). */
export function levelUpNotice(name: string, level: number, levelsGained: number): ChatNoticeEvent {
  return { type: 'chat:notice', notice: { kind: 'levelUp', name, level, levelsGained } }
}

/** 초인 승급 공지. */
export function prestigeNotice(name: string): ChatNoticeEvent {
  return { type: 'chat:notice', notice: { kind: 'prestige', name } }
}

/** 운영자 공지 — 보낸 사람을 받지 않는다. `text`는 정리를 마친 빈 글이 아닌 본문이다. */
export function announcementNotice(text: string): ChatNoticeEvent {
  return { type: 'chat:notice', notice: { kind: 'announcement', text } }
}

/**
 * 전 서버 공지 fan-out(스펙 §3.5, D11). `globalChatBroadcast.ts`와 같은 순회·격리 형태다.
 *
 * - `liveRegistry.list()`의 라이브 접속자 전원에게 보낸다. `refuseNoBroadcast`면 잡담듣기 거부 캐릭터를,
 *   `exclude`가 있으면 그 캐릭터를 뺀다.
 * - 수신자마다 `build(recipientId)`로 이벤트를 만든다. 빌드·송신 예외는 수신자 단위로 로그 1건을 남기고 다음
 *   수신자로 잇는다. 이 함수는 던지지 않는다.
 */
export function broadcastWorldNotice(
  deps: WorldNoticeDeps,
  build: BuildWorldNotice,
  options: WorldNoticeOptions,
): void {
  for (const { character } of deps.liveRegistry.list()) {
    if (character._id === options.exclude) continue
    if (options.refuseNoBroadcast && character.noBroadcast === true) continue
    isolateCall(deps.logError, { characterId: character._id }, '전 서버 공지 송신 실패', () =>
      deps.sendToCharacter(character._id, build(character._id)),
    )
  }
}

/** 수신자 공통 공지를 필터 없이 보내는 함수 — 수련 레벨·초인 공지(D15)가 쓴다. */
export type WorldAnnouncer = (event: ChatNoticeEvent, excludeCharacterId: string) => void

/**
 * 시전 deps에서 공지 송신기를 만든다. 조립 시점에는 필드를 읽지 않고 호출 때 읽는다 — 명령 deps 조립 순서와
 * 묶음 필드 확정 시점에 묶이지 않게 한다. 잡담듣기 거부 필터는 걸지 않는다(원본 `broadcast_all`).
 */
export function createWorldAnnouncer(
  source: Pick<WorldNoticeDeps, 'sendToCharacter'> & {
    readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register' | 'list'>
    readonly logger: Pick<EntryLogger, 'error'>
  },
): WorldAnnouncer {
  return (event, excludeCharacterId) => {
    const logError = safeLogError(source.logger)
    // 순회 전 예외(레지스트리 조회 등)도 호출자(이미 상태를 확정한 핸들러)로 새지 않게 격리한다.
    isolateCall(logError, { excludeCharacterId }, '전 서버 공지 순회 실패', () => {
      const deps: WorldNoticeDeps = {
        liveRegistry: source.liveRegistry,
        sendToCharacter: source.sendToCharacter,
        logError,
      }
      broadcastWorldNotice(deps, () => event, {
        refuseNoBroadcast: false,
        exclude: excludeCharacterId,
      })
    })
  }
}

/** 사망 공지 처치자 입력 — 몬스터는 이름 그대로, 플레이어는 id로 받아 수신자별로 가린다(D19). null이면 자기 사망. */
export type DeathNoticeKiller =
  | { readonly kind: 'creature'; readonly name: string }
  | { readonly kind: 'player'; readonly characterId: string }
  | null

/**
 * 사망 공지 의존 — 통지기 deps의 `liveRegistry.list`는 선택이라(OQ4) 여기서도 선택으로 받는다. 플레이어 처치자
 * 이름 해석·가림 판정용 해석기를 함께 받는다.
 */
export interface DeathNoticeDeps {
  readonly liveRegistry: Partial<Pick<LiveCharacterRegistry, 'list'>>
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  readonly resolveCharacterName: (characterId: string) => string | undefined
  readonly resolveActorFlags: ResolveActorFlags
  readonly logError: SafeLogError
}

/** 사망 공지 입력 — 사망자 이름(가리지 않는다), 사망한 방, 처치자. */
export interface DeathNoticeInput {
  readonly deadName: string
  readonly room: Pick<RoomNode, 'flags'>
  readonly killer: DeathNoticeKiller
}

/** 플레이어 처치자를 수신자 기준으로 가린다. 판정 예외·이름 미해석이면 가린다(name null). */
function playerKillerFor(
  deps: DeathNoticeDeps,
  killerId: string,
  recipientId: string,
): DiedNoticeKiller {
  try {
    const hidden = isInvisibleTo(
      deps.resolveActorFlags(killerId),
      deps.resolveActorFlags(recipientId),
      killerId,
      recipientId,
    )
    return { kind: 'player', name: hidden ? null : (deps.resolveCharacterName(killerId) ?? null) }
  } catch (err) {
    deps.logError(
      { err, killerId, characterId: recipientId },
      '사망 공지 처치자 가림 판정 실패 — 가린다',
    )
    return { kind: 'player', name: null }
  }
}

/**
 * 플레이어 사망 공지(스펙 §3.5, D14·D19) — 라이브 접속자 전원(사망자·잡담듣기 거부 포함, 원본 `broadcast_all`)에게
 * 보낸다. 사망한 방이 대련장(RSUVIV)이거나 `liveRegistry.list`가 없으면 아무것도 하지 않는다. 플레이어 처치자
 * 이름은 수신자별 `isInvisibleTo`로 가린다(원본 `%1m`). 순회 전 예외(목록 조회)는 호출자의 격리 단계가 받는다.
 */
export function sendDeathNotice(deps: DeathNoticeDeps, input: DeathNoticeInput): void {
  if (hasFlag(input.room.flags, RSUVIV)) return
  const registry = deps.liveRegistry
  const list = registry.list
  if (list === undefined) return
  const fanOut: WorldNoticeDeps = {
    liveRegistry: { list: () => list.call(registry) },
    sendToCharacter: deps.sendToCharacter,
    logError: deps.logError,
  }
  const { deadName, killer } = input
  const build: BuildWorldNotice =
    killer?.kind === 'player'
      ? (recipientId) =>
          diedNotice(deadName, playerKillerFor(deps, killer.characterId, recipientId))
      : () => diedNotice(deadName, killer)
  broadcastWorldNotice(fanOut, build, { refuseNoBroadcast: false })
}
