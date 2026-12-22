import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import { describeLookEvent } from './describeLookEvent'

/** 봐 결과의 기혼자 줄(marriage-commands 스펙 §3.7). 원본은 `봅니다` 바로 뒤에 찍는다(command2.c:178·:240). */

type CreatureLook = Extract<ServerEvent, { type: 'info:result'; action: 'look'; kind: 'creature' }>

function playerLook(fields: Partial<CreatureLook> = {}): CreatureLook {
  return {
    type: 'info:result',
    action: 'look',
    kind: 'creature',
    subject: 'player',
    name: '나래',
    mirror: false,
    male: true,
    description: '늠름하게 ',
    glow: 'blue',
    wound: null,
    angry: false,
    fighting: null,
    consider: null,
    equipment: [],
    ...fields,
  }
}

function lines(event: ServerEvent): string[] | undefined {
  expect(serverEventSchema.safeParse(event).success).toBe(true)
  return describeLookEvent(event)?.split('\n')
}

describe('describeLookEvent 기혼자 줄', () => {
  it('다른 사람을 보면 첫 줄 바로 뒤에 온다', () => {
    expect(lines(playerLook({ spouse: '가람' }))).toEqual([
      '당신은 나래을(를) 봅니다.',
      '그는 가람님과 결혼한 기혼자입니다.',
      '그는 늠름하게 서 있습니다.',
      '그에게서 푸른 광채가 뻗어 나오고 있습니다.',
    ])
  })

  it('거울로 자신을 봐도 첫 줄 바로 뒤에 오고 여자는 그녀다', () => {
    expect(lines(playerLook({ mirror: true, male: false, spouse: '가람' }))).toEqual([
      '당신은 거울을 들고 자신을 봅니다.',
      '그녀는 가람님과 결혼한 기혼자입니다.',
      '그녀는 늠름하게 서 있습니다.',
      '그녀에게서 푸른 광채가 뻗어 나오고 있습니다.',
    ])
  })

  it('spouse가 없으면 줄을 더하지 않는다', () => {
    expect(lines(playerLook())).toEqual([
      '당신은 나래을(를) 봅니다.',
      '그는 늠름하게 서 있습니다.',
      '그에게서 푸른 광채가 뻗어 나오고 있습니다.',
    ])
  })
})
