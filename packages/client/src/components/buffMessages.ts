// 버프 시전(#229) 표시 문구 표 — describeEvent가 magic:cast buffed·magic:buffReceived·magic:buffObserved를 그릴 때
// 쓴다. describeEvent.ts가 커서(스펙 §3.11) 표를 이 파일에 둔다.
//
// 문구는 오라클 버프 14종 함수의 CAST 분기 출력 원문이다(스펙 부록 A, D15). 원문 위치:
// - 발광 magic2.c:310·319-322 / 수호진 magic2.c:382·390-393(자기), :430·438-445(타인)
// - 성현진 magic3.c:67-68·76-80, :121-122·130-138 / 은둔법 magic3.c:461-462·470-474, :513-514·522-530
// - 은둔감지술 magic4.c:62-63·71-74, :110·120-126 / 주문감지술 magic4.c:183·191-194, :230·240-246
// - 부양술 magic5.c:510-513·518, :545-550·555 / 방열진 magic5.c:608-611·616, :643-650·655
// - 비상술 magic5.c:709-712·717, :744-751·756 / 보마진 magic6.c:50-53·58, :85-92·97
// - 선악감지 magic6.c:145-148·153, :180-188·193 / 방한진 magic7.c:50-53·58, :85-92·97
// - 수생술 magic7.c:152-155·160, :187-194·199 / 지방호 magic7.c:253-256·261, :288-295·300
// 변환 규칙(PD12): 원문 `\n`으로 나뉜 조각은 앞뒤 공백을 다듬어 공백 하나로 잇는다(표의 배열 원소 하나가 조각
// 하나다). `%M`은 이름, 이름 바로 뒤 조사 `이`는 받침에 맞춰 `이/가`에서 고른다. 이중 공백("삼키면서  은둔법")·오타("외웁습니다"·
// "보마부을"·"방한주룰"·끝 ".")·부양술 타인 "걸 수 없습니다"(OQ4)·방열진 타인 RPMEXT "이방의"는 원문 그대로다.
// - 대상 통지의 주어는 호출자가 넘긴다 — 시전자 이름이면 `<이름>이/가`, actor가 null이면 `누군가가`(D20).
// - 은둔법 자기 관찰 문구는 원본이 `%M`에 문자열을 넘기는 결함이 있지만 시전자 이름으로 그린다(D16).
// - RPMEXT 줄(extended)은 시전자에게만 나간다. A형(발광·수호진·성현진·은둔법·은둔감지술·주문감지술)은 본문 앞,
//   B형(나머지 여덟)은 본문 뒤에 붙는다(스펙 §3.1.1). 줄 문구는 주문·분기마다 원문 그대로 다르다.
// 발광은 타인 시전이 없어(magic2.c:284-326) 표 타입에 타인 칸이 없다. 그 조합(스키마 refine이 막아 와이어로는
// 오지 않는다)은 null을 돌려주고 호출자가 기본(원시 JSON) 표시를 쓴다.
import { withJosa } from 'shared/naming'
import type { BuffEffectKind } from 'shared/protocol'
import { oracle } from './oracleText'

type RpmextOrder = 'before' | 'after'

interface SelfWording {
  /** RPMEXT 줄 위치 — A형 before, B형 after. 자기·타인 분기가 같다. */
  readonly order: RpmextOrder
  /** 본인 자기 시전 본문. */
  readonly caster: string
  /** 관찰자 자기 시전 — 인자는 시전자 이름. */
  readonly observer: (actor: string) => string
  /** 자기 분기 RPMEXT 줄. */
  readonly extended: string
}

interface OtherWording {
  /** 본인 타인 시전 본문 — 인자는 대상 이름. */
  readonly caster: (target: string) => string
  /** 대상 통지 — 인자는 조사까지 붙은 주어(`<이름>이/가` 또는 `누군가가`). */
  readonly received: (subject: string) => string
  /** 관찰자 타인 시전 — 첫 인자는 시전자, 둘째는 대상 이름. */
  readonly observer: (actor: string, target: string) => string
  /** 타인 분기 RPMEXT 줄. */
  readonly extended: string
}

type OtherBuffKind = Exclude<BuffEffectKind, 'light'>
type BuffWordingTable = { readonly light: SelfWording } & {
  readonly [K in OtherBuffKind]: SelfWording & { readonly other: OtherWording }
}

