import type { ObjectInstance, ServerEvent } from 'shared'
import { planStoreAll, type BankVault } from '../../bank/bankVault.js'
import { resolveUnwornObjectById } from '../../items/carriedTargetResolver.js'
import { F_ISSET, OHIDDN, OINVIS, OSCENE, PDINVI } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { BankHandlerDeps } from '../bankDeps.js'
import { BANK_MESSAGES, checkBankStoreAllApply, checkBankStoreApply } from '../bankGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { isStorableObject, withoutObjects } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { notifyBankObservers } from './bankObservers.js'

/**
 * 은행 보관물 적용 단계 — 비동기 보관 집합 읽기(`loadBankVault`) 뒤 라이브를 다시 해석해 상태를 바꾸고 결과를
 * 보낸다(bank-command-wiring 스펙 §3.5 보관 부분, D10).
 *
 * | 명령 | 등록·마킹 | 본인 이벤트 | 관찰 |
 * |---|---|---|---|
 * | 보관물(목록) | 없음 | `bank:list` | 없음 |
 * | 보관물 X·모두 | 인벤 제거 register 1회 → 물건마다 `markObjectDirty({...doc, owner: 은행})` | `inventory:removed`(물건마다) → `bank:result{store}` | `bank:observed` |
 *
 * - 소유 이동은 물건 문서 한 건의 owner 교체다. 같은 키의 옛 스냅샷은 저장 엔진의 키별 최신 교체가 밀어내므로
 *   꼬리 이동이 필요 없다. 금화가 바뀌지 않으므로 캐릭터를 마킹하지 않는다(캐릭터 문서는 소지품 배열을 저장하지
 *   않는다). 물건을 저장소에 직접 쓰지 않는다.
 * - 적용 때 라이브가 없으면(세션 종료) 아무것도 바꾸거나 보내지 않는다. 단일 보관은 물건을 `_id`로 다시 찾고
 *   (미착용만) 없으면 지목 실패 문구로 거부한다.
 * - owner를 바꾼 문서는 register **전에** 저장 스키마로 검증한다 — 마킹이 던져 등록과 영속이 어긋나지 않게 한다.
 * - 은신을 풀지 않는다(D17). 관찰 통지는 본인 결과 뒤다(오라클 print → broadcast_rom 순서).
 *
 * 인벤 삽입·정렬 호출이 필요해지면(받아, S13) 이 파일 안에만 둔다 — 병행 토픽 #137의 이름 변경 대응 지점이다.
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */

/** 적용 단계가 쓰는 deps 부분. */
export type BankVaultTradeDeps = Pick<
  BankHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
  | 'markObjectDirty'
>

/** 명령 장면 — 행위자와 거부가 반향할 상관 키. */
export interface BankVaultScene {
  readonly characterId: string
  readonly correlationId?: string | undefined
}

/** 원문이 없는 저장 문서 검증 실패의 본인 안내 문구. */
const STORE_INTERNAL_MESSAGE = '보관할 물건을 저장할 수 없습니다'

function send(deps: BankVaultTradeDeps, scene: BankVaultScene, events: readonly ServerEvent[]) {
  for (const event of events) deps.sendToCharacter(scene.characterId, event)
}

/** `list_obj`(object.c:174-200) 가시성 — OHIDDN·OSCENE은 늘, OINVIS는 PDINVI 없는 관찰자에게만 뺀다. */
function isListed(object: ObjectInstance, observerFlags: string): boolean {
  const { flags } = object
  if (F_ISSET(flags, OHIDDN) || F_ISSET(flags, OSCENE)) return false
  return F_ISSET(observerFlags, PDINVI) || !F_ISSET(flags, OINVIS)
}

/**
 * 보관물(인자 없음) — 계좌를 막 만들었으면 `hasAccount: false`·빈 목록(오라클은 헤더 없이 "보관하고 있는 물건이
 * 없습니다."), 아니면 가시성으로 거른 이름 목록을 보관함 순서로 보낸다. 같은 이름 묶음은 하지 않는다.
 */
