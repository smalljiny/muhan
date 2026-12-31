import type { OverlaidErrors } from '../components/ErrorOverlay'

/** 오류가 없는 화면에 넘기는 값. */
export const NO_ERRORS: OverlaidErrors = {
  error: null,
  onDismissError: () => undefined,
  logoutFailed: false,
  onDismissLogoutFailed: () => undefined,
}
