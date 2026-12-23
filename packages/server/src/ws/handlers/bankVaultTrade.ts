import type { ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { planRetrieveAll, planStoreAll, type BankVault } from '../../bank/bankVault.js'
import { carryState } from '../../items/carryState.js'
import { resolveUnwornObjectById } from '../../items/carriedTargetResolver.js'
import { OEVENT, ONEWEV } from '../../items/flags.js'
import { takeSingleTransition } from '../../items/flagTransitions.js'
import { insertAllByInventoryOrder, insertByInventoryOrder } from '../../items/inventoryOrder.js'
import { F_ISSET, OHIDDN, OINVIS, OSCENE, PDINVI } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { BankHandlerDeps } from '../bankDeps.js'
import {
  BANK_MESSAGES,
  checkBankRetrieveAllApply,
  checkBankRetrieveApply,
  checkBankStoreAllApply,
  checkBankStoreApply,
} from '../bankGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { makeErrorEvent } from '../serverEvent.js'
import { isStorableObject, withoutObjects } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { notifyBankObservers } from './bankObservers.js'

/**
 * 은행 보관물 적용 단계 — 비동기 보관 집합 읽기(`loadBankVault`) 뒤 라이브를 다시 해석해 상태를 바꾸고 결과를
 * 보낸다(bank-command-wiring 스펙 §3.5, D10·D16).
 *
 * | 명령 | 등록·마킹 | 본인 이벤트 | 관찰 |
 * |---|---|---|---|
 * | 보관물(목록) | 없음 | `bank:list` | 없음 |
 * | 보관물 X·모두 | 인벤 제거 register 1회 → 물건마다 `markObjectDirty({...doc, owner: 은행})` | `inventory:removed`(물건마다) → `bank:result{store}` | `bank:observed` |
 * | 받아 X | 인벤 삽입 register 1회 → `markObjectDirty({...doc, owner: 캐릭터})` | `inventory:added` → `bank:result{retrieve}` | `bank:observed` |
 * | 받아 X(OEVENT·비ONEWEV) | `markObjectDeleted`만 | `bank:result{retrieve, vanished}` | `bank:observed` |
 * | 받아 모두 | 인벤 삽입·금화 register 1회 → 물건 `markObjectDirty` → (금화) `markCharacterDirty` → 금화 물건 `markObjectDeleted` | `inventory:added`(물건마다) → (금화) `character:stats` → `bank:result{retrieve, failed?, goldNow?}` | `bank:observed`(받은 물건 이름이 있을 때) |
 *
 * - 소유 이동은 물건 문서 한 건의 owner 교체다. 같은 키의 옛 스냅샷은 저장 엔진의 키별 최신 교체가 밀어내므로
 *   꼬리 이동이 필요 없다. 금화가 바뀌지 않으므로 캐릭터를 마킹하지 않는다(캐릭터 문서는 소지품 배열을 저장하지
 *   않는다). 물건을 저장소에 직접 쓰지 않는다.
 * - 적용 때 라이브가 없으면(세션 종료) 아무것도 바꾸거나 보내지 않는다. 단일 보관은 물건을 `_id`로 다시 찾고
 *   (미착용만) 없으면 지목 실패 문구로 거부한다.
 * - owner를 바꾼 문서는 register **전에** 저장 스키마로 검증한다 — 마킹이 던져 등록과 영속이 어긋나지 않게 한다.
 * - 은신을 풀지 않는다(D17). 관찰 통지는 본인 결과 뒤다(오라클 print → broadcast_rom 순서).
 * - 관찰 통지는 명령한 방(`scene.room`)에 나간다. 보관함을 읽는 사이 행위자가 방을 옮겨도 여기서 방을 다시 찾지
 *   않는다 — 원본은 명령과 통지가 같은 순간, 같은 방이다(bank-vault-followups 스펙 §3.3). 방은 라이브 노드라
 *   받는 사람은 통지 시점의 점유자이고, 투명 여부와 이름도 통지할 때 읽는다.
 *
 * - 받아의 마킹은 "더하는 쪽 먼저"(`shop-commands.md` 영속 순서, 팔아와 같다)다 — 물건 owner 교체 → 금화가
 *   늘어난 캐릭터 → 금화 물건 툼스톤 순이다. 금화가 바뀌지 않는 받아는 캐릭터를 마킹하지 않는다.
 *
 * 인벤 삽입 호출(`insertByInventoryOrder`·`insertAllByInventoryOrder`)은 은행 쪽에서 이 파일 안에만 둔다 — 인벤 순서 계약(`items/inventoryOrder.ts`)의
 * 은행 쪽 단일 접점이다. 라우터 모듈을 import하지 않는다(순환 방지).
 *
 * ## 원본과 다른 점
 * - 원본 `get_all_bank`는 받은 것이 금화뿐이면(`!strlen(str)`) `save_bank` 없이 끝난다(bank.c:578-580). 보관함
 *   파일에는 금화 물건이 남은 채 소지금만 늘어 금화가 복제된다. 포트는 따르지 않는다 — 금화 물건을 툼스톤으로
 *   지우고 캐릭터를 마킹한다. 이때 결과는 이름 없이(`items: []`) `goldNow`만 싣는다(원본은 금화 문구만 낸다).
 * - 원본은 단일 받아의 이벤트 물건을 소지품에 넣었다가 지운다(bank.c:254-262). 포트는 소지품에 넣지 않고 툼스톤만
 *   마킹한다 — 보이는 결과(받음 → 사라짐 문구, 관찰 통지)는 같다.
 */

/** 적용 단계가 쓰는 deps 부분. */
export type BankVaultTradeDeps = Pick<
  BankHandlerDeps,
  | 'liveRegistry'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
  | 'now'
  | 'markObjectDirty'
  | 'markObjectDeleted'
  | 'markCharacterDirty'
>

/** 명령 장면 — 행위자, 명령한 방, 거부가 반향할 상관 키. */
export interface BankVaultScene {
  readonly characterId: string
  /**
   * 동기 판정을 한 순간의 방(라이브 노드) — 관찰 통지가 나갈 방이다. 레인에서 기다린 명령은 차례가 와서 다시
   * 판정한 순간의 방이다.
   */
  readonly room: RoomNode
  readonly correlationId?: string | undefined
}

/** 원문이 없는 저장 문서 검증 실패의 본인 안내 문구. */
const STORE_INTERNAL_MESSAGE = '보관할 물건을 저장할 수 없습니다'
const RETRIEVE_INTERNAL_MESSAGE = '받을 물건을 저장할 수 없습니다'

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
  notifyBankObservers(deps, scene.room, scene.characterId, { action: 'store', items: names })
}

