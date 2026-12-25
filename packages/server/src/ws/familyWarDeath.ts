import type { Character } from 'shared'
import { checkWar } from '../combat/pvp.js'
import { toShownFamilyName } from '../family/familyName.js'
import type { FamilyWar } from '../family/familyWar.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { broadcastWorldNotice, type ChatNoticeEvent, type WorldNoticeDeps } from './worldNotice.js'

/**
 * 패거리 전쟁 중의 죽음(family-war 스펙 §3.3, creature.c:405-517) — 전쟁 상대에게 죽었는지의 판정과, 두목이 죽은
 * 뒤의 종전이다. 판정은 상태만 바꾸는 사망 seam이, 종전은 죽음을 알리는 쪽이 부른다. 그래서 두목이 전쟁 상대에게
 * 죽은 그 죽음도 아직 전쟁 중으로 판정된다.
 */

interface WarDeathDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  /** 지금 전쟁. 없으면 전쟁이 없다. */
  readonly familyWar?: Pick<FamilyWar, 'atWar'>
}

/**
 * 전쟁 상대에게 죽었는가 — 참이면 숙련과 장비를 잃지 않는다. 패거리는 두 사람의 라이브 문서에서 읽는다. 사람이
 * 죽인 것이 아니거나 처치자가 라이브에 없으면 거짓이다.
 */
export function isWarDeath(
  { liveRegistry, familyWar }: WarDeathDeps,
  dead: Pick<Character, 'family'>,
  killerId: string | undefined,
): boolean {
  const killer = killerId === undefined ? undefined : liveRegistry.get(killerId)?.character
  if (killer === undefined) return false
  return !checkWar(killer.family?.id ?? 0, dead.family?.id ?? 0, familyWar?.atWar())
}

interface WarDefeatDeps extends Pick<WorldNoticeDeps, 'sendToCharacter' | 'logError'> {
  /** `list`가 없으면 전쟁만 끝내고 공지하지 않는다(사망 공지와 같다). */
  readonly liveRegistry: Partial<Pick<LiveCharacterRegistry, 'list'>>
  readonly familyWar?: Pick<FamilyWar, 'current' | 'change'>
}

/**
 * 전쟁 중인 두 패거리의 두목이 죽었으면 전쟁을 끝내고 패전을 모두에게 알린다(잡담듣기를 끈 사람도 받는다). 무엇에
 * 죽었는지와 어디서 죽었는지는 보지 않는다. 선포만 있거나 두목이 아니면 아무것도 하지 않는다.
 */
export function settleWarDefeat(
  { liveRegistry, sendToCharacter, logError, familyWar }: WarDefeatDeps,
  dead: Pick<Character, 'name' | 'family'>,
): void {
  const status = familyWar?.current()
  if (familyWar === undefined || status?.kind !== 'war') return
  const lost = [status.accepter, status.challenger].find(
    ({ id, bossName }) => id === dead.family?.id && bossName === dead.name,
  )
  if (lost === undefined) return

  familyWar.change({ kind: 'none' })
  const list = liveRegistry.list
  if (list === undefined) return
  const event: ChatNoticeEvent = {
    type: 'chat:notice',
    notice: { kind: 'warLost', family: toShownFamilyName(lost.name) },
  }
  broadcastWorldNotice(
    { liveRegistry: { list: () => list.call(liveRegistry) }, sendToCharacter, logError },
    () => event,
    { refuseNoBroadcast: false },
  )
}
