import type { FamilyHandlerDeps } from './familyDeps.js'
import { createFamilyInfoHandler } from './handlers/familyInfo.js'
import { createFamilyJoinHandler } from './handlers/familyJoin.js'
import { createFamilyLeaveHandler } from './handlers/familyLeave.js'
import { createFamilyNewsHandler } from './handlers/familyNews.js'
import { createFamilySayHandler } from './handlers/familyTalk.js'
import { createFamilyWarHandler } from './handlers/familyWar.js'
import type { HandlerRegistry } from './commandHandler.js'

/** 패거리 명령을 등록한다 — 라우터는 이 함수만 부르고 새 패거리 명령은 여기에 행을 더한다(D13). */
export function registerFamilyHandlers(registry: HandlerRegistry, deps: FamilyHandlerDeps): void {
  const joinHandler = createFamilyJoinHandler(deps)
  registry.set('family:joinOpen', joinHandler)
  registry.set('family:apply', joinHandler)
  registry.set('family:approve', joinHandler)
  const leaveHandler = createFamilyLeaveHandler(deps)
  registry.set('family:leaveOpen', leaveHandler)
  registry.set('family:leave', leaveHandler)
  registry.set('family:expel', leaveHandler)
  const infoHandler = createFamilyInfoHandler(deps)
  registry.set('family:who', infoHandler)
  registry.set('family:members', infoHandler)
  registry.set('family:list', infoHandler)
  registry.set('family:say', createFamilySayHandler(deps))
  const newsHandler = createFamilyNewsHandler(deps)
  registry.set('family:news', newsHandler)
  registry.set('family:newsWrite', newsHandler)
  registry.set('family:war', createFamilyWarHandler(deps))
}
