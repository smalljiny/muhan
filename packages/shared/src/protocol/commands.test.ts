import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import {
  CHAT_TARGET_MAX,
  CHAT_TEXT_MAX,
  COMMAND_ID_MAX,
  COMMAND_ORDINAL_MAX,
  COMMAND_TARGET_MAX,
} from './payloads.js'

describe('clientCommandSchema (client→server 봉투)', () => {
  describe('system:ready', () => {
    it('protocolVersion(정수)이 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'system:ready', protocolVersion: 1 })
      expect(parsed.success).toBe(true)
    })

    it('protocolVersion이 정수가 아니면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'system:ready', protocolVersion: 1.5 }).success,
      ).toBe(false)
    })

    it('protocolVersion이 없으면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'system:ready' }).success).toBe(false)
    })
  })

  describe('debug:echo', () => {
    it('text만 있으면 통과한다 (id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'debug:echo', text: '핑' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'debug:echo') {
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('text + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'debug:echo', text: '핑', id: 'c1' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'debug:echo') {
        expect(parsed.data.id).toBe('c1')
      }
    })

    it('text가 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'debug:echo', text: '' }).success).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (재사용 후에도 strict 유지)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'debug:echo', text: '핑', extra: true }).success,
      ).toBe(false)
    })
  })

  describe('session:reply', () => {
    it('promptId + value가 있으면 통과한다 (id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'session:reply',
        promptId: 'p1',
        value: '1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:reply') {
        expect(parsed.data.promptId).toBe('p1')
        expect(parsed.data.value).toBe('1')
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('promptId + value + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'session:reply',
        promptId: 'p1',
        value: '1',
        id: 'c7',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:reply') {
        expect(parsed.data.id).toBe('c7')
      }
    })

    it('promptId가 빈 문자열이면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'session:reply', promptId: '', value: '1' }).success,
      ).toBe(false)
    })

    it('value가 빈 문자열이면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'session:reply', promptId: 'p1', value: '' }).success,
      ).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'session:reply',
          promptId: 'p1',
          value: '1',
          extra: true,
        }).success,
      ).toBe(false)
    })
  })

  describe('session:selectCharacter', () => {
    it('characterId가 있으면 통과한다 (id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'session:selectCharacter',
        characterId: 'char-1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:selectCharacter') {
        expect(parsed.data.characterId).toBe('char-1')
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('characterId + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'session:selectCharacter',
        characterId: 'char-1',
        id: 'c8',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'session:selectCharacter') {
        expect(parsed.data.id).toBe('c8')
      }
    })

    it('characterId가 빈 문자열이면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'session:selectCharacter', characterId: '' }).success,
      ).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'session:selectCharacter',
          characterId: 'char-1',
          extra: true,
        }).success,
      ).toBe(false)
    })
  })

  describe('chat:message', () => {
    it('channel + text가 있으면 통과한다 (id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'chat:message',
        channel: 'say',
        text: '안녕',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'chat:message') {
        expect(parsed.data.channel).toBe('say')
        expect(parsed.data.text).toBe('안녕')
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('channel + text + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'chat:message',
        channel: 'say',
        text: '방송',
        id: 'c3',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'chat:message') {
        expect(parsed.data.id).toBe('c3')
      }
    })

    it('yell channel도 통과한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'chat:message', channel: 'yell', text: '외침' })
          .success,
      ).toBe(true)
    })

    it('channel 미허용값을 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'chat:message', channel: 'gtalk', text: '안녕' })
          .success,
      ).toBe(false)
    })

    it('text가 누락되면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'chat:message', channel: 'say' }).success).toBe(
        false,
      )
    })

    it('text가 빈 문자열이면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'chat:message', channel: 'say', text: '' }).success,
      ).toBe(false)
    })

    it('text가 상한(512)을 넘으면 거부한다 (전파 대상 필드 DoS floor)', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'chat:message',
          channel: 'say',
          text: 'ㄱ'.repeat(513),
        }).success,
      ).toBe(false)
      // 상한 이내는 통과한다(경계값).
      expect(
        clientCommandSchema.safeParse({
          type: 'chat:message',
          channel: 'say',
          text: 'ㄱ'.repeat(512),
        }).success,
      ).toBe(true)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'chat:message',
          channel: 'say',
          text: '안녕',
          extra: true,
        }).success,
      ).toBe(false)
    })
  })

  describe('chat:action', () => {
    // 원본 순서 40개를 한눈에 대조하도록 줄당 10개로 둔다.
    // prettier-ignore
    const VERBS = [
      '보아', '감정표현', '노려봐', '끄덕', '응', '아니', '감', '감사', '미소', '청혼',
      '떨어', '해', '하품', '웃어', '미안', '악수', '하이파이브', '박수', '흡연', '담배',
      '절', '찔러', '춤', '노래', '울어', '달래', '당황', '생각', '부끄러', '놀려',
      '설레', '잘가', '바이', '안녕', '뽀뽀', '윙크', '구걸', '구박', '안아', '껴안아',
    ]

    it.each(VERBS)('정규 동사 %s만 실어도 통과한다', (action) => {
      expect(clientCommandSchema.safeParse({ type: 'chat:action', action }).success).toBe(true)
    })

    it('action + target + ordinal + text + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'chat:action',
        action: '찔러',
        target: '고블린',
        ordinal: 2,
        text: '살짝',
        id: 'c4',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'chat:action') {
        expect(parsed.data.target).toBe('고블린')
        expect(parsed.data.ordinal).toBe(2)
        expect(parsed.data.text).toBe('살짝')
        expect(parsed.data.id).toBe('c4')
      }
    })

    it('허용 목록 밖 동사를 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'chat:action', action: '춤춰' }).success).toBe(
        false,
      )
    })

    it('ordinal만 있고 target이 없으면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'chat:action', action: '찔러', ordinal: 2 }).success,
      ).toBe(false)
    })

    it.each([0, 1.5])('ordinal이 %s이면 거부한다', (ordinal) => {
      expect(
        clientCommandSchema.safeParse({
          type: 'chat:action',
          action: '찔러',
          target: '고블린',
          ordinal,
        }).success,
      ).toBe(false)
    })

    it('target·text가 상한을 넘으면 거부한다 (DoS floor)', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'chat:action',
          action: '웃어',
          target: 'ㄱ'.repeat(CHAT_TARGET_MAX + 1),
        }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({
          type: 'chat:action',
          action: '웃어',
          text: 'ㄱ'.repeat(CHAT_TEXT_MAX + 1),
        }).success,
      ).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'chat:action', action: '웃어', extra: true }).success,
      ).toBe(false)
    })

    it('삭제된 chat:emote를 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'chat:emote', emote: '웃음' }).success).toBe(
        false,
      )
    })
  })

  describe('world:move', () => {
    it('direction이 있으면 통과한다 (id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'world:move', direction: '북' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:move') {
        expect(parsed.data.direction).toBe('북')
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('direction + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'world:move',
        direction: '남',
        id: 'c5',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:move') {
        expect(parsed.data.id).toBe('c5')
      }
    })

    it('direction이 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'world:move', direction: '' }).success).toBe(
        false,
      )
    })

    it('direction이 상한(32)을 넘으면 거부한다 (입력 위생)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'world:move', direction: 'ㄱ'.repeat(33) }).success,
      ).toBe(false)
      // 상한 이내는 통과한다(경계값).
      expect(
        clientCommandSchema.safeParse({ type: 'world:move', direction: 'ㄱ'.repeat(32) }).success,
      ).toBe(true)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'world:move', direction: '북', extra: true }).success,
      ).toBe(false)
    })
  })

  describe('world:hide', () => {
    it('id 없이도 통과한다 (인자 없는 명령)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'world:hide' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:hide') {
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('상관 키 id를 싣고 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'world:hide', id: 'x' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'world:hide') {
        expect(parsed.data.id).toBe('x')
      }
    })

    it('대상 인자(target)를 거부한다 (물건 숨기기는 world:hideItem)', () => {
      expect(clientCommandSchema.safeParse({ type: 'world:hide', target: '검' }).success).toBe(
        false,
      )
    })
  })

  describe('progress:train', () => {
    it('id 없이도 통과한다 (인자 없는 명령)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'progress:train' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:train') {
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('id가 있으면 통과하고 상관 키를 보존한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'progress:train', id: 't1' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:train') {
        expect(parsed.data.id).toBe('t1')
      }
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(clientCommandSchema.safeParse({ type: 'progress:train', extra: true }).success).toBe(
        false,
      )
    })

    it('id가 문자열이 아니면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'progress:train', id: 42 }).success).toBe(false)
    })
  })

  describe('progress:study', () => {
    it('target만 있으면 통과한다 (ordinal·id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'progress:study', target: '비법서' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:study') {
        expect(parsed.data.target).toBe('비법서')
        expect(parsed.data.ordinal).toBeUndefined()
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('target + ordinal + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'progress:study',
        target: '비법서',
        ordinal: 2,
        id: 's1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:study') {
        expect(parsed.data.ordinal).toBe(2)
        expect(parsed.data.id).toBe('s1')
      }
    })

    it('target이 누락되면 거부한다 (인자 필수 — progress:train과 다르다)', () => {
      expect(clientCommandSchema.safeParse({ type: 'progress:study' }).success).toBe(false)
    })

    it('target이 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'progress:study', target: '' }).success).toBe(
        false,
      )
    })

    it('target이 상한(32)을 넘으면 거부한다 (world:move.direction 선례의 입력 위생)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: 'ㄱ'.repeat(33) }).success,
      ).toBe(false)
      // 상한 이내는 통과한다(경계값).
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: 'ㄱ'.repeat(32) }).success,
      ).toBe(true)
    })

    // 서수 하한 1이 리졸버의 ordinal 0 갈래를 라이브에서 도달 불가로 만든다
    // (server/src/items/carriedTargetResolver.ts 헤더의 반대편 기록 참조).
    it('ordinal 0을 거부한다 (하한 1 — 리졸버 0 갈래 차단)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: '비법서', ordinal: 0 })
          .success,
      ).toBe(false)
      // 하한 경계는 통과한다.
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: '비법서', ordinal: 1 })
          .success,
      ).toBe(true)
    })

    it('ordinal이 상한(99)을 넘거나 정수가 아니면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: '비법서', ordinal: 100 })
          .success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: '비법서', ordinal: 1.5 })
          .success,
      ).toBe(false)
      // 상한 경계는 통과한다.
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: '비법서', ordinal: 99 })
          .success,
      ).toBe(true)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'progress:study', target: '비법서', extra: true })
          .success,
      ).toBe(false)
    })
  })

  describe('progress:teach', () => {
    /** 전수 명령의 최소 유효 payload. 각 케이스가 필요한 필드만 덮어쓴다. */
    const validTeach = { type: 'progress:teach', target: '홍길동', spell: '화염구' }

    it('target·spell만 있으면 통과한다 (ordinal·id 생략)', () => {
      const parsed = clientCommandSchema.safeParse(validTeach)
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:teach') {
        expect(parsed.data.target).toBe('홍길동')
        expect(parsed.data.spell).toBe('화염구')
        expect(parsed.data.ordinal).toBeUndefined()
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('ordinal·id 선택 필드가 있어도 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({ ...validTeach, ordinal: 2, id: 't1' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:teach') {
        expect(parsed.data.ordinal).toBe(2)
        expect(parsed.data.id).toBe('t1')
      }
    })

    it('경계값은 통과한다 (target·spell 길이 32, ordinal 1·99)', () => {
      const boundaries = [
        { target: 'ㄱ'.repeat(32) },
        { spell: 'ㄱ'.repeat(32) },
        { ordinal: 1 },
        { ordinal: 99 },
      ]
      for (const patch of boundaries) {
        expect(clientCommandSchema.safeParse({ ...validTeach, ...patch }).success).toBe(true)
      }
    })

    // 거부 케이스는 형식이 같아 표로 묶는다. 상한 32는 COMMAND_TARGET_MAX, 서수 상한 99는
    // COMMAND_ORDINAL_MAX다(payloads.ts 단일 출처).
    it.each([
      ['target 빈 문자열', { target: '' }],
      ['spell 빈 문자열', { spell: '' }],
      ['target 상한(32) 초과', { target: 'ㄱ'.repeat(33) }],
      ['spell 상한(32) 초과', { spell: 'ㄱ'.repeat(33) }],
      ['ordinal 0', { ordinal: 0 }],
      ['ordinal 상한(99) 초과', { ordinal: 100 }],
      ['ordinal 비정수', { ordinal: 1.5 }],
      ['알 수 없는 키', { extra: true }],
    ])('%s이면 거부한다', (_label, patch) => {
      expect(clientCommandSchema.safeParse({ ...validTeach, ...patch }).success).toBe(false)
    })

    it('target·spell 중 하나라도 빠지면 거부한다 (인자 필수)', () => {
      const { target: _target, ...withoutTarget } = validTeach
      const { spell: _spell, ...withoutSpell } = validTeach
      expect(clientCommandSchema.safeParse(withoutTarget).success).toBe(false)
      expect(clientCommandSchema.safeParse(withoutSpell).success).toBe(false)
    })
  })

  describe('combat:attack', () => {
    it('target만 있으면 통과한다 (ordinal·id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'combat:attack') {
        expect(parsed.data.target).toBe('고블린')
        expect(parsed.data.ordinal).toBeUndefined()
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('target + ordinal + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'combat:attack',
        target: '고블린',
        ordinal: 2,
        id: 'a1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'combat:attack') {
        expect(parsed.data.ordinal).toBe(2)
        expect(parsed.data.id).toBe('a1')
      }
    })

    it('target이 누락되면 거부한다 (대상 지목 필수)', () => {
      expect(clientCommandSchema.safeParse({ type: 'combat:attack' }).success).toBe(false)
    })

    it('target이 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'combat:attack', target: '' }).success).toBe(
        false,
      )
      // 하한 경계값 — 1자는 통과한다(접두 매칭이라 짧은 지목도 유효한 입력이다).
      expect(clientCommandSchema.safeParse({ type: 'combat:attack', target: '곰' }).success).toBe(
        true,
      )
    })

    it('target이 상한(32)을 넘으면 거부한다 (world:move.direction 선례의 입력 위생)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: 'ㄱ'.repeat(33) }).success,
      ).toBe(false)
      // 상한 이내는 통과한다(경계값).
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: 'ㄱ'.repeat(32) }).success,
      ).toBe(true)
    })

    // targetOrdinalPayloadSchema를 spread하지 않은 결과가 여기서 드러난다 — 그 블록의 ordinal은
    // 하한이 없어 0·음수를 통과시킨다(progress:study 선례와 같은 근거).
    it('ordinal 0·음수를 거부한다 (하한 1)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린', ordinal: 0 })
          .success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린', ordinal: -1 })
          .success,
      ).toBe(false)
      // 하한 경계는 통과한다.
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린', ordinal: 1 })
          .success,
      ).toBe(true)
    })

    it('ordinal이 상한(99)을 넘거나 정수가 아니면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린', ordinal: 100 })
          .success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린', ordinal: 1.5 })
          .success,
      ).toBe(false)
      // 상한 경계는 통과한다.
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린', ordinal: 99 })
          .success,
      ).toBe(true)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', target: '고블린', extra: true })
          .success,
      ).toBe(false)
    })

    // instanceId 지목 — 버튼이 방 개체를 정확히 지목하는 경로. target·instanceId 중 정확히 하나만 허용한다.
    it('instanceId만 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'combat:attack', instanceId: '64:c0' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'combat:attack') {
        expect(parsed.data.instanceId).toBe('64:c0')
        expect(parsed.data.target).toBeUndefined()
      }
    })

    it('target·instanceId가 둘 다 없으면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'combat:attack', id: 'a1' }).success).toBe(false)
    })

    it('target·instanceId가 둘 다 있으면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'combat:attack',
          target: '고블린',
          instanceId: '64:c0',
        }).success,
      ).toBe(false)
    })

    it('instanceId와 ordinal을 함께 보내면 거부한다 (ordinal은 target이 있을 때만)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', instanceId: '64:c0', ordinal: 1 })
          .success,
      ).toBe(false)
    })

    it('instanceId가 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'combat:attack', instanceId: '' }).success).toBe(
        false,
      )
    })

    it(`instanceId 길이 상한(${COMMAND_ID_MAX})은 통과하고 넘으면 거부한다`, () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'combat:attack',
          instanceId: 'x'.repeat(COMMAND_ID_MAX),
        }).success,
      ).toBe(true)
      expect(
        clientCommandSchema.safeParse({
          type: 'combat:attack',
          instanceId: 'x'.repeat(COMMAND_ID_MAX + 1),
        }).success,
      ).toBe(false)
    })

    it('instanceId 지목에서도 알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'combat:attack', instanceId: '64:c0', extra: true })
          .success,
      ).toBe(false)
    })
  })

  // 줍기 명령 — progress:study와 같은 "대상 + 서수" 패턴(targetOrdinalPayloadSchema spread)이다.
  describe('item:get', () => {
    it('target만 있으면 통과한다 (ordinal·id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'item:get', target: '돈' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'item:get') {
        expect(parsed.data.target).toBe('돈')
        expect(parsed.data.ordinal).toBeUndefined()
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('target + ordinal + id가 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'item:get',
        target: '돈',
        ordinal: 2,
        id: 'g1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'item:get') {
        expect(parsed.data.ordinal).toBe(2)
        expect(parsed.data.id).toBe('g1')
      }
    })

    it('target이 누락되면 거부한다 (대상 지목 필수)', () => {
      expect(clientCommandSchema.safeParse({ type: 'item:get' }).success).toBe(false)
    })

    it('target이 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'item:get', target: '' }).success).toBe(false)
      // 하한 경계값 — 1자는 통과한다.
      expect(clientCommandSchema.safeParse({ type: 'item:get', target: '돈' }).success).toBe(true)
    })

    it('target이 상한(32)을 넘으면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: 'ㄱ'.repeat(33) }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: 'ㄱ'.repeat(32) }).success,
      ).toBe(true)
    })

    it('ordinal 0·음수·소수를 거부하고 1은 통과시킨다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: '돈', ordinal: 0 }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: '돈', ordinal: -1 }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: '돈', ordinal: 1.5 }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: '돈', ordinal: 1 }).success,
      ).toBe(true)
    })

    it('id가 문자열이 아니면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'item:get', target: '돈', id: 1 }).success).toBe(
        false,
      )
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: '돈', extra: true }).success,
      ).toBe(false)
    })

    // instanceId 지목 — 버튼이 방 바닥 아이템을 정확히 지목하는 경로(combat:attack과 같은 매트릭스).
    it('instanceId만 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'item:get', instanceId: '1:i0' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'item:get') {
        expect(parsed.data.instanceId).toBe('1:i0')
        expect(parsed.data.target).toBeUndefined()
      }
    })

    it('target·instanceId가 둘 다 없으면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'item:get', id: 'g1' }).success).toBe(false)
    })

    it('target·instanceId가 둘 다 있으면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', target: '돈', instanceId: '1:i0' })
          .success,
      ).toBe(false)
    })

    it('instanceId와 ordinal을 함께 보내면 거부한다 (ordinal은 target이 있을 때만)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', instanceId: '1:i0', ordinal: 1 }).success,
      ).toBe(false)
    })

    it('instanceId가 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'item:get', instanceId: '' }).success).toBe(
        false,
      )
    })

    it(`instanceId 길이 상한(${COMMAND_ID_MAX})은 통과하고 넘으면 거부한다`, () => {
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', instanceId: 'x'.repeat(COMMAND_ID_MAX) })
          .success,
      ).toBe(true)
      expect(
        clientCommandSchema.safeParse({
          type: 'item:get',
          instanceId: 'x'.repeat(COMMAND_ID_MAX + 1),
        }).success,
      ).toBe(false)
    })

    it('instanceId 지목에서도 알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'item:get', instanceId: '1:i0', extra: true })
          .success,
      ).toBe(false)
    })
  })

  describe('inventory:list', () => {
    it('id 없이도 통과한다 (인자 없는 명령)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'inventory:list' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'inventory:list') {
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('id가 있으면 통과하고 상관 키를 보존한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'inventory:list', id: 'i1' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'inventory:list') {
        expect(parsed.data.id).toBe('i1')
      }
    })

    it('id가 문자열이 아니면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'inventory:list', id: 1 }).success).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(clientCommandSchema.safeParse({ type: 'inventory:list', target: '검' }).success).toBe(
        false,
      )
    })
  })

  describe('combat:flee', () => {
    it('id 없이도 통과한다 (인자 없는 명령)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'combat:flee' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'combat:flee') {
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('id가 있으면 통과하고 상관 키를 보존한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'combat:flee', id: 'f1' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'combat:flee') {
        expect(parsed.data.id).toBe('f1')
      }
    })

    it('id가 문자열이 아니면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'combat:flee', id: 1 }).success).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(clientCommandSchema.safeParse({ type: 'combat:flee', target: '북' }).success).toBe(
        false,
      )
    })
  })

  describe('combat:upDmg', () => {
    it('id 없이도 통과한다 (인자 없는 명령)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'combat:upDmg' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'combat:upDmg') {
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('id가 있으면 통과하고 상관 키를 보존한다', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'combat:upDmg', id: 'x' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'combat:upDmg') {
        expect(parsed.data.id).toBe('x')
      }
    })

    it('id가 문자열이 아니면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'combat:upDmg', id: 1 }).success).toBe(false)
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'combat:upDmg', target: '고블린' }).success,
      ).toBe(false)
    })
  })

  describe('progress:cast', () => {
    it('spell만 있으면 통과한다 (자기대상, id 생략)', () => {
      const parsed = clientCommandSchema.safeParse({ type: 'progress:cast', spell: '화염' })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:cast') {
        expect(parsed.data.spell).toBe('화염')
        expect(parsed.data.target).toBeUndefined()
        expect(parsed.data.ordinal).toBeUndefined()
        expect(parsed.data.id).toBeUndefined()
      }
    })

    it('spell + target이 있으면 통과한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'progress:cast',
        spell: '화염',
        target: '고블린',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:cast') {
        expect(parsed.data.target).toBe('고블린')
      }
    })

    it('spell + target + ordinal + id가 있으면 통과하고 값을 보존한다', () => {
      const parsed = clientCommandSchema.safeParse({
        type: 'progress:cast',
        spell: '화염',
        target: '고블린',
        ordinal: 2,
        id: 'k1',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.type === 'progress:cast') {
        expect(parsed.data.ordinal).toBe(2)
        expect(parsed.data.id).toBe('k1')
      }
    })

    it('target 없이 ordinal만 있으면 거부한다 (ordinal은 target이 있을 때만)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'progress:cast', spell: '화염', ordinal: 1 }).success,
      ).toBe(false)
    })

    it('spell이 누락되거나 빈 문자열이면 거부한다', () => {
      expect(clientCommandSchema.safeParse({ type: 'progress:cast' }).success).toBe(false)
      expect(clientCommandSchema.safeParse({ type: 'progress:cast', spell: '' }).success).toBe(
        false,
      )
    })

    it('spell이 상한(COMMAND_TARGET_MAX)을 넘으면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({
          type: 'progress:cast',
          spell: 'ㄱ'.repeat(COMMAND_TARGET_MAX + 1),
        }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({
          type: 'progress:cast',
          spell: 'ㄱ'.repeat(COMMAND_TARGET_MAX),
        }).success,
      ).toBe(true)
    })

    it('target이 빈 문자열이거나 상한을 넘으면 거부한다', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'progress:cast', spell: '화염', target: '' }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({
          type: 'progress:cast',
          spell: '화염',
          target: 'ㄱ'.repeat(COMMAND_TARGET_MAX + 1),
        }).success,
      ).toBe(false)
      expect(
        clientCommandSchema.safeParse({
          type: 'progress:cast',
          spell: '화염',
          target: 'ㄱ'.repeat(COMMAND_TARGET_MAX),
        }).success,
      ).toBe(true)
    })

    it('ordinal 0·소수·상한 초과를 거부한다', () => {
      const base = { type: 'progress:cast', spell: '화염', target: '고블린' }
      expect(clientCommandSchema.safeParse({ ...base, ordinal: 0 }).success).toBe(false)
      expect(clientCommandSchema.safeParse({ ...base, ordinal: 1.5 }).success).toBe(false)
      expect(
        clientCommandSchema.safeParse({ ...base, ordinal: COMMAND_ORDINAL_MAX + 1 }).success,
      ).toBe(false)
      expect(clientCommandSchema.safeParse({ ...base, ordinal: COMMAND_ORDINAL_MAX }).success).toBe(
        true,
      )
    })

    it('알 수 없는 키를 거부한다 (strict)', () => {
      expect(
        clientCommandSchema.safeParse({ type: 'progress:cast', spell: '화염', extra: true })
          .success,
      ).toBe(false)
    })

    describe('대상 필드 — target·instanceId·characterId 중 최대 하나', () => {
      const base = { type: 'progress:cast', spell: '화염' } as const

      it('instanceId 하나만 실은 시전을 통과시키고 값을 보존한다', () => {
        const parsed = clientCommandSchema.safeParse({ ...base, instanceId: 'c-1' })
        expect(parsed.success).toBe(true)
        if (parsed.success && parsed.data.type === 'progress:cast') {
          expect(parsed.data.instanceId).toBe('c-1')
        }
      })

      it('characterId 하나만 실은 시전을 통과시키고 값을 보존한다', () => {
        const parsed = clientCommandSchema.safeParse({ ...base, characterId: 'ch-1' })
        expect(parsed.success).toBe(true)
        if (parsed.success && parsed.data.type === 'progress:cast') {
          expect(parsed.data.characterId).toBe('ch-1')
        }
      })

      it('대상 필드가 없거나 target 하나만 있으면 통과한다', () => {
        expect(clientCommandSchema.safeParse(base).success).toBe(true)
        expect(clientCommandSchema.safeParse({ ...base, target: '고블린' }).success).toBe(true)
      })

      it('두 개 이상을 동시에 실으면 거부한다 (세 조합 전부와 셋 모두)', () => {
        const combos = [
          { target: '고블린', instanceId: 'c-1' },
          { target: '고블린', characterId: 'ch-1' },
          { instanceId: 'c-1', characterId: 'ch-1' },
          { target: '고블린', instanceId: 'c-1', characterId: 'ch-1' },
        ]
        for (const combo of combos) {
          expect(clientCommandSchema.safeParse({ ...base, ...combo }).success).toBe(false)
        }
      })

      it('id 지목에 ordinal을 함께 실으면 거부한다', () => {
        expect(
          clientCommandSchema.safeParse({ ...base, instanceId: 'c-1', ordinal: 1 }).success,
        ).toBe(false)
        expect(
          clientCommandSchema.safeParse({ ...base, characterId: 'ch-1', ordinal: 1 }).success,
        ).toBe(false)
      })

      it(`id 빈 문자열과 길이 상한(${COMMAND_ID_MAX}) 초과를 거부하고 상한은 통과한다`, () => {
        for (const field of ['instanceId', 'characterId'] as const) {
          expect(clientCommandSchema.safeParse({ ...base, [field]: '' }).success).toBe(false)
          expect(
            clientCommandSchema.safeParse({ ...base, [field]: 'x'.repeat(COMMAND_ID_MAX + 1) })
              .success,
          ).toBe(false)
          expect(
            clientCommandSchema.safeParse({ ...base, [field]: 'x'.repeat(COMMAND_ID_MAX) }).success,
          ).toBe(true)
        }
      })
    })
  })

  it('event 전용 type(system:hello)을 거부한다', () => {
    expect(
      clientCommandSchema.safeParse({ type: 'system:hello', protocolVersion: 1 }).success,
    ).toBe(false)
  })

  it('알 수 없는 discriminator를 거부한다', () => {
    expect(clientCommandSchema.safeParse({ type: 'nope' }).success).toBe(false)
  })
})
