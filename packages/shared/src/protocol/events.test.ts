import { describe, it, expect } from 'vitest'
import { serverEventSchema, errorCodeSchema } from './events.js'
import { characterSchema } from '../schema/character.js'

describe('errorCodeSchema', () => {
  it.each(['handshake_required', 'unknown_type', 'bad_payload', 'internal'])(
    '기존 %s 코드를 통과시킨다 (회귀 보존)',
    (code) => {
      expect(errorCodeSchema.safeParse(code).success).toBe(true)
    },
  )

  it.each(['unauthorized', 'session_state', 'forbidden'])('신규 %s 코드를 통과시킨다', (code) => {
    expect(errorCodeSchema.safeParse(code).success).toBe(true)
  })

  it('rate_limited 코드를 통과시킨다 (인바운드 속도 상한 초과 drop 통지)', () => {
    expect(errorCodeSchema.safeParse('rate_limited').success).toBe(true)
  })

  it('rule_rejected 코드를 통과시킨다 (게임 규칙 거부 — 잠긴 문·막힌 길)', () => {
    expect(errorCodeSchema.safeParse('rule_rejected').success).toBe(true)
  })

  it('알 수 없는 코드를 거부한다', () => {
    expect(errorCodeSchema.safeParse('teapot').success).toBe(false)
  })
})

