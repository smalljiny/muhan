// 로그 한 줄의 분류(이름·탭·색)를 정하는 순수 함수.
// - 채팅은 streamChannelOf, 전투는 isCombatLogEvent가 판정한다. LOG_GROUP의 'chat'·'combat'은 그 판정과
//   같아야 하는 표지이고, 판정에는 쓰지 않는다. 몬스터 대화(talk:*)만 action에 따라 표지와 달리 전투가 된다.
// - 전투 줄은 처치 → 피격 → 회복 → 주문 → 공격 순서로 처음 맞는 이름을 쓴다.
// - 색(tone)은 분류로만 정한다. 문장 내용은 보지 않는다.
import type { ServerEvent, SupportEffect, TalkActorAction, TalkSeenAction } from 'shared/protocol'

import { isCombatLogEvent } from './combatLogFilter'
import { CHAT_STREAM_CHANNELS, streamChannelOf, type ChatStreamChannel } from './streamChannel'

/**
 * 줄이 전체 탭 말고 더 보이는 탭. 'all'이면 전체 탭에만 보인다. 게임 중에 받은 거절만 예외로 gameLogRows가 모든 탭에 둔다.
 * 게임에 들어가기 전에 받은 거절은 전체 탭에만 보인다.
 */
export type LogTab = 'all' | 'combat' | 'chat'

/** 줄의 색 묶음. */
type LogTone =
  | 'kill'
  | 'hurt'
  | 'heal'
  | 'magic'
  | 'attack'
  | 'say'
  | 'tell'
  | 'chat'
  | 'item'
  | 'move'
  | 'notice'

export interface LogCategory {
  readonly label: string
  readonly tab: LogTab
  readonly tone: LogTone
}

type LogGroup = 'chat' | 'combat' | 'move' | 'item' | 'notice'