const SPELL_POWER = '이 방의 기운이 당신의 주술력을 강화시킵니다.'
const SPELL = '이 방의 기운이 당신의 주문을 강화시킵니다.'

const BUFF_TEXT: BuffWordingTable = {
  light: {
    order: 'before',
    caster: oracle(
      '당신의 왼손에 발광 주문을 걸었습니다.',
      '왼손에서 황금빛이 뿜어져 나와 주위를 밝혀 줍니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 한쪽 손에 발광 주문을 걸었습니다.`,
        '그의 손에서 황금색의 찬란한 빛이 뿜어져 나옵니다.',
      ),
    extended: SPELL_POWER,
  },
  protection: {
    order: 'before',
    caster: oracle(
      '두손으로 인을 맺은 뒤 수호진의 주문을 외웁니다.',
      '빛의 수호령들이 당신 주위를 둘러싸며 방어의 진을 형성했습니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 두손을 모으며 수호진의 주문을 외웁니다.`,
        '빛의 수호령들이 그의 주위를 둘러싸며 방어의 진을 형성했습니다.',
      ),
    extended: SPELL_POWER,
    other: {
      caster: (t) =>
        oracle(
          `${t}의 몸에 수호인을 그리며 수호진의 주문을 걸었습니다.`,
          '빛의 수호령들이 그의 주위를 둘러싸며 방어의 진을 형성했습니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신의 몸에 수호인을 그리며 주문을 걸었습니다.`,
          '빛의 수호령들이 당신의 주위를 둘러싸며 방어의 진을 형성했습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}의 몸에 수호인을 그리며 주문을 걸었습니다.`,
          '빛의 수호령들이 그의 주위를 둘러싸며 방어의 진을 형성했습니다.',
        ),
      extended: SPELL_POWER,
    },
  },
  bless: {
    order: 'before',
    caster: oracle(
      '당신은 조용히 눈을 감으며 성현주를 외웁니다.',
      '성현주를 외우자 머리에서 삼매광이 뿜어져 나와 성스런 기운이',
      '몸을 휘감습니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 조용히 눈을 감으며 성현주를 외웁니다.`,
        '그의 머리에서 삼매광이 뿜어져 나와 성스런 기운이 몸을',
        '휘감습니다.',
      ),
    extended: SPELL_POWER,
    other: {
      caster: (t) =>
        oracle(
          `당신은 한쪽손을 ${t}의 머리에 얹으며 성현주를 외웁니다.`,
          '그의 머리에서 삼매광이 뿜어져 나와 성스러운 기운이 몸을 휘감습니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신의 머리에 한쪽손을 얹으며 성현주를 외웁니다.`,
          '당신의 머리에서 삼매광이 뿜어져 나와 성스러운 기운이 몸을',
          '휘감습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}의 머리에 한쪽손을 얹으며 성현주를`,
          '외웁니다.',
          '그의 머리에서 삼매광이 뿜어져 나와 성스러운 기운이 몸을',
          '휘감습니다.',
        ),
      extended: SPELL_POWER,
    },
  },
  invisibility: {
    order: 'before',
    caster: oracle(
      '당신은 소명부를 삼키면서 은둔법의 주문을 외웁니다.',
      '몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 소명부를 삼키면서  은둔법의 주문을 외웁니다.`,
        '그의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기',
        '사라졌습니다.',
      ),
    extended: SPELL_POWER,
    other: {
      caster: (t) =>
        oracle(
          `${t}에게 소명부를 먹이고 은둔법의 주문을 겁니다.`,
          `${t}의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기`,
          '사라졌습니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신에게 소명부를 먹이고 은둔법의 주문을 겁니다.`,
          '몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}에게 소명부를 먹이고 은둔법의 주문을 겁니다.`,
          '그의 몸이 눈부실 정도로 강렬한 빛을 내다가 갑자기 사라졌습니다.',
        ),
      extended: SPELL_POWER,
    },
  },
  detectInvisible: {
    order: 'before',
    caster: oracle(
      '당신은 버들잎을 두눈에 비비며 은둔감지술의 주문을',
      '외웁니다.',
      '두눈에 푸른광안이 떠오르며 숨어있는 자들을 볼수',
      '있게되었습니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 버들잎을 두눈에 비비며 자신에게 은둔감지술의`,
        '주문을 외웠습니다.',
        '그의 눈에서 푸른광안이 떠오릅니다.',
      ),
    extended: SPELL,
    other: {
      caster: (t) =>
        oracle(
          `당신은 ${t}의 인당혈을 찍으며 은둔감지술을 외웁니다.`,
          '그의 눈에서 푸른광안이 떠오릅니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신의 인당혈을 찍으며 은둔감지술을 외웠습니다.`,
          '갑자기 두눈에 푸른광안이 떠오르며 숨어있는 자들을 볼수',
          '있게 되었습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}의 인당혈을 찍으며 은둔감지술을 외웁니다.`,
          '그의 눈에서 푸른광안이 떠오릅니다.',
        ),
      extended: SPELL,
    },
  },
  detectMagic: {
    order: 'before',
    caster: oracle(
      '당신은 됴화잎을 눈에 비비며 주문감지술을 외웁니다.',
      '당신의 눈에서 은빛광안이 떠오르며 주술에 관한 안목이',
      '넓어졌습니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 됴화잎을 눈에 비비며 주문감지술을 외웠습니다.`,
        '갑자기 그의 눈에서 은빛광안이 떠오릅니다.',
      ),
    extended: SPELL,
    other: {
      caster: (t) =>
        oracle(
          `당신은 ${t}의 백회혈을 찍으며 주문감지술의`,
          '주문을 외웁니다.',
          '갑자기 그의 두눈에 은빛광안이 떠오릅니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신의 백회혈을 찍으며 주문감지술의`,
          '주문을 외웁니다.',
          '갑자기 두눈에 은빛광안이 떠오르며 주술에 관한 안목이 넓어졌습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}의 백회혈을 찍으며 주문감지술의`,
          '주문을 외웁니다.',
          '갑자기 그의 두눈에 은빛광안이 떠오릅니다.',
          '.',
        ),
      extended: SPELL,
    },
  },
  levitate: {
    order: 'after',
    caster: oracle('당신은 기공을 모으며 부양술의 주문을 외우자 몸이', '살짝 떠오릅니다.'),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 기공을 끌어 모으며 부양술의 주문을 외우자`,
        '몸이 살짝 떠오릅니다.',
      ),
    extended: SPELL,
    other: {
      caster: (t) => `당신은 ${t}에게 부양술을 걸 수 없습니다.`,
      received: (s) =>
        oracle(
          `${s} 당신에게 부양부적을 붙히며 주문을 외웁니다.`,
          '당신의 몸이 살짝 떠오르기 시작 합니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}에게 부양부적을 붙히며 주문을 외웁니다.`,
          '주문을 외우자 그의 몸이 살짝 떠오릅니다.',
        ),
      extended: SPELL,
    },
  },
  resistFire: {
    order: 'after',
    caster: oracle(
      '당신은 방열진의 금패를 들어올리면서 주문을 외웁니다.',
      '오행중 수의 수호령들이 나타나 당신주위에서 진을 형성합니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 방열진의 금패를 들어올리면서 주문을 외웁습니다.`,
        '오행중 수의 수호령들이 나타나 그의 주위에 진을 형성합니다.',
      ),
    extended: SPELL,
    other: {
      caster: (t) =>
        oracle(
          `당신은 ${t}에게 방열부적을 붙이며 주문을 외웁니다.`,
          '오행중 수의 수호령들이 나타나 그의 주위에 진을 형성합니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신에게 방열부적을 붙이며 주문을 외웁니다.`,
          '갑자기 오행중 수의 수호령들이 나타나 당신주위에',
          '진을 형성합니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}에게 방열부적을 붙이며 주문을 외웁니다.`,
          '오행중 수의 수호령들이 나타나 그의 주위에 진을 형성합니다.',
        ),
      extended: '이방의 기운이 당신의 주문을 강화시킵니다.',
    },
  },
  fly: {
    order: 'after',
    caster: oracle(
      '당신은 비상술의 주문을 외우자 몸이 공기처럼 가벼워지며',
      '하늘로 떠올라 날기 시작합니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 비상술의 주문을 외우자 몸이 떠오르며`,
        '하늘로 날기 시작합니다.',
      ),
    extended: SPELL,
    other: {
      caster: (t) =>
        oracle(
          `당신은 ${t}에게 비상부를 붙히며 주문을 외웁니다.`,
          '그의 몸이 하늘로 떠오르며 날기 시작합니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신에게 비상부를 붙히며 주문을 외웠습니다.`,
          '갑자기 당신의 몸이 공기처럼 가벼워지며 하늘로 떠올라',
          '날기 시작합니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}에게 비상부를 붙히며 주문을 외웠습니다.`,
          '그의 몸이 하늘로 떠오르며 날기 시작합니다.',
        ),
      extended: SPELL,
    },
  },
  resistMagic: {
    order: 'after',
    caster: oracle(
      '당신은 허공에 보마부를 그리며 주문을 외웁니다.',
      '땅속에서 오행중 금의 수호령들이 올라와 보마진을 형성합니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 허공에 보마부을 그리며 주문을 외웠습니다.`,
        '갑자기 땅속에서 오행중 금의 정령들이 올라와',
        '보마진을 형성합니다.',
      ),
    extended: SPELL,
    other: {
      caster: (t) =>
        oracle(
          `당신은 ${t}의 몸에 보마부를 그리며 주문을`,
          '외웠습니다.',
          '땅속에서 금의 수호령들이 올라와 보마진을 형성합니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신의 몸에 보마부를 그리며 주문을`,
          '외웠습니다.',
          '갑자기 땅속에서 금의 수호령들이 올라와 보마진을',
          '형성합니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}의 몸에 보마부를 그리며 주문을`,
          '외웠습니다.',
          '갑자기 땅속에서 금의 수호령들이 올라와 보마진을',
          '형성합니다.',
        ),
      extended: SPELL_POWER,
    },
  },
  knowAlignment: {
    order: 'after',
    caster: '당신은 선악을 감지할 수 있는 식별력이 높아졌습니다.',
    observer: (a) => `${withJosa(a, '이/가')} 선악감지 주문을 외웁니다.`,
    extended: SPELL_POWER,
    other: {
      caster: (t) => `당신은 ${t}에게 선악감지 주문을 외웁니다.`,
      received: (s) =>
        oracle(
          `${s} 당신에게 선악감지 주문을 외웁니다.`,
          '당신은 선악을 감지할 수 있는 식별력이 높아졌습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}에게 선악감지 주문을 외웁니다.`,
          '그는 선악을 감지할 수 있는 식별력이 높아졌습니다.',
        ),
      extended: SPELL_POWER,
    },
  },
  resistCold: {
    order: 'after',
    caster: oracle(
      '당신은 불타오르는 부적을 삼키며 방한주룰 외웁니다.',
      '당신의 주위에 오행중 화의 수호령들이 진을 형성하며',
      '주위를 둘러쌉니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 불타오르는 부적을 삼키며 방한주를 외웁니다.`,
        '그의 주위에 오행중 화의 수호령들이 진을 형성하며',
        '주위를 둘러쌉니다.',
      ),
    extended: SPELL,
    other: {
      caster: (t) =>
        oracle(
          `당신은 ${t}의 입에 불타오르는 부적을 집어`,
          '넣으며 방한주룰 외웁니다.',
          '그의 주위에 화의 수호령들이 진을 형성하며 주위를',
          '둘러쌉니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신의 입에 불타오르는 부적을 집어 넣으며`,
          '방한주룰 외웁니다.',
          '당신의 주위에 오행중 화의 수호령들이 진을 형성하며',
          '주위를 둘러쌉니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}의 입에 불타오르는 부적을 집어넣으며`,
          '방한진 주문을 외웁니다.',
        ),
      extended: SPELL_POWER,
    },
  },
  breatheWater: {
    order: 'after',
    caster: oracle(
      '당신은 크게 호흡을 들이키며서 수생술의 주문을 외웁니다.',
      '가슴이 평소보다 두배나 커져 물속에서 오랫동안',
      '견딜수 있을 것 같습니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 크게 호흡을 들이키며서 수생술의`,
        '주문을 외웠습니다.',
        '그의 가슴이 평소보다 두배나 커져 물속에서 오랫동안',
        '견딜 수 있을 것 같습니다.',
      ),
    extended: SPELL_POWER,
    other: {
      caster: (t) =>
        oracle(
          `당신은 ${t}에게 수생부를 먹이며 주문을 외웁니다.`,
          '그의 가슴이 평소보다 두배나 커져 물속에서 오랫동안',
          '견딜 수 있을 것 같습니다.',
        ),
      received: (s) =>
        oracle(
          `${s} 당신에게 수생부를 먹이며 주문을 외웠습니다.`,
          '당신의 가슴이 평소보다 두배나 커져 물속에서 오랫동안',
          '견딜 수 있을 것 같습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}에게 수생부를 먹이며 주문을 외웠습니다.`,
          '그의 가슴이 평소보다 두배나 커져 물속에서 오랫동안',
          '견딜수 있을 것 같습니다.',
        ),
      extended: SPELL,
    },
  },
  earthShield: {
    order: 'after',
    caster: oracle(
      '당신은 벽부선을 던지며 지방호 주문을 외웁니다.',
      '땅에서 오행중 토의 수호령들이 올라와 당신주위에',
      '진을 형성합니다.',
    ),
    observer: (a) =>
      oracle(
        `${withJosa(a, '이/가')} 벽부선을 던지며 지방호 주문을 외웠습니다.`,
        '땅에서 오행중 토의 수호령들이 올라와 그의 주위에',
        '진을 형성했습니다.',
      ),
    extended: SPELL_POWER,
    other: {
      caster: (t) => `당신은 ${t}에게 땅방패 주문을 외웠습니다.`,
      received: (s) =>
        oracle(
          `${s} 당신에게 토흙을 뿌리며 지방호 주문을 외웠습니다.`,
          '갑자기 땅에서 오행중 토의 수호령들이 올라와 당신주위에',
          '진을 형성했습니다.',
        ),
      observer: (a, t) =>
        oracle(
          `${withJosa(a, '이/가')} ${t}에게 토흙을 뿌리며 지방호 주문을 외웁니다.`,
          '땅에서 오행중 토의 수호령들이 올라와 그의 주위에',
          '진을 형성합니다.',
        ),
      extended: SPELL,
    },
  },
}

