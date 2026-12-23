// 봐(look) 결과 info:result{action:'look'}와 관찰 통지 info:observed의 로그 한 행 문구를 만드는 순수 함수
// (info-look-target 스펙 §3.2·§3.3, 계획 P2·P3·P8). describeInfoEvent는 위임만 한다 — 병렬 토픽이
// describeInfoEvent.ts를 같이 고치므로 봐 문구를 이 파일에 모아 충돌 면을 줄인다.
//
// 원문은 EUC-KR 원본에서 옮겼다(c2 = legacy/muhan/src/command2.c, creature.c consider, room.c display_rom,
// command3.c equip_list). 원문 끝·앞의 `\n`은 뺀다 — 한 행 안의 여러 줄은 `\n`으로 잇고 EventLog가 pre-wrap으로
// 보존한다(info:result는 MULTILINE_EVENT_TYPES).
//
// 이름 뒤 조사는 받침으로 고른다(스펙 §3.2):
// `%I%j "0"` → `은/는`, `%M%j "3"` → `을/를`, `%S%j "2"` → `과/와`, `%S%j "1"` → `이/가`.
import { withJosa } from 'shared/naming'
import { MARRIAGE_TEXT, type ServerEvent } from 'shared/protocol'

import { obscuredRoomLines } from './obscuredRoomText'
import { WEAR_SLOT_ORDER } from './wearSlots'

type LookEvent = Extract<ServerEvent, { type: 'info:result'; action: 'look' }>
type RoomLook = Extract<LookEvent, { kind: 'room' }>
type ItemLook = Extract<LookEvent, { kind: 'item' }>
type CreatureLook = Extract<LookEvent, { kind: 'creature' }>
type ObservedEvent = Extract<ServerEvent, { type: 'info:observed' }>

// ── 방(display_rom, room.c:551-710) ──

// 빈 방 이름의 대체 라벨 — 방 패널(RoomPanel.tsx)·world-view.md와 같은 라벨(계획 P3).
const UNNAMED_ROOM = '이름 없는 곳'
// 출구가 없을 때의 줄 — room.c:565 `[ 출구 : ` + room.c:579 `없음  ]`(`없음` 뒤 공백 둘)을 그대로 잇는다.
const NO_EXITS_LINE = '[ 출구 : 없음  ]'

function describeRoom(event: RoomLook, selfCharacterId: string | null): string {
  const { view } = event
  // room.c:540-546 — 가려진 방은 원문 문구 줄만 그린다(D10).
  if (view.obscured !== undefined) return obscuredRoomLines(view.obscured).join('\n')
  // room.c:553 `== %s ==\n\n` — 이름 줄 뒤 빈 줄.
  const out = [`== ${view.name === '' ? UNNAMED_ROOM : view.name} ==`, '']
  // room.c:560-561 — 설명은 있을 때만.
  if (view.longDesc !== '') out.push(view.longDesc)
  // room.c:565-582 `[ 출구 : a, b ]`.
  out.push(view.exits.length === 0 ? NO_EXITS_LINE : `[ 출구 : ${view.exits.join(', ')} ]`)
  // room.c:635-651 — 관찰자 본인을 뺀 점유자 `{a, b}님이 서 있습니다.`.
  const others = view.occupants.filter((o) => o.characterId !== selfCharacterId)
  if (others.length > 0) out.push(`${others.map((o) => o.name).join(', ')}님이 서 있습니다.`)
  // room.c:670-700 — 몬스터는 개체마다 한 줄(묶음·묘사 문장 없음, 스펙 D1·D2).
  for (const creature of view.creatures) out.push(creature.name)
  // room.c:706-710 `%S%j 놓여져 있습니다.`("1" → 이/가).
  if (view.items.length > 0) {
    out.push(`${withJosa(view.items.map((i) => i.name).join(', '), '이/가')} 놓여져 있습니다.`)
  }
  return out.join('\n')
}

// ── 아이템(c2:121-157) ──

