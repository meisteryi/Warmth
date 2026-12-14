export interface SelectionViewport {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function highlightToolbarPosition(
  lastLine: { left: number; right: number; bottom: number },
  viewport: SelectionViewport,
  size: { width: number; height: number },
  inset: { left: number; right: number; bottom: number },
) {
  const minX = viewport.left + Math.max(8, inset.left);
  const maxX = viewport.left + viewport.width - Math.max(8, inset.right) - size.width;
  const anchorX = (lastLine.left + lastLine.right - size.width) / 2;
  const below = lastLine.bottom + 18;
  const dock = viewport.top + viewport.height - Math.max(8, inset.bottom) - size.height;
  return { left: Math.max(minX, Math.min(maxX, anchorX)), top: Math.min(below, dock), docked: below > dock };
}
