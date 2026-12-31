// 좁은 화면의 `메뉴` 테스트 공용 도우미. 추천 줄에도 `소지품`과 `도움말`이 있으므로 버튼은 묶음 안에서 찾는다.
import { fireEvent, screen, within } from '@testing-library/react'

export type MenuItemName = '지도' | '소지품' | '방' | '주문' | '도움말' | '설정'

const MENU_BUTTON = [/^(메뉴|닫기)$/, { selector: '[aria-label="이동"] button' }] as const

/** `메뉴` 버튼. 열린 동안에는 이름이 `닫기`다. 방 패널을 열어 감춰진 동안에도 찾으려고 역할이 아니라 글로 찾는다. */
export const menuButton = () => screen.getByText(...MENU_BUTTON)

export const queryMenuButton = () => screen.queryByText(...MENU_BUTTON)

export const isMenuOpen = () => menuButton().getAttribute('aria-expanded') === 'true'

export const menuGroup = () => screen.getByRole('group', { name: '메뉴' })

/** 메뉴를 연다. 이미 열려 있으면 둔다. */
export function openMenu(): void {
  if (!isMenuOpen()) fireEvent.click(menuButton())
}

/** 메뉴를 열고 묶음 안의 버튼을 찾는다. */
export function menuItem(name: MenuItemName): HTMLElement {
  openMenu()
  return within(menuGroup()).getByRole('button', { name })
}

/** 메뉴에서 버튼 하나를 고른다. */
export function pickMenu(name: MenuItemName): void {
  fireEvent.click(menuItem(name))
}
