type WavefrontVertex = {
  p: number[];
  node: number;
  e1: number;
  e2: number;
  next: WavefrontVertex;
  prev: WavefrontVertex;
  v?: number[];
  reflex?: boolean;
  top?: number;
  slab?: {edge: number; nodes: number[]; extra: number[]};
};

// Weighted straight skeleton by wavefront simulation.
//
// Every edge of the outline moves inward at its weight (1 for an eave, 0 for a
// gable that stays put as a vertical wall). Between two events the wavefront
// keeps its topology, so each edge sweeps a trapezoid in plan. The trapezoids
// of one edge tile the plan of its roof face; the face rises at the same pitch
// from that edge, which gives one roof with a single eave height and true
// hips and valleys. Rings are counter-clockwise outlines and clockwise holes.
//
// Wavefront corners are recorded as shared nodes (position and time), so the
// swept trapezoids close into one watertight surface without boolean unions.

const MERGE = 1e-4;
const AREA = 1e-3;
const sub = (a: number[],b: number[]) => [a[0]-b[0],a[1]-b[1]];
const dot = (a: number[],b: number[]) => a[0]*b[0]+a[1]*b[1];
const crossZ = (a: number[],b: number[]) => a[0]*b[1]-a[1]*b[0];
const dist = (a: number[],b: number[]) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const at = (v: WavefrontVertex,s: number) => [v.p[0]+v.v![0]*s,v.p[1]+v.v![1]*s];

export function ringArea(ring: number[][]) {
  let sum = 0;
  for (let i=0;i<ring.length;i++) sum += crossZ(ring[i],ring[(i+1)%ring.length]);
  return sum/2;
}

