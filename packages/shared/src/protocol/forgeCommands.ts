import { z } from 'zod'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { containsForbiddenChatChars } from './chatText.js'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 대장간 명령(`forge:open`·`forge:make`, smithy-forge-commands 스펙 §3.2). commands.ts가 상한에 가까워
 * 따로 두고 clientCommandSchema에는 union 등록만 더한다(incinerateCommands.ts 선례). 원본은
 * command7.c forge(:669-861)·newforge(:871-1103)이고 두 동사가 같은 단계를 밟아 `variant` 하나로 가른다.
 *
 * 대화·확정 규칙
 * - 원본 PREADI 줄 대화(종류·재료·담금질·이름·확인)는 클라이언트 composer `forge` 갈래가 맡는다. 서버는
 *   대화 상태를 갖지 않는다(D2) — `forge:open`은 진입 게이트만 보고 `forge:composing`으로 허락한다.
 * - 확인 줄에서 네 답을 한 번에 싣는 `forge:make` 하나를 보낸다. 확정은 시작 게이트(대장간 방·방 611)와
 *   제련 금강석 직업 검사를 다시 탄다(D4) — 조작 프레임과 대화 중 이동·직업 전환을 막는다.
 * - 선택지는 원본 메뉴 번호(1부터)를 그대로 싣는다. 이름 규칙(`forgeNameProblem`)은 여기 하나만 두고
 *   composer(재질문)와 스키마(거부)가 같이 쓴다.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트이고 거부만 error가 이 id를 correlationId로 반향한다.
 */

/** 제련(forge) · 무기만들기(newforge). */
export const forgeVariantSchema = z.enum(['forge', 'newforge'])

/** 이름 최소·최대 폭 — 원본 `strlen` EUC-KR 바이트(command7.c:823·:827). */
export const FORGE_NAME_MIN_BYTES = 3
export const FORGE_NAME_MAX_BYTES = 20

export type ForgeNameProblem = 'paren' | 'long' | 'short'

/**
 * 이름 규칙 — 원본 판정 순서(괄호 → 긴 이름 → 짧은 이름, command7.c:819-831)를 따른다. 폭은
 * `legacyByteWidth`(ASCII 1, 그 밖 2)로 잰다. 통과면 null.
 */
export function forgeNameProblem(name: string): ForgeNameProblem | null {
  if (name.includes('(') || name.includes(')')) return 'paren'
  const width = legacyByteWidth(name)
  if (width > FORGE_NAME_MAX_BYTES) return 'long'
  if (width < FORGE_NAME_MIN_BYTES) return 'short'
  return null
}

/**
 * 원문 문구 표(스펙 §3.5). 앞뒤 줄바꿈·끝 공백을 버리고 안쪽 줄바꿈은 공백 하나로 잇는다(D10). 원문 안의
 * 겹친 공백은 그대로 둔다. 질문 끝의 입력 표시 줄(`\n:`)은 입력란 prompt가 맡으므로 버린다.
 * 명령마다 다른 질문은 variant로 고른다.
 */
export const FORGE_TEXT = {
  kindPrompt: '어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?',
  materialPrompt: {
    forge:
      '타격치에 영향을 주는 재료를 선택하십시요. 1.강 철 오만냥 2.귀금속 이십만냥 3.금강석 삼십만냥',
    newforge:
      '타격치에 영향을 주는 재료를 선택하십시요. 1.에메랄드 100만냥 2.티타늄 200만냥  3.일루션 300만냥',
  },
  temperPrompt: {
    forge:
      '훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? ' +
      '1. 100번 오만냥 2. 200번 이십만냥  3. 300번 오십만냥 4. 400번 백만냥 5. 500번 이백만냥',
    // 메뉴 문구는 원문(100·300·500·700·900번), 실제 사용회수는 100·n이다(D9).
    newforge:
      '훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? ' +
      '1. 100번  백만냥 2. 300번  2백만냥 3. 500번  3백만냥 4. 700번 4백만냥 5. 900번 5백만냥',
  },
  namePrompt:
    '당신의 무기의 이름을 지으십시요. 나중에 이름을 고칠수 없으니 조심해서 지으셔야 합니다',
  confirmPrompt: '모든것에 만족하십니까? (예/아니오)',
  chooseOne: '하나를 선택하시오:',
  // 확정 거부는 첫 문장만, 재료 단계 재질문은 두 문장(D4).
  classBarred: '당신은 이런 무기를 사용할 능력이 없습니다.',
  classBarredRetry: '당신은 이런 무기를 사용할 능력이 없습니다. 다른재료를 선택하십시요',
  nameParen: '이름에는 괄호가 들어갈수 없습니다. 이름을 다시 넣으십시요:',
  nameLong: '입력된 이름이 너무  깁니다. 이름을 다시 넣으십시요(3자이상 20자이하):',
  nameShort: '입력된 이름이 너무  짧습니다. 이름을 다시 넣으십시요(3자이상 20자이하):',
  cancelled: '무기 제련을 취소하였습니다.',
  noGold:
    '당신은 그 조건의 무기를  만들 만한 돈이 없습니다. 주인이 당신에게 "외상은 안되요~"라고 말합니다.',
  made: '주인이 당신에게 새로 제작된 무기를 건네줍니다.',
  // 원문 "%M이   무기를  제련하였습니다." — 클라이언트가 `<이름>님이` 뒤에 잇는다.
  observedTail: '   무기를  제련하였습니다.',
  notForge: '여기는 대장간이 아닙니다.',
  cannotMakeHere: '여기서는 무기를 만들 수가 없습니다.',
} as const

/** 대화 시작 — 진입 게이트만 본다. 원본이 인자를 읽지 않아 지목 필드가 없다. */
export const forgeOpenCommandSchema = z.strictObject({
  type: z.literal('forge:open'),
  variant: forgeVariantSchema,
  id: correlationIdFieldSchema,
})

/** 확정 — 대화의 네 답을 한 번에 싣는다. */
export const forgeMakeCommandSchema = z.strictObject({
  type: z.literal('forge:make'),
  variant: forgeVariantSchema,
  // 템플릿 900 + kind - 1(도·검·봉·창·궁)
  kind: z.int().min(1).max(5),
  material: z.int().min(1).max(3),
  temper: z.int().min(1).max(5),
  // composer가 금지 문자를 지운 뒤 판정하므로 이 거부는 조작된 프레임에서만 난다.
  name: z
    .string()
    .max(FORGE_NAME_MAX_BYTES, { abort: true })
    .refine((n) => forgeNameProblem(n) === null && !containsForbiddenChatChars(n)),
  id: correlationIdFieldSchema,
})

export type ForgeVariant = z.infer<typeof forgeVariantSchema>
export type ForgeOpenCommand = z.infer<typeof forgeOpenCommandSchema>
export type ForgeMakeCommand = z.infer<typeof forgeMakeCommandSchema>
