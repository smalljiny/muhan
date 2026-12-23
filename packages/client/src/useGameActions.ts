// 화면의 조작을 WsClient 송신으로 잇는 콜백 묶음. client가 같으면 같은 객체다.
// 대부분 송신 성공 여부를 버린다 — 실패는 WsClient가 스냅샷 errors에 기록한다. say와 cast는 그대로 돌려주어
// 폼이 초안을 남기고 실패 문구를 보인다.
import { useMemo } from 'react'
import type { ItemUseVerb } from 'shared'

import type { CastTarget, WsClient } from './transport/wsClient'

// 소지품 패널의 종류별 사용 버튼이 보내는 명령. 막대는 원본 `사용` 명령(item:use)으로 보내 서버가 zap에 넘긴다
// (command9.c:540 위임).
const USE_SENDERS: Readonly<Record<ItemUseVerb, (client: WsClient, objectId: string) => boolean>> =
  {
    drink: (client, objectId) => client.drinkItem(objectId),
    read: (client, objectId) => client.readItem(objectId),
    zap: (client, objectId) => client.useItem(objectId),
  }

function createGameActions(client: WsClient) {
  return {
    move: (direction: string) => client.move(direction),
    attack: (instanceId: string) => client.attack(instanceId),
    getItem: (instanceId: string) => client.getItem(instanceId),
    dropItem: (objectId: string) => client.dropItem(objectId),
    removeItem: (objectId: string) => client.removeItem(objectId),
    activateItem: (verb: ItemUseVerb, objectId: string) => USE_SENDERS[verb](client, objectId),
    train: () => client.train(),
    listInventory: () => client.listInventory(),
    flee: () => client.flee(),
    hide: () => client.hide(),
    upDmg: () => client.upDmg(),
    // 폼이 다루는 설정은 도망수치뿐이다.
    setWimpy: (value?: number) => client.setOption('wimpy', value),
    clearWimpy: () => client.clearOption('wimpy'),
    say: (text: string) => client.say(text),
    cast: (spell: string, target: CastTarget) => client.cast(spell, target),
  }
}

export type GameActions = Readonly<ReturnType<typeof createGameActions>>

export function useGameActions(client: WsClient): GameActions {
  return useMemo(() => createGameActions(client), [client])
}