const ITEM_NO_DESCRIPTION = '특별한 점이 없습니다.' // c2:124
const ITEM_GOOD_GLOW = '푸른 광채가 뻗어 나오고 있습니다.' // c2:128
const ITEM_EVIL_GLOW = '붉은 광채가 뻗어 나오고 있습니다.' // c2:130
const ITEM_CONTENTS_PREFIX = '내용물: ' // c2:134, 끝 `.`은 c2:137

/** 무기 종류 문구 — `%I%j "0"`(은/는) 뒤에 붙는다(c2:141-147). */
const WEAPON_CLASS_TEXT: Readonly<Record<NonNullable<ItemLook['weaponClass']>, string>> = {
  sharp: "매우 날카로운 '도'입니다.", // c2:143
  thrust: "매우 공격적인 '검'입니다.", // c2:144
  pole: "날이 바짝 선 '창'입니다.", // c2:145
  blunt: "매우 위력적인 '봉'입니다.", // c2:146
  missile: "매우 강력하게 보이는 '궁'입니다.", // c2:147
}

const CONDITION_TEXT: Readonly<Record<NonNullable<ItemLook['condition']>, string>> = {
  broken: '그것은 부서져 버렸거나 다 써버렸습니다.', // c2:155
  worn: '그것은 곧 부서질것 같습니다.', // c2:157
}

function describeItem(event: ItemLook): string {
  const out = [event.description === '' ? ITEM_NO_DESCRIPTION : event.description]
  if (event.goodGlow) out.push(ITEM_GOOD_GLOW)
  if (event.evilGlow) out.push(ITEM_EVIL_GLOW)
  // c2:136 `if(n)` — 보이는 내용물이 없으면 줄을 생략한다.
  if (event.contents !== null && event.contents.length > 0) {
    out.push(`${ITEM_CONTENTS_PREFIX}${event.contents.join(', ')}.`)
  }
  if (event.weaponClass !== null) {
    out.push(`${withJosa(event.name, '은/는')} ${WEAPON_CLASS_TEXT[event.weaponClass]}`)
  }
  if (event.condition !== null) out.push(CONDITION_TEXT[event.condition])
  return out.join('\n')
}

// ── 생물(c2:162-266, creature.c:668-712, command3.c:637-682) ──

const CREATURE_MIRROR = '당신은 거울을 들고 자신을 봅니다.' // c2:169
const CREATURE_NO_DESCRIPTION = '특별한 것은 보이지 않습니다.' // c2:187·248

/** 부상 문구 — `{그|그녀}` 뒤에 붙는다. */
const WOUND_TEXT: Readonly<Record<NonNullable<CreatureLook['wound']>, string>> = {
  light: '는 가벼운 상처를 입었습니다.', // c2:202·263
  several: '는 여러군데 상처를 입었습니다.', // c2:205
  many: '는 많은 상처를 입었습니다.', // c2:208
  serious: '는 심각한 상처를 입었습니다.', // c2:211
  dying: '는 죽기 직전입니다.', // c2:214
}

/** consider 문구 — `{he}`를 성별 대명사로 바꾼다(creature.c:683-710). */
const CONSIDER_TEXT: Readonly<Record<number, string>> = {
  0: '{he}는 당신과 꼭 맞는 상대입니다!', // creature.c:685
  1: '{he}는 별 무리없이 이길 수 있습니다.', // creature.c:688
  [-1]: '{he}는 운이 좋으면 이길 수 있습니다..', // creature.c:691
  2: '{he}는 별로 힘 안들이고 이길수 있습니다.', // creature.c:694
  [-2]: '{he}는 상대하기 힘들겠는데요?', // creature.c:697
  3: '{he}는 손쉽게 상대할수 있습니다.', // creature.c:700
  [-3]: '당신은 {he}에게 쨉도 안됩니다.', // creature.c:703
  4: '{he}는 한방에 보낼수 있습니다.', // creature.c:706
  [-4]: '{he}는 보자마자 도망가는것이 좋을겁니다.', // creature.c:709
}

/**
 * 장비 줄 `[{label}] {name}` — equip_list(command3.c:637-682) 순서를 WEAR_SLOT_ORDER 표로 따른다(orderEquipped
 * 선례). 라벨의 대괄호 안 정렬 공백은 뺀다(wearSlots.ts 머리 주석). 표에 없는 slot은 걸리지 않아 빠진다.
 */
