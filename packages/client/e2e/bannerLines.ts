import type { Locator } from '@playwright/test'

// 오류 배너의 글자를 재고 화면에 보이는 줄로 묶는다.

/** 배너의 안쪽 양 끝, `닫기`의 양 끝, `닫기`를 뺀 글자들. 글자는 문서 순서다. */
export function measureBanner(banner: Locator) {
  return banner.evaluate((it) => {
    const style = getComputedStyle(it)
    const button = it.querySelector('button')
    if (button === null) throw new Error('`닫기`가 없다')
    const letters: { char: string; left: number; right: number; top: number; bottom: number }[] = []
    const walker = document.createTreeWalker(it, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (button.contains(node)) continue
      for (const [index, char] of [...(node.textContent ?? '')].entries()) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        const { left, right, top, bottom } = range.getBoundingClientRect()
        letters.push({ char, left, right, top, bottom })
      }
    }
    const edge = it.getBoundingClientRect().left + it.clientLeft
    const { left, right } = button.getBoundingClientRect()
    return {
      left: edge + parseFloat(style.paddingLeft),
      right: edge + it.clientWidth - parseFloat(style.paddingRight),
      gap: parseFloat(style.columnGap),
      space: parseFloat(style.fontSize) / 2,
      dismiss: { left, right },
      letters,
    }
  })
}

type Letter = Awaited<ReturnType<typeof measureBanner>>['letters'][number]

/** 글자를 화면의 줄로 묶는다. wordRight는 줄의 첫 낱말이 끝나는 곳이다. */
export function linesOf(letters: readonly Letter[]) {
  const lines: { text: string; top: number; left: number; right: number; wordRight: number }[] = []
  for (const { char, top, left, right } of letters) {
    const line = lines.at(-1)
    if (char.trim() === '') {
      if (line !== undefined) line.text += ' '
    } else if (line === undefined || Math.abs(line.top - top) >= 1) {
      lines.push({ text: char, top, left, right, wordRight: right })
    } else {
      line.text += char
      line.right = right
      if (!line.text.includes(' ')) line.wordRight = right
    }
  }
  return lines.map((line) => ({ ...line, text: line.text.trim() }))
}

/** 스크롤한 배너에서 문구의 마지막 줄이 위나 아래로 잘린 높이. */
export function hiddenLastLine(banner: Locator): Promise<number> {
  return banner.evaluate((it) => {
    const range = document.createRange()
    const message = it.querySelector('p:last-of-type')
    if (message !== null) range.selectNodeContents(message)
    const last = [...range.getClientRects()].at(-1)
    if (last === undefined) throw new Error('배너의 문구가 없다')
    const top = it.getBoundingClientRect().top + it.clientTop
    return Math.max(top - last.top, last.bottom - (top + it.clientHeight))
  })
}
