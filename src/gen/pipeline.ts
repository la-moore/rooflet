import type {CrossSection, Manifold} from 'manifold-3d';
import type {Grid} from './quadGrid.ts';
import {CORNER_RADIUS} from './contours.ts';
import type {ManifoldApi} from './solid.ts';
import type {assets} from '../tiles/assets.ts';
import type {RoofProvider} from './roofs.ts';
import type {RoofGroup} from './roofGroups.ts';
import type {StoreyShell} from './walls.ts';
import type {edgeAt} from './walls.ts';
import type {straightSkeleton} from './skeleton.ts';
import {DEFAULT_DENSITY, defaultRules} from '../rules/default.ts';
import {geometry} from './solid.ts';
import {doors} from './layers/doors.ts';
import {windows} from './layers/windows.ts';
import {skylights as skylight} from './layers/skylights.ts';
import {dormers as dormer} from './layers/dormers.ts';
import {chimney} from './layers/chimney.ts';
import {irregularGrid} from './quadGrid.ts';
import {quadMassing as massing, quadWalls as walls} from './layers/quadWalls.ts';
import {quadRoofGroups as roofGroups, quadRoofs as roof} from './layers/quadRoofs.ts';
import {printPrep} from './layers/printPrep.ts';

export type LayerId = keyof typeof layers;

export type AssetLayout = {
  door?: number; doorVariant?: number; windows?: Record<number, string | number>;
  chimney?: boolean | number[]; chimneyVariant?: number;
};

type GenerationOptions = {
  grid?: Grid; seed?: number; height?: number; wall?: number; gap?: number; seatGap?: number; cornerRadius?: number;
  wallRelief?: string; roofRelief?: string; glazing?: boolean; density?: number; roofProviders?: readonly RoofProvider[]; chimney?: boolean;
  assets?: ReadonlyMap<string, AssetLayout>; assetCatalog?: typeof assets;
};

export type Edge = ReturnType<typeof edgeAt> & {usable?: number};
export type Slot = {
  cell: number; level: number; side: number; edge: Edge;
  roles: {
    gableEnd: boolean; eaveSide: boolean; upperFloor: boolean; belowLowerRoof: boolean;
    corner?: boolean; facadeIndex?: number; facadeLength?: number;
  };
  facade?: number; rules: string[]; door?: string; window?: string; gableWindow?: string;
};

export type Anchor = {
  cell: number; x: number; y: number; z: number; dx: number; dy: number;
  area: number; triangle: number[][]; rule?: string; asset?: string;
  // Plan outline of the whole roof plane this anchor lies on.
  face?: number[][][];
};

export type Roof = {
  solid: Manifold; outer: Manifold; cavity: Manifold; cells: number[];
  anchors: Anchor[]; gables: (Edge & {cell: number; side: number})[];
  relief?: {edges: ReturnType<typeof straightSkeleton>['edges']; eave: number; tan: number};
};

export type Storey = {
  cells: Set<number>; level: number; upper?: Set<number>; exposed: Set<number>;
  regions: Set<number>[]; roofs: Roof[]; groups: RoofGroup[]; slots: Slot[]; facades: Slot[][];
  base: number; top: number; shape: CrossSection; inside: CrossSection; band: CrossSection;
  plinth: CrossSection | null; solid: Manifold; cuts: Manifold[]; insertWallCount?: number;
};

type SolidPart = {
  name: string; kind: 'body' | 'roof' | 'door' | 'window' | 'chimney' | 'skylight' | 'dormer' | 'glass';
  // The insert a glass plate belongs to.
  host?: 'window' | 'door' | 'skylight' | 'dormer';
  solid: Manifold; proxy?: Manifold; overlaps?: SolidPart['kind'][];
  level?: number; cells?: number[]; partCell?: string; side?: number;
  edge?: Edge; z?: number; w?: number; h?: number; round?: boolean; arched?: boolean;
};

