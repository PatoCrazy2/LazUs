/**
 * Construye el path SVG de una cápsula redondeada (pill) cuya arista superior e inferior
 * se contraen hacia adentro ("reducción" óptica Liquid Glass) exactamente en `centerX`.
 */
export function buildPinchedPillPath(
  width: number,
  height: number,
  centerX: number,
  pinchDepth: number,
  halfSpan: number,
  inset = 0
): string {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const topY = inset
  const botY = h - inset
  const r = Math.max(1, (botY - topY) / 2)
  const leftX = inset + r
  const rightX = Math.max(leftX + 1, w - inset - r)

  const depth = Math.max(0, Math.min(pinchDepth, r * 0.35))
  if (depth <= 0.05 || rightX - leftX < 16) {
    return [
      `M ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
      `L ${rightX.toFixed(2)} ${topY.toFixed(2)}`,
      `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${rightX.toFixed(2)} ${botY.toFixed(2)}`,
      `L ${leftX.toFixed(2)} ${botY.toFixed(2)}`,
      `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
      'Z',
    ].join(' ')
  }

  const maxSpan = (rightX - leftX) * 0.46
  const span = Math.max(14, Math.min(halfSpan, maxSpan))
  const clampedCx = Math.max(leftX + span * 0.45, Math.min(rightX - span * 0.45, centerX))
  const pStart = Math.max(leftX, clampedCx - span)
  const pEnd = Math.min(rightX, clampedCx + span)

  const leftDx = clampedCx - pStart
  const rightDx = pEnd - clampedCx
  const topPinchY = topY + depth
  const botPinchY = botY - depth

  return [
    `M ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
    `L ${pStart.toFixed(2)} ${topY.toFixed(2)}`,
    `C ${(pStart + leftDx * 0.52).toFixed(2)} ${topY.toFixed(2)}, ${(clampedCx - leftDx * 0.48).toFixed(2)} ${topPinchY.toFixed(2)}, ${clampedCx.toFixed(2)} ${topPinchY.toFixed(2)}`,
    `C ${(clampedCx + rightDx * 0.48).toFixed(2)} ${topPinchY.toFixed(2)}, ${(pEnd - rightDx * 0.52).toFixed(2)} ${topY.toFixed(2)}, ${pEnd.toFixed(2)} ${topY.toFixed(2)}`,
    `L ${rightX.toFixed(2)} ${topY.toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${rightX.toFixed(2)} ${botY.toFixed(2)}`,
    `L ${pEnd.toFixed(2)} ${botY.toFixed(2)}`,
    `C ${(pEnd - rightDx * 0.52).toFixed(2)} ${botY.toFixed(2)}, ${(clampedCx + rightDx * 0.48).toFixed(2)} ${botPinchY.toFixed(2)}, ${clampedCx.toFixed(2)} ${botPinchY.toFixed(2)}`,
    `C ${(clampedCx - leftDx * 0.48).toFixed(2)} ${botPinchY.toFixed(2)}, ${(pStart + leftDx * 0.52).toFixed(2)} ${botY.toFixed(2)}, ${pStart.toFixed(2)} ${botY.toFixed(2)}`,
    `L ${leftX.toFixed(2)} ${botY.toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
    'Z',
  ].join(' ')
}
