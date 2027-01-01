import { z } from 'zod'
import { CHARACTER_NAME_MAX, CHAT_TARGET_MAX, CHAT_TEXT_MAX } from './payloads.js'
import { containsForbiddenChatChars, containsForbiddenNameChars } from './chatText.js'
import { familyNameSchema } from './familyText.js'
import { socialActionSchema } from './socialActions.js'

/**
 * 채팅 이벤트 와이어(chat-channels-and-tell 스펙 D15). events.ts가 800줄 상한에 가까워 accountEvents.ts
 * 선례대로 따로 두고 serverEventSchema에는 이름만 나열해 등록한다.
 *
 * - `chat:said` — 방·전역 채널 발화 통지.
 * - `chat:yellEchoed` — 외침의 인접 방 1홉 익명 전파(D6).
 * - `chat:tellSent`·`chat:told` — 이야기·대답의 발신자 확인과 대상 수신(D8 가림).
 * - `chat:ignoreList`·`chat:ignoreChanged` — 듣기거부 목록 조회와 토글 결과.
 * - `chat:acted` — 감정표현 결과의 시점별 통지(social-actions-and-world-notices §3.2).
 * - `chat:notice` — 전 서버 공지(같은 스펙 §3.2·D10). 종류는 아래 union에 있다.
 *
 * 모두 상태 통지라 correlationId를 싣지 않는다(거부만 error로 상관 키를 반향한다).
 */

// 서버가 전달 전에 정규화한 채팅 본문 — 금지 문자(제어·서식·구분자·보이지 않는 문자)는 계약 위반이다.
function chatTextSchema(field: string) {
  return z
    .string()
    .min(1)
    .max(CHAT_TEXT_MAX)
    .refine((t) => !containsForbiddenChatChars(t), {
      message: `${field}는 제어문자·양방향 서식 문자·줄·문단 구분자·보이지 않는 문자를 담을 수 없다`,
    })
}

// 캐릭터 표시 이름 — 금지 문자와 길이는 생성 이름(checkCharacterName)과 같은 규칙이고, 공백과 결합 문자는 더 느슨하다.
// 생성은 이름 안쪽의 공백과 넷 이상 이어진 결합 문자를 거부하지만, 그 검사가 생기기 전에 만든 이름에는 남아 있을 수
// 있어 여기서는 받는다.
function characterNameSchema(field: string) {
  return z
    .string()
    .min(1)
    .max(CHARACTER_NAME_MAX)
    .refine((n) => !containsForbiddenNameChars(n), {
      message: `${field}은 제어문자·양방향 서식 문자·줄·문단 구분자·보이지 않거나 거의 보이지 않는 문자·짝 없는 서로게이트를 담을 수 없다`,
    })
}

// 채팅 발화 통지 — 방 채널은 ChannelDeliveryContext와 1:1 매핑(speaker→speakerCharacterId로 평탄화, speakerName은
// 그대로). 인바운드 chat:message와 이름을 달리해(said vs message) 방향을 판별한다(D-E). channel은 채널 전달
// 컨텍스트와 동일 열거, text·target 상한은 인바운드 chat 명령과 같은 값을 아웃바운드에도 적용한다.
// speakerName은 서버가 전달 전에 해석한 발화 시점의 표시 이름이다 — 미해석 화자의 발화는 서버가 전달하지
// 않으므로 빈 값은 프로토콜 위반으로 거부한다. 화자가 수신자에게 투명이면(PINVIS, 수신자 PDINVI 없음)
// speakerCharacterId·speakerName을 둘 다 null로 싣는다(#259 D2·D7). 한쪽만 null인 프레임은 신원이 남거나
// 표시가 깨지므로 refine으로 거부한다.
export const chatSaidEventSchema = z
  .strictObject({
    type: z.literal('chat:said'),
    channel: z.enum(['say', 'yell', 'pose', 'broadcast', 'cheer']),
    speakerCharacterId: z.string().min(1).nullable(),
    speakerName: characterNameSchema('chat:said.speakerName').nullable(),
    text: chatTextSchema('chat:said.text'),
    // target도 서버 채팅 핸들러가 전달 전에 normalizeChatText로 정규화하므로 본문과 같은 금지 문자 규칙을 건다.
    target: z
      .string()
      .min(1)
      .max(CHAT_TARGET_MAX)
      .refine((t) => !containsForbiddenChatChars(t), {
        message:
          'chat:said.target은 제어문자·양방향 서식 문자·줄·문단 구분자·보이지 않는 문자를 담을 수 없다',
      })
      .optional(),
  })
  .refine((e) => (e.speakerCharacterId === null) === (e.speakerName === null), {
    path: ['speakerName'],
    message: 'speakerCharacterId·speakerName은 함께 null이거나 함께 문자열이어야 한다',
  })