export function applyBankList(
  deps: BankVaultTradeDeps,
  scene: BankVaultScene,
  vault: BankVault,
): void {
  if (deps.liveRegistry.get(scene.characterId) === undefined) return
  if (vault.created) {
    send(deps, scene, [{ type: 'bank:list', hasAccount: false, items: [] }])
    return
  }
  const observerFlags = deps.resolveActorFlags(scene.characterId)
  const items = vault.items.filter((o) => isListed(o, observerFlags)).map((o) => o.name)
  send(deps, scene, [{ type: 'bank:list', hasAccount: true, items }])
}

/** 보관 단일 적용 — 라이브 재해석(`_id`, 미착용) → slot → OCONTN → 소유 이동. */
export function applyStore(
  deps: BankVaultTradeDeps,
  scene: BankVaultScene,
  vault: BankVault,
  objectId: string,
): void {
  const live = deps.liveRegistry.get(scene.characterId)
  if (live === undefined) return
  // 비동기 단계 동안 버리거나 착용했으면 동기 단계와 같은 지목 실패 문구다(bank.c:163).
  const object = resolveUnwornObjectById(live.inventory, objectId)?.instance
  if (object === undefined) {
    send(deps, scene, [ruleRejected(BANK_MESSAGES.notCarried, scene.correlationId)])
    return
  }
  const gate = checkBankStoreApply({ vaultSize: vault.items.length, object })
  if (!gate.ok) {
    send(deps, scene, [ruleRejected(gate.message, scene.correlationId)])
    return
  }
  moveToVault(deps, scene, live, vault.bankAccountId, [object], false)
}

/** 보관 `모두`·`모든X` 적용 — 그 시점 라이브 소지품으로 `planStoreAll` → 결과 판정 → 소유 이동. */
export function applyStoreAll(
  deps: BankVaultTradeDeps,
  scene: BankVaultScene,
  vault: BankVault,
  filter?: string,
): void {
  const live = deps.liveRegistry.get(scene.characterId)
  if (live === undefined) return
  const plan = planStoreAll({
    inventory: live.inventory,
    vaultSize: vault.items.length,
    observerFlags: deps.resolveActorFlags(scene.characterId),
    observerClass: live.character.class,
    ...(filter === undefined ? {} : { filter }),
  })
  const gate = checkBankStoreAllApply(plan)
  if (!gate.ok) {
    send(deps, scene, [ruleRejected(gate.message, scene.correlationId)])
    return
  }
  moveToVault(deps, scene, live, vault.bankAccountId, plan.stored, plan.failed.length > 0)
}

/**
 * 소유 이동 공통 — owner를 바꾼 문서를 모두 검증한 뒤 인벤 제거를 한 번 등록하고, 물건마다 마킹한다. 이어서
 * 본인에게 `inventory:removed`(물건마다) → `bank:result{store}`, 관찰자에게 `bank:observed`를 보낸다.
 */
function moveToVault(
  deps: BankVaultTradeDeps,
  scene: BankVaultScene,
  live: LiveCharacter,
  bankAccountId: string,
  objects: readonly ObjectInstance[],
  failed: boolean,
): void {
  const moved = objects.map((object): ObjectInstance => ({
    ...object,
    owner: { type: 'bank', id: bankAccountId },
  }))
  const context = { actorId: scene.characterId, roomId: live.character.currentRoom }
  if (!moved.every((doc) => isStorableObject(deps.logger, doc, context, '보관 문서 검증 실패'))) {
    send(deps, scene, [makeErrorEvent('internal', STORE_INTERNAL_MESSAGE, scene.correlationId)])
    return
  }

  deps.liveRegistry.register({ ...live, inventory: withoutObjects(live.inventory, objects) })
  for (const doc of moved) deps.markObjectDirty(doc)

  const names = objects.map((object) => object.name)
  send(deps, scene, [
    ...objects.map((object): ServerEvent => ({ type: 'inventory:removed', ids: [object._id] })),
    { type: 'bank:result', action: 'store', items: names, ...(failed ? { failed: true } : {}) },
  ])
  const room = deps.resolveRoom(scene.characterId)
  if (room !== undefined) {
    notifyBankObservers(deps, room, scene.characterId, { action: 'store', items: names })
  }
}
