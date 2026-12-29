import type { CreatureInstance, ItemInstance, OwnedObject } from 'shared'
import {
  applyDeathDropToInventory,
  planDeathEquipmentDrop,
  toDeathFloorItems,
} from '../items/deathDrop.js'
import type { MarkObjectDeleted } from '../save/markObjectDeleted.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import { isolateStep, type PlayerStepSite } from './deathSeamSteps.js'
import type { SafeLogError } from './isolate.js'

/**
 * 플레이어 사망의 장비 낙하 단계 — 준비 (0'')와 확정 (5). 번호와 앞뒤 순서는 `assembleDeathSeams.ts` 상단
 * "firePlayerDeath는 상태만 바꾼다" 절이 정한다.
 */

/** objects 마킹 두 개 — 아이템 명령과 같은 인스턴스여야 한다(#3). */
export interface DeathDropMarks {
  /** 소지품으로 내린 문서의 objects upsert 마킹. */
  readonly markObjectDirty: MarkObjectDirty
  /** 바닥으로 간 문서의 objects 툼스톤 마킹 — 버리기와 같은 인스턴스여야 한다(스펙 D8). */
  readonly markObjectDeleted: MarkObjectDeleted
}

/** 준비 단계가 만든 장비 낙하 재료(0''). 준비가 실패하면 빈 값이다(스펙 D5). */
export interface PreparedDeathDrop {
  /** 부활 소지품 — 바닥 문서를 빼고 내린 문서를 같은 자리에서 바꾼 것. */
  readonly inventory: readonly OwnedObject[]
  /** 사망한 방 바닥 끝에 붙일 아이템(temp_perm 적용 끝). */
  readonly floorItems: readonly ItemInstance[]
  /** 바닥으로 간 소유 문서 — 툼스톤 대상. */
  readonly dropped: readonly OwnedObject[]
  /** 내린 뒤의 소유 문서(`equipped:false`·`slot:null`) — upsert 대상. */
  readonly unequipped: readonly OwnedObject[]
}

/**
 * 준비 (0'') — 낙하 계획을 계산해 부활 소지품·바닥 아이템을 만든다. 원인은 `killer` 유무(스펙 D2),
 * `survivalRoom`은 대련장이거나 전쟁 상대에게 죽었으면 참이다. 계획·변환이 던지면 `prepareDeathDrops` 로그
 * 1건을 남기고 빈 값으로 돌려준다 — 장비 처리 없이 부활을 계속한다(스펙 D5, I4 우선).
 *
 * 낙하할 것이 없으면 라이브 소지품 참조를 그대로 쓴다(교체 등록이 소지품을 바꾸지 않는다).
 */
export function prepareDeathDrop(
  logError: SafeLogError,
  site: PlayerStepSite,
  inventory: readonly OwnedObject[],
  survivalRoom: boolean,
  killer: CreatureInstance | undefined,
): PreparedDeathDrop {
  const none: PreparedDeathDrop = { inventory, floorItems: [], dropped: [], unequipped: [] }
  let prepared = none
  isolateStep(logError, site, 'prepareDeathDrops', () => {
    const plan = planDeathEquipmentDrop(
      inventory,
      killer === undefined ? 'player' : 'creature',
      survivalRoom,
    )
    if (plan.toFloor.length === 0 && plan.unequip.length === 0) return
    const nextInventory = applyDeathDropToInventory(inventory, plan)
    // 마킹 문서는 내린 뒤의 라이브 문서이고 순서는 계획 순서(슬롯 오름차순)다.
    const byId = new Map(nextInventory.map((doc) => [doc._id, doc]))
    prepared = {
      inventory: nextInventory,
      floorItems: toDeathFloorItems(plan),
      dropped: plan.toFloor,
      unequipped: plan.unequip.flatMap((doc) => byId.get(doc._id) ?? []),
    }
  })
  return prepared
}

/**
 * 확정 (5) — 내린 문서마다 `markObjectDirty`, 이어 바닥 투입(1')이 성공했을 때만 바닥 문서마다
 * `markObjectDeleted`를 문서 단위로 격리해 부른다. 투입이 던졌는데 툼스톤을 쓰면 아이템이 바닥에도
 * 저장소에도 없어진다 — 툼스톤을 건너뛰면 다음 로그인에 소지품으로 돌아온다(스펙 D5와 같은 "잃지 않는 쪽").
 */
export function markDeathDropObjects(
  marks: DeathDropMarks,
  logError: SafeLogError,
  site: PlayerStepSite,
  drop: PreparedDeathDrop,
  placed: boolean,
): void {
  for (const doc of drop.unequipped) {
    isolateStep(logError, { ...site, objectId: doc._id }, 'markObjectDirty', () =>
      marks.markObjectDirty(doc),
    )
  }
  if (!placed) return
  for (const doc of drop.dropped) {
    isolateStep(logError, { ...site, objectId: doc._id }, 'markObjectDeleted', () =>
      marks.markObjectDeleted(doc._id),
    )
  }
}
