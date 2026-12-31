import type { ErrorOverlayProps } from '../components/ErrorOverlay'

/** 오류가 없는 화면에 넘기는 값. */
export const NO_ERRORS: ErrorOverlayProps = {
  error: null,
  onDismissError: () => undefined,
  logoutFailed: false,
  onDismissLogoutFailed: () => undefined,
}