// 외침 인접 전파 — 발화자 방의 출구가 가리키는 인접 방 점유자에게 화자 없이 본문만 싣는다(D6).
export const chatYellEchoedEventSchema = z.strictObject({
  type: z.literal('chat:yellEchoed'),
  text: chatTextSchema('chat:yellEchoed.text'),
})

// 이야기 발신 확인 — 발신자에게 대상의 표시 이름과 보낸 본문을 돌려준다.
export const chatTellSentEventSchema = z.strictObject({
  type: z.literal('chat:tellSent'),
  targetName: characterNameSchema('chat:tellSent.targetName'),
  text: chatTextSchema('chat:tellSent.text'),
})

// 이야기 수신 — 발신자가 대상에게 투명이면 speakerName을 null로 싣고 클라이언트가 "누군가"로 그린다(D8).
export const chatToldEventSchema = z.strictObject({
  type: z.literal('chat:told'),
  speakerName: characterNameSchema('chat:told.speakerName').nullable(),
  text: chatTextSchema('chat:told.text'),
})

// 듣기거부 목록 — 최근 추가가 앞이다. 빈 목록도 유효하다.
export const chatIgnoreListEventSchema = z.strictObject({
  type: z.literal('chat:ignoreList'),
  names: z.array(characterNameSchema('chat:ignoreList.names')),
})

// 듣기거부 토글 결과 — 목록에 넣었으면 added, 뺐으면 removed.
export const chatIgnoreChangedEventSchema = z.strictObject({
  type: z.literal('chat:ignoreChanged'),
  name: characterNameSchema('chat:ignoreChanged.name'),
  change: z.enum(['added', 'removed']),
})

// 감정표현 결과 — 행위자 방 점유자에게 시점별로 보낸다. 대상 이름은 서버가 방에서 해석한 표시 이름만 싣는다
// (D3). 행위자·플레이어 대상이 수신자에게 투명이면 이름을 null로 싣고, 몬스터 대상 이름은 null이 아니다.
// modifier는 사용자 부사 원문이며, 없으면 클라이언트가 갈래의 기본 부사를 쓴다.
export const chatActedEventSchema = z
  .strictObject({
    type: z.literal('chat:acted'),
    action: socialActionSchema,
    perspective: z.enum(['actor', 'target', 'observer']),
    actorCharacterId: z.string().min(1).nullable(),
    actorName: characterNameSchema('chat:acted.actorName').nullable(),
    target: z
      .discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('player'),
          name: characterNameSchema('chat:acted.target.name').nullable(),
        }),
        z.strictObject({
          kind: z.literal('creature'),
          name: creatureNameSchema('chat:acted.target.name'),
        }),
      ])
      .optional(),
    modifier: chatTextSchema('chat:acted.modifier').optional(),
  })
  .refine((e) => (e.actorCharacterId === null) === (e.actorName === null), {
    path: ['actorName'],
    message: 'actorCharacterId·actorName은 함께 null이거나 함께 문자열이어야 한다',
  })
  .refine((e) => e.perspective !== 'actor' || e.actorName !== null, {
    path: ['actorName'],
    message: 'actor 시점의 chat:acted는 행위자 이름을 실어야 한다',
  })

