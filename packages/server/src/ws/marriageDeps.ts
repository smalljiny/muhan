import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { MailStore } from '../mail/mailStore.js'
import { createMarriageLedger, type MarriageLedger } from '../marriage/marriageLedger.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { createWorldAnnouncer, type WorldAnnouncer } from './worldNotice.js'

/**
 * 결혼 명령(`marriage:*`) 의존 묶음 — 시전 deps의 부분집합에 전투상태 조회·원장·공지·이름 조회를 더한다
 * (`groupDeps.ts` 선례, marriage-commands 스펙 §3.1). 라우터 모듈을 import하지 않는다(순환 방지).
 */
export type MarriageHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'resolveActorFlags'
  | 'sendToCharacter'
  | 'markCharacterDirty'
  | 'now'
  | 'logger'
> & {
  /** 배우자를 적을 때 되쓰는 현재 체력·도력 출처. */
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  /** 청혼·이혼 신청 원장 — 결혼 명령 셋이 이 인스턴스 하나를 나눈다(스펙 §3.3). */
  readonly ledger: MarriageLedger
  /** 성혼 공지(D13) — 잡담 듣기 거부 필터가 없고 던지지 않는다. */
  readonly announce: WorldAnnouncer
  /** 접속하지 않은 배우자가 존재하는지 보는 이름 조회(D11). */
  readonly characterNames: Pick<MailStore, 'findActiveByName'>
}

/**
 * 결혼 명령 묶음을 조립한다 — 원장은 여기서 한 번 만들고 나머지는 받은 인스턴스를 참조 그대로 싣는다. 이름 조회를
 * 제공하는 우편 저장소가 없으면 undefined라 라우터가 `marriage:*`를 등록하지 않는다(D11).
 */
export function assembleMarriageDeps(
  castDeps: CastHandlerDeps,
  combatRegistry: Pick<CombatRegistry, 'get'>,
  mailStore: Pick<MailStore, 'findActiveByName'> | undefined,
): MarriageHandlerDeps | undefined {
  if (mailStore === undefined) return undefined
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    resolveActorFlags: castDeps.resolveActorFlags,
    sendToCharacter: castDeps.sendToCharacter,
    markCharacterDirty: castDeps.markCharacterDirty,
    now: castDeps.now,
    logger: castDeps.logger,
    combatRegistry,
    ledger: createMarriageLedger(),
    announce: createWorldAnnouncer(castDeps),
    characterNames: mailStore,
  }
}
