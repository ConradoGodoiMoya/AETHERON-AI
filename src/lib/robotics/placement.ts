import { COMPONENT_BY_ID } from "./catalog";
import { geometryOf, snap } from "./geometry";
import type { PlacedPart } from "./types";

const MOUNT_SNAP_PX = 36;

/**
 * Grid snap, or magnetic snap of the part centre onto the nearest chassis/profile mount point.
 * Shared by the 2D and 3D benches; `mounted` tells the caller to play the click.
 */
export function snapPlacement(part: PlacedPart, x: number, y: number, parts: PlacedPart[]): { x: number; y: number; mounted: boolean } {
  const def = COMPONENT_BY_ID.get(part.defId);
  if (!def) return { x: snap(x), y: snap(y), mounted: false };
  const g = geometryOf(def);
  if (def.category !== "structure") {
    const cx = x + g.w / 2;
    const cy = y + g.h / 2;
    let best: { d: number; mx: number; my: number } | null = null;
    for (const other of parts) {
      if (other.uid === part.uid) continue;
      const od = COMPONENT_BY_ID.get(other.defId);
      if (od?.category !== "structure" || !od.mounts) continue;
      const og = geometryOf(od);
      const turns = (((other.rot ?? 0) / 90) % 4 + 4) % 4;
      for (const m of od.mounts) {
        let dx = m.x - og.w / 2;
        let dy = m.y - og.h / 2;
        for (let i = 0; i < turns; i++) [dx, dy] = [-dy, dx];
        const mx = other.x + og.w / 2 + dx;
        const my = other.y + og.h / 2 + dy;
        const d = Math.hypot(mx - cx, my - cy);
        if (d < MOUNT_SNAP_PX && (!best || d < best.d)) best = { d, mx, my };
      }
    }
    if (best) return { x: Math.round(best.mx - g.w / 2), y: Math.round(best.my - g.h / 2), mounted: true };
  }
  return { x: snap(x), y: snap(y), mounted: false };
}
