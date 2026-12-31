import type { Locator } from '@playwright/test'

// 글자가 잘리거나 넘치거나 겹치는 곳을 찾는다. 페이지 안에서는 재기만 하고 견주는 일은 Node에서 한다.
// 두 번에 나누어 재므로 화면이 멈춘 뒤에 부른다. evaluate 콜백은 바깥 함수를 부를 수 없어 `isShown`이 두 곳에 있다.

const SLACK = 1
/** 옆으로 스크롤하는 추천 줄과 출구 줄. */
const SIDE_ROWS = '[aria-label="이어 쓸 말"], [aria-label="출구"]'

type Rect = Readonly<{ l: number; t: number; r: number; b: number }>
type Sideways = Readonly<{ overflowX: string; textOverflow: string; sideRow: boolean }>
/** 요소 하나의 칸. parent는 frames의 자리고, 맨 위는 -1이다. */
type Frame = Rect &
  Sideways &
  Readonly<{
    parent: number
    display: string
    overflowY: string
    position: string
    /** 정한 줄 수에서 줄이는 칸. */
    clamped: boolean
    /** 한 줄만 보이고, 들지 않는 글을 통째로 그 아래에 감추는 칸. */
    oneLine: boolean
  }>
/** 글자 하나. node는 글 노드의 번호, frame은 그 부모의 칸이다. */
type Letter = Rect & Readonly<{ node: number; text: string; frame: number }>
type Piece = Rect & Readonly<{ node: number; text: string }>
type Box = Sideways &
  Readonly<{
    tag: string
    className: string
    isField: boolean
    isPage: boolean
    isWider: boolean
    room: number
    lineHeight: number
  }>

/** root 안의 보이는 글자와, 글자의 조상 칸들. */
function measureLetters(root: Locator) {
  return root.evaluate((rootElement, sideRows) => {
    const frames: Frame[] = []
    const known = new Map<Element, number>()
    const frameOf = (el: Element | null): number => {
      if (el === null) return -1
      const found = known.get(el)
      if (found !== undefined) return found
      const css = getComputedStyle(el)
      const { display, overflowX, overflowY, textOverflow, position } = css
      const { left: l, top: t, right: r, bottom: b } = el.getBoundingClientRect()
      const clamped = css.webkitLineClamp !== 'none'
      const oneLine = el.matches('[data-one-line]')
      const style = { display, overflowX, overflowY, textOverflow, position, clamped, oneLine }
      const parent = frameOf(el.parentElement)
      frames.push({ l, t, r, b, ...style, sideRow: el.matches(sideRows), parent })
      known.set(el, frames.length - 1)
      return frames.length - 1
    }
    const isClipped = (el: Element | null): boolean =>
      el !== null && (getComputedStyle(el).clipPath === 'inset(50%)' || isClipped(el.parentElement))
    const isShown = (el: Element) =>
      el.checkVisibility({ visibilityProperty: true }) && !isClipped(el)

    const letters: Letter[] = []
    const walker = document.createTreeWalker(rootElement, NodeFilter.SHOW_TEXT)
    let number = 0
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const data = node.textContent ?? ''
      if (node.parentElement === null || !isShown(node.parentElement)) continue
      number += 1
      const text = data.trim().slice(0, 20)
      const frame = frameOf(node.parentElement)
      for (let index = 0; index < data.length; index += 1) {
        if (data.charAt(index).trim() === '') continue
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        const { left: l, top: t, right: r, bottom: b } = range.getBoundingClientRect()
        letters.push({ l, t, r, b, node: number, text, frame })
      }
    }
    return { letters, frames }
  }, SIDE_ROWS)
}

/** 문서와 root 안의 보이는 요소가 차지한 크기. */
function measureBoxes(root: Locator): Promise<Box[]> {
  return root.evaluate((rootElement, sideRows) => {
    const isClipped = (el: Element | null): boolean =>
      el !== null && (getComputedStyle(el).clipPath === 'inset(50%)' || isClipped(el.parentElement))
    const isShown = (el: Element) =>
      el.checkVisibility({ visibilityProperty: true }) && !isClipped(el)
    return [document.documentElement, ...rootElement.querySelectorAll('*')]
      .filter(isShown)
      .map((el) => {
        const style = getComputedStyle(el)
        const { overflowX, textOverflow, paddingTop, paddingBottom } = style
        return {
          overflowX,
          textOverflow,
          sideRow: el.matches(sideRows),
          tag: el.tagName,
          className: String(el.className),
          isField: el.matches('input:not([type]), textarea'),
          isPage: el === document.documentElement,
          isWider: el.scrollWidth > el.clientWidth,
          room: el.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom),
          lineHeight: parseFloat(style.lineHeight),
        }
      })
  }, SIDE_ROWS)
}

