import type {GenerationContext, Slot, Storey} from '../pipeline.ts';
import type {Layer, Rule} from '../../rules/default.ts';
import {cellKey} from '../quadGrid.ts';
import {apply, applies} from '../../rules/runner.ts';
import {catalog, makeInsert, matches, missesRoofs, recordInsert, select} from './inserts.ts';

type WindowAsset = ReturnType<typeof catalog<'window'>>[number];
type Facade = {storey: Storey; slots: Slot[]; doors: number; styles: WindowAsset[]; preferred?: WindowAsset; asset?: WindowAsset; count: number; id: string};

// Facades waiting for windows: the rule only collects them, the layer then
// scatters the building's share of windows over all of them at once.
const pending = new WeakMap<GenerationContext, Facade[]>();

export function placeWindow({ctx,storey,facade,rule}: {ctx: GenerationContext; storey: Storey; facade: Slot[]; rule: Rule}, {set}: {set: string[]}, id: string) {
  if (ctx.density<=0) return;
  const styles = select(ctx,'window',set);
  const list = pending.get(ctx) ?? [];
  pending.set(ctx,list);
  list.push({storey,slots:facade.filter(slot=>applies(rule,{slot})),doors:facade.filter(slot=>slot.door).length,styles,count:0,id});
}

// A house has a small palette of window styles that grows with its size: one
// style for 1–2 cells, two for 3–4, three for 5–6, at most four. Facades take
// the palette's styles in turn, and each facade keeps one style.
const paletteSize = (cells: number) => Math.min(4,Math.max(1,Math.ceil(cells/2)));

// The facade's own style comes first, then the rest of the palette; only where
// none of them fits (a wide window on a short or curved wall) does a style from
// outside the palette join it.
function fit(ctx: GenerationContext,facade: Facade,slot: Slot,palette: WindowAsset[],order: WindowAsset[]) {
  const candidates = facade.asset ? [facade.asset] : [...new Set([
    ...(facade.preferred ? [facade.preferred] : []),...palette,...order
  ])].filter(asset=>facade.styles.includes(asset));
  for (const asset of candidates) {
    if (!matches(asset,slot)) continue;
    const insert = makeInsert(ctx,facade.storey,slot,asset);
    if (!missesRoofs(ctx,insert.solid)) continue;
    facade.asset = asset;
    if (!palette.includes(asset)) palette.push(asset);
    recordInsert(ctx,facade.storey,slot,asset,insert,facade.id);
    return true;
  }
  return false;
}

// Windows go to random free slots of the whole building, so storeys and
// facades differ instead of repeating one row. A slot right above or below a
// window, or on a facade that already has many, is less likely to be chosen.
function scatter(ctx: GenerationContext,facades: Facade[]) {
  const doors = facades.reduce((sum,facade)=>sum+facade.doors,0);
  let total = facades.reduce((sum,facade)=>sum+facade.slots.length+facade.doors,0);
  const open = facades.flatMap(facade=>facade.slots.map(slot=>({facade,slot})));
  const lit = new Set<string>();
  const order = [...new Set(facades.flatMap(facade=>facade.styles))];
  for (let i=order.length-1;i>0;i--) {
    const j = Math.floor(ctx.random()*(i+1));
    [order[i],order[j]] = [order[j],order[i]];
  }
  const palette = order.slice(0,paletteSize(ctx.cells.size));
  facades.forEach((facade,index)=>facade.preferred = palette[index%palette.length]);
  const column = (level: number,slot: Slot) => level+':'+slot.cell+':'+slot.side;
  let placed = 0;
  while (open.length && placed<Math.round(ctx.density*total)-doors) {
    const weights = open.map(({facade,slot})=>{
      const level = facade.storey.level;
      const stacked = [level-1,level+1].filter(other=>lit.has(column(other,slot))).length;
      return .3**stacked/(1+facade.count);
    });
    let r = ctx.random()*weights.reduce((sum,weight)=>sum+weight,0);
    let index = 0;
    while (index<open.length-1 && (r -= weights[index])>=0) index++;
    const [{facade,slot}] = open.splice(index,1);
    if (fit(ctx,facade,slot,palette,order)) {
      placed++;
      facade.count++;
      lit.add(column(facade.storey.level,slot));
    } else {
      // A slot where no window fits is not part of the share.
      total--;
    }
  }
}

export function windows(ctx: GenerationContext, layer: Layer) {
  if (!layer.enabled) return;
  for (const storey of ctx.storeys) {
    const lower = ctx.storeys[storey.level-1];
    if (lower?.roofs.length) {
      const probe = catalog(ctx,'window').find(asset=>asset.id==='cross');
      // A wall above a pitched lower roof stays blank; above a terrace it keeps
      // its windows unless one would actually hit the roof.
      const pitched = new Set(lower.groups.flatMap(group=>group.kind==='flat' ? [] : group.cells));
      if (probe) for (const slot of storey.slots) {
        const below = ctx.grid.cells[slot.cell].neighbors[slot.side];
        if (below===null || !lower.exposed.has(below)) continue;
        if (pitched.has(below)) { slot.roles.belowLowerRoof = true; continue; }
        const {solid} = makeInsert(ctx,storey,slot,probe);
        slot.roles.belowLowerRoof = !solid || lower.roofs.some(roof=>ctx.g.overlap(solid,roof.solid)>1e-5);
      }
    }
    if (ctx.options.assets) {
      const variants = catalog(ctx,'window');
      // Plain numbers in older projects name the first three window styles.
      const numbered = variants.filter(asset=>['cross','triple','transom'].includes(asset.id));
      for (const slot of storey.slots) {
        const value = ctx.options.assets.get(cellKey(slot.cell,storey.level))?.windows?.[slot.side];
        if (!value || slot.door) continue;
        const asset = typeof value==='string' && Number.isNaN(Number(value))
          ? variants.find(asset=>asset.id===value)
          : numbered[Math.min(numbered.length,Number(value))-1];
        if (!asset) continue;
        const insert = makeInsert(ctx,storey,slot,asset);
        if (missesRoofs(ctx,insert.solid)) recordInsert(ctx,storey,slot,asset,insert,'explicit');
      }
      continue;
    }
    for (const rule of layer.rules) {
      if (rule.apply==='placeWindow') {
        if (rule.enabled) for (const facade of storey.facades) apply(rule,{ctx,storey,facade,rule},layer);
      } else {
        for (const slot of storey.slots) {
          const subject = {ctx,storey,slot};
          if (applies(rule,subject)) apply(rule,subject,layer);
        }
      }
    }
  }
  const facades = pending.get(ctx);
  pending.delete(ctx);
  if (facades) scatter(ctx,facades);
}
