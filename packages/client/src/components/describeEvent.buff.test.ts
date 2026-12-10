import { describe, expect, it } from 'vitest'
import type { BuffEffectKind, ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'

/**
 * 버프 시전 프로토콜(v24, #229) 문구 — 이 파일은 `describeEvent.test.ts`(771줄)를 손대지 않고 둔다(PD16).
 * 기대 문자열은 오라클(legacy/muhan/src magic2~7.c) 버프 14종 CAST 분기 출력 원문에 변환 규칙(PD12)을 적용한
 * 값이다 — `\n` 조각은 앞뒤 공백을 다듬어 공백 하나로 잇고, `%M`은 이름, 이름 바로 뒤 조사 `이`는 `이(가)`로
 * 병기한다. 이중 공백·오타·부양술 "걸 수 없습니다"·끝 "."은 원문 그대로다.
 * - magic:received·magic:buffReceived의 actor가 null이면(시전자가 수신자에게 투명, D20) 주어를 `누군가가`로 쓴다.
 * - RPMEXT 줄(extended)은 A형(발광·수호진·성현진·은둔법·은둔감지술·주문감지술)이면 본문 앞, B형이면 본문 뒤다.
 */

type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>
type BuffedEvent = Extract<MagicCastEvent, { outcome: 'buffed' }>
type OtherBuffKind = Exclude<BuffEffectKind, 'light'>

const ACTOR = { characterId: 'c2', name: '무한도사' }
const TARGET_NAME = '가람'

const SPELL_NAME: Record<BuffEffectKind, string> = {
  light: '발광',
  protection: '수호진',
  bless: '성현진',
  invisibility: '은둔법',
  detectInvisible: '은둔감지술',
  detectMagic: '주문감지술',
  levitate: '부양술',
  resistFire: '방열진',
  fly: '비상술',
  resistMagic: '보마진',
  knowAlignment: '선악감지',
  resistCold: '방한진',
  breatheWater: '수생술',
  earthShield: '지방호',
}

function buffedSelf(effect: BuffEffectKind, extended = false): BuffedEvent {
  return {
    type: 'magic:cast',
    outcome: 'buffed',
    spellName: SPELL_NAME[effect],
    target: { kind: 'self' },
    effect,
    extended,
  }
}

function buffedOther(effect: OtherBuffKind, extended = false): BuffedEvent {
  return {
    type: 'magic:cast',
    outcome: 'buffed',
    spellName: SPELL_NAME[effect],
    target: { kind: 'player', name: TARGET_NAME },
    effect,
    extended,
  }
}

function buffReceived(effect: OtherBuffKind, actor: typeof ACTOR | null): ServerEvent {
  return { type: 'magic:buffReceived', actor, spellName: SPELL_NAME[effect], effect }
}

function buffObserved(effect: BuffEffectKind, target: BuffedEvent['target']): ServerEvent {
  return { type: 'magic:buffObserved', actor: ACTOR, spellName: SPELL_NAME[effect], effect, target }
}

function received(actor: typeof ACTOR | null): ServerEvent {
  return {
    type: 'magic:received',
    actor,
    spellName: '회복',
    effect: { kind: 'heal', amount: 12 },
  }
}

// 본인 자기 시전 본문(A.1 본인 열).
const SELF_CASTER: Record<BuffEffectKind, string> = {
  light: '당신의 왼손에 발광 주문을 걸었습니다. 왼손에서 황금빛이 뿜어져 나와 주위를 밝혀 줍니다.',
  protection:
    '두손으로 인을 맺은 뒤 수호진의 주문을 외웁니다. 빛의 수호령들이 당신 주위를 둘러싸며 방어의 진을 형성했습니다.',
  bless:
    '당신은 조용히 눈을 감으며 성현주를 외웁니다. 성현주를 외우자 머리에서 삼매광이 뿜어져 나와 성스런 기운이 몸을 휘감습니다.',
  invisibility:
    '당신은 소명부를 삼키면서 은둔법의 주문을 외웁니다. 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
  detectInvisible:
    '당신은 버들잎을 두눈에 비비며 은둔감지술의 주문을 외웁니다. 두눈에 푸른광안이 떠오르며 숨어있는 자들을 볼수 있게되었습니다.',
  detectMagic:
    '당신은 됴화잎을 눈에 비비며 주문감지술을 외웁니다. 당신의 눈에서 은빛광안이 떠오르며 주술에 관한 안목이 넓어졌습니다.',
  levitate: '당신은 기공을 모으며 부양술의 주문을 외우자 몸이 살짝 떠오릅니다.',
  resistFire:
    '당신은 방열진의 금패를 들어올리면서 주문을 외웁니다. 오행중 수의 수호령들이 나타나 당신주위에서 진을 형성합니다.',
  fly: '당신은 비상술의 주문을 외우자 몸이 공기처럼 가벼워지며 하늘로 떠올라 날기 시작합니다.',
  resistMagic:
    '당신은 허공에 보마부를 그리며 주문을 외웁니다. 땅속에서 오행중 금의 수호령들이 올라와 보마진을 형성합니다.',
  knowAlignment: '당신은 선악을 감지할 수 있는 식별력이 높아졌습니다.',
  resistCold:
    '당신은 불타오르는 부적을 삼키며 방한주룰 외웁니다. 당신의 주위에 오행중 화의 수호령들이 진을 형성하며 주위를 둘러쌉니다.',
  breatheWater:
    '당신은 크게 호흡을 들이키며서 수생술의 주문을 외웁니다. 가슴이 평소보다 두배나 커져 물속에서 오랫동안 견딜수 있을 것 같습니다.',
  earthShield:
    '당신은 벽부선을 던지며 지방호 주문을 외웁니다. 땅에서 오행중 토의 수호령들이 올라와 당신주위에 진을 형성합니다.',
}

// 본인 타인 시전 본문(A.2 시전자 열). 대상 이름은 가람.
const OTHER_CASTER: Record<OtherBuffKind, string> = {
  protection:
    '가람의 몸에 수호인을 그리며 수호진의 주문을 걸었습니다. 빛의 수호령들이 그의 주위를 둘러싸며 방어의 진을 형성했습니다.',
  bless:
    '당신은 한쪽손을 가람의 머리에 얹으며 성현주를 외웁니다. 그의 머리에서 삼매광이 뿜어져 나와 성스러운 기운이 몸을 휘감습니다.',
  invisibility:
    '가람에게 소명부를 먹이고 은둔법의 주문을 겁니다. 가람의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
  detectInvisible:
    '당신은 가람의 인당혈을 찍으며 은둔감지술을 외웁니다. 그의 눈에서 푸른광안이 떠오릅니다.',
  detectMagic:
    '당신은 가람의 백회혈을 찍으며 주문감지술의 주문을 외웁니다. 갑자기 그의 두눈에 은빛광안이 떠오릅니다.',
  levitate: '당신은 가람에게 부양술을 걸 수 없습니다.',
  resistFire:
    '당신은 가람에게 방열부적을 붙이며 주문을 외웁니다. 오행중 수의 수호령들이 나타나 그의 주위에 진을 형성합니다.',
  fly: '당신은 가람에게 비상부를 붙히며 주문을 외웁니다. 그의 몸이 하늘로 떠오르며 날기 시작합니다.',
  resistMagic:
    '당신은 가람의 몸에 보마부를 그리며 주문을 외웠습니다. 땅속에서 금의 수호령들이 올라와 보마진을 형성합니다.',
  knowAlignment: '당신은 가람에게 선악감지 주문을 외웁니다.',
  resistCold:
    '당신은 가람의 입에 불타오르는 부적을 집어 넣으며 방한주룰 외웁니다. 그의 주위에 화의 수호령들이 진을 형성하며 주위를 둘러쌉니다.',
  breatheWater:
    '당신은 가람에게 수생부를 먹이며 주문을 외웁니다. 그의 가슴이 평소보다 두배나 커져 물속에서 오랫동안 견딜 수 있을 것 같습니다.',
  earthShield: '당신은 가람에게 땅방패 주문을 외웠습니다.',
}

const RPMEXT_SPELL_POWER = '이 방의 기운이 당신의 주술력을 강화시킵니다.'
const RPMEXT_SPELL = '이 방의 기운이 당신의 주문을 강화시킵니다.'

describe('describeEvent magic:received actor', () => {
  it('actor가 null이면 주어를 "누군가가"로 쓴다', () => {
    expect(describeEvent(received(null))).toBe(
      '누군가가 당신에게 회복 주문을 걸었습니다. 체력이 12만큼 회복되었습니다.',
    )
  })

  it('actor가 있으면 이름 뒤 조사를 이(가)로 병기한다', () => {
    expect(describeEvent(received(ACTOR))).toBe(
      '무한도사이(가) 당신에게 회복 주문을 걸었습니다. 체력이 12만큼 회복되었습니다.',
    )
  })
})

describe('describeEvent magic:cast buffed 본인 자기 시전 (A.1 본인)', () => {
  it.each(Object.entries(SELF_CASTER) as [BuffEffectKind, string][])(
    '%s 자기 시전 본문을 원문대로 쓴다',
    (effect, expected) => {
      expect(describeEvent(buffedSelf(effect))).toBe(expected)
    },
  )
})

describe('describeEvent magic:cast buffed 본인 타인 시전 (A.2 시전자)', () => {
  it.each(Object.entries(OTHER_CASTER) as [OtherBuffKind, string][])(
    '%s 타인 시전 본문을 원문대로 쓴다',
    (effect, expected) => {
      expect(describeEvent(buffedOther(effect))).toBe(expected)
    },
  )

  it('부양술 타인 시전은 원문 결함 "걸 수 없습니다"를 보존한다(OQ4)', () => {
    expect(describeEvent(buffedOther('levitate'))).toBe('당신은 가람에게 부양술을 걸 수 없습니다.')
  })
})

describe('describeEvent magic:cast buffed RPMEXT 줄 (extended)', () => {
  it('A형 대표(수호진)는 RPMEXT 줄을 본문 앞에 붙인다', () => {
    expect(describeEvent(buffedSelf('protection', true))).toBe(
      '이 방의 기운이 당신의 주술력을 강화시킵니다. 두손으로 인을 맺은 뒤 수호진의 주문을 외웁니다. 빛의 수호령들이 당신 주위를 둘러싸며 방어의 진을 형성했습니다.',
    )
  })

  it('B형 대표(방열진)는 RPMEXT 줄을 본문 뒤에 붙인다', () => {
    expect(describeEvent(buffedSelf('resistFire', true))).toBe(
      '당신은 방열진의 금패를 들어올리면서 주문을 외웁니다. 오행중 수의 수호령들이 나타나 당신주위에서 진을 형성합니다. 이 방의 기운이 당신의 주문을 강화시킵니다.',
    )
  })

  it('B형 타인 시전(방열진)은 붙여 쓴 원문 "이방의"를 본문 뒤에 붙인다', () => {
    expect(describeEvent(buffedOther('resistFire', true))).toBe(
      '당신은 가람에게 방열부적을 붙이며 주문을 외웁니다. 오행중 수의 수호령들이 나타나 그의 주위에 진을 형성합니다. 이방의 기운이 당신의 주문을 강화시킵니다.',
    )
  })

  // [효과, 위치, 원문 RPMEXT 줄] — 자기 분기(A.1 RPMEXT 열).
  it.each<[BuffEffectKind, '앞' | '뒤', string]>([
    ['light', '앞', RPMEXT_SPELL_POWER], // magic2.c:310
    ['protection', '앞', RPMEXT_SPELL_POWER], // magic2.c:382
    ['bless', '앞', RPMEXT_SPELL_POWER], // magic3.c:68
    ['invisibility', '앞', RPMEXT_SPELL_POWER], // magic3.c:462
    ['detectInvisible', '앞', RPMEXT_SPELL], // magic4.c:63
    ['detectMagic', '앞', RPMEXT_SPELL], // magic4.c:183
    ['levitate', '뒤', RPMEXT_SPELL], // magic5.c:518
    ['resistFire', '뒤', RPMEXT_SPELL], // magic5.c:616
    ['fly', '뒤', RPMEXT_SPELL], // magic5.c:717
    ['resistMagic', '뒤', RPMEXT_SPELL], // magic6.c:58
    ['knowAlignment', '뒤', RPMEXT_SPELL_POWER], // magic6.c:153
    ['resistCold', '뒤', RPMEXT_SPELL], // magic7.c:58
    ['breatheWater', '뒤', RPMEXT_SPELL_POWER], // magic7.c:160
    ['earthShield', '뒤', RPMEXT_SPELL_POWER], // magic7.c:261
  ])('%s 자기 시전 extended는 RPMEXT 줄을 본문 %s에 붙인다', (effect, position, line) => {
    const body = SELF_CASTER[effect]
    const expected = position === '앞' ? `${line} ${body}` : `${body} ${line}`
    expect(describeEvent(buffedSelf(effect, true))).toBe(expected)
  })

  // [효과, 위치, 원문 RPMEXT 줄] — 타인 분기(A.2 RPMEXT 열).
  it.each<[OtherBuffKind, '앞' | '뒤', string]>([
    ['protection', '앞', RPMEXT_SPELL_POWER], // magic2.c:430
    ['bless', '앞', RPMEXT_SPELL_POWER], // magic3.c:122
    ['invisibility', '앞', RPMEXT_SPELL_POWER], // magic3.c:514
    ['detectInvisible', '앞', RPMEXT_SPELL], // magic4.c:110
    ['detectMagic', '앞', RPMEXT_SPELL], // magic4.c:230
    ['levitate', '뒤', RPMEXT_SPELL], // magic5.c:555
    ['resistFire', '뒤', '이방의 기운이 당신의 주문을 강화시킵니다.'], // magic5.c:655
    ['fly', '뒤', RPMEXT_SPELL], // magic5.c:756
    ['resistMagic', '뒤', RPMEXT_SPELL_POWER], // magic6.c:97
    ['knowAlignment', '뒤', RPMEXT_SPELL_POWER], // magic6.c:193
    ['resistCold', '뒤', RPMEXT_SPELL_POWER], // magic7.c:97
    ['breatheWater', '뒤', RPMEXT_SPELL], // magic7.c:199
    ['earthShield', '뒤', RPMEXT_SPELL], // magic7.c:300
  ])('%s 타인 시전 extended는 RPMEXT 줄을 본문 %s에 붙인다', (effect, position, line) => {
    const body = OTHER_CASTER[effect]
    const expected = position === '앞' ? `${line} ${body}` : `${body} ${line}`
    expect(describeEvent(buffedOther(effect, true))).toBe(expected)
  })
})

describe('describeEvent magic:cast failed (버프 spell_fail)', () => {
  it('기존 "당신의 주문이 실패했습니다."를 쓴다', () => {
    expect(describeEvent({ type: 'magic:cast', outcome: 'failed', spellName: '수호진' })).toBe(
      '당신의 주문이 실패했습니다.',
    )
  })
})

// 대상 통지 본문(A.2 대상 열) — 주어 자리는 SUBJECT로 표시한다.
const RECEIVED: Record<OtherBuffKind, string> = {
  protection:
    'SUBJECT 당신의 몸에 수호인을 그리며 주문을 걸었습니다. 빛의 수호령들이 당신의 주위를 둘러싸며 방어의 진을 형성했습니다.',
  bless:
    'SUBJECT 당신의 머리에 한쪽손을 얹으며 성현주를 외웁니다. 당신의 머리에서 삼매광이 뿜어져 나와 성스러운 기운이 몸을 휘감습니다.',
  invisibility:
    'SUBJECT 당신에게 소명부를 먹이고 은둔법의 주문을 겁니다. 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
  detectInvisible:
    'SUBJECT 당신의 인당혈을 찍으며 은둔감지술을 외웠습니다. 갑자기 두눈에 푸른광안이 떠오르며 숨어있는 자들을 볼수 있게 되었습니다.',
  detectMagic:
    'SUBJECT 당신의 백회혈을 찍으며 주문감지술의 주문을 외웁니다. 갑자기 두눈에 은빛광안이 떠오르며 주술에 관한 안목이 넓어졌습니다.',
  levitate:
    'SUBJECT 당신에게 부양부적을 붙히며 주문을 외웁니다. 당신의 몸이 살짝 떠오르기 시작 합니다.',
  resistFire:
    'SUBJECT 당신에게 방열부적을 붙이며 주문을 외웁니다. 갑자기 오행중 수의 수호령들이 나타나 당신주위에 진을 형성합니다.',
  fly: 'SUBJECT 당신에게 비상부를 붙히며 주문을 외웠습니다. 갑자기 당신의 몸이 공기처럼 가벼워지며 하늘로 떠올라 날기 시작합니다.',
  resistMagic:
    'SUBJECT 당신의 몸에 보마부를 그리며 주문을 외웠습니다. 갑자기 땅속에서 금의 수호령들이 올라와 보마진을 형성합니다.',
  knowAlignment:
    'SUBJECT 당신에게 선악감지 주문을 외웁니다. 당신은 선악을 감지할 수 있는 식별력이 높아졌습니다.',
  resistCold:
    'SUBJECT 당신의 입에 불타오르는 부적을 집어 넣으며 방한주룰 외웁니다. 당신의 주위에 오행중 화의 수호령들이 진을 형성하며 주위를 둘러쌉니다.',
  breatheWater:
    'SUBJECT 당신에게 수생부를 먹이며 주문을 외웠습니다. 당신의 가슴이 평소보다 두배나 커져 물속에서 오랫동안 견딜 수 있을 것 같습니다.',
  earthShield:
    'SUBJECT 당신에게 토흙을 뿌리며 지방호 주문을 외웠습니다. 갑자기 땅에서 오행중 토의 수호령들이 올라와 당신주위에 진을 형성했습니다.',
}

describe('describeEvent magic:buffReceived (A.2 대상)', () => {
  it.each(Object.entries(RECEIVED) as [OtherBuffKind, string][])(
    '%s 대상 통지 — actor가 있으면 이름 뒤 조사를 이(가)로 병기한다',
    (effect, template) => {
      expect(describeEvent(buffReceived(effect, ACTOR))).toBe(
        template.replace('SUBJECT', '무한도사이(가)'),
      )
    },
  )

  it.each(Object.entries(RECEIVED) as [OtherBuffKind, string][])(
    '%s 대상 통지 — actor가 null이면 주어를 "누군가가"로 쓴다(D20)',
    (effect, template) => {
      expect(describeEvent(buffReceived(effect, null))).toBe(
        template.replace('SUBJECT', '누군가가'),
      )
    },
  )

  it('투명한 시전자의 수호진 대상 통지 전체 문장', () => {
    expect(describeEvent(buffReceived('protection', null))).toBe(
      '누군가가 당신의 몸에 수호인을 그리며 주문을 걸었습니다. 빛의 수호령들이 당신의 주위를 둘러싸며 방어의 진을 형성했습니다.',
    )
  })
})

// 관찰자 자기 시전(A.1 관찰자 열). 시전자 이름은 무한도사.
const OBSERVED_SELF: Record<BuffEffectKind, string> = {
  light:
    '무한도사이(가) 한쪽 손에 발광 주문을 걸었습니다. 그의 손에서 황금색의 찬란한 빛이 뿜어져 나옵니다.',
  protection:
    '무한도사이(가) 두손을 모으며 수호진의 주문을 외웁니다. 빛의 수호령들이 그의 주위를 둘러싸며 방어의 진을 형성했습니다.',
  bless:
    '무한도사이(가) 조용히 눈을 감으며 성현주를 외웁니다. 그의 머리에서 삼매광이 뿜어져 나와 성스런 기운이 몸을 휘감습니다.',
  invisibility:
    '무한도사이(가) 소명부를 삼키면서  은둔법의 주문을 외웁니다. 그의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
  detectInvisible:
    '무한도사이(가) 버들잎을 두눈에 비비며 자신에게 은둔감지술의 주문을 외웠습니다. 그의 눈에서 푸른광안이 떠오릅니다.',
  detectMagic:
    '무한도사이(가) 됴화잎을 눈에 비비며 주문감지술을 외웠습니다. 갑자기 그의 눈에서 은빛광안이 떠오릅니다.',
  levitate: '무한도사이(가) 기공을 끌어 모으며 부양술의 주문을 외우자 몸이 살짝 떠오릅니다.',
  resistFire:
    '무한도사이(가) 방열진의 금패를 들어올리면서 주문을 외웁습니다. 오행중 수의 수호령들이 나타나 그의 주위에 진을 형성합니다.',
  fly: '무한도사이(가) 비상술의 주문을 외우자 몸이 떠오르며 하늘로 날기 시작합니다.',
  resistMagic:
    '무한도사이(가) 허공에 보마부을 그리며 주문을 외웠습니다. 갑자기 땅속에서 오행중 금의 정령들이 올라와 보마진을 형성합니다.',
  knowAlignment: '무한도사이(가) 선악감지 주문을 외웁니다.',
  resistCold:
    '무한도사이(가) 불타오르는 부적을 삼키며 방한주를 외웁니다. 그의 주위에 오행중 화의 수호령들이 진을 형성하며 주위를 둘러쌉니다.',
  breatheWater:
    '무한도사이(가) 크게 호흡을 들이키며서 수생술의 주문을 외웠습니다. 그의 가슴이 평소보다 두배나 커져 물속에서 오랫동안 견딜 수 있을 것 같습니다.',
  earthShield:
    '무한도사이(가) 벽부선을 던지며 지방호 주문을 외웠습니다. 땅에서 오행중 토의 수호령들이 올라와 그의 주위에 진을 형성했습니다.',
}

// 관찰자 타인 시전(A.2 관찰자 열). 첫 %M은 시전자 무한도사, 둘째 %M은 대상 가람.
const OBSERVED_OTHER: Record<OtherBuffKind, string> = {
  protection:
    '무한도사이(가) 가람의 몸에 수호인을 그리며 주문을 걸었습니다. 빛의 수호령들이 그의 주위를 둘러싸며 방어의 진을 형성했습니다.',
  bless:
    '무한도사이(가) 가람의 머리에 한쪽손을 얹으며 성현주를 외웁니다. 그의 머리에서 삼매광이 뿜어져 나와 성스러운 기운이 몸을 휘감습니다.',
  invisibility:
    '무한도사이(가) 가람에게 소명부를 먹이고 은둔법의 주문을 겁니다. 그의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
  detectInvisible:
    '무한도사이(가) 가람의 인당혈을 찍으며 은둔감지술을 외웁니다. 그의 눈에서 푸른광안이 떠오릅니다.',
  detectMagic:
    '무한도사이(가) 가람의 백회혈을 찍으며 주문감지술의 주문을 외웁니다. 갑자기 그의 두눈에 은빛광안이 떠오릅니다. .',
  levitate:
    '무한도사이(가) 가람에게 부양부적을 붙히며 주문을 외웁니다. 주문을 외우자 그의 몸이 살짝 떠오릅니다.',
  resistFire:
    '무한도사이(가) 가람에게 방열부적을 붙이며 주문을 외웁니다. 오행중 수의 수호령들이 나타나 그의 주위에 진을 형성합니다.',
  fly: '무한도사이(가) 가람에게 비상부를 붙히며 주문을 외웠습니다. 그의 몸이 하늘로 떠오르며 날기 시작합니다.',
  resistMagic:
    '무한도사이(가) 가람의 몸에 보마부를 그리며 주문을 외웠습니다. 갑자기 땅속에서 금의 수호령들이 올라와 보마진을 형성합니다.',
  knowAlignment:
    '무한도사이(가) 가람에게 선악감지 주문을 외웁니다. 그는 선악을 감지할 수 있는 식별력이 높아졌습니다.',
  resistCold: '무한도사이(가) 가람의 입에 불타오르는 부적을 집어넣으며 방한진 주문을 외웁니다.',
  breatheWater:
    '무한도사이(가) 가람에게 수생부를 먹이며 주문을 외웠습니다. 그의 가슴이 평소보다 두배나 커져 물속에서 오랫동안 견딜수 있을 것 같습니다.',
  earthShield:
    '무한도사이(가) 가람에게 토흙을 뿌리며 지방호 주문을 외웁니다. 땅에서 오행중 토의 수호령들이 올라와 그의 주위에 진을 형성합니다.',
}

describe('describeEvent magic:buffObserved 자기 시전 (A.1 관찰자)', () => {
  it.each(Object.entries(OBSERVED_SELF) as [BuffEffectKind, string][])(
    '%s 자기 시전 관찰 문구를 원문대로 쓴다',
    (effect, expected) => {
      expect(describeEvent(buffObserved(effect, { kind: 'self' }))).toBe(expected)
    },
  )

  it('은둔법 자기 시전 관찰은 시전자 이름을 쓰고 이중 공백을 보존한다(D16)', () => {
    expect(describeEvent(buffObserved('invisibility', { kind: 'self' }))).toBe(
      '무한도사이(가) 소명부를 삼키면서  은둔법의 주문을 외웁니다. 그의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
    )
  })
})

describe('describeEvent magic:buffObserved 타인 시전 (A.2 관찰자)', () => {
  it.each(Object.entries(OBSERVED_OTHER) as [OtherBuffKind, string][])(
    '%s 타인 시전 관찰 문구를 원문대로 쓴다',
    (effect, expected) => {
      expect(describeEvent(buffObserved(effect, { kind: 'player', name: TARGET_NAME }))).toBe(
        expected,
      )
    },
  )
})

describe('describeEvent 버프 — 와이어로 오지 않는 발광 타인 조합', () => {
  it('magic:cast buffed 발광 + player 대상은 기본(원시 JSON) 표시를 따른다', () => {
    const event = {
      ...buffedSelf('light'),
      target: { kind: 'player', name: TARGET_NAME },
    } as const satisfies BuffedEvent
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })

  it('magic:buffObserved 발광 + player 대상은 기본(원시 JSON) 표시를 따른다', () => {
    const event = buffObserved('light', { kind: 'player', name: TARGET_NAME })
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })

  it('magic:buffReceived 발광(타인 시전 원문 없음)은 기본(원시 JSON) 표시를 따른다', () => {
    const event: ServerEvent = {
      type: 'magic:buffReceived',
      actor: ACTOR,
      spellName: SPELL_NAME.light,
      effect: 'light',
    }
    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })
})
