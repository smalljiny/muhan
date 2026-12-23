import type { BankCommand } from 'shared'
import { loadBankVault, type BankVault } from '../../bank/bankVault.js'
import type { BankHandlerDeps } from '../bankDeps.js'
import {
  checkBankListGates,
  checkBankRetrievePrepare,
  checkBankStorePrepare,
} from '../bankGates.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import { BANK_INTERNAL_MESSAGE, type BankPrepared } from './bankGold.js'
import { resolveLiveScope } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import {
  applyBankList,
  applyRetrieve,
  applyRetrieveAll,
  applyStore,
  applyStoreAll,
  type BankVaultScene,
} from './bankVaultTrade.js'

/**
 * 은행 보관물 명령(목록·보관·받아)의 동기 판정과 비동기 흐름(bank-command-wiring 스펙 §3.5, D3·D10·D11·D16).
 *
 * ## 세 단계
 * - 동기 단계(`prepareBankVault`): 라이브·방 해석 → 판정(목록은 RBANK, 보관은 RBANK → 미착용 소지품 지목,
 *   받아는 RBANK → 인자 없음).
 *   거부는 `error{rule_rejected}`로 돌려주고 아무것도 바꾸지 않는다.
 * - 비동기 단계: `loadBankVault`(계좌 보장 + 저장소·objects 보류 스냅샷 겹치기). 명령마다 읽는다(세션 캐시 없음).
 * - 적용 단계(`bankVaultTrade.ts`): 라이브를 다시 해석해 남은 판정(보관 slot·OCONTN, 받아 지목·개수)과 소유
 *   이동을 하고 결과를 보낸다.
 *
 * 관찰 통지는 명령한 방에 나간다. 동기 단계가 해석한 방을 명령 장면(`BankVaultScene`)에 실어 적용 단계로 넘긴다 —
 * 보관함을 읽는 사이 행위자가 방을 옮겨도 명령은 적용되고 통지는 은행에 남는다(bank-vault-followups 스펙 §3.3).
 *
 * 비동기·적용 단계가 던지면 error 로그를 남기고, 라이브가 있으면 `error{internal}`로 답한다(금화 흐름과 같은 대응).
 * 은신을 풀지 않는다(D17).
 */

/** 보관물 명령 — 와이어 `item:bank`의 list·store·retrieve. */
export type BankVaultCommand = Extract<BankCommand, { action: 'list' | 'store' | 'retrieve' }>

type RetrieveCommand = Extract<BankCommand, { action: 'retrieve' }>

/** 동기 단계 — 라이브·방 해석과 판정. 통과하면 레인에 넣을 비동기 작업을 돌려준다. 부수효과가 없다. */
export function prepareBankVault(
  deps: BankHandlerDeps,
  command: BankVaultCommand,
  characterId: string,
): BankPrepared {
  const scope = resolveLiveScope(deps, characterId, command.id)
  if (!scope.ok) return { ok: false, error: scope.error }
  const scene: BankVaultScene = { characterId, correlationId: command.id, room: scope.room }

  if (command.action === 'list') {
    const gate = checkBankListGates({ roomFlags: scope.room.flags })
    if (!gate.ok) return { ok: false, error: ruleRejected(gate.message, command.id) }
    return {
      ok: true,
      run: () => runVault(deps, command, scene, (v) => applyBankList(deps, scene, v)),
    }
  }

  if (command.action === 'retrieve') return prepareRetrieve(deps, command, scene)

  const gate = checkBankStorePrepare({
    roomFlags: scope.room.flags,
    target: command.target,
    ordinal: command.ordinal,
    all: command.all,
    inventory: scope.live.inventory,
    actorFlags: deps.resolveActorFlags(characterId),
  })
  if (!gate.ok) return { ok: false, error: ruleRejected(gate.message, command.id) }
  const { object } = gate
  const apply =
    object === undefined
      ? (vault: BankVault) => applyStoreAll(deps, scene, vault, command.target)
      : (vault: BankVault) => applyStore(deps, scene, vault, object._id)
  return { ok: true, run: () => runVault(deps, command, scene, apply) }
}

/** 받아 동기 단계 — RBANK → 인자 없음. 통과하면 단일·`모두` 적용을 고른다. */
function prepareRetrieve(
  deps: BankHandlerDeps,
  command: RetrieveCommand,
  scene: BankVaultScene,
): BankPrepared {
  const gate = checkBankRetrievePrepare({
    roomFlags: scene.room.flags,
    target: command.target,
    all: command.all,
  })
  if (!gate.ok) return { ok: false, error: ruleRejected(gate.message, command.id) }
  // 판정을 통과했으면 `모두`가 아닌 명령에는 이름이 있다.
  const { target, ordinal } = command
  const apply =
    command.all !== true && target !== undefined
      ? (vault: BankVault) => applyRetrieve(deps, scene, vault, { target, ordinal })
      : (vault: BankVault) => applyRetrieveAll(deps, scene, vault, target)
  return { ok: true, run: () => runVault(deps, command, scene, apply) }
}

/** 비동기 단계 — 보관 집합을 읽고 적용 단계를 부른다. 예상 밖 오류는 로그 + `error{internal}`. */
async function runVault(
  deps: BankHandlerDeps,
  command: BankVaultCommand,
  scene: BankVaultScene,
  apply: (vault: BankVault) => void,
): Promise<void> {
  try {
    apply(await loadBankVault(deps, scene.characterId))
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId: scene.characterId, action: command.action },
      '은행 보관물 명령이 예상 밖 오류로 끝났다',
    )
    if (deps.liveRegistry.get(scene.characterId) === undefined) return
    deps.sendToCharacter(
      scene.characterId,
      makeErrorEvent('internal', BANK_INTERNAL_MESSAGE, command.id),
    )
  }
}
