import { createDivorceHandler } from './handlers/marriageDivorce.js'
import { createMarryHandler } from './handlers/marriageMarry.js'
import { createMarriageSayHandler } from './handlers/marriageSay.js'
import type { MarriageHandlerDeps } from './marriageDeps.js'
import type { HandlerRegistry } from './commandHandler.js'

/** 결혼 명령을 등록한다. 묶음이 없으면 아무것도 등록하지 않아 `unknown_type`이 된다(D11·D12). */
export function registerMarriageHandlers(
  registry: HandlerRegistry,
  deps: MarriageHandlerDeps | undefined,
): void {
  if (deps === undefined) return
  registry.set('marriage:marry', createMarryHandler(deps))
  registry.set('marriage:divorce', createDivorceHandler(deps))
  registry.set('marriage:say', createMarriageSayHandler(deps))
}
