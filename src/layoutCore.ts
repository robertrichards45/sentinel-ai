/** Folding-screen layout math (pure, unit-tested). See layout.ts. */
/** Pure, unit-tested: is a window this size an unfolded (tablet-like) screen? */
export function isWide(width: number, height: number): boolean {
  // Regular phones are under ~440 pt wide in portrait. Unfolded inner screens are ~600-900 pt and close to square.
  return width >= 600 && width / Math.max(height, 1) >= 0.62;
}

/** Width of the left (current screen) pane when the Talk pane sits beside it. */
export function splitWidths(width: number): { left: number; right: number } {
  const minimum = Math.min(340, Math.floor(width / 2));
  const right = Math.round(Math.min(Math.max(width * 0.46, minimum), 520));
  return { left: width - right, right };
}

/** Use the unfolded window's actual safe area. Leave room for the divider between the panes. */
export function innerLayout(width: number, leftInset: number, rightInset: number, fontScale = 1) {
  const usableWidth = Math.max(0, width - leftInset - rightInset);
  const compact = usableWidth < 852;
  const railWidth = compact ? 60 : 92;
  const paneWidth = Math.max(0, Math.floor(usableWidth - railWidth - 1));
  const minPane = 264 * Math.max(1, fontScale / 1.2);
  const panes = splitWidths(paneWidth);
  return { compact, railWidth, split: panes.left >= minPane && panes.right >= minPane, ...panes };
}

export function coverLayout(width: number, height: number, insets: { left: number; right: number; top: number; bottom: number }, camera: boolean) {
  const usableWidth = Math.max(0, width - insets.left - insets.right);
  const usableHeight = Math.max(0, height - insets.top - insets.bottom);
  const compact = usableWidth < 390 || usableHeight < 620 || camera;
  const orbSize = Math.max(1, Math.round(Math.min(usableWidth * 0.39, usableHeight * (camera ? 0.16 : 0.24), 188)));
  return { compact, orbSize, dockSize: compact ? 64 : 76, padding: compact ? 14 : 22 };
}

/**
 * Is this the cover (outer) screen of a folding phone? The iPhone Duo cover screen is unusually wide for its
 * height (about 466 x 678 pt), unlike any regular iPhone (about 0.46). The Z Fold cover screen is phone-shaped,
 * so Android also checks the model (see layout.ts).
 */
export function isCoverShape(width: number, height: number): boolean {
  const r = width / Math.max(height, 1);
  return width < 600 && r >= 0.6 && r <= 0.9;
}

/** Galaxy Z Fold model numbers start with SM-F9 (SM-F7 is the Flip, which has no big inner screen). */
export const isFoldModel = (model?: string) => !!model && (/^SM-F9\d/i.test(model) || /\bfold\b/i.test(model));