// 몬스터 표시 이름 — 서버가 CreatureInstance.name을 그대로 싣는다. 채팅 대상 상한과 금지 문자 규칙을 건다.
function creatureNameSchema(field: string) {
  return z
    .string()
    .min(1)
    .max(CHAT_TARGET_MAX)
    .refine((n) => !containsForbiddenChatChars(n), {
      message: `${field}은 제어문자·양방향 서식 문자·줄·문단 구분자·보이지 않는 문자를 담을 수 없다`,
    })
}

// 전 서버 공지 — serverEventSchema가 type 판별 union이라 바깥은 한 variant로 두고, 공지 종류는 notice 안의
// kind 판별 union으로 가른다(토픽 4가 kind를 더해도 바깥 variant·분류표는 그대로다). 문구는 클라이언트가
// 그린다(D10). 공지 주인공 이름은 가리지 않고, PvP 처치자만 수신자별로 가려 null을 싣는다(D19).
export const chatNoticeEventSchema = z.strictObject({
  type: z.literal('chat:notice'),
  notice: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('arrived'),
      name: characterNameSchema('chat:notice.name'),
      // 원본 class_str 13개(0..12) — 직업 표시 이름은 클라이언트가 classLabel로 고른다.
      characterClass: z.number().int().min(0).max(12),
    }),
    z.strictObject({
      kind: z.literal('departed'),
      name: characterNameSchema('chat:notice.name'),
    }),
    z.strictObject({
      kind: z.literal('died'),
      name: characterNameSchema('chat:notice.name'),
      // null이면 자기 사망(DoT·낙상 등) 문구, 아니면 처치자 문구다.
      killer: z
        .discriminatedUnion('kind', [
          z.strictObject({
            kind: z.literal('creature'),
            name: creatureNameSchema('chat:notice.killer.name'),
          }),
          z.strictObject({
            kind: z.literal('player'),
            name: characterNameSchema('chat:notice.killer.name').nullable(),
          }),
        ])
        .nullable(),
    }),
    z.strictObject({
      kind: z.literal('levelUp'),
      name: characterNameSchema('chat:notice.name'),
      level: z.number().int().min(1),
      levelsGained: z.number().int().min(1),
    }),
    z.strictObject({
      kind: z.literal('prestige'),
      name: characterNameSchema('chat:notice.name'),
    }),
    z.strictObject({
      kind: z.literal('statUpgrade'),
      name: characterNameSchema('chat:notice.name'),
    }),
    z.strictObject({
      kind: z.literal('familyJoined'),
      name: characterNameSchema('chat:notice.name'),
      family: familyNameSchema,
    }),
    z.strictObject({
      kind: z.literal('familyLeft'),
      name: characterNameSchema('chat:notice.name'),
      family: familyNameSchema,
    }),
    // 결혼·이혼 성립(marriage-commands §3.5) — command11.c:1214·:1335-1336
    z.strictObject({
      kind: z.literal('married'),
      first: characterNameSchema('chat:notice.first'),
      second: characterNameSchema('chat:notice.second'),
    }),
    z.strictObject({
      kind: z.literal('divorced'),
      first: characterNameSchema('chat:notice.first'),
      second: characterNameSchema('chat:notice.second'),
    }),
    // 선포·취소·수락과 패전(family-war 스펙 §3.4) — special1.c:223·:230·:240, creature.c:511-513
    z.strictObject({
      kind: z.literal('warDeclared'),
      family: familyNameSchema,
      target: familyNameSchema,
    }),
    z.strictObject({ kind: z.literal('warCancelled'), family: familyNameSchema }),
    z.strictObject({ kind: z.literal('warAccepted'), family: familyNameSchema }),
    z.strictObject({ kind: z.literal('warLost'), family: familyNameSchema }),
    // 운영자 공지(essential-admin-commands 스펙 §3.3). 보낸 사람의 이름은 싣지 않는다.
    z.strictObject({
      kind: z.literal('announcement'),
      text: chatTextSchema('chat:notice.text'),
    }),
  ]),
})