/** 버프 대상 — 프로토콜 buffTargetSchema와 같은 모양. */
export type BuffTargetRef =
  { readonly kind: 'self' } | { readonly kind: 'player'; readonly name: string }

// 타인 칸 — 발광은 없다(null).
function otherWording(effect: BuffEffectKind): OtherWording | null {
  const entry = BUFF_TEXT[effect]
  return 'other' in entry ? entry.other : null
}

// RPMEXT 줄을 A형은 본문 앞, B형은 본문 뒤에 공백 하나로 붙인다.
function withRpmext(body: string, line: string, order: RpmextOrder, extended: boolean): string {
  if (!extended) return body
  return order === 'before' ? `${line} ${body}` : `${body} ${line}`
}

/** magic:cast buffed 본인 문구. 발광 + player 대상이면 null. */
export function describeBuffCast(
  effect: BuffEffectKind,
  target: BuffTargetRef,
  extended: boolean,
): string | null {
  const entry = BUFF_TEXT[effect]
  if (target.kind === 'self') return withRpmext(entry.caster, entry.extended, entry.order, extended)
  const other = otherWording(effect)
  if (other === null) return null
  return withRpmext(other.caster(target.name), other.extended, entry.order, extended)
}

/** magic:buffReceived 대상 문구. actor가 null이면 주어를 `누군가가`로 쓴다(D20). 발광이면 null. */
export function describeBuffReceived(
  effect: BuffEffectKind,
  actor: { readonly name: string } | null,
): string | null {
  const other = otherWording(effect)
  if (other === null) return null
  return other.received(actor === null ? '누군가가' : withJosa(actor.name, '이/가'))
}

/** magic:buffObserved 관찰자 문구. 발광 + player 대상이면 null. */
export function describeBuffObserved(
  effect: BuffEffectKind,
  actorName: string,
  target: BuffTargetRef,
): string | null {
  if (target.kind === 'self') return BUFF_TEXT[effect].observer(actorName)
  const other = otherWording(effect)
  return other === null ? null : other.observer(actorName, target.name)
}
