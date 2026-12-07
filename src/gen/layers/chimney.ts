import type {Anchor, AssetLayout, GenerationContext, Roof, Storey} from '../pipeline.ts';
import type {Layer} from '../../rules/default.ts';
import {cellKey,cross,type Grid} from '../quadGrid.ts';
import {apply, applies} from '../../rules/runner.ts';
import {catalog,fitRoofInsert,freeRoofCell,matches,onRoofPlane,pick,roofQuota,select} from './inserts.ts';
import {roofFootprint} from '../../tiles/assets.ts';

export function placeChimney({ctx,storey,roof,anchor,explicit}: {ctx: GenerationContext; storey: Storey; roof: Roof; anchor: Anchor; explicit?: AssetLayout}, {set}: {set: string[]}, rule: string) {
  const asset = explicit ? catalog(ctx,'chimney')[explicit.chimneyVariant??0] :
    pick(select(ctx,'chimney',set).filter(asset=>matches(asset,anchor)),ctx.random);
  if (!asset) return false;
  // A hand-placed chimney stays where the user put it; an automatic one may
  // slide across its plane, away from ridges, hips and eaves.
  const spot = explicit ? anchor : onRoofPlane(ctx,anchor,roofFootprint('chimney',anchor),{wholePlane:true});
  if (!spot) return false;
  // Book the cell the chimney ends in; it must not hold another roof insert.
  // A hand-placed chimney books the cell the user put it in.
  const cell = freeRoofCell(ctx,storey,roof,explicit ? null : [spot.x,spot.y],anchor.cell);
  if (!cell) return false;
  const {solid,cutter} = asset.build({...ctx,roof,anchor:spot});
  if (!fitRoofInsert(ctx,roof,solid,cutter)) return false;
  ctx.parts.push({
    name:'Дымоход · '+asset.title, kind:'chimney', solid, level:storey.level, partCell:cell
  });
  anchor.rule = rule;
  anchor.asset = asset.id;
  return true;
}

function explicitAnchor(grid: Grid,anchor: Anchor,position?: AssetLayout['chimney']) {
  if (!Array.isArray(position)) return anchor;
  const [u,v] = position.map(value=>value/32);
  if (!(u>=0&&u<=1&&v>=0&&v<=1)) return null;
  const [a,b,c,d] = grid.cells[anchor.cell].poly;
  const point = [0,1].map(i=>(1-v)*((1-u)*a[i]+u*b[i])+v*((1-u)*d[i]+u*c[i]));
  const triangle = anchor.triangle;
  if (!triangle.every((vertex,i)=>cross(vertex,triangle[(i+1)%3],point)>=-1e-8)) return null;
  const [x,y] = point;
  return {...anchor,x,y,z:anchor.z+(x-anchor.x)*anchor.dx+(y-anchor.y)*anchor.dy};
}

export function chimney(ctx: GenerationContext, layer: Layer) {
  if (!layer.enabled || ctx.options.chimney===false) return;
  const layouts = ctx.options.assets;
  // At most one chimney, and only while the asset density leaves room on the roofs.
  if (!layouts && roofQuota(ctx)<1) return;
  // Automatic chimneys try the anchors with the most room around them first,
  // so they land on the widest slope, well away from ridges, hips and eaves.
  // The only limit is room: any roof that fits one may carry it, top storey first.
  const room = new Map<Anchor, number>();
  if (!layouts) for (const storey of ctx.storeys) for (const roof of storey.roofs) for (const anchor of roof.anchors)
    room.set(anchor,onRoofPlane(ctx,anchor,roofFootprint('chimney',anchor),{wholePlane:true})?.depth ?? -1);
  const ordered = (anchors: Anchor[]) => layouts ? anchors : [...anchors].sort((a,b)=>room.get(b)!-room.get(a)!);
  for (const rule of layer.rules) for (const storey of [...ctx.storeys].reverse()) {
    for (const roof of storey.roofs) {
      for (const anchor of ordered(roof.anchors)) {
        const explicit = layouts?.get(cellKey(anchor.cell,storey.level));
        if (layouts && !explicit?.chimney) continue;
        const placement = explicit ? explicitAnchor(ctx.grid,anchor,explicit.chimney) : anchor;
        if (!placement) continue;
        const subject = {ctx,storey,roof,anchor:placement,explicit};
        if (!applies(rule,subject,layer)) continue;
        if (apply(rule,subject,layer)) {
          Object.assign(anchor,{rule:subject.anchor.rule,asset:subject.anchor.asset});
          return;
        }
      }
    }
  }
}
