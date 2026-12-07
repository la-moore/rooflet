import type {CrossSection} from 'manifold-3d';
import type {Grid} from './grid.ts';
import type {Geometry} from './solid.ts';

export const CHAMFER = 3;
export const CORNER_RADIUS = 6;
export const chamfer = (g: Geometry,shape: CrossSection) =>
  g.offset(g.offset(shape,-CHAMFER),CHAMFER,'Square');

export function vertexGroups(grid: Grid, ids: Iterable<number>) {
  const remaining = new Set(ids);
  const atVertex = new Map<string, number[]>();
  for (const id of remaining) for (const p of grid.cells[id].poly) {
    const key = String(p);
    const peers = atVertex.get(key) ?? [];
    peers.push(id);
    atVertex.set(key,peers);
  }
  const groups: Set<number>[] = [];
  while (remaining.size) {
    const group = new Set<number>();
    const stack = [remaining.values().next().value!];
    while (stack.length) {
      const id = stack.pop()!;
      if (!remaining.delete(id)) continue;
      group.add(id);
      for (const p of grid.cells[id].poly) stack.push(...atVertex.get(String(p))!);
    }
    groups.push(group);
  }
  return groups;
}

export function groupContour(g: Geometry, grid: Grid, ids: Iterable<number>, radius: number) {
  const footprint = g.union2([...ids].map(id=>g.section(grid.cells[id].poly)));
  // The opening used for ordinary convex outlines would also erode the
  // narrow bridge. Trim convex corners locally on nonconvex outlines.
  const original = footprint.toPolygons();
  const ring = original[0];
  const convex = original.length===1 && new Set(ring.map(String)).size===ring.length &&
    ring.every((b,i)=>{
      const a = ring[(i+ring.length-1)%ring.length], c = ring[(i+1)%ring.length];
      return (b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])>=0;
    });
  if (!radius || convex) return {closed:footprint,shape:chamfer(g,footprint)};
  const closed = g.track(g.offset(g.offset(footprint,radius,'Square'),-radius,'Square').simplify(.001));
  const contours = closed.toPolygons().map(ring=>ring.flatMap((b,i)=>{
    const a = ring[(i+ring.length-1)%ring.length], c = ring[(i+1)%ring.length];
    const ux = b[0]-a[0], uy = b[1]-a[1], vx = c[0]-b[0], vy = c[1]-b[1];
    const angle = Math.atan2(ux*vy-uy*vx,ux*vx+uy*vy);
    if (angle<=.001) return [b];
    const u = Math.hypot(ux,uy), v = Math.hypot(vx,vy);
    const trim = CHAMFER*(Math.tan(angle/2)-Math.tan(angle/4));
    const start = Math.min(trim,u/2)/u, end = Math.min(trim,v/2)/v;
    return [[b[0]-ux*start,b[1]-uy*start],[b[0]+vx*end,b[1]+vy*end]];
  }));
  return {closed,shape:g.track(g.polygons(contours).simplify(.001))};
}
