// 입력줄의 상태에 맞는 추천. 무엇을 추천할지는 commandLine/suggestions.ts가 정하고, 여기서는 글쓰기, 고른 상품, 모르는
// 명령 가운데 어느 때인지를 가른다. 터치 화면에서 맞는 이름이 보이는 것보다 많으면 이름을 더 써 달라고 안내한다.
// 터치 화면의 빈 입력줄에서 방의 대상이 더 있는지도 함께 알려, 부르는 쪽이 `더 보기`를 두게 한다.
import { useMemo } from 'react'

import {
  moreFor,
  productSuggestions,
  suggestionsFor,
  unknownCommandSuggestions,
  type SuggestionInput,
  type Suggestions,
} from '../commandLine/suggestions'
import type { PickedProduct } from './logTable'

const MORE_NAMES_HINT = '더 있습니다. 이름을 더 써 주세요'

interface SuggestionsOptions extends SuggestionInput {
  /** 글쓰기나 대화 중인지. */
  readonly composing: boolean
  readonly picked: PickedProduct | null
  /** 아직 추천에 보일 모르는 명령. */
  readonly unknown: { readonly text: string } | null
  /** 터치 배치인지. 이때만 이름이 더 있는지 본다. */
  readonly touch: boolean
}

interface ShownSuggestions {
  readonly suggestions: Suggestions
  /** 터치 배치에서 입력줄이 비었고, 방에 이름 버튼으로 다 보이지 않은 대상이 있는지. */
  readonly moreInRoom: boolean
}

const withoutMore = (suggestions: Suggestions): ShownSuggestions => ({
  suggestions,
  moreInRoom: false,
})
const NO_SUGGESTIONS = withoutMore({ items: [], hint: null })

/**
 * 지금 입력줄에 맞는 추천. 글쓰기나 대화 중이면 없고, 고른 상품이 있으면 그것을 사는 글만 있다. 모르는 명령을 보낸
 * 뒤면 그것을 고쳐 쓴 글과 `도움말`이다.
 */
export function useSuggestions({
  composing,
  picked,
  unknown,
  touch,
  text,
  room,
  inventory,
  selfCharacterId,
  knownSpells,
}: SuggestionsOptions): ShownSuggestions {
  return useMemo(() => {
    if (composing) return NO_SUGGESTIONS
    if (picked !== null) return withoutMore(productSuggestions(picked))
    if (unknown !== null) return withoutMore(unknownCommandSuggestions(unknown.text))
    const input = { text, room, inventory, selfCharacterId, knownSpells }
    const suggestions = suggestionsFor(input)
    const more = touch ? moreFor(input) : null
    return {
      // 이름을 치는 중의 추천에는 다른 안내가 없어 겹치지 않는다.
      suggestions: more === 'names' ? { ...suggestions, hint: MORE_NAMES_HINT } : suggestions,
      moreInRoom: more === 'room',
    }
  }, [composing, picked, unknown, touch, text, room, inventory, selfCharacterId, knownSpells])
}
