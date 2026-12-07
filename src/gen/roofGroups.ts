import type {Storey} from './pipeline.ts';
import type {Grid} from './grid.ts';
import {regions} from './gridEditing.ts';

type RoofCell = {id: number; entry: number; wall?: number; ridge?: number};
export type RoofGroup = {kind: 'flat' | 'wing' | 'shed' | 'hip'; region: number; cells: number[]; strip: RoofCell[]; partner: RoofCell[] | null;
  // A hip that wraps around the storey above: one gentle slope from its walls.
  lean?: boolean};

export const opposite = (side: number) => (side+2)%4;

// Which eave sides of a cell lean against the storey above. A strip or band
// stops where this changes, so a roof never runs half along a wall.
const contact = (grid: Grid,upper: Set<number> | undefined,id: number,sides: number[]) => sides.map(side=>{
  const peer = grid.cells[id].neighbors[side];
  return peer!==null && !!upper?.has(peer);
}).join();

function trace(grid: Grid,available: Set<number>,start: number,entry: number,upper?: Set<number>) {
  const visited = new Set();
  const cells = [];
  let id = start;
  const touch = (id: number,entry: number) => contact(grid,upper,id,[(entry+1)%4,(entry+3)%4]);
  const first = touch(start,entry);
  while (available.has(id) && !visited.has(id) && touch(id,entry)===first) {
    visited.add(id);
    cells.push({id,entry});
    const next = grid.cells[id].neighbors[opposite(entry)];
    if (next===null) break;
    entry = grid.cells[next].neighbors.indexOf(id);
    id = next;
  }
  return cells;
}

// Two parallel strips side by side share one ridge along their common edges.
// `off` picks the partner side: (entry+1) or (entry+3).
function traceBand(grid: Grid,available: Set<number>,start: number,entry: number,off: number,upper?: Set<number>) {
  const used = new Set();
  const strip = [], partner = [];
  let id = start, prev = null, first = null;
  while (available.has(id) && !used.has(id)) {
    const ridge = (entry+off)%4;
    const peer = grid.cells[id].neighbors[ridge];
    if (peer===null || peer===id || !available.has(peer) || used.has(peer)) break;
    const facing = grid.cells[peer].neighbors.indexOf(id);
    const peerEntry = (facing+off)%4;
    const touch = contact(grid,upper,id,[opposite(ridge)])+';'+contact(grid,upper,peer,[opposite(facing)]);
    if ((first ??= touch)!==touch) break;
    if (prev && (grid.cells[prev.id].neighbors[opposite(prev.entry)]!==peer ||
      grid.cells[peer].neighbors[peerEntry]!==prev.id)) break;
    strip.push({id,entry,ridge});
    partner.push(prev = {id:peer,entry:peerEntry,ridge:facing});
    used.add(id).add(peer);
    const next = grid.cells[id].neighbors[opposite(entry)];
    if (next===null) break;
    entry = grid.cells[next].neighbors.indexOf(id);
    id = next;
  }
  return {strip,partner};
}

export const rowsOf = (group: RoofGroup) => group.partner ? [group.strip,group.partner] : [group.strip];
export const isEnd = (cell: Pick<RoofCell, 'entry'>,side: number) => side===cell.entry || side===opposite(cell.entry);

export const isPitched = (group: RoofGroup) => group.kind==='wing' || group.kind==='shed' || group.kind==='hip';
const wallSides = (grid: Grid,upper: Set<number> | undefined,id: number) => grid.cells[id].neighbors.flatMap((peer,side)=>peer!==null && upper?.has(peer) ? [side] : []);

// A roof that touches the storey above along its eave side leans against the
// wall: one slope from the wall outward, one cell deep. A strip turns into a
// shed; a band (two cells deep) or a strip between two walls is a terrace.
// A ridge that only ends at the wall (perpendicular) stays a gable.
function lean(grid: Grid,upper: Set<number> | undefined,groups: RoofGroup[]) {
  for (const group of groups) {
    if (group.kind!=='wing') continue;
    const sides = rowsOf(group).flat().map(cell=>
      wallSides(grid,upper,cell.id).filter(side=>!isEnd(cell,side)));
    if (sides.every(list=>!list.length)) continue;
    if (group.partner || sides.some(list=>list.length!==1)) { group.kind = 'flat'; continue; }
    group.kind = 'shed';
    group.strip.forEach((cell,i)=>cell.wall = sides[i][0]);
  }
}

