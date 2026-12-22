import type { FamilyHandlerDeps } from './familyDeps.js'
import { createFamilyInfoHandler } from './handlers/familyInfo.js'
import type { HandlerRegistry } from './router.js'

/** 패거리 명령을 등록한다 — 라우터는 이 함수만 부르고 새 패거리 명령은 여기에 행을 더한다(D13). */
export function registerFamilyHandlers(registry: HandlerRegistry, deps: FamilyHandlerDeps): void {
  const infoHandler = createFamilyInfoHandler(deps)
  registry.set('family:who', infoHandler)
  registry.set('family:members', infoHandler)
  registry.set('family:list', infoHandler)
}
