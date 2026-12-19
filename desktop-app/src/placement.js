// Where the floating orb sits. Pure functions (tested): default corner, edge snapping, restoring a saved spot.
const MARGIN = 12, SNAP = 28;

/** Bottom-right corner of a display's work area (above the taskbar, wherever the taskbar is). */
function corner(workArea, box) {
  return { x: workArea.x + workArea.width - box - MARGIN, y: workArea.y + workArea.height - box - MARGIN };
}

/** Keep the orb fully on the work area, and pull it to an edge when it's dropped near one. */
function settle(pos, workArea, box) {
  let x = Math.min(Math.max(pos.x, workArea.x), workArea.x + workArea.width - box);
  let y = Math.min(Math.max(pos.y, workArea.y), workArea.y + workArea.height - box);
  const left = x - workArea.x, right = workArea.x + workArea.width - box - x;
  const top = y - workArea.y, bottom = workArea.y + workArea.height - box - y;
  if (left < SNAP) x = workArea.x + MARGIN; else if (right < SNAP) x = workArea.x + workArea.width - box - MARGIN;
  if (top < SNAP) y = workArea.y + MARGIN; else if (bottom < SNAP) y = workArea.y + workArea.height - box - MARGIN;
  return { x: Math.round(x), y: Math.round(y) };
}

/** The display a point is on (or the nearest one). */
function displayFor(point, displays) {
  const inside = displays.find((d) => point.x >= d.bounds.x && point.x < d.bounds.x + d.bounds.width && point.y >= d.bounds.y && point.y < d.bounds.y + d.bounds.height);
  if (inside) return inside;
  const dist = (d) => Math.hypot(point.x - (d.bounds.x + d.bounds.width / 2), point.y - (d.bounds.y + d.bounds.height / 2));
  return [...displays].sort((a, b) => dist(a) - dist(b))[0];
}

/**
 * Saved spot: {displayId, fx, fy} as fractions of that display's work area, so it survives resolution and scaling
 * changes. If that display is gone, the orb goes to the primary display's corner.
 */
function restore(saved, displays, primary, box) {
  const d = saved && displays.find((x) => x.id === saved.displayId);
  if (!d || !Number.isFinite(saved.fx) || !Number.isFinite(saved.fy)) return corner(primary.workArea, box);
  const wa = d.workArea;
  return settle({ x: wa.x + saved.fx * (wa.width - box), y: wa.y + saved.fy * (wa.height - box) }, wa, box);
}
function remember(pos, displays, box) {
  const d = displayFor({ x: pos.x + box / 2, y: pos.y + box / 2 }, displays), wa = d.workArea;
  return { displayId: d.id, fx: (pos.x - wa.x) / Math.max(1, wa.width - box), fy: (pos.y - wa.y) / Math.max(1, wa.height - box) };
}

/** A window that covers its whole display (games, slideshows, full-screen video). */
function isFullScreen(fg, displays) {
  if (!fg || !(fg.width > 0)) return false;
  if (/^(explorer|alice|electron|searchhost|startmenuexperiencehost|shellexperiencehost)$/i.test(fg.process || '')) return false;
  return displays.some((d) => fg.x <= d.bounds.x && fg.y <= d.bounds.y && fg.x + fg.width >= d.bounds.x + d.bounds.width && fg.y + fg.height >= d.bounds.y + d.bounds.height);
}

module.exports = { corner, settle, displayFor, restore, remember, isFullScreen, MARGIN };
