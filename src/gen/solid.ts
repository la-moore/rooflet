import type Module from 'manifold-3d';
import type {CrossSection, Manifold, Vec2, Vec3} from 'manifold-3d';
import type {Grid} from './quadGrid.ts';

export type Geometry = ReturnType<typeof geometry>;
export type ManifoldApi = Awaited<ReturnType<typeof Module>>;

export function geometry(api: ManifoldApi, tracked: Set<Manifold | CrossSection>, grid: Grid) {
  const {Manifold: M, CrossSection: C} = api;
  const track = <T extends Manifold | CrossSection>(solid: T) => (tracked.add(solid), solid);
  const move = (solid: Manifold,x: number,y: number,z: number) => track(solid.translate([x,y,z]));
  const turn = (solid: Manifold,x: number,y: number,z: number) => track(solid.rotate(x,y,z));
  const cube = (w: number,d: number,h: number,x=0,y=0,z=0) => move(track(M.cube([w,d,h],true)),x,y,z);
  const footprint = (cells: Iterable<number>) => track(C.union([...cells].map(id=>track(new C([grid.cells[id].poly as Vec2[]])))));
  const extrude = (shape: CrossSection,h: number,z=0) => shape.isEmpty() ? track(M.union([])) : move(track(shape.extrude(h)),0,0,z);
  // Disjoint bounding boxes prove an empty intersection without a boolean.
  const boxes = new WeakMap<Manifold, ReturnType<Manifold['boundingBox']>>();
  const box = (solid: Manifold) => {
    let bounds = boxes.get(solid);
    if (!bounds) boxes.set(solid,bounds = solid.boundingBox());
    return bounds;
  };
  const apart = (a: Manifold,b: Manifold) => {
    const p = box(a), q = box(b);
    return [0,1,2].some(i=>p.max[i]<q.min[i] || q.max[i]<p.min[i]);
  };
  const overlap = (a: Manifold,b: Manifold) => apart(a,b) ? 0 : track(a.intersect(b)).volume();
  // Counts connected shells above a volume, like decompose() but without building a solid per piece.
  const pieces = (solid: Manifold,minVolume: number) => {
    const {vertProperties:p,triVerts:t,numProp:n,mergeFromVert,mergeToVert} = solid.getMesh();
    const parent = new Int32Array(p.length/n).map((_,i)=>i);
    const find = (i: number) => {
      while (parent[i]!==i) i = parent[i] = parent[parent[i]];
      return i;
    };
    const join = (a: number,b: number) => { parent[find(a)] = find(b); };
    for (let i=0;i<mergeFromVert.length;i++) join(mergeFromVert[i],mergeToVert[i]);
    for (let i=0;i<t.length;i+=3) { join(t[i],t[i+1]); join(t[i],t[i+2]); }
    const volumes = new Map<number, number>();
    for (let i=0;i<t.length;i+=3) {
      const a = t[i]*n, b = t[i+1]*n, c = t[i+2]*n;
      const volume = (p[a]*(p[b+1]*p[c+2]-p[b+2]*p[c+1])-p[a+1]*(p[b]*p[c+2]-p[b+2]*p[c])+
        p[a+2]*(p[b]*p[c+1]-p[b+1]*p[c]))/6;
      const root = find(t[i]);
      volumes.set(root,(volumes.get(root)??0)+volume);
    }
    return [...volumes.values()].filter(volume=>volume>minVolume).length;
  };
  return {
    track, move, turn, cube, footprint, extrude, apart, overlap, pieces,
    section: (points: number[][]) => track(new C([points as Vec2[]])),
    triangulate: (polygons: number[][][]) => api.triangulate(polygons as Vec2[][]),
    polygons: (polygons: number[][][]) => track(new C(polygons as Vec2[][],'Positive')),
    circle: (radius: number, segments?: number) => track(C.circle(radius,segments)),
    union: (solids: Manifold[]) => track(M.union(solids)),
    hull: (solids: (Manifold | number[])[]) => track(M.hull(solids as (Manifold | Vec3)[])),
    union2: (shapes: CrossSection[]) => track(C.union(shapes)),
    subtract: <T extends Manifold | CrossSection>(a: T,b: NoInfer<T>) => track(a.subtract(b as never) as T),
    intersect: <T extends Manifold | CrossSection>(a: T,b: NoInfer<T>) => track(a.intersect(b as never) as T),
    offset: (shape: CrossSection,d: number,join: Parameters<CrossSection['offset']>[1]='Miter') => track(shape.offset(d,join,2,32)),
    mesh: (points: number[][],faces: number[][]) => track(new M(new api.Mesh({numProp:3,
      vertProperties:Float32Array.from(points.flat()),triVerts:Uint32Array.from(faces.flat())}))),
    compose: (solids: Manifold[]) => track(M.compose(solids)),
    components: <T extends Manifold | CrossSection>(solid: T) => (solid.decompose() as T[]).map(track)
  };
}
