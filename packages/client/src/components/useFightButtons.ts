// 추천 줄에 둘 싸움 버튼과, 누른 것을 보내는 일. 무엇을 둘지는 commandLine/fightButtons.ts가 정한다. `공격`과 주문은
// 상대의 식별자로, `마셔`는 약의 식별자로 바로 보내고, 기술은 친 것과 같은 길로 글을 보낸다. 입력줄의 글과 초점은 바꾸지
// 않는다.
import { useMemo } from 'react'

import { fightButtonsFor, type FightButton } from '../commandLine/fightButtons'
import type { GameActions } from '../useGameActions'

export interface FightLine {
  readonly buttons: readonly FightButton[]
  readonly onPress: (button: FightButton) => void
}

interface FightButtonsOptions extends Readonly<Parameters<typeof fightButtonsFor>[0]> {
  /** 싸움 버튼을 둘 화면인지. 거짓이면 이벤트를 훑지 않는다. */
  readonly shown: boolean
  readonly actions: Pick<GameActions, 'attack' | 'cast' | 'activateItem'>
  readonly onSubmit: (command: string) => void
  /** 보내기 전에 부른다. */
  readonly onBeforeSend: () => void
}

/** 둘 화면이 아니면 버튼이 없다. */
export function useFightButtons({
  shown,
  combat,
  room,
  knownSpells,
  mana,
  inventory,
  events,
  actions,
  onSubmit,
  onBeforeSend,
}: FightButtonsOptions): FightLine {
  const buttons = useMemo(
    () => (shown ? fightButtonsFor({ combat, room, knownSpells, mana, inventory, events }) : []),
    [shown, combat, room, knownSpells, mana, inventory, events],
  )

  const send = (button: FightButton): void => {
    switch (button.kind) {
      case 'attack':
        actions.attack(button.instanceId)
        return
      case 'skill':
        onSubmit(button.text)
        return
      case 'spell':
        actions.cast(button.spell, { kind: 'creature', instanceId: button.instanceId })
        return
      case 'drink':
        actions.activateItem('drink', button.objectId)
    }
  }

  return {
    buttons,
    onPress: (button) => {
      onBeforeSend()
      send(button)
    },
  }
}