// Wings touching along eave sides would form a saw of parallel ridges.
// Like Townscaper, anything three strips wide becomes a flat terrace.
function settle(grid: Grid,groups: RoofGroup[],upper?: Set<number>) {
  const owner = () => new Map<number, {group: RoofGroup; cell: RoofCell}>(groups.flatMap(group=>isPitched(group) ?
    rowsOf(group).flat().map(cell=>[cell.id,{group,cell}]) : []));
  let byCell = owner();
  for (const group of groups) {
    if (group.kind!=='wing' || group.partner || group.strip.length!==1) continue;
    const cell = group.strip[0];
    // A lone cell against one wall leans on it.
    const walls = wallSides(grid,upper,cell.id);
    if (walls.length===1) { cell.entry = (walls[0]+1)%4; continue; }
    const sideContacts = (entry: number) => grid.cells[cell.id].neighbors.filter((peer,side)=>{
      const other = peer===null ? undefined : byCell.get(peer);
      return other && other.group!==group && !isEnd({entry},side) && !isEnd(other.cell,grid.cells[peer!].neighbors.indexOf(cell.id));
    }).length;
    if (sideContacts((cell.entry+1)%4)<sideContacts(cell.entry)) cell.entry = (cell.entry+1)%4;
  }
  lean(grid,upper,groups);
  byCell = owner();
  let changed = true;
  while (changed) {
    changed = false;
    byCell = owner();
    for (const [id,{group,cell}] of byCell) {
      for (const [side,peer] of grid.cells[id].neighbors.entries()) {
        const other = peer===null ? undefined : byCell.get(peer);
        if (!other || other.group===group || isEnd(cell,side)) continue;
        if (isEnd(other.cell,grid.cells[peer!].neighbors.indexOf(id))) continue;
        group.kind = other.group.kind = 'flat';
        changed = true;
      }
      if (changed) break;
    }
  }
}

// Cells whose every corner is surclosed by the region sit inside a block at
// least three strips wide. The block and its rim become a terrace.
function blocks(grid: Grid,ids: Set<number>) {
  const around = new Map<string, {cells: number[]; open: boolean}>();
  for (const cell of grid.cells) for (const [i,[x,y]] of cell.poly.entries()) {
    const key = x.toFixed(4)+','+y.toFixed(4);
    if (!around.has(key)) around.set(key,{cells:[],open:false});
    const entry = around.get(key)!;
    entry.cells.push(cell.id);
    if (cell.neighbors[i]===null || cell.neighbors[(i+3)%4]===null) entry.open = true;
  }
  const corners = (id: number) => grid.cells[id].poly.map(([x,y])=>around.get(x.toFixed(4)+','+y.toFixed(4))!);
  const inner = ({cells,open}: {cells: number[]; open: boolean}) => !open && cells.every(id=>ids.has(id));
  const result = new Set();
  for (const id of ids) {
    if (!corners(id).every(inner)) continue;
    for (const corner of corners(id)) for (const peer of corner.cells) result.add(peer);
  }
  return result;
}

export function flatGroup(region: number, ids: Iterable<number>): RoofGroup {
  const cells = [...ids];
  return {kind:'flat',region,cells,strip:cells.map(id=>({id,entry:0})),partner:null};
}

export function hipGroup(region: number, ids: Iterable<number>): RoofGroup {
  const cells = [...ids];
  return {kind:'hip',region,cells,strip:cells.map(id=>({id,entry:0})),partner:null};
}

// `grouping` off: every region is one hipped roof, no strips or terraces.
// `wings` off: regions are still classified, but strips end in hips
// instead of gables.
export function classifyRoofs(grid: Grid, storey: Pick<Storey, 'regions' | 'upper'>, {grouping = true, wings = true} = {}) {
  const groups: RoofGroup[] = [];
  for (const [region,joined] of storey.regions.entries()) {
    if (!grouping) {
      groups.push(hipGroup(region,joined));
      continue;
    }
    // Parts touching only at a corner bridge are classified one by one; the
    // area stays pitched only when every part roofs over by the rules.
    const parts = regions(grid,joined).map(ids=>classifyRegion(grid,storey.upper,region,ids));
    if (!parts.every(part=>part.every(isPitched))) groups.push(flatGroup(region,joined));
    // Without gables a strip is just a hipped roof; sheds keep leaning.
    else groups.push(...parts.flat().map(group=>wings || group.kind!=='wing' ? group : {...group,kind:'hip' as const}));
  }
  return groups;
}