export function straightSkeleton(rings: number[][][],weights: number[][]) {
  const edges: {a: number[]; b: number[]; u: number[]; n: number[]; c: number; w: number; quads: number[][][]}[] = [];
  const nodes: {p: number[]; t: number}[] = [];
  const parent: number[] = [];
  const slabs: NonNullable<WavefrontVertex['slab']>[] = [];
  const caps: number[][] = [];
  const live = new Set<WavefrontVertex>();
  const node = (p: number[],t: number) => (nodes.push({p:[...p],t}),parent.push(parent.length),nodes.length-1);
  const find = (i: number) => {
    while (parent[i]!==i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const join = (a: number,b: number) => { a = find(a); b = find(b); if (a!==b) parent[b] = a; };
  let time = 0;

  const base = rings.map((ring,r)=>{
    const ids = ring.map((a,i)=>{
      const b = ring[(i+1)%ring.length];
      const length = dist(a,b);
      const u = [(b[0]-a[0])/length,(b[1]-a[1])/length];
      const n = [-u[1],u[0]];
      edges.push({a,b,u,n,c:dot(n,a),w:weights[r][i],quads:[]});
      return edges.length-1;
    });
    const vertices: WavefrontVertex[] = ring.map((p,i)=>({p:[...p],node:node(p,0),e1:ids[(i+ring.length-1)%ring.length],e2:ids[i]} as WavefrontVertex));
    vertices.forEach((v,i)=>{
      v.next = vertices[(i+1)%vertices.length];
      v.prev = vertices[(i+vertices.length-1)%vertices.length];
      live.add(v);
    });
    return vertices.map(v=>v.node);
  });

  const velocity = (v: WavefrontVertex) => {
    const A = edges[v.e1], B = edges[v.e2];
    const cos = dot(A.n,B.n);
    if (Math.abs(A.w-B.w)<1e-12 && cos>-1+1e-9) {
      v.v = [(A.n[0]+B.n[0])*A.w/(1+cos),(A.n[1]+B.n[1])*A.w/(1+cos)];
    } else {
      const det = crossZ(A.n,B.n);
      v.v = Math.abs(det)>1e-9 ?
        [(A.w*B.n[1]-B.w*A.n[1])/det,(A.n[0]*B.w-B.n[0]*A.w)/det] : [0,0];
    }
    v.reflex = crossZ(A.u,B.u)<-1e-9;
  };
  const remove = (v: WavefrontVertex) => {
    v.prev.next = v.next;
    v.next.prev = v.prev;
    live.delete(v);
  };
  const cycles = () => {
    const seen = new Set(), result = [];
    for (const v of live) {
      if (seen.has(v)) continue;
      const cycle = [];
      for (let u=v;!seen.has(u);u=u.next) { seen.add(u); cycle.push(u); }
      result.push(cycle);
    }
    return result;
  };

  // Resolve everything that happens at the current instant: collapsed edges,
  // vertices meeting, reflex vertices splitting an opposite edge, and rings or
  // spikes that have no area left.
  const settle = () => {
    const swapped = new Set<WavefrontVertex>();
    for (let guard=0;guard<10000;guard++) {
      if (mergeOne() || dropDegenerate() || dropSpike() || splitOne(swapped)) continue;
      return;
    }
    throw new Error('Straight skeleton did not settle');
  };
  const mergeOne = () => {
    for (const v of live) {
      const n = v.next;
      if (n===v || dist(v.p,n.p)>=MERGE) continue;
      v.p = [(v.p[0]+n.p[0])/2,(v.p[1]+n.p[1])/2];
      join(v.node,n.node);
      nodes[find(v.node)].p = v.p;
      v.e2 = n.e2;
      v.slab = n.slab;
      remove(n);
      return true;
    }
    return false;
  };
  const dropDegenerate = () => {
    let changed = false;
    for (const cycle of cycles()) {
      if (cycle.length<3 || Math.abs(ringArea(cycle.map(v=>v.p)))<AREA) {
        // A ring that ends as a line or a sliver: corners that met share one
        // node, and whatever does not fold onto itself gets a flat cap.
        for (const [i,v] of cycle.entries()) for (const u of cycle.slice(i+1)) {
          if (dist(v.p,u.p)<MERGE) join(v.node,u.node);
        }
        if (cycle.length>=3) caps.push(cycle.map(v=>v.node));
        for (const v of cycle) live.delete(v);
        changed = true;
      }
    }
    return changed;
  };
  const dropSpike = () => {
    for (const v of live) {
      if (dot(edges[v.e1].n,edges[v.e2].n)>-1+1e-6) continue;
      // A spike between two opposite edges: keep the longer of them.
      caps.push([v.prev.node,v.node,v.next.node]);
      if (dist(v.prev.p,v.p)>=dist(v.p,v.next.p)) v.next.e1 = v.e1;
      else { v.prev.e2 = v.e2; v.prev.slab = v.slab; }
      remove(v);
      return true;
    }
    return false;
  };
  const splitOne = (swapped: Set<WavefrontVertex>) => {
    for (const v of live) velocity(v);
    for (const v of live) {
      if (!v.reflex) continue;
      for (const u of live) {
        if (u===v || u.next===v) continue;
        const a = u.p, b = u.next.p;
        if (dist(a,v.p)<MERGE) {
          // A reflex vertex reaches another vertex: exchange their outgoing edges.
          if (u===v.next || swapped.has(v) || swapped.has(u)) continue;
          const vn = v.next, un = u.next, ve = v.e2, vs = v.slab;
          v.e2 = u.e2; v.slab = u.slab; v.next = un; un.prev = v;
          u.e2 = ve; u.slab = vs; u.next = vn; vn.prev = u;
          join(v.node,u.node);
          swapped.add(v).add(u);
          return true;
        }
        if (dist(b,v.p)<MERGE) continue;
        const length = dist(a,b);
        if (length<MERGE) continue;
        const d = sub(b,a);
        const lambda = dot(sub(v.p,a),d)/(length*length);
        if (lambda<=0 || lambda>=1) continue;
        if (Math.abs(crossZ(d,sub(v.p,a)))/length>=MERGE) continue;
        // The reflex vertex splits the edge (or joins a hole to its outline).
        const E = u.e2, P = v.prev, N = v.next, B = u.next;
        u.slab?.extra.push(v.node);
        const left = {p:[...v.p],node:v.node,e1:v.e1,e2:E,slab:u.slab,prev:P,next:B};
        const right = {p:[...v.p],node:v.node,e1:E,e2:v.e2,slab:v.slab,prev:u,next:N};
        P.next = left; B.prev = left; u.next = right; N.prev = right;
        live.delete(v); live.add(left); live.add(right);
        return true;
      }
    }
    return false;
  };

  settle();
  for (let step=0;step<10000 && live.size;step++) {
    for (const v of live) velocity(v);
    let s = Infinity;
    for (const v of live) {
      const E = edges[v.e2], n = v.next;
      const rate = dot(sub(n.v!,v.v!),E.u);
      if (rate<-1e-12) {
        const when = -dot(sub(n.p,v.p),E.u)/rate;
        if (when>1e-9) s = Math.min(s,when);
      }
      if (!v.reflex) continue;
      for (const u of live) {
        if (u===v || u.next===v) continue;
        const F = edges[u.e2];
        const approach = dot(F.n,v.v!)-F.w;
        if (approach>-1e-12) continue;
        const when = (dot(F.n,v.p)-dot(F.n,u.p))/-approach;
        if (when<=1e-9 || when>=s) continue;
        const a = at(u,when), b = at(u.next,when), x = at(v,when);
        const length = dot(sub(b,a),F.u);
        if (length<=0) continue;
        const lambda = dot(sub(x,a),F.u)/length;
        if (lambda>=-1e-6 && lambda<=1+1e-6) s = when;
      }
    }
    if (!Number.isFinite(s)) {
      for (const cycle of cycles()) caps.push(cycle.map(v=>v.node));
      break;
    }
    time += s;
    for (const v of live) v.top = node(at(v,s),time);
    for (const v of live) {
      const quad = [v.p,v.next.p,at(v.next,s),at(v,s)];
      if (Math.abs(ringArea(quad))>1e-9) edges[v.e2].quads.push(quad);
      v.slab = {edge:v.e2,nodes:[v.node,v.next.node,v.next.top!,v.top!],extra:[]};
      slabs.push(v.slab);
    }
    for (const v of live) { v.p = nodes[v.top!].p; v.node = v.top!; }
    settle();
  }

  // Resolve shared nodes and order the split points along each slab's top.
  const resolve = (list: number[]) => {
    const out: number[] = [];
    for (const id of list.map(find)) if (out.at(-1)!==id) out.push(id);
    while (out.length>1 && out[0]===out.at(-1)) out.pop();
    return out;
  };
  const surface = [];
  for (const slab of slabs) {
    const u = edges[slab.edge].u;
    const extra = [...new Set(slab.extra.map(find))]
      .sort((a,b)=>dot(nodes[b].p,u)-dot(nodes[a].p,u));
    const [a,b,c,d] = slab.nodes;
    surface.push(resolve([a,b,c,...extra,d]));
  }
  // Edges that run out and straight back along a collapsed ring need no cap.
  const fold = (list: number[]) => {
    let out = resolve(list);
    for (let changed=true;changed && out.length>=3;) {
      changed = false;
      for (let i=0;i<out.length;i++) {
        if (out[(i+out.length-1)%out.length]!==out[(i+1)%out.length]) continue;
        out = resolve(out.filter((_,k)=>k!==i && k!==(i+1)%out.length));
        changed = true;
        break;
      }
    }
    return out;
  };
  for (const cap of caps) surface.push(fold(cap));
  return {
    edges, base,
    nodes:nodes.map((n,i)=>({...nodes[find(i)],root:find(i)})),
    surface:surface.filter(polygon=>polygon.length>=3)
  };
}

// A closed mesh between z = floor and the roof surface z = eave + tan·time.
// `triangulate` fills the outline (outline and holes) with triangles.
export function skeletonMesh({base,nodes,surface}: ReturnType<typeof straightSkeleton>,floor: number,eave: number,tan: number,triangulate: (rings: number[][][]) => number[][]) {
  const points = nodes.map(({p,t})=>[p[0],p[1],eave+tan*t]);
  const faces = [];
  for (const polygon of surface) {
    for (let k=1;k+1<polygon.length;k++) faces.push([polygon[0],polygon[k],polygon[k+1]]);
  }
  const bottom = base.map(ring=>ring.map(id=>(points.push([nodes[id].p[0],nodes[id].p[1],floor]),points.length-1)));
  for (const [r,ring] of base.entries()) {
    ring.forEach((id,i)=>{
      const j = (i+1)%ring.length;
      const a = bottom[r][i], b = bottom[r][j];
      faces.push([a,b,nodes[ring[j]].root],[a,nodes[ring[j]].root,nodes[id].root]);
    });
  }
  const flat = bottom.flat();
  for (const [a,b,c] of triangulate(base.map(ring=>ring.map(id=>nodes[id].p)))) {
    faces.push([flat[c],flat[b],flat[a]]);
  }
  return {points,faces:faces.filter(([a,b,c])=>a!==b && b!==c && a!==c)};
}
