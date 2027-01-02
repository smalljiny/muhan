import { describe, expect, it } from 'vitest'
import { canTrainHere, neededExp } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import { projectRoomView } from '../world/roomView.js'
import { goldToTrain, train } from './train.js'
import { NO_FLAGS, trainingFlagsForClass } from './train.testutil.js'

/**
 * 화면의 수련 규칙(shared `canTrainHere`)과 서버 판정(`train()`)의 일치.
 *
 * `trainingClass`는 화면이 받는 값과 같게 실제 방 투영에서 읽는다. 캐릭터는 실명이 아니고 경험치와 돈이
 * 충분해, 거부의 까닭이 직업과 방뿐이다.
 */

const NOW = 5000
const LEVEL = 1

const CLASSES = Array.from({ length: 12 }, (_, i) => i + 1)

/** 수련장 여덟 종과 수련장이 아닌 방(`null`). */
const ROOM_CLASSES = [1, 2, 3, 4, 5, 6, 7, 8, null]

const CASES = CLASSES.flatMap((cls) => ROOM_CLASSES.map((roomClass) => ({ cls, roomClass })))

/** 직업 `cls`가 그 방에서 받는 서버 판정과 화면 규칙. */
function judgeBoth(cls: number, roomClass: number | null) {
  const room = makeRoom(roomClass === null ? {} : { flags: trainingFlagsForClass(roomClass) })
  const character = makeCharacter({
    class: cls,
    level: LEVEL,
    experience: neededExp(LEVEL),
    gold: goldToTrain(LEVEL),
  })
  const { trainingClass } = projectRoomView(room, makeRoomViewSources(), character._id)
  return {
    trainingClass,
    server: train(character, room, NO_FLAGS, NOW),
    screen: canTrainHere(cls, trainingClass),
  }
}

describe('canTrainHere와 train()의 일치', () => {
  it('직업 12종과 방 9종의 조합은 108개이고 서버는 그 가운데 32개를 받아들인다', () => {
    const accepted = CASES.filter(({ cls, roomClass }) => judgeBoth(cls, roomClass).server.ok)

    expect(CASES).toHaveLength(108)
    // 직업 1~8은 자기 수련장 하나씩, 9·11·12는 여덟 곳 모두, 10은 없다.
    expect(accepted).toHaveLength(8 + 3 * 8)
  })

  it.each(CASES)('직업 $cls, 수련장 $roomClass', ({ cls, roomClass }) => {
    const { trainingClass, server, screen } = judgeBoth(cls, roomClass)

    expect(trainingClass).toBe(roomClass)
    expect(screen).toBe(server.ok)
  })
})