/** 이벤트 타입의 묶음. 타입이 늘면 빠진 키가 컴파일 오류로 드러난다. */
export const LOG_GROUP: Readonly<Record<ServerEvent['type'], LogGroup>> = {
  'chat:acted': 'chat',
  'chat:notice': 'chat',
  'chat:said': 'chat',
  'chat:tellSent': 'chat',
  'chat:told': 'chat',
  'chat:yellEchoed': 'chat',
  'family:said': 'chat',
  'group:said': 'chat',
  'marriage:said': 'chat',
  'combat:aggro': 'combat',
  'combat:attacked': 'combat',
  'combat:drainObserved': 'combat',
  'combat:flee': 'combat',
  'combat:observed': 'combat',
  'combat:pvpAttacked': 'combat',
  'combat:pvpObserved': 'combat',
  'combat:pvpReceived': 'combat',
  'combat:round': 'combat',
  'combat:upDmgExpired': 'combat',
  'combat:upDmgObserved': 'combat',
  'combat:upDmgResult': 'combat',
  'combat:weaponDropped': 'combat',
  'magic:buffObserved': 'combat',
  'magic:buffReceived': 'combat',
  'magic:cast': 'combat',
  'magic:debuffObserved': 'combat',
  'magic:debuffReceived': 'combat',
  'magic:observed': 'combat',
  'magic:pvpObserved': 'combat',
  'magic:pvpReceived': 'combat',
  'magic:received': 'combat',
  'skill:meleeObserved': 'combat',
  'skill:meleeReceived': 'combat',
  'skill:meleeResult': 'combat',
  'skill:selfBuffExpired': 'combat',
  'skill:selfBuffObserved': 'combat',
  'skill:selfBuffResult': 'combat',
  'skill:turnCooldownObserved': 'combat',
  'skill:turnCooldownResult': 'combat',
  'world:unveiled': 'combat',
  'world:presence': 'move',
  'world:wandered': 'move',
  'world:recallObserved': 'move',
  'world:recalled': 'move',
  'world:room': 'move',
  'bank:list': 'item',
  'bank:observed': 'item',
  'bank:result': 'item',
  'forge:composing': 'item',
  'forge:made': 'item',
  'forge:observed': 'item',
  'inventory:added': 'item',
  'inventory:removed': 'item',
  'inventory:snapshot': 'item',
  'inventory:updated': 'item',
  'item:bounced': 'item',
  'item:burned': 'item',
  'item:consumed': 'item',
  'item:dropped': 'item',
  'item:droppedGold': 'item',
  'item:equipped': 'item',
  'item:giveObserved': 'item',
  'item:given': 'item',
  'item:got': 'item',
  'item:gotAll': 'item',
  'item:gotGold': 'item',
  'item:incinerateObserved': 'item',
  'item:incinerated': 'item',
  'item:observed': 'item',
  'item:put': 'item',
  'item:received': 'item',
  'item:rememberObserved': 'item',
  'item:remembered': 'item',
  'item:renameObserved': 'item',
  'item:renamed': 'item',
  'item:taken': 'item',
  'item:tradeObserved': 'item',
  'item:traded': 'item',
  'item:unequipped': 'item',
  'merchant:list': 'item',
  'merchant:observed': 'item',
  'merchant:result': 'item',
  'shop:list': 'item',
  'shop:observed': 'item',
  'shop:result': 'item',
  'admin:result': 'notice',
  'alias:table': 'notice',
  'board:article': 'notice',
  'board:composing': 'notice',
  'board:deleted': 'notice',
  'board:listing': 'notice',
  'board:observed': 'notice',
  'board:posted': 'notice',
  'character:described': 'notice',
  'character:optionCleared': 'notice',
  'character:optionSet': 'notice',
  'character:options': 'notice',
  'character:saved': 'notice',
  'character:spells': 'notice',
  'character:stats': 'notice',
  'character:title': 'notice',
  'chat:ignoreChanged': 'notice',
  'chat:ignoreList': 'notice',
  'combat:state': 'notice',
  'debug:echo:result': 'notice',
  error: 'notice',
  'family:composing': 'notice',
  'family:listing': 'notice',
  'family:newsShown': 'notice',
  'family:notice': 'notice',
  'family:result': 'notice',
  'finger:result': 'notice',
  'group:followed': 'notice',
  'group:lost': 'notice',
  'group:members': 'notice',
  'group:notice': 'notice',
  'house:inviteChanged': 'notice',
  'house:inviteList': 'notice',
  'info:observed': 'notice',
  'info:result': 'notice',
  'mail:composing': 'notice',
  'mail:deleted': 'notice',
  'mail:letters': 'notice',
  'mail:sent': 'notice',
  'mail:waiting': 'notice',
  'map:result': 'notice',
  'marriage:notice': 'notice',
  'marriage:result': 'notice',
  'memo:delivered': 'notice',
  'memo:written': 'notice',
  'progress:classChangeComposing': 'notice',
  'progress:classChanged': 'notice',
  'progress:learned': 'notice',
  'progress:statUpgraded': 'notice',
  'progress:studied': 'notice',
  'progress:taught': 'notice',
  'progress:teachObserved': 'notice',
  'progress:trained': 'notice',
  'quest:completed': 'notice',
  'quest:alreadyCompleted': 'notice',
  'session:characterList': 'notice',
  'session:entered': 'notice',
  'session:farewell': 'notice',
  'session:nameRejected': 'notice',
  'session:resumed': 'notice',
  'system:hello': 'notice',
  'system:reload': 'notice',
  // 대화 두 종은 행동이 전투가 아닐 때만 이 값을 쓴다. 전투인지는 isCombatLogEvent가 action으로 정한다.
  'talk:observed': 'notice',
  'talk:replied': 'notice',
  'vote:composing': 'notice',
  'vote:recorded': 'notice',
  'world:doorObserved': 'notice',
  'world:doorResult': 'notice',
  'world:fell': 'notice',
  'world:fellObserved': 'notice',
  'world:hid': 'notice',
  'world:hideObserved': 'notice',
  'world:itemHid': 'notice',
  'world:itemHideObserved': 'notice',
  'world:peekNoticed': 'notice',
  'world:peekObserved': 'notice',
  'world:peeked': 'notice',
  'world:prepareObserved': 'notice',
  'world:prepared': 'notice',
  'world:searchObserved': 'notice',
  'world:searched': 'notice',
  'world:stealNoticed': 'notice',
  'world:stealObserved': 'notice',
  'world:stealthFailed': 'notice',
  'world:stole': 'notice',
  'world:trackObserved': 'notice',
  'world:tracked': 'notice',
}

const KILL: LogCategory = { label: '처치', tab: 'combat', tone: 'kill' }
const HURT: LogCategory = { label: '피격', tab: 'combat', tone: 'hurt' }
const HEAL: LogCategory = { label: '회복', tab: 'combat', tone: 'heal' }
const MAGIC: LogCategory = { label: '주문', tab: 'combat', tone: 'magic' }
const ATTACK: LogCategory = { label: '공격', tab: 'combat', tone: 'attack' }
const MOVE: LogCategory = { label: '이동', tab: 'all', tone: 'move' }
const ITEM: LogCategory = { label: '물건', tab: 'all', tone: 'item' }
const NOTICE: LogCategory = { label: '알림', tab: 'all', tone: 'notice' }

function chatCategory(id: ChatStreamChannel, label: string): LogCategory {
  return { label, tab: 'chat', tone: id === 'say' || id === 'tell' ? id : 'chat' }
}

const CHAT_CATEGORY: ReadonlyMap<string, LogCategory> = new Map(
  CHAT_STREAM_CHANNELS.map(({ id, label }) => [id, chatCategory(id, label)]),
)

