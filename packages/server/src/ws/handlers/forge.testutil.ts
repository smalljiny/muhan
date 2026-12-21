import { vi } from 'vitest'
import {
  serverEventSchema,
  type ClientCommand,
  type ForgeMakeCommand,
  type ForgeVariant,
  type ServerEvent,
} from 'shared'
import { ONSHAT } from '../../items/flags.js'
import { makeObjectTemplate, makeTemplateIndex } from '../../items/objectFixtures.testutil.js'
import type { ObjectTemplate } from '../../items/objectTemplate.js'
import { flagsHex, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RFORGE } from '../../world/roomFlags.js'
import type { ForgeHandlerDeps } from '../forgeDeps.js'
import { normalizeHandlerEvents } from '../router.js'
import { createForgeHandler } from './forge.js'
import {
  ACTOR,
  ACTOR_ID,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * 대장간 핸들러 테스트 공용 픽스처 — `setupItemHandler`(행위자·관찰자·감지 관찰자 방, 마킹 기록) 위에 템플릿
 * 900~904 인덱스를 더한다(`incinerate.testutil.ts`·`merchantCommand.testutil.ts` 모양).
 *
 * - 방은 기본 611(안개도시 대장간, RFORGE)이다. `room`으로 번호·flags를 바꾼다.
 * - `register`는 실 레지스트리의 register spy다(초기 등록 뒤에 만든다). 마킹 순서는 `marks`에 남는다.
 * - 새 문서 `_id`는 기본 생성기의 첫 값 `NEW_OBJECT_ID`다.
 */

export const NEW_OBJECT_ID = '650000000000000000000001'
export const ANVIL_ROOM_ID = 1042

/** 템플릿 900~904 — 실데이터처럼 ndice 4·pdice 3·사용회수 1·ONSHAT, sdice는 도·궁 0, 검·봉·창 1. */
export const FORGE_TEMPLATES: readonly ObjectTemplate[] = [
  '무명도',
  '무명검',
  '무명봉',
  '무명창',
  '무명궁',
].map((name, i) =>
  makeObjectTemplate({
    objnum: 900 + i,
    name,
    keys: [],
    type: i,
    value: 100000,
    weight: 5,
    adjustment: 10,
    shotsmax: 1,
    shotscur: 1,
    ndice: 4,
    sdice: i === 0 || i === 4 ? 0 : 1,
    pdice: 3,
    wearflag: 20,
    flags: flagsHex(ONSHAT),
  }),
)

/** 대장간 방 flags. */
export const FORGE_ROOM_FLAGS = roomFlags(RFORGE)

export interface ForgeSetupOptions extends ItemHandlerSetupOptions {
  readonly templates?: readonly ObjectTemplate[]
}

export function setupForge(options: ForgeSetupOptions = {}) {
  const base = setupItemHandler({
    ...options,
    room: { roomId: 611, flags: FORGE_ROOM_FLAGS, ...options.room },
  })
  const register = vi.spyOn(base.registry, 'register')
  const deps: ForgeHandlerDeps = {
    ...base.deps,
    // 아이템 명령 묶음의 레지스트리 타입은 `list`가 없어 실 레지스트리를 그대로 싣는다.
    liveRegistry: base.registry,
    objectTemplates: makeTemplateIndex(options.templates ?? FORGE_TEMPLATES),
  }
  return { ...base, deps, register }
}

export type ForgeHarness = ReturnType<typeof setupForge>

/** 핸들러를 한 번 실행한다 — 모든 응답 이벤트가 와이어 스키마를 통과하는지 함께 본다. */
export function runForge(deps: ForgeHandlerDeps, command: ClientCommand): readonly ServerEvent[] {
  const events = normalizeHandlerEvents(createForgeHandler(deps)(command, ACTOR))
  for (const event of events) {
    if (!serverEventSchema.safeParse(event).success) {
      throw new Error(`스키마 위반 이벤트: ${JSON.stringify(event)}`)
    }
  }
  return events
}

/** `forge:open` 명령. */
export function openCommand(variant: ForgeVariant): ClientCommand {
  return { type: 'forge:open', variant, id: 'f1' }
}

/** `forge:make` 명령 — 기본은 제련 도·강철·담금질 1(합계 100,000냥), 이름 `용검`. */
export function makeCommand(fields: Partial<Omit<ForgeMakeCommand, 'type'>> = {}): ClientCommand {
  return {
    type: 'forge:make',
    variant: 'forge',
    kind: 1,
    material: 1,
    temper: 1,
    name: '용검',
    id: 'f1',
    ...fields,
  }
}

/** 규칙 거부 응답. */
export function rejected(message: string): ServerEvent[] {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: 'f1' }]
}

/** 행위자 현재 라이브 엔트리 — 없으면 테스트를 깬다. */
export function actorEntry(h: ForgeHarness) {
  const live = h.registry.get(ACTOR_ID)
  if (live === undefined) throw new Error('행위자 미등록')
  return live
}