export type GenerationContext = {
  cells: Set<string>; options: GenerationOptions; grid: Grid; g: ReturnType<typeof geometry>;
  parts: SolidPart[]; shells: StoreyShell[]; storeys: Storey[]; height: number; wall: number; cornerRadius: number;
  // Clearance of inserts printed in another orientation than their opening: windows, doors, chimneys, dormers.
  gap: number;
  // Clearance of fits printed in the same plane: roof lips into the body, glass into frames.
  seatGap: number;
  windowGlazing: boolean; random: () => number; corniceProfile: string;
  // Share of the free wall slots and roof cells that receive inserts.
  density: number;
};

export type Part = ReturnType<typeof generate>['parts'][number];

// A zero clearance would leave coincident faces, which booleans turn into slivers
// of overlap; this is far below what a printer resolves.
export const MIN_GAP = .01;

const layers = {massing,walls,roofGroups,roof,doors,windows,chimney,skylight,dormer,printPrep};

function rng(seed: number,layer: LayerId,cells: Iterable<string>) {
  let state = 2166136261^seed;
  for (const char of layer+';'+[...cells].join(';')) state = Math.imul(state^char.charCodeAt(0),16777619);
  return () => {
    state = (Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  };
}

function meshData(solid: Manifold) {
  const mesh = solid.getMesh();
  return {
    vertProperties:Float32Array.from(mesh.vertProperties),
    triVerts:Uint32Array.from(mesh.triVerts),numProp:mesh.numProp
  };
}

function serialize(ctx: GenerationContext) {
  const parts = ctx.parts.map(({solid,proxy,...part}) => {
    const status = solid.status();
    const volume = solid.volume();
    // An enclosed cavity has its own inward-facing shell but adds no separate piece.
    const count = ctx.g.components(solid).filter(component=>component.volume()>0).length;
    // A smooth copy of a textured part, used only for picking in the editor.
    return {...part,status,volume,count,mesh:meshData(solid),...(proxy ? {proxy:meshData(proxy)} : {})};
  });
  const groups = ctx.storeys.flatMap(storey=>storey.groups.map(group=>
    ({...group,level:storey.level})));
  const roofRegions = ctx.storeys.reduce((sum,storey)=>sum+storey.regions.length,0);
  const wings = groups.filter(group=>group.kind==='wing' || group.kind==='shed' || group.kind==='hip');
  const slots = ctx.storeys.flatMap(storey=>storey.slots);
  const anchors = ctx.storeys.flatMap(storey=>storey.roofs.flatMap(roof=>
    roof.anchors.map(anchor=>({...anchor,level:storey.level}))));
  return {parts,runs:groups,edges:slots.map(slot=>slot.edge),debug:{groups,wings,slots,anchors,roofRegions}};
}

export function generate(api: ManifoldApi,cells: Iterable<string>,options: GenerationOptions={},rules=defaultRules) {
  const tracked = new Set<Manifold | CrossSection>();
  const grid = options.grid ?? irregularGrid({seed:options.seed??1});
  const ctx: GenerationContext = {
    cells:new Set([...cells].sort()), options, grid, g:geometry(api,tracked,grid), parts:[], shells:[], storeys:[], random: () => 0, corniceProfile: 'triangular',
    height:options.height||32, wall:options.wall||2, gap:Math.max(MIN_GAP,options.gap??.25),
    seatGap:Math.max(MIN_GAP,options.seatGap??options.gap??.25),
    cornerRadius:options.cornerRadius??CORNER_RADIUS,
    windowGlazing:options.glazing??false,
    density:Math.min(1,Math.max(0,options.density??DEFAULT_DENSITY))
  };
  try {
    for (const definition of defaultRules) {
      const layer = rules.find(layer=>layer.id===definition.id)??definition;
      ctx.random = rng(options.seed??0,layer.id,ctx.cells);
      if (definition.required || layer.enabled || layer.id==='roofGroups') layers[layer.id](ctx,layer);
    }
    return serialize(ctx);
  } finally {
    for (const object of [...tracked].reverse()) object.delete();
  }
}
