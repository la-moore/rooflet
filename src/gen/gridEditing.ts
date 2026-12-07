import {cellKey, MAX_CELLS, MAX_LEVEL, type Grid} from './grid.ts';
import {vertexGroups} from './contours.ts';

export function regions(grid: Grid, ids: Iterable<number>) {
  const remaining = new Set(ids);
  const result = [];
  while (remaining.size) {
    const queue = [remaining.values().next().value!];
    const region = new Set<number>();
    while (queue.length) {
      const id = queue.pop()!;
      if (!remaining.delete(id)) continue;
      region.add(id);
      for (const peer of grid.cells[id].neighbors) if (peer!==null) queue.push(peer);
    }
    result.push(region);
  }
  return result;
}

export function connected(grid: Grid, cells: ReadonlySet<string>) {
  const base = [];
  for (const key of cells) {
    const [id,level=0] = key.split(',').map(Number);
    if (!grid.cells[id] || level<0 || level>MAX_LEVEL) return false;
    if (level===0) base.push(id);
    else if (!cells.has(cellKey(id,level-1))) return false;
  }
  // Ground cells may join only at a corner: the body is bridged there.
  return vertexGroups(grid,base).length<=1;
}

export function columnHeight(cells: ReadonlySet<string>,id: number) {
  let level=0;
  while (cells.has(cellKey(id,level))) level++;
  return level;
}

export function editColumn(grid: Grid,cells: ReadonlySet<string>,id: number,direction: number) {
  if (!grid.cells[id]) return null;
  const level = columnHeight(cells,id);
  const next = new Set(cells);
  if (direction===1 && level<=MAX_LEVEL && cells.size<MAX_CELLS) next.add(cellKey(id,level));
  else if (direction===-1 && level>0) next.delete(cellKey(id,level-1));
  else return null;
  return connected(grid,next) ? next : null;
}

