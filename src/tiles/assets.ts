// Catalogue of inserts. Each generator lives in its own file under ./assets/.
import {insert} from './assets/insert.ts';
import {designedDoor, doorDesigns, type DoorContext} from './assets/doors.ts';
import {chimney} from './assets/chimney.ts';
import {skylight, skylightSize} from './assets/skylight.ts';
import {dormer} from './assets/dormer.ts';
import {designedWindow, windowDesigns} from './assets/windows.ts';

export {archProfile, faceRecess, frameDepth, glassThickness, minPegWall} from './assets/common.ts';
export {roofFootprint} from './assets/dormer.ts';

const variants = <Kind extends string, Context, Result>(kind: Kind, entries: [string, string][], size: number[], build: (ctx: Context, style: number, small?: boolean) => Result) => entries.map(([id,title],style) => ({
 id,kind,title,match:{},size,build:(ctx: Context,params?: {small?: boolean})=>build(ctx,style,params?.small)
}));
export const assets = [
 ...variants('door',[
  ['panel','Филенчатая'],['boards','Дощатая'],['doorTransom','С фрамугой'],['brace','С раскосом']
 ],[9,19],(ctx: Parameters<typeof insert>[0],style)=>insert(ctx,true,style,false)),
 ...doorDesigns.map(([id,title,design,match={}])=>({
  id,kind:'door' as const,title,match,size:[design.w,design.h],
  build:(ctx: DoorContext,_params?: {small?: boolean})=>designedDoor(ctx,design)
 })),
 ...variants('window',[
  ['cross','Крестовина'],['triple','Три секции'],['transom','С фрамугой'],['arch','Арочное окно']
 ],[12,12],(ctx: Parameters<typeof insert>[0],style,small)=>insert(ctx,false,style,small)),
 ...windowDesigns.map(([id,title,design,match={}])=>({
  id,kind:'window' as const,title,match,size:[design.w,design.h],
  build:(ctx: Parameters<typeof insert>[0],_params?: {small?: boolean})=>designedWindow(ctx,design)
 })),
 ...variants('chimney',[
  ['singleFlue','Одинарный'],['doubleFlue','Двухканальный'],['stepped','Ступенчатый'],['banded','С пояском']
 ],[9,9],chimney),
 {id:'skylight',kind:'skylight' as const,title:'Мансардное окно',size:skylightSize,match:{},build:skylight},
 {id:'gableDormer',kind:'dormer' as const,title:'Слуховое окно (дормер)',size:[11.6,11.8],match:{},build:dormer}
];

export type Asset = typeof assets[number];