// ── 받아(bank.c `output_bank` :190-269, `get_all_bank` :484-588) ───────────────────────────────────────

/** 받아 단일 지목 — 이름(+서수). */
export interface BankRetrieveSelector {
  readonly target: string
  readonly ordinal?: number | undefined
}

/** owner를 이 캐릭터로 바꾼 문서. */
function toCharacterOwned(object: ObjectInstance, characterId: string): ObjectInstance {
  return { ...object, owner: { type: 'character', id: characterId } }
}

/** 관찰 통지 — 명령한 방에 보낸다(본인 결과 뒤, 오라클 print → broadcast_rom 순서). */
function notifyRetrieve(deps: BankVaultTradeDeps, scene: BankVaultScene, names: string[]): void {
  notifyBankObservers(deps, scene.room, scene.characterId, { action: 'retrieve', items: names })
}

/**
 * 받아 단일 적용 — 라이브 재해석 → 보관함 지목·개수 판정 → OPERMT 승격(`takeSingleTransition`, 오라클
 * `get_perm_obj`) → OEVENT·비ONEWEV면 툼스톤 + `vanished`, 아니면 인벤 삽입 + owner 교체 마킹.
 */
export function applyRetrieve(
  deps: BankVaultTradeDeps,
  scene: BankVaultScene,
  vault: BankVault,
  selector: BankRetrieveSelector,
): void {
  const live = deps.liveRegistry.get(scene.characterId)
  if (live === undefined) return
  const observerFlags = deps.resolveActorFlags(scene.characterId)
  const gate = checkBankRetrieveApply({
    vault: vault.items,
    target: selector.target,
    ordinal: selector.ordinal,
    observerFlags,
    carrier: carryState(live, observerFlags),
  })
  if (!gate.ok) {
    send(deps, scene, [ruleRejected(gate.message, scene.correlationId)])
    return
  }
  const { object } = gate
  const flags = takeSingleTransition(object.flags)
  const names = [object.name]

  // 오라클은 받은 뒤 바로 "\n%I%j 사라졌습니다."와 함께 지운다(bank.c:260-262) — 소지품을 거치지 않는다.
  if (F_ISSET(flags, OEVENT) && !F_ISSET(flags, ONEWEV)) {
    deps.markObjectDeleted(object._id)
    send(deps, scene, [{ type: 'bank:result', action: 'retrieve', items: names, vanished: names }])
    notifyRetrieve(deps, scene, names)
    return
  }

  const doc = toCharacterOwned({ ...object, flags }, scene.characterId)
  const context = { actorId: scene.characterId, roomId: live.character.currentRoom }
  if (!isStorableObject(deps.logger, doc, context, '받아 문서 검증 실패')) {
    send(deps, scene, [makeErrorEvent('internal', RETRIEVE_INTERNAL_MESSAGE, scene.correlationId)])
    return
  }
  const inserted = insertByInventoryOrder<ObjectInstance>(live.inventory, doc)
  deps.liveRegistry.register({ ...live, inventory: inserted.inventory })
  deps.markObjectDirty(doc)
  send(deps, scene, [
    { type: 'inventory:added', item: toInventoryItemView(doc), index: inserted.index },
    { type: 'bank:result', action: 'retrieve', items: names },
  ])
  notifyRetrieve(deps, scene, names)
}

