/**
 * 要素が DOM に接続されており可視状態かを安全に判定する
 * (iOS WebKit < 17.4 の checkVisibility 未実装対策と、未接続要素での強制レイアウト回避)
 */
export function isElementVisible(element: Element): boolean {
  if (!element.isConnected) {
    return false
  }

  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility()
  }

  const style = getComputedStyle(element)
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    element.getClientRects().length > 0
  )
}
