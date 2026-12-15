type Point = { x: number; y: number };

export function fitLightboxImage({
  naturalWidth,
  naturalHeight,
  viewportWidth,
  viewportHeight
}: {
  naturalWidth: number;
  naturalHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}): { width: number; height: number } | null {
  if (
    ![naturalWidth, naturalHeight, viewportWidth, viewportHeight].every(
      (value) => Number.isFinite(value) && value > 0
    )
  )
    return null;
  const scale = Math.min(
    1,
    viewportWidth / naturalWidth,
    viewportHeight / naturalHeight
  );
  return { width: naturalWidth * scale, height: naturalHeight * scale };
}

export function clampLightboxZoom(value: number): number {
  return Number.isFinite(value) ? Math.min(4, Math.max(1, value)) : 1;
}

/** Keep the same media point under the cursor when the rendered scale changes. */
export function lightboxZoomScroll({
  point,
  scroll,
  previousOffset,
  nextOffset,
  previousZoom,
  nextZoom
}: {
  point: Point;
  scroll: Point;
  previousOffset: Point;
  nextOffset: Point;
  previousZoom: number;
  nextZoom: number;
}): Point {
  const ratio = nextZoom / previousZoom;
  return {
    x: nextOffset.x + (scroll.x + point.x - previousOffset.x) * ratio - point.x,
    y: nextOffset.y + (scroll.y + point.y - previousOffset.y) * ratio - point.y
  };
}
