import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

describe('serverEventSchema (server→client 봉투)', () => {
  describe('world:room', () => {
    /** 확장 계약(10필드)의 최소 유효 페이로드 — 케이스별로 필요한 필드만 덮어쓴다. */
    const baseRoom = {
      type: 'world:room',
      roomId: 0,
      name: '',
      longDesc: '',
      exits: [],
      exitPlaces: [],
      occupants: [],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
    }

    it('roomId 0 + 빈 문자열 name·longDesc + 빈 배열 3종이 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse(baseRoom)
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:room') {
        expect(parsed.data.roomId).toBe(0)
        expect(parsed.data.exits).toEqual([])
        // 빈 name·longDesc는 기준 월드 데이터에 실재한다(빈 name 97방·빈 longDesc 433방) — 유효값이다.
        expect(parsed.data.name).toBe('')
        expect(parsed.data.longDesc).toBe('')
      }
    })

    it('확장 필드 전량(이름·설명·출구·점유자·아이템·몬스터)이 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        ...baseRoom,
        roomId: 5,
        name: '무한의 광장',
        longDesc: '넓은 광장이다.',
        exits: ['북', '남'],
        exitPlaces: ['분수대', null],
        occupants: [{ characterId: 'char-1', name: '타이' }],
        items: [{ instanceId: 'obj-1', name: '단검' }],
        creatures: [{ instanceId: 'crt-1', name: '쥐', level: 1, unkillable: false }],
        trainingClass: null,
        services: [],
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:room') {
        expect(parsed.data.roomId).toBe(5)
        expect(parsed.data.name).toBe('무한의 광장')
        expect(parsed.data.longDesc).toBe('넓은 광장이다.')
        expect(parsed.data.exits).toEqual(['북', '남'])
        expect(parsed.data.exitPlaces).toEqual(['분수대', null])
        expect(parsed.data.occupants).toEqual([{ characterId: 'char-1', name: '타이' }])
        expect(parsed.data.items).toEqual([{ instanceId: 'obj-1', name: '단검' }])
        expect(parsed.data.creatures).toEqual([
          { instanceId: 'crt-1', name: '쥐', level: 1, unkillable: false },
        ])
      }
    })

    it('roomId가 음수이면 거부한다', () => {
      expect(serverEventSchema.safeParse({ ...baseRoom, roomId: -1 }).success).toBe(false)
    })

    it('roomId가 정수가 아니면 거부한다 (z.int 경계)', () => {
      expect(serverEventSchema.safeParse({ ...baseRoom, roomId: 1.5 }).success).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(serverEventSchema.safeParse({ ...baseRoom, extra: 1 }).success).toBe(false)
    })

    it('shortDesc를 거부한다 (계약에 없는 필드 — strict)', () => {
      expect(serverEventSchema.safeParse({ ...baseRoom, shortDesc: '광장' }).success).toBe(false)
    })

    // refresh는 이동 없이 같은 방 표시만 다시 보낸 스냅샷 표지다(틱 경로) — true만 싣고, 없으면 일반 스냅샷이다.
    it('refresh: true를 실으면 통과하고 값을 보존한다', () => {
      const parsed = serverEventSchema.safeParse({ ...baseRoom, refresh: true })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:room') {
        expect(parsed.data.refresh).toBe(true)
      }
    })

    it.each([false, 'true', 1])('refresh가 true가 아닌 값(%j)이면 거부한다', (refresh) => {
      expect(serverEventSchema.safeParse({ ...baseRoom, refresh }).success).toBe(false)
    })

    // obscured는 어둠·실명으로 가려진 방의 표지다 — 생략하면 일반 방, 'dark'·'blind'만 받는다.
    it('obscured를 생략하면 통과하고 값이 없다', () => {
      const parsed = serverEventSchema.safeParse(baseRoom)
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:room') {
        expect(parsed.data.obscured).toBeUndefined()
      }
    })

    it.each(['dark', 'blind'] as const)(
      'obscured: %j를 실으면 통과하고 값을 보존한다',
      (obscured) => {
        const parsed = serverEventSchema.safeParse({ ...baseRoom, obscured })
        expect(parsed.success).toBe(true)
        if (parsed.success && parsed.data.type === 'world:room') {
          expect(parsed.data.obscured).toBe(obscured)
        }
      },
    )

    it.each(['light', '', 1])('obscured가 허용값이 아닌 값(%j)이면 거부한다', (obscured) => {
      expect(serverEventSchema.safeParse({ ...baseRoom, obscured }).success).toBe(false)
    })

    // 10필드 전량이 required다 — 하나라도 빠지면 거부한다.
    it.each([
      'roomId',
      'name',
      'longDesc',
      'exits',
      'exitPlaces',
      'occupants',
      'items',
      'creatures',
      'trainingClass',
      'services',
    ] as const)('%s가 없으면 거부한다 (required)', (key) => {
      const { [key]: _omitted, ...without } = baseRoom
      expect(serverEventSchema.safeParse(without).success).toBe(false)
    })

    it('exitPlaces는 이름, 모름(null), 이름 없는 방(빈 문자열)을 받는다', () => {
      const event = { ...baseRoom, exits: ['북', '남', '동'], exitPlaces: ['분수대', null, ''] }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each([
      ['짧으면', ['분수대']],
      ['길면', ['분수대', null, null]],
    ])('exitPlaces가 exits보다 %s 거부한다', (_label, exitPlaces) => {
      const event = { ...baseRoom, exits: ['북', '남'], exitPlaces }
      expect(serverEventSchema.safeParse(event).success).toBe(false)
    })

    it('exitPlaces에 방 번호를 실으면 거부한다', () => {
      const event = { ...baseRoom, exits: ['북'], exitPlaces: [200] }
      expect(serverEventSchema.safeParse(event).success).toBe(false)
    })

    // 표시 이름은 최소 1자다 — 빈 문자열은 "미해석 점유자" 신호라 와이어에 오르면 안 된다.
    // 식별자(characterId·instanceId)도 빈 문자열을 거부한다.
    it.each([
      ['occupants[].characterId', { occupants: [{ characterId: '', name: '타이' }] }],
      ['occupants[].name', { occupants: [{ characterId: 'char-1', name: '' }] }],
      ['items[].instanceId', { items: [{ instanceId: '', name: '단검' }] }],
      [
        'creatures[].instanceId',
        { creatures: [{ instanceId: '', name: '쥐', level: 1, unkillable: false }] },
      ],
    ])('%s가 빈 문자열이면 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...baseRoom, ...patch }).success).toBe(false)
    })

    // 표시 이름 최소길이는 occupants에만 요구한다 — 빈 이름이 "미해석 점유자" 신호로 쓰여
    // projectRoomView가 그 항목을 목록에서 빼기 때문이다. 아이템·몬스터엔 그 신호가 없다.
    it('items[].name·creatures[].name은 빈 문자열도 허용한다 (미해석 신호가 없는 필드)', () => {
      expect(
        serverEventSchema.safeParse({
          ...baseRoom,
          items: [{ instanceId: 'obj-1', name: '' }],
          creatures: [{ instanceId: 'crt-1', name: '', level: 0, unkillable: false }],
        }).success,
      ).toBe(true)
    })

    it('creatures[].level이 음수이거나 정수가 아니면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          ...baseRoom,
          creatures: [{ instanceId: 'crt-1', name: '쥐', level: -1, unkillable: false }],
        }).success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({
          ...baseRoom,
          creatures: [{ instanceId: 'crt-1', name: '쥐', level: 1.5, unkillable: false }],
        }).success,
      ).toBe(false)
    })

    it.each([true, false])('creatures[].unkillable이 %j이면 값을 보존한다', (unkillable) => {
      const creatures = [{ instanceId: 'crt-1', name: '쥐', level: 1, unkillable }]
      const event = { ...baseRoom, creatures }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it('creatures[].unkillable이 없으면 거부한다 (required)', () => {
      const creatures = [{ instanceId: 'crt-1', name: '쥐', level: 1 }]
      expect(serverEventSchema.safeParse({ ...baseRoom, creatures }).success).toBe(false)
    })

    it.each([null, 'true', 1])('creatures[].unkillable이 %j이면 거부한다', (unkillable) => {
      const creatures = [{ instanceId: 'crt-1', name: '쥐', level: 1, unkillable }]
      expect(serverEventSchema.safeParse({ ...baseRoom, creatures }).success).toBe(false)
    })

    it.each([null, 1, 2, 3, 4, 5, 6, 7, 8])(
      'trainingClass가 %j이면 값을 보존한다',
      (trainingClass) => {
        const event = { ...baseRoom, trainingClass }
        expect(serverEventSchema.parse(event)).toEqual(event)
      },
    )

    it.each([0, 9, -1, 1.5, '1', true])('trainingClass가 %j이면 거부한다', (trainingClass) => {
      expect(serverEventSchema.safeParse({ ...baseRoom, trainingClass }).success).toBe(false)
    })

    it.each([
      { services: [] },
      { services: ['shop'] },
      { services: ['bank'] },
      { services: ['post'] },
      { services: ['board'] },
      { services: ['shop', 'bank', 'post'] },
      { services: ['pawn'] },
      { services: ['repair'] },
      { services: ['shop', 'bank', 'post', 'board', 'pawn', 'repair'] },
    ])('services가 $services이면 값을 보존한다', ({ services }) => {
      const event = { ...baseRoom, services }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each([
      { services: ['inn'] },
      { services: [null] },
      { services: 'shop' },
      { services: null },
    ])('services가 $services이면 거부한다', ({ services }) => {
      expect(serverEventSchema.safeParse({ ...baseRoom, services }).success).toBe(false)
    })

    it('중첩 객체의 알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({
          ...baseRoom,
          items: [{ instanceId: 'obj-1', name: '단검', extra: 1 }],
        }).success,
      ).toBe(false)
    })

    it('exits는 문자열 배열이다 — 문 상태 객체를 거부한다 (OQ3)', () => {
      expect(
        serverEventSchema.safeParse({ ...baseRoom, exits: [{ name: '북', locked: true }] }).success,
      ).toBe(false)
    })
  })

  describe('world:presence', () => {
    /** 최소 유효 페이로드 — 케이스별로 필요한 필드만 덮어쓴다. */
    const basePresence = {
      type: 'world:presence',
      roomId: 0,
      subject: { kind: 'player', characterId: 'char-1', name: '타이' },
      change: { change: 'entered', announce: true },
    }

    it('moved-out은 roomId·subject·direction을 그대로 싣고 통과한다', () => {
      const parsed = serverEventSchema.parse({
        ...basePresence,
        roomId: 5,
        change: { change: 'moved-out', direction: '북', announce: true, fled: false },
      })
      expect(parsed).toEqual({
        type: 'world:presence',
        roomId: 5,
        subject: { kind: 'player', characterId: 'char-1', name: '타이' },
        change: { change: 'moved-out', direction: '북', announce: true, fled: false },
      })
    })

    it('도망 퇴장 moved-out은 fled: true로 통과한다', () => {
      const change = { change: 'moved-out', direction: '북', announce: true, fled: true }
      expect(serverEventSchema.parse({ ...basePresence, change })).toEqual({
        ...basePresence,
        change,
      })
    })

    it.each([
      ['moved-in (direction 없음)', { change: 'moved-in', announce: false }],
      ['entered announce true', { change: 'entered', announce: true }],
      ['entered announce false', { change: 'entered', announce: false }],
      ['exited announce false', { change: 'exited', announce: false }],
    ])('%s는 통과한다', (_label, change) => {
      expect(serverEventSchema.parse({ ...basePresence, change })).toEqual({
        ...basePresence,
        change,
      })
    })

    // change 판별 유니온이 조합 규칙을 파싱 단계에서 강제한다 — refine 없이 거부되어야 한다.
    it.each([
      ['direction 없는 moved-out', { change: 'moved-out', announce: true, fled: false }],
      ['fled 없는 moved-out', { change: 'moved-out', direction: '북', announce: true }],
      [
        'boolean이 아닌 fled',
        { change: 'moved-out', direction: '북', announce: true, fled: 'yes' },
      ],
      [
        '빈 문자열 direction의 moved-out',
        { change: 'moved-out', direction: '', announce: true, fled: false },
      ],
      ['direction이 붙은 moved-in', { change: 'moved-in', direction: '북', announce: true }],
      ['direction이 붙은 entered', { change: 'entered', direction: '북', announce: true }],
      ['direction이 붙은 exited', { change: 'exited', direction: '북', announce: false }],
      ['fled가 붙은 moved-in', { change: 'moved-in', announce: true, fled: false }],
      ['fled가 붙은 entered', { change: 'entered', announce: true, fled: true }],
      ['fled가 붙은 exited', { change: 'exited', announce: false, fled: false }],
      ['announce: true인 exited', { change: 'exited', announce: true }],
      ['알 수 없는 change', { change: 'teleported', announce: true }],
      ['announce 없는 entered', { change: 'entered' }],
      ['change 내부의 알 수 없는 필드', { change: 'entered', announce: true, extra: 1 }],
      [
        'moved-out 내부의 알 수 없는 필드',
        { change: 'moved-out', direction: '북', announce: true, fled: false, extra: 1 },
      ],
      ['boolean이 아닌 announce', { change: 'entered', announce: 'yes' }],
      [
        'string이 아닌 direction',
        { change: 'moved-out', direction: 1, announce: true, fled: false },
      ],
    ])('%s를 거부한다', (_label, change) => {
      expect(serverEventSchema.safeParse({ ...basePresence, change }).success).toBe(false)
    })

    // 은신 전이 델타(v20) — 목록에서 빼기(concealed)·되돌리기(revealed)만 하고 문장은 없다.
    it.each([
      ['concealed announce false', { change: 'concealed', announce: false }],
      ['revealed announce false', { change: 'revealed', announce: false }],
    ])('%s는 통과한다', (_label, change) => {
      expect(serverEventSchema.parse({ ...basePresence, change })).toEqual({
        ...basePresence,
        change,
      })
    })

    it.each([
      ['announce: true인 concealed', { change: 'concealed', announce: true }],
      ['announce: true인 revealed', { change: 'revealed', announce: true }],
      ['announce 없는 concealed', { change: 'concealed' }],
      ['announce 없는 revealed', { change: 'revealed' }],
      ['direction이 붙은 concealed', { change: 'concealed', direction: '북', announce: false }],
      ['direction이 붙은 revealed', { change: 'revealed', direction: '북', announce: false }],
      ['fled가 붙은 concealed', { change: 'concealed', announce: false, fled: false }],
      ['fled가 붙은 revealed', { change: 'revealed', announce: false, fled: true }],
    ])('%s를 거부한다', (_label, change) => {
      expect(serverEventSchema.safeParse({ ...basePresence, change }).success).toBe(false)
    })

    it.each([
      ['subject.kind가 creature', { kind: 'creature', characterId: 'char-1', name: '타이' }],
      ['subject.kind 누락', { characterId: 'char-1', name: '타이' }],
      ['빈 characterId', { kind: 'player', characterId: '', name: '타이' }],
      ['빈 name', { kind: 'player', characterId: 'char-1', name: '' }],
      [
        'subject의 알 수 없는 필드',
        { kind: 'player', characterId: 'char-1', name: '타이', extra: 1 },
      ],
    ])('%s를 거부한다', (_label, subject) => {
      expect(serverEventSchema.safeParse({ ...basePresence, subject }).success).toBe(false)
    })

    it.each([-1, 1.5])('roomId %s를 거부한다 (음수·비정수)', (roomId) => {
      expect(serverEventSchema.safeParse({ ...basePresence, roomId }).success).toBe(false)
    })

    it('최상위의 알 수 없는 키를 거부한다 (strict)', () => {
      expect(serverEventSchema.safeParse({ ...basePresence, extra: 1 }).success).toBe(false)
    })

    it.each(['roomId', 'subject', 'change'] as const)('%s가 없으면 거부한다 (required)', (key) => {
      const { [key]: _omitted, ...without } = basePresence
      expect(serverEventSchema.safeParse(without).success).toBe(false)
    })
  })

  describe('world:wandered', () => {
    /** 최소 유효 페이로드 — 케이스별로 필요한 필드만 덮어쓴다. */
    const baseWandered = {
      type: 'world:wandered',
      roomId: 0,
      name: '건달',
      change: { change: 'left' },
    }

    it.each([
      ['한 마리 등장', { change: 'arrived', count: 1 }],
      ['여러 마리 등장', { change: 'arrived', count: 3 }],
      ['퇴장', { change: 'left' }],
    ])('%s은 필드를 그대로 싣고 통과한다', (_label, change) => {
      expect(serverEventSchema.safeParse({ ...baseWandered, change })).toEqual({
        success: true,
        data: { ...baseWandered, change },
      })
    })

    it.each([
      ['count가 없는 등장', { change: { change: 'arrived' } }],
      ['count가 0인 등장', { change: { change: 'arrived', count: 0 } }],
      ['count가 정수가 아닌 등장', { change: { change: 'arrived', count: 1.5 } }],
      ['count가 있는 퇴장', { change: { change: 'left', count: 1 } }],
      ['알 수 없는 change 값', { change: { change: 'moved-in' } }],
      ['빈 name 값', { name: '' }],
      ['음수 roomId 값', { roomId: -1 }],
      ['알 수 없는 필드', { extra: 1 }],
    ])('%s을 거부한다', (_label, over) => {
      expect(serverEventSchema.safeParse({ ...baseWandered, ...over }).success).toBe(false)
    })
  })

  describe('world:hid', () => {
    it.each([true, false])('succeeded %s를 싣고 통과한다', (succeeded) => {
      const event = { type: 'world:hid', succeeded }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it('succeeded가 없으면 거부한다', () => {
      expect(serverEventSchema.safeParse({ type: 'world:hid' }).success).toBe(false)
    })

    it('boolean이 아닌 succeeded를 거부한다', () => {
      expect(serverEventSchema.safeParse({ type: 'world:hid', succeeded: 'yes' }).success).toBe(
        false,
      )
    })

    it('알 수 없는 키(correlationId 포함)를 거부한다 (상태 이벤트·strict)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'world:hid', succeeded: true, correlationId: 'c' })
          .success,
      ).toBe(false)
    })
  })

  describe('world:hideObserved', () => {
    const baseObserved = {
      type: 'world:hideObserved',
      actor: { characterId: 'char-1', name: '타이' },
      succeeded: true,
    }

    it.each([true, false])('succeeded %s를 싣고 통과한다', (succeeded) => {
      const event = { ...baseObserved, succeeded }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each(['actor', 'succeeded'] as const)('%s가 없으면 거부한다 (required)', (key) => {
      const { [key]: _omitted, ...without } = baseObserved
      expect(serverEventSchema.safeParse(without).success).toBe(false)
    })

    it.each([
      ['빈 characterId', { characterId: '', name: '타이' }],
      ['빈 name', { characterId: 'char-1', name: '' }],
      ['actor의 알 수 없는 필드', { characterId: 'char-1', name: '타이', kind: 'player' }],
    ])('%s를 거부한다', (_label, actor) => {
      expect(serverEventSchema.safeParse({ ...baseObserved, actor }).success).toBe(false)
    })

    it('최상위의 알 수 없는 키를 거부한다 (strict)', () => {
      expect(serverEventSchema.safeParse({ ...baseObserved, extra: 1 }).success).toBe(false)
    })
  })

  describe('combat:upDmgResult', () => {
    it.each([true, false])('succeeded %s를 싣고 통과한다', (succeeded) => {
      const event = { type: 'combat:upDmgResult', succeeded }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it('succeeded가 없으면 거부한다', () => {
      expect(serverEventSchema.safeParse({ type: 'combat:upDmgResult' }).success).toBe(false)
    })

    it('boolean이 아닌 succeeded를 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'combat:upDmgResult', succeeded: 1 }).success,
      ).toBe(false)
    })

    it('알 수 없는 키(correlationId 포함)를 거부한다 (상태 이벤트·strict)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'combat:upDmgResult',
          succeeded: true,
          correlationId: 'c',
        }).success,
      ).toBe(false)
    })
  })

  describe('combat:upDmgObserved', () => {
    const baseObserved = {
      type: 'combat:upDmgObserved',
      actor: { characterId: 'char-1', name: '타이' },
      succeeded: true,
    }

    it.each([true, false])('succeeded %s를 싣고 통과한다', (succeeded) => {
      const event = { ...baseObserved, succeeded }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })

    it.each(['actor', 'succeeded'] as const)('%s가 없으면 거부한다 (required)', (key) => {
      const { [key]: _omitted, ...without } = baseObserved
      expect(serverEventSchema.safeParse(without).success).toBe(false)
    })

    it.each([
      ['빈 characterId', { characterId: '', name: '타이' }],
      ['빈 name', { characterId: 'char-1', name: '' }],
      ['actor의 알 수 없는 필드', { characterId: 'char-1', name: '타이', kind: 'player' }],
    ])('%s를 거부한다', (_label, actor) => {
      expect(serverEventSchema.safeParse({ ...baseObserved, actor }).success).toBe(false)
    })

    it('알 수 없는 키(correlationId 포함)를 거부한다 (상태 이벤트·strict)', () => {
      expect(serverEventSchema.safeParse({ ...baseObserved, correlationId: 'c' }).success).toBe(
        false,
      )
    })
  })

  describe('combat:upDmgExpired', () => {
    it('필드 없이 통과한다', () => {
      expect(serverEventSchema.parse({ type: 'combat:upDmgExpired' })).toEqual({
        type: 'combat:upDmgExpired',
      })
    })

    it('correlationId를 거부한다 (상태 이벤트)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'combat:upDmgExpired', correlationId: 'c' }).success,
      ).toBe(false)
    })

    it('그 밖의 알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'combat:upDmgExpired', succeeded: true }).success,
      ).toBe(false)
    })
  })

  describe('world:stealthFailed', () => {
    it('필드 없이 통과한다', () => {
      expect(serverEventSchema.parse({ type: 'world:stealthFailed' })).toEqual({
        type: 'world:stealthFailed',
      })
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'world:stealthFailed', succeeded: false }).success,
      ).toBe(false)
    })
  })
})