/** 옆으로 가는 줄과 말줄임하는 칸은 가로로 넘쳐도 정상이다. */
function goesSideways({ overflowX, textOverflow, sideRow }: Sideways): boolean {
  return textOverflow === 'ellipsis' || (overflowX === 'auto' && sideRow)
}

/** 글자를 조상의 칸과 견주어 나간 곳을 적고, 스크롤 칸에 가리지 않은 부분을 돌려준다. */
function clipLetter(letter: Letter, frames: readonly Frame[], problems: Set<string>): Rect {
  let { l, t, r, b } = letter
  let [checksX, checksY] = [true, true]
  let floating = false
  for (let box = frames[letter.frame]; box !== undefined; box = frames[box.parent]) {
    // display: contents인 요소는 칸이 없다.
    if (box.display === 'inline' || box.display === 'contents') continue
    // 겹쳐 띄운 칸은 저를 연 버튼의 칸 밖에 놓인다. 그 위로는 넘친 것을 자르는 조상만 본다.
    const clips = box.overflowX !== 'visible' || box.overflowY !== 'visible'
    if (floating && !clips && box.position !== 'fixed') continue
    floating ||= box.position === 'absolute'
    checksX &&= !goesSideways(box)
    const tuckedAway = box.oneLine && letter.t >= box.b - SLACK
    checksY &&= box.overflowY !== 'auto' && !box.clamped && !tuckedAway
    const outX = letter.l < box.l - SLACK || letter.r > box.r + SLACK
    const outY = letter.t < box.t - SLACK || letter.b > box.b + SLACK
    if (checksX && outX) problems.add(`가로로 나감: ${letter.text}`)
    if (checksY && outY) problems.add(`세로로 나감: ${letter.text}`)
    if (box.overflowX !== 'visible') {
      ;[l, t] = [Math.max(l, box.l), Math.max(t, box.t)]
      ;[r, b] = [Math.min(r, box.r), Math.min(b, box.b)]
    }
    if (box.position === 'fixed') break
  }
  return { l, t, r, b }
}

/** 보이는 글자를 모으고, 칸 밖으로 나간 곳을 problems에 적는다. 같은 노드의 같은 줄은 한 조각이다. */
function visiblePieces(
  letters: readonly Letter[],
  frames: readonly Frame[],
  problems: Set<string>,
): Piece[] {
  const pieces: Piece[] = []
  for (const letter of letters) {
    const { l, t, r, b } = clipLetter(letter, frames, problems)
    if (r <= l || b <= t) continue
    const { node, text } = letter
    const last = pieces.at(-1)
    if (last?.node === node && last.t === t && last.b === b)
      pieces[pieces.length - 1] = { ...last, r }
    else pieces.push({ node, text, l, t, r, b })
  }
  return pieces
}

function addOverlaps(pieces: readonly Piece[], problems: Set<string>): void {
  pieces.forEach((a, index) => {
    for (const other of pieces.slice(index + 1)) {
      const width = Math.min(a.r, other.r) - Math.max(a.l, other.l)
      const height = Math.min(a.b, other.b) - Math.max(a.t, other.t)
      if (a.node === other.node || width <= SLACK || height <= SLACK) continue
      problems.add(`겹침: ${a.text} / ${other.text}`)
    }
  })
}

/** 입력칸과 글 칸은 한 줄이 드는 높이만, 나머지는 가로로 넘치는지를 본다. */
function addBoxProblems(boxes: readonly Box[], problems: Set<string>): void {
  for (const box of boxes) {
    if (box.isField) {
      if (box.room < box.lineHeight - SLACK) problems.add(`한 줄보다 낮음: ${box.tag}`)
    } else if (box.isWider && (box.isPage || box.overflowX !== 'visible') && !goesSideways(box)) {
      problems.add(`칸이 가로로 넘침: ${box.tag} ${box.className}`)
    }
  }
}

/**
 * root 안에서 글자가 제 칸이나 화면 밖으로 나가거나, 다른 글자와 겹치거나, 칸이 가로로 넘친 곳. 스크롤 칸은 세로로
 * 넘치는 것만 정상이다. 옆으로 스크롤하는 추천 줄과 출구 줄, 말줄임하는 방 이름은 가로로 넘쳐도 정상이고,
 * 인접 지도의 방 이름은 두 줄에서 줄이고, 머리글의 체력과 도력은 들지 않는 최대치를 한 줄의 아래로 내려 자르므로
 * (`data-one-line`) 그 아래로 통째로 나가도 정상이다.
 */
export async function brokenText(root: Locator): Promise<string[]> {
  await root.page().evaluate(() => document.fonts.ready)
  const { letters, frames } = await measureLetters(root)
  const boxes = await measureBoxes(root)
  const problems = new Set<string>()
  addOverlaps(visiblePieces(letters, frames, problems), problems)
  addBoxProblems(boxes, problems)
  return [...problems]
}