/**
 * 받아 `모두`·`모든X` 적용 — 그 시점 라이브로 `planRetrieveAll` → 결과 판정 → 소유 이동·금화 가산.
 *
 * 금화 물건은 소지품에 넣지 않고 툼스톤으로 지운다. 결과 이름에는 소지품에 들어간 물건만 싣는다 — 오라클의 받은
 * 목록 `str`도 금화 물건을 빼고 이어 붙인다(bank.c:549-559). 원본 금화 복제 버그는 따르지 않는다(파일 머리 참조).
 */
export function applyRetrieveAll(
  deps: BankVaultTradeDeps,
  scene: BankVaultScene,
  vault: BankVault,
  filter?: string,
): void {
  const live = deps.liveRegistry.get(scene.characterId)
  if (live === undefined) return
  const observerFlags = deps.resolveActorFlags(scene.characterId)
  const plan = planRetrieveAll({
    vault: vault.items,
    observerFlags,
    gold: live.character.gold,
    carrier: carryState(live, observerFlags),
    ...(filter === undefined ? {} : { filter }),
  })
  const gate = checkBankRetrieveAllApply(plan)
  if (gate.kind === 'silent') return
  if (gate.kind === 'reject') {
    send(deps, scene, [ruleRejected(gate.message, scene.correlationId)])
    return
  }

  const docs = plan.taken.map((object) => toCharacterOwned(object, scene.characterId))
  const context = { actorId: scene.characterId, roomId: live.character.currentRoom }
  if (!docs.every((doc) => isStorableObject(deps.logger, doc, context, '받아 문서 검증 실패'))) {
    send(deps, scene, [makeErrorEvent('internal', RETRIEVE_INTERNAL_MESSAGE, scene.correlationId)])
    return
  }
  const goldAfter = plan.goldNow.at(-1)
  const character =
    goldAfter === undefined ? live.character : { ...live.character, gold: goldAfter }
  const inserted = insertAllByInventoryOrder<ObjectInstance>(live.inventory, docs)

  deps.liveRegistry.register({ ...live, character, inventory: inserted.inventory })
  // 더하는 쪽(owner 교체 문서·금화가 는 캐릭터) 먼저, 빠지는 쪽(금화 물건 툼스톤, 꼬리 이동 seam) 나중 —
  // 사이에서 중단되면 금화가 사라지지 않고 복제 쪽으로 남는다(save-policy #224 D8, 상점 팔아와 같은 순서).
  for (const doc of docs) deps.markObjectDirty(doc)
  if (goldAfter !== undefined) deps.markCharacterDirty(scene.characterId, character)
  for (const object of plan.money) deps.markObjectDeleted(object._id)

  const names = plan.taken.map((object) => object.name)
  send(deps, scene, [
    ...inserted.inserted.map(({ doc, index }): ServerEvent => ({
      type: 'inventory:added',
      item: toInventoryItemView(doc),
      index,
    })),
    ...(goldAfter === undefined ? [] : [characterStatsEvent(character, deps.now())]),
    {
      type: 'bank:result',
      action: 'retrieve',
      items: names,
      ...(plan.heavy.length > 0 ? { failed: true } : {}),
      ...(plan.goldNow.length > 0 ? { goldNow: [...plan.goldNow] } : {}),
    },
  ])
  notifyRetrieve(deps, scene, names)
}
