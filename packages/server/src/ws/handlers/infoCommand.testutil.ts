import { expect } from 'vitest'
import {
  serverEventSchema,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import type { InfoHandlerDeps } from '../infoDeps.js'
import { createInfoHandler } from './infoCommand.js'
import { actor, eventsOf, setupItemUse, type ItemUseHarness } from './itemUse.testutil.js'

/**
 * 정보 명령(비교·상태·시간) 핸들러 테스트 공용 하네스(test-only, `merchantCommand.testutil.ts` 선례).
 *
 * 아이템 사용 하네스(실 라이브 레지스트리·실 방 몬스터 리졸버)에 방 몬스터·소지품·같은 방 사람·캐릭터 필드(직업·
 * 실명·은둔감지)·게임 시각·벽시계를 주입한다. 반환 이벤트마다 `serverEventSchema.safeParse` 성공을 단언한다.
 * 테스트 파일은 `../../character/flags.js` 부분 mock을 선언해야 한다(시전 하네스가 `composeCharacterFlags` 계수를
 * 비운다).
 */

export { actor }

/** 하네스 시계 — 시전 하네스의 기본 월드 틱(`attack.testutil.ts`의 NOW)과 같다. */
export const NOW = 100
/** 하네스 기본 게임 시각·벽시계. */
export const DEFAULT_HOUR = 13
export const DEFAULT_WALL_MS = 1766188800000

export type InfoCommand = Extract<ClientCommand, { type: 'info:query' }>

/** `type`·`id`를 뺀 명령 본문 — 하네스가 `type:'info:query'`, `id:'q1'`을 채운다. */
export type InfoQuery = InfoCommand extends infer C
  ? C extends unknown
    ? Omit<C, 'type' | 'id'>
    : never
  : never

export interface InfoSetupOptions {
  readonly character?: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
  readonly creatures?: readonly CreatureInstance[]
  /** 같은 방 사람(라이브 등록·방 점유). */
  readonly others?: readonly Character[]
  readonly currentHour?: number
  readonly wallClockMs?: number
  /** true면 방 해석이 실패한다(라이브 해석 실패 경로). */
  readonly roomless?: boolean
}

export interface InfoHarness extends ItemUseHarness {
  readonly infoDeps: InfoHandlerDeps
  readonly run: (query: InfoQuery) => ServerEvent[]
}

export function setupInfo(options: InfoSetupOptions = {}): InfoHarness {
  const h = setupItemUse({
    character: options.character,
    inventory: options.inventory ?? [],
    others: options.others,
    creatures: options.creatures ?? [],
  })
  const currentHour = options.currentHour ?? DEFAULT_HOUR
  const wallClockMs = options.wallClockMs ?? DEFAULT_WALL_MS
  const infoDeps: InfoHandlerDeps = {
    liveRegistry: h.deps.liveRegistry,
    resolveRoom: options.roomless === true ? () => undefined : h.deps.resolveRoom,
    resolveRoomCreature: h.deps.resolveRoomCreature,
    now: h.deps.now,
    logger: h.deps.logger,
    currentHour: () => currentHour,
    wallClockMs: () => wallClockMs,
  }
  const handler = createInfoHandler(infoDeps)
  return {
    ...h,
    infoDeps,
    run: (query) => {
      const command = { type: 'info:query', id: 'q1', ...query } as InfoCommand
      const result = handler(command, actor)
      if (result === undefined) throw new Error('info:query 핸들러가 undefined를 돌려줬다')
      const events = [...eventsOf(result)]
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
  }
}

/** 규칙 거부 이벤트(상관 키 `q1` 반향). */
export function ruleError(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 'q1' }
}