function classifyRegion(grid: Grid, upper: Set<number> | undefined, region: number, ids: Set<number>): RoofGroup[] {
  const storey = {upper};
  const candidates = (available: Set<number>) => {
    const result: Pick<RoofGroup, 'strip' | 'partner'>[] = [];
    for (const id of available) for (let side=0;side<4;side++) {
      result.push({strip:trace(grid,available,id,side,storey.upper),partner:null});
      for (const off of [1,3]) {
        const band = traceBand(grid,available,id,side,off,storey.upper);
        if (band.strip.length>1) result.push(band);
      }
    }
    return result;
  };
  // A slope never runs down onto a terrace: a region that does not roof
  // over completely by the rules is one terrace.
  const deck = () => [flatGroup(region,ids)];
  if (blocks(grid,ids).size) return deck();
  // A roof leans on the storey above only when every cell of it does;
  // a region that touches that wall only in part is a veranda.
  const touching = [...ids].filter(id=>grid.cells[id].neighbors.some(peer=>peer!==null && storey.upper?.has(peer)));
  // A ring one cell deep around the storey above wraps around it as one
  // lean-to with hipped corners. A cell that touches that storey only at a
  // vertex must be a ring corner between two cells leaning on its walls: a
  // cell running on past the wall would twist the slope into a fin.
  const wrap = (): RoofGroup[] | null => {
    const point = ([x,y]: number[]) => x.toFixed(4)+','+y.toFixed(4);
    const corners = new Set(grid.cells.flatMap(cell=>upper?.has(cell.id) ? cell.poly.map(point) : []));
    const leaning = new Set(touching);
    const corner = (id: number) => grid.cells[id].poly.some(p=>corners.has(point(p))) &&
      grid.cells[id].neighbors.filter(peer=>peer!==null && leaning.has(peer)).length>=2;
    if (!touching.length || ![...ids].every(id=>leaning.has(id) || corner(id))) return null;
    const cells = [...ids].map(id=>({id,entry:0}));
    return [{kind:'hip',region,cells:cells.map(c=>c.id),strip:cells,partner:null,lean:true}];
  };
  if (touching.length && touching.length<ids.size) return wrap() ?? deck();
  const rest = [...ids];
  const size = ({strip,partner}: Pick<RoofGroup, 'strip' | 'partner'>) => strip.length*(partner?2:1);
  const largest = (list: ReturnType<typeof candidates>) => list.reduce<typeof list[number] | null>((best,c)=>!best || size(c)>size(best) ||
    size(c)===size(best) && c.strip.length>best.strip.length ? c : best,null);
  // Greedy from a given first wing, so a long strip cannot strand the
  // cells beside it as a terrace when a band would have roofed them.
  const partition = (first: ReturnType<typeof candidates>[number]) => {
    const remaining = new Set(rest);
    const groups: RoofGroup[] = [];
    let pick: typeof first | null = first;
    while (remaining.size) {
      pick ??= largest(candidates(remaining));
      const {strip,partner} = pick!;
      const cells = [...strip,...(partner??[])].map(cell=>({...cell}));
      const own = {strip:cells.slice(0,strip.length),partner:partner?cells.slice(strip.length):null};
      const pinched = cells.length===1 && grid.cells[strip[0].id].neighbors.filter(peer=>peer!==null && storey.upper?.has(peer)).length>=2;
      groups.push({kind:pinched?'flat':'wing',region,cells:cells.map(c=>c.id),...own});
      for (const cell of cells) remaining.delete(cell.id);
      pick = null;
    }
    settle(grid,groups,storey.upper);
    const roofed = groups.every(isPitched) ? rest.length : 0;
    return {groups,score:[roofed,-groups.length]};
  };
  const seen = new Set();
  let best = null;
  for (const first of candidates(new Set(rest))) {
    const key = [...first.strip,...(first.partner??[])].map(c=>c.id+':'+c.entry).sort().join();
    if (seen.has(key)) continue;
    seen.add(key);
    const option = partition(first);
    if (!best || option.score[0]>best.score[0] ||
      option.score[0]===best.score[0] && option.score[1]>best.score[1]) best = option;
  }
  if (best?.score[0]) return best.groups;
  // Cells that fit no strip or band, such as three around one corner,
  // still get one hipped roof unless the region leans on a wall or is
  // three strips wide somewhere (a cell between two others).
  else if (!touching.length && ![...ids].some(id=>{
    const peers = grid.cells[id].neighbors;
    return [0,1].some(side=>{
      const a = peers[side], b = peers[side+2];
      return a!==null && b!==null && ids.has(a) && ids.has(b);
    });
  })) {
    const cells = [...ids].map(id=>({id,entry:0}));
    return [{kind:'hip',region,cells:cells.map(c=>c.id),strip:cells,partner:null}];
  }
  return wrap() ?? deck();
}

