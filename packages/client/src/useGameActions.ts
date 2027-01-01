// 화면의 조작을 WsClient 송신으로 잇는 콜백 묶음. client가 같으면 같은 객체다.
// 모든 콜백이 송신 성공 여부를 돌려준다. 실패는 WsClient가 스냅샷 errors에 기록한다.
// 보내기에 성공하면 같은 일을 하는 명령 글을 로그에 남긴다. 프레임은 id로 지목하고, 글은 누른 순간의 목록에서 만든다.
// 목록에서 찾지 못한 대상은 보내기만 한다. 편지 지우기의 글만은 고른 편지가 아니라 모두 지우는 명령이다.
import { useMemo } from 'react'
import type { ItemEquipVerb, ItemUseVerb } from 'shared'

import {
  castCommandText,
  exitCommandText,
  ITEM_EQUIP_VERBS,
  ITEM_USE_VERBS,
  PLAIN_COMMAND_TEXT,
  SHOP_VERBS,
  targetCommandText,
  type TargetVerb,
} from './commandLine/commandText'
import { orderEquipped } from './components/wearSlots'
import type { CastTarget, TradeAction, WsClient } from './transport/wsClient'

// 소지품 패널의 종류별 사용 버튼. 막대는 원본 `사용` 명령(item:use)으로 보내 서버가 zap에 넘긴다
// (command9.c:540 위임).
const ITEM_USES: Readonly<Record<ItemUseVerb, (client: WsClient, objectId: string) => boolean>> = {
  drink: (client, objectId) => client.drinkItem(objectId),
  read: (client, objectId) => client.readItem(objectId),
  zap: (client, objectId) => client.useItem(objectId),
}

interface Picked {
  readonly names: readonly string[]
  readonly index: number
}

/** 목록의 이름과 고른 것의 자리. 목록을 아직 받지 않았거나 고른 것이 없으면 자리는 -1이다. */
function pick<T extends { readonly name: string }>(
  items: readonly T[] | undefined,
  isPicked: (item: T) => boolean,
): Picked {
  const list = items ?? []
  return { names: list.map(({ name }) => name), index: list.findIndex(isPicked) }
}

function pickCreature(client: WsClient, instanceId: string): Picked {
  return pick(client.getSnapshot().room?.creatures, (it) => it.instanceId === instanceId)
}

function pickCarried(client: WsClient, objectId: string): Picked {
  const carried = client.getSnapshot().inventory?.filter(({ equipped }) => !equipped)
  return pick(carried, ({ id }) => id === objectId)
}

/**
 * 착용한 장비. 서버가 벗을 것을 슬롯 번호 순서로 찾으므로 받은 순서가 아니라 그 순서로 센다.
 * 서버가 세지 않는, 슬롯이 없거나 범위 밖인 장비는 orderEquipped가 뺀다.
 */
function pickWorn(client: WsClient, objectId: string): Picked {
  const worn = orderEquipped(client.getSnapshot().inventory ?? [])
    .map(({ item }) => item)
    .sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0))
  return pick(worn, ({ id }) => id === objectId)
}

function castText(client: WsClient, spell: string, target: CastTarget): string | null {
  switch (target.kind) {
    case 'self':
      return castCommandText(spell)
    case 'creature':
      return castCommandText(spell, pickCreature(client, target.instanceId))
    case 'player': {
      // 서버가 본인도 번호에 세므로 본인을 빼지 않는다.
      const { characterId } = target
      const { room } = client.getSnapshot()
      return castCommandText(
        spell,
        pick(room?.occupants, (it) => it.characterId === characterId),
      )
    }
  }
}

function targetText(verb: TargetVerb, { names, index }: Picked): string | null {
  return targetCommandText(verb, names, index)
}

function createGameActions(client: WsClient) {
  // 글은 인자로 먼저 만들어진다. 보낸 뒤에는 목록이 바뀌었을 수 있다.
  const sendLogged = (text: string | null, send: () => boolean): boolean => {
    const sent = send()
    if (sent && text !== null) client.logCommand(text)
    return sent
  }

  return {
    move: (direction: string) => {
      const exits = client.getSnapshot().room?.exits ?? []
      return sendLogged(exitCommandText(exits, exits.indexOf(direction)), () =>
        client.move(direction),
      )
    },
    attack: (instanceId: string) =>
      sendLogged(targetText('공격', pickCreature(client, instanceId)), () =>
        client.attack(instanceId),
      ),
    // 서버는 해칠 수 있는 몬스터도 함께 세므로 이야기 상대만 추려 세지 않는다.
    talk: (instanceId: string) =>
      sendLogged(targetText('대화', pickCreature(client, instanceId)), () =>
        client.talk(instanceId),
      ),
    getItem: (instanceId: string) => {
      const items = client.getSnapshot().room?.items
      const picked = pick(items, (it) => it.instanceId === instanceId)
      return sendLogged(targetText('주워', picked), () => client.getItem(instanceId))
    },
    dropItem: (objectId: string) =>
      sendLogged(targetText('버려', pickCarried(client, objectId)), () =>
        client.dropItem(objectId),
      ),
    removeItem: (objectId: string) =>
      sendLogged(targetText('벗어', pickWorn(client, objectId)), () => client.removeItem(objectId)),
    equipItem: (verb: ItemEquipVerb, objectId: string) =>
      sendLogged(targetText(ITEM_EQUIP_VERBS[verb], pickCarried(client, objectId)), () =>
        client.equipItem(verb, objectId),
      ),
    activateItem: (use: ItemUseVerb, objectId: string) =>
      sendLogged(targetText(ITEM_USE_VERBS[use], pickCarried(client, objectId)), () =>
        ITEM_USES[use](client, objectId),
      ),
    tradeItem: (action: TradeAction, objectId: string) =>
      sendLogged(targetText(SHOP_VERBS[action], pickCarried(client, objectId)), () =>
        client.tradeItem(action, objectId),
      ),
    deleteLetters: (letterIds: readonly string[]) =>
      sendLogged(PLAIN_COMMAND_TEXT.deleteLetters, () => client.deleteLetters(letterIds)),
    train: () => sendLogged(PLAIN_COMMAND_TEXT.train, () => client.train()),
    flee: () => sendLogged(PLAIN_COMMAND_TEXT.flee, () => client.flee()),
    hide: () => sendLogged(PLAIN_COMMAND_TEXT.hide, () => client.hide()),
    upDmg: () => sendLogged(PLAIN_COMMAND_TEXT.upDmg, () => client.upDmg()),
    viewMap: () => sendLogged(PLAIN_COMMAND_TEXT.map, () => client.viewMap()),
    cast: (spell: string, target: CastTarget) =>
      sendLogged(castText(client, spell, target), () => client.cast(spell, target)),
  }
}

export type GameActions = Readonly<ReturnType<typeof createGameActions>>

export function useGameActions(client: WsClient): GameActions {
  return useMemo(() => createGameActions(client), [client])
}
