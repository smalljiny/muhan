import type { Character, ServerEvent } from 'shared'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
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
  source: Pick<CastHandlerDeps, 'liveRegistry' | 'sendToCharacter' | 'logger'>,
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
