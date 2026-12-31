// 대상의 체력 막대를 싣는 다섯 이벤트의 명중과, 막대가 없는 같은 타입의 이벤트.
import type { HealthBar, ServerEvent } from 'shared/protocol'

import { SERVER_EVENT_SAMPLES } from './serverEventSamples.testutil'

const ATTACKED = SERVER_EVENT_SAMPLES['combat:attacked']
const PVP_ATTACKED = SERVER_EVENT_SAMPLES['combat:pvpAttacked']
const ROUND = SERVER_EVENT_SAMPLES['combat:round']
const KICK = { ...SERVER_EVENT_SAMPLES['skill:meleeResult'], skill: 'kick' } as const
const STRIKE = { critical: false, fumble: false } as const
const RECEIVED = { kind: 'melee', hit: true, damage: 3, ...STRIKE, expDrained: null } as const
const MISSED = { hit: false, damage: 0, targetHealth: null } as const

/** 막대를 싣는 이벤트마다 이름과, 막대를 넣어 만든 명중. */
export const LANDED_EVENTS: readonly (readonly [string, (bar: HealthBar) => ServerEvent])[] = [
  ['몬스터 공격', (targetHealth) => ({ ...ATTACKED, targetHealth })],
  ['사람 공격', (targetHealth) => ({ ...PVP_ATTACKED, targetHealth })],
  [
    '라운드의 반격',
    (targetHealth) => ({
      ...ROUND,
      received: RECEIVED,
      counter: { hit: true, damage: 4, ...STRIKE, targetHealth },
    }),
  ],
  ['차기', (targetHealth) => ({ ...KICK, targetHealth })],
  [
    '공격 주문',
    (targetHealth) => ({
      type: 'magic:cast',
      outcome: 'hit',
      spellName: '화염',
      targetName: '들쥐',
      damage: 12,
      killed: false,
      targetHealth,
    }),
  ],
]

/** 같은 타입이지만 맞지 않아 막대가 없는 이벤트. */
export const BARLESS_EVENTS: readonly (readonly [string, ServerEvent])[] = [
  ['빗나간 몬스터 공격', { ...ATTACKED, ...MISSED }],
  ['빗나간 사람 공격', { ...PVP_ATTACKED, ...MISSED }],
  ['빗나간 반격', { ...ROUND, received: RECEIVED, counter: { ...STRIKE, ...MISSED } }],
  ['반격 없는 라운드', { ...ROUND, received: RECEIVED }],
  ['빗나간 차기', { ...KICK, succeeded: false, damage: 0 }],
  ['맹공', SERVER_EVENT_SAMPLES['skill:meleeResult']],
  ['실패한 주문', SERVER_EVENT_SAMPLES['magic:cast']],
]