/** 이벤트의 분류. selfCharacterId는 몬스터의 선공이 나를 노렸는지 가리는 데 쓴다. */
export function logCategoryOf(event: ServerEvent, selfCharacterId: string | null): LogCategory {
  const chat = CHAT_CATEGORY.get(streamChannelOf(event))
  if (chat !== undefined) return chat
  if (isCombatLogEvent(event)) return combatCategoryOf(event, selfCharacterId)
  const group = LOG_GROUP[event.type]
  if (group === 'move') return MOVE
  return group === 'item' ? ITEM : NOTICE
}

/** 굵게 쓰는 줄인지 — 처치 줄과 치명타가 난 공격 줄이다. */
export function isEmphasized(event: ServerEvent, { tone }: LogCategory): boolean {
  if (tone === 'kill') return true
  if (tone !== 'attack') return false
  // 라운드의 치명타는 내 반격에 실린다.
  if (event.type === 'combat:round') return event.counter?.critical === true
  return 'critical' in event && event.critical
}

function combatCategoryOf(event: ServerEvent, selfCharacterId: string | null): LogCategory {
  if (isKill(event)) return KILL
  if (isHurt(event, selfCharacterId)) return HURT
  if (isHeal(event)) return HEAL
  return isSpell(event) ? MAGIC : ATTACK
}

// 내가 죽은 것(youDied, 내가 대상인 *Received의 died)은 처치가 아니라 피격이다.
function isKill(event: ServerEvent): boolean {
  switch (event.type) {
    case 'combat:attacked':
    case 'combat:observed':
    case 'combat:pvpAttacked':
    case 'combat:pvpObserved':
    case 'skill:meleeResult':
    case 'skill:meleeObserved':
    case 'skill:turnCooldownResult':
    case 'skill:turnCooldownObserved':
    case 'magic:pvpObserved':
      return event.died
    case 'combat:round':
      return event.monsterDied
    case 'magic:cast':
      return event.outcome === 'hit' && event.killed
    case 'magic:observed':
      return event.killed === true
    case 'talk:observed':
      return event.action?.kind === 'cast' && isKillingResult(event.action.result)
    default:
      return false
  }
}

// 나를 노린 선공과 공격은 빗나가거나 반탄돼도 피격이다.
function isHurt(event: ServerEvent, selfCharacterId: string | null): boolean {
  switch (event.type) {
    case 'combat:round':
      return event.received !== null || event.youDied
    case 'combat:aggro':
      return selfCharacterId !== null && event.target.characterId === selfCharacterId
    case 'combat:pvpReceived':
    case 'skill:meleeReceived':
    case 'magic:pvpReceived':
    case 'magic:debuffReceived':
      return true
    case 'talk:replied':
      return event.action !== undefined && isTalkHurt(event.action)
    default:
      return false
  }
}

type CastResult<A extends TalkActorAction | TalkSeenAction> = Extract<A, { kind: 'cast' }>['result']

// 아래 판정은 default 없는 switch라, 대화 행동이나 주문 결과의 종류가 늘면 컴파일 오류가 난다.
function isTalkHurt(action: TalkActorAction): boolean {
  switch (action.kind) {
    case 'attack':
      return true
    case 'cast':
      return isHurtingResult(action.result)
    case 'castRefused':
    case 'castApology':
    case 'social':
    case 'given':
    case 'giveRefused':
      return false
  }
}

// 공격 주문에 내가 죽어도 피격이다.
function isHurtingResult(result: CastResult<TalkActorAction>): boolean {
  switch (result.kind) {
    case 'offensive':
    case 'debuff':
      return true
    case 'support':
    case 'buff':
    case 'light':
      return false
  }
}

function isKillingResult(result: CastResult<TalkSeenAction>): boolean {
  switch (result.kind) {
    case 'offensive':
      return result.died
    case 'debuff':
    case 'support':
    case 'buff':
    case 'light':
      return false
  }
}

const HEALING_EFFECTS: ReadonlySet<SupportEffect['kind']> = new Set(['heal', 'fullHeal', 'restore'])

// 체력을 되돌리는 지원 주문을 내가 걸거나 받은 것. 관찰 이벤트에는 효과가 없어 주문으로 남는다.
function isHeal(event: ServerEvent): boolean {
  if (event.type === 'magic:received') return HEALING_EFFECTS.has(event.effect.kind)
  if (event.type === 'talk:replied') {
    return (
      event.action?.kind === 'cast' &&
      event.action.result.kind === 'support' &&
      HEALING_EFFECTS.has(event.action.result.effect.kind)
    )
  }
  return (
    event.type === 'magic:cast' &&
    event.outcome === 'restored' &&
    HEALING_EFFECTS.has(event.effect.kind)
  )
}

function isSpell(event: ServerEvent): boolean {
  if (event.type === 'talk:replied' || event.type === 'talk:observed') {
    return event.action?.kind === 'cast'
  }
  return event.type.startsWith('magic:')
}