function describeEquipment(equipment: CreatureLook['equipment']): string[] {
  return WEAR_SLOT_ORDER.flatMap(({ slot, label }) =>
    equipment.filter((entry) => entry.slot === slot).map((entry) => `[${label}] ${entry.name}`),
  )
}

function describeCreature(event: CreatureLook): string {
  const he = event.male ? '그' : '그녀'
  // c2:169 거울 / c2:174·238 `당신은 %M%j 봅니다.`("3" → 을/를).
  const out = [event.mirror ? CREATURE_MIRROR : `당신은 ${withJosa(event.name, '을/를')} 봅니다.`]
  // c2:178·240 — 기혼자 줄은 첫 줄 바로 뒤다. 미혼과 몬스터는 spouse가 없다.
  if (event.spouse !== undefined) out.push(MARRIAGE_TEXT.spouseLine(he, event.spouse))
  if (event.subject === 'monster') {
    // c2:185·187
    out.push(event.description === '' ? CREATURE_NO_DESCRIPTION : event.description)
  } else {
    // c2:190·251 `%s는 %s서 있습니다.`
    out.push(`${he}는 ${event.description}서 있습니다.`)
  }
  // c2:194-199 `%s에게서 ` + `붉은 광채`|`푸른 광채` + `가 뻗어 나오고 있습니다.`
  if (event.glow !== null) {
    out.push(`${he}에게서 ${event.glow === 'red' ? '붉은' : '푸른'} 광채가 뻗어 나오고 있습니다.`)
  }
  if (event.wound !== null) out.push(`${he}${WOUND_TEXT[event.wound]}`)
  // c2:217
  if (event.angry) out.push(`${he}는 당신에게 매우 화가 난것 같습니다.`)
  if (event.fighting !== null) {
    out.push(
      'you' in event.fighting
        ? `${he}는 당신과 싸우고 있습니다.` // c2:221
        : `${he}는 ${withJosa(event.fighting.name, '과/와')} 싸우고 있습니다.`, // c2:224 `%S%j "2"`
    )
  }
  if (event.consider !== null) {
    const template = CONSIDER_TEXT[event.consider]
    if (template !== undefined) out.push(template.replace('{he}', he))
  }
  out.push(...describeEquipment(event.equipment))
  return out.join('\n')
}

// ── 관찰 통지(c2:171·176·239) ──

// 가려진 대상의 표시 — 원본 crt_str(misc.c:138-140)이 투명 플레이어를 PDINVI 없는 수신자에게 찍는 문자열.
const HIDDEN_TARGET = '누군가'

function describeObserved(event: ObservedEvent): string {
  // c2:171 `%M%j 거울을 들고 자신을 바라 봅니다.`("1" → 이/가).
  if (event.mirror) return `${withJosa(event.actor, '이/가')} 거울을 들고 자신을 바라 봅니다.`
  // c2:176·239 `%M%j %M%j 봅니다.`("1" → 이/가, "3" → 을/를). target null은 수신자에게 투명한 대상이다.
  return `${withJosa(event.actor, '이/가')} ${withJosa(event.target ?? HIDDEN_TARGET, '을/를')} 봅니다.`
}

/**
 * 봐 결과·관찰 통지 한 행의 표시 문자열. undefined면 봐 이벤트가 아니다(호출자가 다른 규칙으로 그린다).
 * selfCharacterId는 방 결과의 점유자 줄에서 관찰자 본인을 빼는 데 쓴다(null이면 아무도 빼지 않는다).
 */
export function describeLookEvent(
  event: ServerEvent,
  selfCharacterId: string | null = null,
): string | undefined {
  if (event.type === 'info:observed') return describeObserved(event)
  if (event.type !== 'info:result' || event.action !== 'look') return undefined
  if (event.kind === 'room') return describeRoom(event, selfCharacterId)
  if (event.kind === 'item') return describeItem(event)
  return describeCreature(event)
}