describe('serverEventSchema (server→client 봉투)', () => {
  describe('system:hello', () => {
    it('protocolVersion(정수)이 있으면 통과한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'system:hello', protocolVersion: 1 }).success,
      ).toBe(true)
    })

    it('protocolVersion이 정수가 아니면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'system:hello', protocolVersion: 1.5 }).success,
      ).toBe(false)
    })
  })

  describe('system:reload', () => {
    it('reason(문자열)이 있으면 통과한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'system:reload', reason: '월드 리로드' }).success,
      ).toBe(true)
    })

    it('reason이 없으면 거부한다', () => {
      expect(serverEventSchema.safeParse({ type: 'system:reload' }).success).toBe(false)
    })
  })

  describe('debug:echo:result', () => {
    it('text만 있으면 통과한다 (correlationId 생략)', () => {
      const parsed = serverEventSchema.safeParse({ type: 'debug:echo:result', text: '퐁' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'debug:echo:result') {
        expect(parsed.data.correlationId).toBeUndefined()
      }
    })

    it('text + correlationId가 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'debug:echo:result',
        text: '퐁',
        correlationId: 'c1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'debug:echo:result') {
        expect(parsed.data.correlationId).toBe('c1')
      }
    })

    it('알 수 없는 키를 거부한다 (재사용 후에도 strict 유지)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'debug:echo:result', text: '퐁', extra: 1 }).success,
      ).toBe(false)
    })
  })

  describe('error', () => {
    it('code + message가 있으면 통과한다 (correlationId 생략)', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'error',
        code: 'bad_payload',
        message: '형식 오류',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'error') {
        expect(parsed.data.correlationId).toBeUndefined()
      }
    })

    it('code + message + correlationId가 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'error',
        code: 'handshake_required',
        message: '핸드셰이크 필요',
        correlationId: 'c9',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'error') {
        expect(parsed.data.correlationId).toBe('c9')
      }
    })

    it('알 수 없는 code를 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'error', code: 'teapot', message: 'x' }).success,
      ).toBe(false)
    })
  })

  describe('session:prompt', () => {
    it('promptId + kind만 있으면 통과한다 (options 생략)', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'session:prompt',
        promptId: 'p1',
        kind: 'selectCharacter',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:prompt') {
        expect(parsed.data.promptId).toBe('p1')
        expect(parsed.data.kind).toBe('selectCharacter')
        expect(parsed.data.options).toBeUndefined()
      }
    })

    it('구조화된 options 배열이 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'session:prompt',
        promptId: 'p1',
        kind: 'selectCharacter',
        options: [
          { value: 'char-1', label: '테스토스' },
          { value: 'char-2', label: '타이' },
        ],
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:prompt') {
        expect(parsed.data.options?.[0]?.value).toBe('char-1')
      }
    })

    it('kind가 유효하지 않으면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'session:prompt', promptId: 'p1', kind: 'confirm' })
          .success,
      ).toBe(false)
    })

    it('promptId가 빈 문자열이면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'session:prompt', promptId: '', kind: 'createField' })
          .success,
      ).toBe(false)
    })

    it('option 원소가 label을 빠뜨리면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'session:prompt',
          promptId: 'p1',
          kind: 'selectCharacter',
          options: [{ value: 'char-1' }],
        }).success,
      ).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'session:prompt',
          promptId: 'p1',
          kind: 'createField',
          extra: true,
        }).success,
      ).toBe(false)
    })
  })

  describe('session:characterList', () => {
    it('CharacterSummary 배열이 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'session:characterList',
        characters: [{ characterId: 'char-1', name: '테스토스', class: 1, race: 2, level: 5 }],
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:characterList') {
        expect(parsed.data.characters[0]?.characterId).toBe('char-1')
      }
    })

    it('빈 배열도 통과한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'session:characterList', characters: [] }).success,
      ).toBe(true)
    })

    it('요약이 필수 필드를 빠뜨리면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'session:characterList',
          characters: [{ characterId: 'char-1', name: '테스토스', class: 1, race: 2 }],
        }).success,
      ).toBe(false)
    })
  })

  describe('session:entered', () => {
    it('characterId가 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'session:entered',
        characterId: 'char-1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:entered') {
        expect(parsed.data.characterId).toBe('char-1')
      }
    })

    it('characterId가 빈 문자열이면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'session:entered', characterId: '' }).success,
      ).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'session:entered', characterId: 'char-1', extra: 1 })
          .success,
      ).toBe(false)
    })
  })

  describe('session:resumed', () => {
    it('characterId가 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'session:resumed',
        characterId: 'char-1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:resumed') {
        expect(parsed.data.characterId).toBe('char-1')
      }
    })

    it('characterId가 빈 문자열이면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ type: 'session:resumed', characterId: '' }).success,
      ).toBe(false)
    })

    it('characterId가 없으면 거부한다', () => {
      expect(serverEventSchema.safeParse({ type: 'session:resumed' }).success).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({ type: 'session:resumed', characterId: 'char-1', extra: 1 })
          .success,
      ).toBe(false)
    })
  })

  describe('world:room', () => {
    /** 확장 계약(7필드)의 최소 유효 페이로드 — 케이스별로 필요한 필드만 덮어쓴다. */
    const baseRoom = {
      type: 'world:room',
      roomId: 0,
      name: '',
      longDesc: '',
      exits: [],
      occupants: [],
      items: [],
      creatures: [],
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
        occupants: [{ characterId: 'char-1', name: '타이' }],
        items: [{ instanceId: 'obj-1', name: '단검' }],
        creatures: [{ instanceId: 'crt-1', name: '쥐', level: 1 }],
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:room') {
        expect(parsed.data.roomId).toBe(5)
        expect(parsed.data.name).toBe('무한의 광장')
        expect(parsed.data.longDesc).toBe('넓은 광장이다.')
        expect(parsed.data.exits).toEqual(['북', '남'])
        expect(parsed.data.occupants).toEqual([{ characterId: 'char-1', name: '타이' }])
        expect(parsed.data.items).toEqual([{ instanceId: 'obj-1', name: '단검' }])
        expect(parsed.data.creatures).toEqual([{ instanceId: 'crt-1', name: '쥐', level: 1 }])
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

    // 7필드 전량이 required다 — 하나라도 빠지면 거부한다.
    it.each(['roomId', 'name', 'longDesc', 'exits', 'occupants', 'items', 'creatures'] as const)(
      '%s가 없으면 거부한다 (required)',
      (key) => {
        const { [key]: _omitted, ...without } = baseRoom
        expect(serverEventSchema.safeParse(without).success).toBe(false)
      },
    )

    // 표시 이름은 최소 1자다 — 빈 문자열은 "미해석 점유자" 신호라 와이어에 오르면 안 된다.
    // 식별자(characterId·instanceId)도 빈 문자열을 거부한다.
    it.each([
      ['occupants[].characterId', { occupants: [{ characterId: '', name: '타이' }] }],
      ['occupants[].name', { occupants: [{ characterId: 'char-1', name: '' }] }],
      ['items[].instanceId', { items: [{ instanceId: '', name: '단검' }] }],
      ['creatures[].instanceId', { creatures: [{ instanceId: '', name: '쥐', level: 1 }] }],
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
          creatures: [{ instanceId: 'crt-1', name: '', level: 0 }],
        }).success,
      ).toBe(true)
    })

    it('creatures[].level이 음수이거나 정수가 아니면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          ...baseRoom,
          creatures: [{ instanceId: 'crt-1', name: '쥐', level: -1 }],
        }).success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({
          ...baseRoom,
          creatures: [{ instanceId: 'crt-1', name: '쥐', level: 1.5 }],
        }).success,
      ).toBe(false)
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

  describe('chat:said', () => {
    it('모든 필드가 있으면 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'chat:said',
        channel: 'say',
        speakerCharacterId: 'char-1',
        speakerName: '가람',
        text: '안녕',
        target: 'char-2',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'chat:said') {
        expect(parsed.data.channel).toBe('say')
        expect(parsed.data.speakerCharacterId).toBe('char-1')
        expect(parsed.data.speakerName).toBe('가람')
        expect(parsed.data.text).toBe('안녕')
        expect(parsed.data.target).toBe('char-2')
      }
    })

    it('target 없이도 통과한다', () => {
      const parsed = serverEventSchema.safeParse({
        type: 'chat:said',
        channel: 'emote',
        speakerCharacterId: 'char-1',
        speakerName: '가람',
        text: '웃는다',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'chat:said') {
        expect(parsed.data.target).toBeUndefined()
      }
    })

    it('text가 빈 문자열이면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: 'char-1',
          speakerName: '가람',
          text: '',
        }).success,
      ).toBe(false)
    })

    it('speakerCharacterId가 빈 문자열이면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: '',
          speakerName: '가람',
          text: '안녕',
        }).success,
      ).toBe(false)
    })

    it('channel 미허용값을 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'gtalk',
          speakerCharacterId: 'char-1',
          speakerName: '가람',
          text: '안녕',
        }).success,
      ).toBe(false)
    })

    it('text가 상한(512)을 넘으면 거부하고 경계값(512)은 통과한다 (전파 대상 DoS floor)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: 'char-1',
          speakerName: '가람',
          text: 'ㄱ'.repeat(513),
        }).success,
      ).toBe(false)
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: 'char-1',
          speakerName: '가람',
          text: 'ㄱ'.repeat(512),
        }).success,
      ).toBe(true)
    })

    it('target이 상한(64)을 넘으면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: 'char-1',
          speakerName: '가람',
          text: '안녕',
          target: 'ㄱ'.repeat(65),
        }).success,
      ).toBe(false)
    })

    it('speakerName이 없으면 거부한다 (필수 필드)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: 'char-1',
          text: '안녕',
        }).success,
      ).toBe(false)
    })

    it('speakerName이 빈 문자열이면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: 'char-1',
          speakerName: '',
          text: '안녕',
        }).success,
      ).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        serverEventSchema.safeParse({
          type: 'chat:said',
          channel: 'say',
          speakerCharacterId: 'char-1',
          speakerName: '가람',
          text: '안녕',
          extra: true,
        }).success,
      ).toBe(false)
    })
  })

  describe('progress:trained', () => {
    /** 연마 성공 통지의 최소 유효 payload. 각 케이스가 필요한 필드만 덮어쓴다. */
    const validTrained = {
      type: 'progress:trained',
      level: 3,
      levelsGained: 1,
      experience: 1200,
      gold: 40,
      hpCurrent: 55,
      mpCurrent: 30,
      stats: [10, 11, 12, 13, 14],
      prestige: 'none',
    }

    it('전 필드가 채워지면 통과한다', () => {
      const parsed = serverEventSchema.safeParse(validTrained)
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:trained') {
        expect(parsed.data.levelsGained).toBe(1)
        expect(parsed.data.stats).toEqual([10, 11, 12, 13, 14])
      }
    })

    it('stats는 정확히 5-튜플이다 (4개·6개는 거부)', () => {
      expect(serverEventSchema.safeParse({ ...validTrained, stats: [1, 2, 3, 4] }).success).toBe(
        false,
      )
      expect(
        serverEventSchema.safeParse({ ...validTrained, stats: [1, 2, 3, 4, 5, 6] }).success,
      ).toBe(false)
    })

    it('stats 원소가 정수가 아니면 거부한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validTrained, stats: [1, 2, 3, 4, 1.5] }).success,
      ).toBe(false)
    })

    it.each([['invincible'], ['caretaker'], ['none']])('prestige=%s를 허용한다', (prestige) => {
      expect(serverEventSchema.safeParse({ ...validTrained, prestige }).success).toBe(true)
    })

    it('prestige가 열거 밖이면 거부한다', () => {
      expect(serverEventSchema.safeParse({ ...validTrained, prestige: 'god' }).success).toBe(false)
    })

    it('필수 필드가 빠지면 거부한다', () => {
      const { gold: _gold, ...withoutGold } = validTrained
      expect(serverEventSchema.safeParse(withoutGold).success).toBe(false)
    })

    it('correlationId를 싣지 않는다 (상태 이벤트 — world:room 선례, strict)', () => {
      expect(serverEventSchema.safeParse({ ...validTrained, correlationId: 'c1' }).success).toBe(
        false,
      )
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(serverEventSchema.safeParse({ ...validTrained, extra: true }).success).toBe(false)
    })
  })

  describe('progress:studied', () => {
    /** 학습 성공 통지의 최소 유효 payload. 각 케이스가 필요한 필드만 덮어쓴다. */
    const validStudied = {
      type: 'progress:studied',
      spellNo: 7,
      spellName: '화염구',
      // characterSchema.spells와 동일한 형태 — uint8[16] = 128비트 주문 지식 비트마스크.
      spells: [128, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      consumedObjectId: 'obj-1',
    }

    it('전 필드가 채워지면 통과한다', () => {
      const parsed = serverEventSchema.safeParse(validStudied)
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:studied') {
        expect(parsed.data.spellNo).toBe(7)
        expect(parsed.data.spellName).toBe('화염구')
        expect(parsed.data.spells).toHaveLength(16)
        expect(parsed.data.consumedObjectId).toBe('obj-1')
      }
    })

    /** 첫 원소만 갈아끼운 길이 16 비트마스크 — 원소 값 범위 케이스의 입력. */
    const withFirstSpellByte = (value: number): number[] => [
      value,
      ...new Array<number>(15).fill(0),
    ]

    // 거부 케이스는 형식이 같아 표로 묶는다(world:room·progress:trained 선례).
    // spells 길이 16은 characterSchema.spells와의 드리프트 차단이고, spellNo 상한 127은
    // 그 16바이트 = 128비트에서 나온다(비트 f = 주문번호 f).
    it.each([
      ['spells 길이 15', { spells: new Array<number>(15).fill(0) }],
      ['spells 길이 17', { spells: new Array<number>(17).fill(0) }],
      ['spells 원소 -1', { spells: withFirstSpellByte(-1) }],
      ['spells 원소 256', { spells: withFirstSpellByte(256) }],
      ['spells 원소 1.5(비정수)', { spells: withFirstSpellByte(1.5) }],
      ['spellNo -1', { spellNo: -1 }],
      ['spellNo 128', { spellNo: 128 }],
      ['spellNo 1.5(비정수)', { spellNo: 1.5 }],
      ['spellName 빈 문자열', { spellName: '' }],
      ['consumedObjectId 빈 문자열', { consumedObjectId: '' }],
      // 상태 이벤트라 상관 키를 싣지 않는다(progress:trained 선례) — strict가 막는다.
      ['correlationId 동승', { correlationId: 'c1' }],
      ['알 수 없는 키', { extra: true }],
    ])('%s이면 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validStudied, ...patch }).success).toBe(false)
    })

    it('경계값은 통과한다 (spellNo 0·127, spells 원소 0·255)', () => {
      expect(serverEventSchema.safeParse({ ...validStudied, spellNo: 0 }).success).toBe(true)
      expect(serverEventSchema.safeParse({ ...validStudied, spellNo: 127 }).success).toBe(true)
      const zeroByte = { ...validStudied, spells: withFirstSpellByte(0) }
      const maxByte = { ...validStudied, spells: withFirstSpellByte(255) }
      expect(serverEventSchema.safeParse(zeroByte).success).toBe(true)
      expect(serverEventSchema.safeParse(maxByte).success).toBe(true)
    })

    it('필수 필드가 빠지면 거부한다', () => {
      const { consumedObjectId: _consumed, ...withoutConsumed } = validStudied
      expect(serverEventSchema.safeParse(withoutConsumed).success).toBe(false)
    })

    /**
     * 영속 스키마와의 형태 드리프트 차단 — 와이어 `spells`는 `characterSchema.spells`를 파생하지 않고
     * 따로 선언하므로(프로토콜은 schema/와 별개 모듈), **두 스키마를 함께 검사하는 이 테스트만이**
     * 형태 일치를 실제로 강제한다. 리터럴 16을 리터럴 16과 대조하는 테스트는 이 보장을 주지 못한다.
     *
     * 같은 입력 집합을 양쪽에 통과시켜 accept/reject가 일치하는지 본다 — 한쪽 폭이 바뀌면 갈라진다.
     */
    it('spells 형태가 characterSchema.spells와 일치한다 (드리프트 차단)', () => {
      const spellsField = characterSchema.shape.spells
      const cases: readonly number[][] = [
        new Array<number>(15).fill(0),
        new Array<number>(16).fill(0),
        new Array<number>(17).fill(0),
        withFirstSpellByte(255),
        withFirstSpellByte(256),
        withFirstSpellByte(-1),
      ]

      for (const spells of cases) {
        const wireAccepts = serverEventSchema.safeParse({ ...validStudied, spells }).success
        expect(wireAccepts).toBe(spellsField.safeParse(spells).success)
      }
    })
  })

  describe('character:stats', () => {
    /** 스탯 스냅샷 통지의 최소 유효 payload. 각 케이스가 필요한 필드만 덮어쓴다. */
    const validStats = {
      type: 'character:stats',
      hpCurrent: 12,
      hpMax: 30,
      mpCurrent: 4,
      mpMax: 10,
      experience: 250,
      level: 3,
      stats: [10, 11, 12, 13, 14],
      gold: 537,
    }

    it('모든 필드가 채워지면 통과한다', () => {
      const parsed = serverEventSchema.safeParse(validStats)
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'character:stats') {
        expect(parsed.data.hpCurrent).toBe(12)
        expect(parsed.data.hpMax).toBe(30)
        expect(parsed.data.mpCurrent).toBe(4)
        expect(parsed.data.mpMax).toBe(10)
        expect(parsed.data.experience).toBe(250)
        expect(parsed.data.level).toBe(3)
        expect(parsed.data.stats).toEqual([10, 11, 12, 13, 14])
        expect(parsed.data.gold).toBe(537)
      }
    })

    it('경계값은 통과한다 (자원 0, level 1, gold 0)', () => {
      const boundary = {
        ...validStats,
        hpCurrent: 0,
        mpCurrent: 0,
        hpMax: 0,
        mpMax: 0,
        experience: 0,
        level: 1,
        gold: 0,
      }
      expect(serverEventSchema.safeParse(boundary).success).toBe(true)
    })

    // 거부 케이스는 형식이 같아 표로 묶는다(progress:trained 선례). 하한은 characterSchema를 미러한다.
    it.each([
      ['level 0', { level: 0 }],
      ['experience -1', { experience: -1 }],
      ['hpCurrent -1', { hpCurrent: -1 }],
      ['hpMax -1', { hpMax: -1 }],
      ['mpCurrent -1', { mpCurrent: -1 }],
      ['mpMax -1', { mpMax: -1 }],
      ['level 비정수', { level: 1.5 }],
      ['gold -1', { gold: -1 }],
      ['gold 비정수', { gold: 1.5 }],
      ['stats 4원소', { stats: [1, 2, 3, 4] }],
      ['stats 6원소', { stats: [1, 2, 3, 4, 5, 6] }],
      ['stats 원소 비정수', { stats: [1, 2, 3, 4, 1.5] }],
      // 상태 이벤트라 상관 키를 싣지 않는다(progress:trained 선례) — strict가 막는다.
      ['correlationId 동승', { correlationId: 'c1' }],
      ['알 수 없는 키', { extra: true }],
    ])('%s이면 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validStats, ...patch }).success).toBe(false)
    })

    it('필수 필드가 빠지면 거부한다', () => {
      const { mpMax: _mpMax, ...withoutMpMax } = validStats
      expect(serverEventSchema.safeParse(withoutMpMax).success).toBe(false)
      const { gold: _gold, ...withoutGold } = validStats
      expect(serverEventSchema.safeParse(withoutGold).success).toBe(false)
      const { stats: _stats, ...withoutStats } = validStats
      expect(serverEventSchema.safeParse(withoutStats).success).toBe(false)
    })

    /**
     * 영속 스키마와의 하한 드리프트 차단 — `progress:studied`의 spells 테스트와 같은 관용구다.
     * 와이어 하한은 `characterSchema`의 대응 필드를 미러한다고 주석이 약속하는데, 리터럴 0을
     * 리터럴 0과 대조하는 테스트는 그 약속을 지키지 못한다. 같은 입력을 양쪽에 통과시켜
     * accept/reject가 일치하는지 본다.
     *
     * `gold`도 같은 약속(`characterSchema.gold` 미러)을 하므로 대상에 포함한다.
     *
     * `hpMax`·`mpMax`는 대상이 아니다 — `characterSchema`에 대응 필드가 없고(compute-on-read),
     * 미러할 출처가 없어 자원 하한 0만 두기 때문이다.
     */
    it.each(['hpCurrent', 'mpCurrent', 'experience', 'level', 'gold'] as const)(
      '%s 하한이 characterSchema와 일치한다 (드리프트 차단)',
      (field) => {
        const persisted = characterSchema.shape[field]
        for (const value of [-1, 0, 1, 2]) {
          const wireAccepts = serverEventSchema.safeParse({ ...validStats, [field]: value }).success
          expect(wireAccepts).toBe(persisted.safeParse(value).success)
        }
      },
    )

    /** 능력치 튜플 형태 드리프트 차단 — spells 테스트와 같은 관용구로 `characterSchema.stats`와 대조한다. */
    it('stats 형태가 characterSchema.stats와 일치한다 (드리프트 차단)', () => {
      const statsField = characterSchema.shape.stats
      const cases: readonly number[][] = [
        [1, 2, 3, 4],
        [1, 2, 3, 4, 5],
        [1, 2, 3, 4, 5, 6],
        [1, 2, 3, 4, 1.5],
        [0, 0, 0, 0, 0],
        [-1, 1, 2, 3, 4],
      ]

      for (const stats of cases) {
        const wireAccepts = serverEventSchema.safeParse({ ...validStats, stats }).success
        expect(wireAccepts).toBe(statsField.safeParse(stats).success)
      }
    })
  })

  it('command 전용 type(debug:echo)을 거부한다', () => {
    expect(serverEventSchema.safeParse({ type: 'debug:echo', text: '핑' }).success).toBe(false)
  })

  it('알 수 없는 discriminator를 거부한다', () => {
    expect(serverEventSchema.safeParse({ type: 'nope' }).success).toBe(false)
  })
})
