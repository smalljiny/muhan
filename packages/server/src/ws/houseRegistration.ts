import { createHouseInviteHandler } from './handlers/houseInvite.js'
import type { HouseHandlerDeps } from './houseDeps.js'
import type { HandlerRegistry } from './commandHandler.js'

/** 초대 명령을 등록한다. 묶음이 없으면 등록하지 않아 `unknown_type`이 된다. */
export function registerHouseHandlers(
  registry: HandlerRegistry,
  deps: HouseHandlerDeps | undefined,
): void {
  if (deps === undefined) return
  registry.set('house:invite', createHouseInviteHandler(deps))
}
