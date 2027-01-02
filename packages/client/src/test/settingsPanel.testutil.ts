import { pickMenu } from './gameMenu.testutil'

/** 좁은 화면에서 메뉴를 거쳐 `설정` 패널을 연다. 이미 열려 있으면 둔다. */
export function openSettings(): void {
  if (document.getElementById('settings-panel')?.hidden === false) return
  pickMenu('설정')
}
