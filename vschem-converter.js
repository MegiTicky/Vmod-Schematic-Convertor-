const OUT_CLASS = 'net.spaceeye.vmod.schematic.VModShipSchematicV2';
const OLD_VMOD_CONSTRAINTS = 'VMod Constraint Manager';
const NEW_VENTITY_KEY = 'net.spaceeye.vmod.vEntityManaging.VModVEntityManagerCopyPasteEvents';
const DEFAULT_DIMENSION = 'minecraft:dimension:minecraft:overworld';
const OLD_CLOCKWORK_COMPAT = 'vs_clockwork_compat';
const OLD_CREATE_CONTRAPTIONS_COMPAT = 'Create Contraption Entities Schem Compat';
const OLD_CREATE_SUPERGLUE_COMPAT = 'create_compat';
const LONG_MIN = -(1n << 63n);
const te = new TextEncoder();
const td = new TextDecoder();

class Tag { constructor(id){ this.id=id; } copy(){ throw new Error('copy not implemented'); } }
class EndTag extends Tag { constructor(){ super(0); } copy(){ return this; } }
class ByteTag extends Tag { constructor(v){ super(1); this.v = toI8(v); } copy(){ return new ByteTag(this.v); } }
class ShortTag extends Tag { constructor(v){ super(2); this.v = toI16(v); } copy(){ return new ShortTag(this.v); } }
class IntTag extends Tag { constructor(v){ super(3); this.v = toI32(v); } copy(){ return new IntTag(this.v); } }
class LongTag extends Tag { constructor(v){ super(4); this.v = BigInt(v); } copy(){ return new LongTag(this.v); } }
class FloatTag extends Tag { constructor(v, rawBits=false){ super(5); this.bits = rawBits ? toU32(v) : floatBits(v); } get v(){ return bitsFloat(this.bits); } copy(){ return new FloatTag(this.bits, true); } }
class DoubleTag extends Tag { constructor(v){ super(6); this.v = Number(v); } copy(){ return new DoubleTag(this.v); } }
class ByteArrayTag extends Tag { constructor(v){ super(7); this.v = v instanceof Uint8Array ? v : new Uint8Array(v); } copy(){ return new ByteArrayTag(this.v.slice()); } }
class StringTag extends Tag { constructor(v){ super(8); this.v = String(v); } copy(){ return new StringTag(this.v); } }
class ListTag extends Tag { constructor(elemType){ super(9); this.elemType = elemType; this.list = []; } copy(){ const n = new ListTag(this.elemType); n.list = this.list.map(t => t.copy()); return n; } }
class CompoundTag extends Tag { constructor(){ super(10); this.map = new Map(); } put(k,v){ this.map.set(k,v); } get(k){ return this.map.get(k); } has(k){ return this.map.has(k); } copy(){ const n = new CompoundTag(); for (const [k,v] of this.map) n.put(k, v.copy()); return n; } }
class IntArrayTag extends Tag { constructor(v){ super(11); this.v = [...v].map(toI32); } copy(){ return new IntArrayTag(this.v); } }
class LongArrayTag extends Tag { constructor(v){ super(12); this.v = [...v].map(BigInt); } copy(){ return new LongArrayTag(this.v); } }

function toI8(v){ v = Number(v) & 255; return v > 127 ? v - 256 : v; }
function toI16(v){ v = Number(v) & 65535; return v > 32767 ? v - 65536 : v; }
function toI32(v){ return Number(v) | 0; }
function toU32(v){ return Number(v) >>> 0; }
function floatBits(v){ const b = new ArrayBuffer(4), dv = new DataView(b); dv.setFloat32(0, Number(v), false); return dv.getUint32(0, false); }
function bitsFloat(bits){ const b = new ArrayBuffer(4), dv = new DataView(b); dv.setUint32(0, bits >>> 0, false); return dv.getFloat32(0, false); }
function javaIntDiv(a,b){ return Math.trunc(a / b); }
function javaLongToNumber(v){ return typeof v === 'bigint' ? Number(v) : Number(v); }

class Reader {
  constructor(bytes){ this.b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); this.p = 0; this.dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); }
  u8(){ if (this.p >= this.b.length) throw new Error('Unexpected EOF'); return this.b[this.p++]; }
  i8(){ const v = this.dv.getInt8(this.p); this.p += 1; return v; }
  i16(){ const v = this.dv.getInt16(this.p, false); this.p += 2; return v; }
  i32(){ const v = this.dv.getInt32(this.p, false); this.p += 4; return v; }
  u32(){ const v = this.dv.getUint32(this.p, false); this.p += 4; return v; }
  i64(){ let r = 0n; for (let i=0;i<8;i++) r = (r << 8n) | BigInt(this.u8()); return r >= (1n<<63n) ? r - (1n<<64n) : r; }
  f32bits(){ return this.u32(); }
  f64(){ const v = this.dv.getFloat64(this.p, false); this.p += 8; return v; }
  str(){ const n = this.i16() & 0xffff; const s = td.decode(this.b.subarray(this.p, this.p+n)); this.p += n; return s; }
}
class Writer {
  constructor(){ this.a = []; }
  u8(v){ this.a.push(Number(v) & 255); }
  i8(v){ this.u8(v); }
  i16(v){ this.u8(v >>> 8); this.u8(v); }
  i32(v){ v = Number(v); this.u8(v >>> 24); this.u8(v >>> 16); this.u8(v >>> 8); this.u8(v); }
  i64(v){ v = BigInt(v); if (v < 0) v += 1n << 64n; for (let s=56n;s>=0n;s-=8n) this.u8(Number((v >> s) & 255n)); }
  f32bits(bits){ this.i32(bits >>> 0); }
  f64(v){ const b = new ArrayBuffer(8), dv = new DataView(b); dv.setFloat64(0, Number(v), false); for (const x of new Uint8Array(b)) this.a.push(x); }
  str(s){ const b = te.encode(String(s)); if (b.length > 65535) throw new Error('NBT string too long'); this.i16(b.length); this.bytes(b); }
  bytes(b){ for (const x of b) this.a.push(x); }
  out(){ return new Uint8Array(this.a); }
}

function readNbt(bytes){ const r = new Reader(bytes); const type = r.u8(); if (type === 0) return { name:'', tag:new EndTag() }; const name = r.str(); return { name, tag: readPayload(r, type) }; }
function readPayload(r, type){
  switch(type){
    case 0: return new EndTag(); case 1: return new ByteTag(r.i8()); case 2: return new ShortTag(r.i16()); case 3: return new IntTag(r.i32()); case 4: return new LongTag(r.i64()); case 5: return new FloatTag(r.f32bits(), true); case 6: return new DoubleTag(r.f64());
    case 7: { const n = r.i32(); const x = r.b.slice(r.p, r.p+n); r.p += n; return new ByteArrayTag(x); }
    case 8: return new StringTag(r.str());
    case 9: { const et = r.u8(); const n = r.i32(); const l = new ListTag(et); for (let i=0;i<n;i++) l.list.push(readPayload(r, et)); return l; }
    case 10: { const c = new CompoundTag(); while(true){ const t = r.u8(); if(t===0) break; const name = r.str(); c.put(name, readPayload(r,t)); } return c; }
    case 11: { const n = r.i32(); const a=[]; for(let i=0;i<n;i++) a.push(r.i32()); return new IntArrayTag(a); }
    case 12: { const n = r.i32(); const a=[]; for(let i=0;i<n;i++) a.push(r.i64()); return new LongArrayTag(a); }
    default: throw new Error('Bad NBT type '+type);
  }
}
function writeNbt(name, tag){ const w = new Writer(); w.u8(tag.id); if(tag.id !== 0){ w.str(name); writePayload(w, tag); } return w.out(); }
function writePayload(w, t){
  switch(t.id){
    case 0: break;
    case 1: w.i8(t.v); break; case 2: w.i16(t.v); break; case 3: w.i32(t.v); break; case 4: w.i64(t.v); break; case 5: w.f32bits(t.bits); break; case 6: w.f64(t.v); break;
    case 7: w.i32(t.v.length); w.bytes(t.v); break;
    case 8: w.str(t.v); break;
    case 9: w.u8(t.elemType); w.i32(t.list.length); for(const e of t.list) writePayload(w,e); break;
    case 10: for(const [k,v] of t.map){ w.u8(v.id); w.str(k); writePayload(w,v); } w.u8(0); break;
    case 11: w.i32(t.v.length); for(const x of t.v) w.i32(x); break;
    case 12: w.i32(t.v.length); for(const x of t.v) w.i64(x); break;
    default: throw new Error('Bad tag id '+t.id);
  }
}

function readVarInt(cur){ let value=0, pos=0; while(true){ const b=cur.b[cur.p++]; value |= (b & 0x7f) << pos; if((b & 0x80) === 0) return value; pos += 7; if(pos > 35) throw new Error('VarInt too long'); } }
function readVarString(cur){ const n = readVarInt(cur); const s = td.decode(cur.b.subarray(cur.p, cur.p+n)); cur.p += n; return s; }
function writeVarInt(a, value){ value >>>= 0; while((value & ~0x7f) !== 0){ a.push((value & 0x7f) | 0x80); value >>>= 7; } a.push(value); }
function writeVarString(a, s){ const b = te.encode(s); writeVarInt(a,b.length); for(const x of b) a.push(x); }

async function gzip(bytes){
  if (typeof CompressionStream !== 'undefined') {
    const blob = new Blob([bytes]);
    const stream = blob.stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const z = await import('node:zlib');
  return new Uint8Array(z.gzipSync(Buffer.from(bytes)));
}
async function gunzip(bytes){
  if (typeof DecompressionStream !== 'undefined') {
    const blob = new Blob([bytes]);
    const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const z = await import('node:zlib');
  return new Uint8Array(z.gunzipSync(Buffer.from(bytes)));
}
async function readVschemBytes(all){ const cur={b: all instanceof Uint8Array ? all : new Uint8Array(all), p:0}; const magic=readVarString(cur); const cls=readVarString(cur); const dec=await gunzip(cur.b.slice(cur.p)); return { magic, cls, nbt: readNbt(dec) }; }
async function writeVschemBytes(nbt){ const out=[]; writeVarString(out,'vschem'); writeVarString(out,OUT_CLASS); const gz = await gzip(writeNbt(nbt.name, nbt.tag)); for(const x of gz) out.push(x); return new Uint8Array(out); }

class V3 { constructor(x=0,y=0,z=0){ this.x=Number(x); this.y=Number(y); this.z=Number(z); } add(o){ return new V3(this.x+o.x,this.y+o.y,this.z+o.z); } sub(o){ return new V3(this.x-o.x,this.y-o.y,this.z-o.z); } mul(d){ return new V3(this.x*d,this.y*d,this.z*d); } len(){ return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z); } norm(){ const l=this.len(); return l<1e-12?new V3():this.mul(1/l); } }
class Q4 { constructor(x,y,z,w){ this.x=Number(x); this.y=Number(y); this.z=Number(z); this.w=Number(w); } }
class ShipMeta { constructor(){ this.id=0; this.minX=0; this.minY=0; this.minZ=0; this.maxX=0; this.maxY=0; this.maxZ=0; this.cix=0; this.ciy=0; this.ciz=0; this.cx=0; this.cy=0; this.cz=0; this.relX=0; this.relY=0; this.relZ=0; this.pisX=0; this.pisY=0; this.pisZ=0; this.offX=0; this.offY=0; this.offZ=0; this.sc=1; } }
class BearingInfo { constructor(){ this.bearingId=0; this.ownerShipId=LONG_MIN; this.subShipId=LONG_MIN; this.bearingPosition=new V3(); this.bearingAxis=new V3(0,1,0); this.aligning=false; this.locked=false; this.angle=0; this.speed=0; this.attachLocalPos0=null; this.attachLocalPos1=null; this.hingeRot0=new Q4(0,0,0.7071067811865475,0.7071067811865475); this.hingeRot1=new Q4(0,0,0.7071067811865475,0.7071067811865475); } }

function keyOf3(x,y,z){ return `${x},${y},${z}`; }
function parseKey3(k){ const [x,y,z]=k.split(',').map(Number); return {x,y,z, preferred: (x % 16 === 0 && z % 16 === 0 && y === 0)}; }
function c(tag,k){ const t=tag.get(k); if(!(t instanceof CompoundTag)) throw new Error('Expected compound '+k); return t; }
function l(tag,k){ const t=tag.get(k); if(!(t instanceof ListTag)) throw new Error('Expected list '+k); return t; }
function i(tag,k,def=0){ const t=tag.get(k); if(t instanceof IntTag || t instanceof ByteTag || t instanceof ShortTag) return t.v; return def; }
function lng(tag,k){ const t=tag.get(k); if(t instanceof LongTag) return javaLongToNumber(t.v); if(t instanceof IntTag) return t.v; return 0; }
function d(tag,k,def=0){ const t=tag.get(k); if(t instanceof DoubleTag || t instanceof FloatTag || t instanceof IntTag || t instanceof ByteTag || t instanceof ShortTag) return t.v; if(t instanceof LongTag) return Number(t.v); return def; }
function s(tag,k,def=''){ const t=tag.get(k); return t instanceof StringTag ? t.v : def; }
function roundHalfUp(x){ return Math.floor(x + 0.5); }
function longKey(id){ return String(id); }
export function convertedName(name){ const dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(0,dot)+'converted'+name.slice(dot) : name+'converted'; }
export async function convertFile(file){ const bytes = new Uint8Array(await file.arrayBuffer()); const v = await readVschemBytes(bytes); if(!(v.nbt.tag instanceof CompoundTag)) throw new Error('Root is not a compound'); const converted = await convertRoot(v.nbt.tag); return { bytes: await writeVschemBytes({name:'', tag:converted}), inputClass:v.cls, outputClass:OUT_CLASS }; }
export async function convertBytes(bytes){ const v = await readVschemBytes(bytes); const converted = await convertRoot(v.nbt.tag); return await writeVschemBytes({name:'', tag: converted}); }

async function convertRoot(oldRoot){
  const oldShipData = c(oldRoot,'shipData');
  const oldShips = l(oldShipData,'data');
  const metas = new Map();
  const oldBlocksByShip = collectOldBlocks(oldRoot.has('gridData') ? c(oldRoot,'gridData') : new CompoundTag());
  const bearings = await parseOldClockworkBearings(oldRoot.has('extraData') ? c(oldRoot,'extraData') : new CompoundTag());
  const newShipList = new ListTag(10);
  for(const st of oldShips.list){ const os=st; const m=new ShipMeta(); m.id=lng(os,'id'); m.minX=i(os,'sb_mx'); m.maxX=i(os,'sb_Mx'); m.minY=i(os,'sb_my'); m.maxY=i(os,'sb_My'); m.minZ=i(os,'sb_mz'); m.maxZ=i(os,'sb_Mz'); m.cx=(m.maxX-m.minX)/2 + m.minX; m.cy=(m.maxY-m.minY)/2 + m.minY; m.cz=(m.maxZ-m.minZ)/2 + m.minZ; m.cix=Math.trunc((m.maxX-m.minX)/2)+m.minX; m.ciy=Math.trunc((m.maxY-m.minY)/2)+m.minY; m.ciz=Math.trunc((m.maxZ-m.minZ)/2)+m.minZ; m.relX=d(os,'rptcx',0); m.relY=d(os,'rptcy',0); m.relZ=d(os,'rptcz',0); m.pisX=d(os,'pisx',m.cx); m.pisY=d(os,'pisy',m.cy); m.pisZ=d(os,'pisz',m.cz); m.sc=d(os,'sc',1); metas.set(m.id,m); }
  await applyDiscoveredOffsets(oldRoot, oldBlocksByShip, metas, bearings);
  applyBearingRelativePositions(metas, bearings);
  for(const st of oldShips.list){ const os=st, m=metas.get(lng(os,'id')); const rx=roundHalfUp(m.cx), ry=roundHalfUp(m.cy), rz=roundHalfUp(m.cz); const ns=new CompoundTag(); ns.put('csb_mz', new IntTag(m.minZ-rz)); ns.put('csb_Mz', new IntTag(m.maxZ-rz)); ns.put('pcpy', new DoubleTag(m.cy+m.offY)); ns.put('pcpz', new DoubleTag(m.cz+m.offZ)); ns.put('csb_mx', new IntTag(m.minX-rx)); ns.put('csb_Mx', new IntTag(m.maxX-rx)); ns.put('csb_my', new IntTag(m.minY-ry)); ns.put('csb_My', new IntTag(m.maxY-ry)); ns.put('pcpx', new DoubleTag(m.cx+m.offX)); ns.put('rptcx', new DoubleTag(m.relX)); ns.put('sc', new DoubleTag(m.sc)); ns.put('rotx', new DoubleTag(d(os,'rotx',0))); ns.put('rotw', new DoubleTag(d(os,'rotw',1))); ns.put('rptcz', new DoubleTag(m.relZ)); ns.put('rotz', new DoubleTag(d(os,'rotz',0))); ns.put('rptcy', new DoubleTag(m.relY)); ns.put('roty', new DoubleTag(d(os,'roty',0))); ns.put('id', new LongTag(BigInt(m.id))); ns.put('pcompx', new DoubleTag(m.pisX+m.offX)); ns.put('pcompz', new DoubleTag(m.pisZ+m.offZ)); ns.put('pcompy', new DoubleTag(m.pisY+m.offY)); newShipList.list.push(ns); }
  const newShipData = new CompoundTag(); newShipData.put('maxObjectPosx', new DoubleTag(d(oldShipData,'maxObjectPosx',0.5))); newShipData.put('data', newShipList); newShipData.put('maxObjectPosy', new DoubleTag(d(oldShipData,'maxObjectPosy',0.5))); newShipData.put('maxObjectPosz', new DoubleTag(d(oldShipData,'maxObjectPosz',0.5)));
  const newRoot = new CompoundTag(); newRoot.put('shipData', newShipData);
  const oldExtra = oldRoot.has('extraData') ? c(oldRoot,'extraData') : new CompoundTag();
  const entityData = await convertOldCreateEntityData(oldExtra, metas);
  const dropExtraKeys = new Set(); if(oldExtra.get(OLD_CREATE_CONTRAPTIONS_COMPAT) instanceof ByteArrayTag) dropExtraKeys.add(OLD_CREATE_CONTRAPTIONS_COMPAT); if(oldExtra.get(OLD_CREATE_SUPERGLUE_COMPAT) instanceof ByteArrayTag) dropExtraKeys.add(OLD_CREATE_SUPERGLUE_COMPAT);
  const newExtra = await convertExtraData(oldExtra, bearings.size !== 0, [], metas, dropExtraKeys);
  newRoot.put('extraData', newExtra);
  newRoot.put('extraBlockData', transformExtraBlockData(oldRoot.has('extraBlockData') ? oldRoot.get('extraBlockData') : new ListTag(0), bearings));
  newRoot.put('blockPalette', oldRoot.has('blockPalette') ? transformBlockPalette(oldRoot.get('blockPalette')) : new ListTag(10));
  newRoot.put('gridData', convertGridData(c(oldRoot,'gridData'), metas));
  for(const id of metas.keys()) if(!entityData.has(longKey(id))) entityData.put(longKey(id), new ListTag(10));
  newRoot.put('entityData', entityData);
  return newRoot;
}

function collectOldBlocks(oldGrid){ const out=new Map(); for(const [k,v] of oldGrid.map){ const id=Number(k); if(!Number.isFinite(id) || !(v instanceof ListTag)) continue; const pts=[]; for(const t of v.list) if(t instanceof CompoundTag) pts.push({x:i(t,'x'), y:i(t,'y'), z:i(t,'z'), edi:i(t,'edi',-1)}); out.set(id, pts); } return out; }
function addCand(cands,id,c,weight){ if(!cands.has(id)) cands.set(id,new Map()); const m=cands.get(id), key=keyOf3(c.x,c.y,c.z); m.set(key, (m.get(key)||0)+weight); }
function bestCand(m){ if(!m || m.size===0) return null; let bestK=null,bestW=-Infinity,bestP=false; for(const [k,w] of m){ const p=parseKey3(k).preferred; if(w>bestW || (w===bestW && p && !bestP)){ bestK=k; bestW=w; bestP=p; } } return parseKey3(bestK); }
async function applyDiscoveredOffsets(oldRoot, blocks, metas, bearings){ const cands=new Map(); if(oldRoot.has('extraBlockData')){ const fed=oldRoot.get('extraBlockData'); for(const [sid,pts] of blocks){ for(const b of pts){ if(b.edi>=0 && b.edi<fed.list.length && fed.list[b.edi] instanceof CompoundTag){ const tag=fed.list[b.edi]; if(tag.has('x')&&tag.has('y')&&tag.has('z')) addCand(cands,sid,{x:i(tag,'x')-b.x,y:i(tag,'y')-b.y,z:i(tag,'z')-b.z},4); } } } }
  for(const bi of bearings.values()){ if(bi.ownerShipId !== LONG_MIN){ for(const b of (blocks.get(Number(bi.ownerShipId))||[])) addCand(cands,Number(bi.ownerShipId),{x:Math.round(bi.bearingPosition.x)-b.x,y:Math.round(bi.bearingPosition.y)-b.y,z:Math.round(bi.bearingPosition.z)-b.z},1); } if(bi.subShipId !== LONG_MIN && bi.attachLocalPos0){ const sm=metas.get(Number(bi.subShipId)); if(sm){ const subCenterAbs=bi.attachLocalPos0.add(bi.bearingAxis); addCand(cands,Number(bi.subShipId),{x:Math.round(subCenterAbs.x-sm.cx),y:Math.round(subCenterAbs.y-sm.cy),z:Math.round(subCenterAbs.z-sm.cz)},6); } } }
  if(oldRoot.has('extraData')){ const extra=oldRoot.get('extraData'); const ba=extra.get(OLD_VMOD_CONSTRAINTS); if(ba instanceof ByteArrayTag){ try{ const cmRoot=readNbt(await gunzip(ba.v)).tag; const byShip=c(cmRoot,'vmod_ships_constraints'); const seen=new Set(); for(const listTag of byShip.map.values()) if(listTag instanceof ListTag) for(const t of listTag.list) if(t instanceof CompoundTag){ const mid=i(t,'mID',-1); if(mid!==-1 && seen.has(mid)) continue; if(mid!==-1) seen.add(mid); if(s(t,'MConstraintType','') !== 'ConnectionMConstraint') continue; const main=c(t,'Main'), c1=c(main,'c1'), aps=l(t,'attachmentPoints'); const ids=[lng(c1,'shipId0'), lng(c1,'shipId1')]; for(let idx=0; idx<Math.min(2,aps.list.length); idx++) if(aps.list[idx] instanceof CompoundTag){ const p=aps.list[idx], sid=ids[idx]; for(const b of (blocks.get(sid)||[])){ const oc={x:i(p,'x')-b.x,y:i(p,'y')-b.y,z:i(p,'z')-b.z}; addCand(cands,sid,oc, parseKey3(keyOf3(oc.x,oc.y,oc.z)).preferred?3:1); } } } } catch(ex){ console.warn('could not infer offsets from old constraint manager', ex); } } }
  for(const [id,m] of metas){ const best=bestCand(cands.get(id)); if(best){ m.offX=best.x; m.offY=best.y; m.offZ=best.z; } }
}
function applyBearingRelativePositions(metas,bearings){ const sums=new Map(), counts=new Map(); for(const bi of bearings.values()){ if(bi.ownerShipId===LONG_MIN||bi.subShipId===LONG_MIN||!bi.attachLocalPos0||!bi.attachLocalPos1) continue; const owner=metas.get(Number(bi.ownerShipId)), sub=metas.get(Number(bi.subShipId)); if(!owner||!sub) continue; const ownerCom=new V3(owner.pisX+owner.offX,owner.pisY+owner.offY,owner.pisZ+owner.offZ); const subCom=new V3(sub.pisX+sub.offX,sub.pisY+sub.offY,sub.pisZ+sub.offZ); const ownerRel=new V3(owner.relX,owner.relY,owner.relZ); const desired=ownerRel.add(bi.attachLocalPos1.sub(ownerCom)).sub(bi.attachLocalPos0.sub(subCom)); const k=Number(bi.subShipId); sums.set(k, (sums.get(k)||new V3()).add(desired)); counts.set(k, (counts.get(k)||0)+1); } for(const [id,sum] of sums){ const m=metas.get(id), n=counts.get(id)||1; if(m&&n>0){ const avg=sum.mul(1/n); m.relX=avg.x; m.relY=avg.y; m.relZ=avg.z; } } }
function convertGridData(oldGrid, metas){ const ng=new CompoundTag(); for(const [id,m] of metas){ const value=oldGrid.get(longKey(id)); if(value instanceof ListTag) ng.put(longKey(id), convertGridList(value,m)); } for(const [k,v] of oldGrid.map){ const id=Number(k); if(!Number.isFinite(id)){ ng.put(k,v.copy()); continue; } if(metas.has(id)) continue; ng.put(k,v.copy()); } return ng; }
function convertGridList(oldList,m){ const nl=new ListTag(10); for(const t of oldList.list){ const nb=new CompoundTag(); nb.put('x', new IntTag(i(t,'x')-m.cix)); nb.put('y', new IntTag(i(t,'y')-m.ciy)); nb.put('z', new IntTag(i(t,'z')-m.ciz)); nb.put('pid', new IntTag(i(t,'pid'))); nb.put('edi', new IntTag(i(t,'edi'))); nl.list.push(nb); } return nl; }
function transformBlockPalette(oldPalette){ const nl=new ListTag(oldPalette.elemType); for(const t of oldPalette.list){ const cp=t.copy(); if(cp instanceof CompoundTag && s(cp,'Name','')==='vs_clockwork:flap_bearing'){ cp.put('Name', new StringTag('vs_clockwork:smart_flap_bearing')); const props = cp.get('Properties') instanceof CompoundTag ? cp.get('Properties') : new CompoundTag(); props.put('axis_along_first', new StringTag('false')); cp.put('Properties', props); } nl.list.push(cp); } return nl; }
async function convertOldCreateEntityData(oldExtra, metas){ const entityData=new CompoundTag(); for(const id of metas.keys()) entityData.put(longKey(id), new ListTag(10)); await convertOldCreateEntityCompat(oldExtra.get(OLD_CREATE_CONTRAPTIONS_COMPAT), metas, entityData, true); await convertOldCreateEntityCompat(oldExtra.get(OLD_CREATE_SUPERGLUE_COMPAT), metas, entityData, false); return entityData; }
async function convertOldCreateEntityCompat(compatTag, metas, entityData, adjustContraptionAnchor){ if(!(compatTag instanceof ByteArrayTag)) return; try{ const root=readNbt(await gunzip(compatTag.v)).tag; for(const [k,v] of root.map){ const oldShipId=Number(k); const m=metas.get(oldShipId); if(!m || !(v instanceof ListTag)) continue; let outList=entityData.get(longKey(oldShipId)); if(!outList){ outList=new ListTag(10); entityData.put(longKey(oldShipId), outList); } const shift=oldShipyardCenter(m).sub(new V3(m.cx+m.offX,m.cy+m.offY,m.cz+m.offZ)); const previousCenter=new V3(m.cx+m.offX,m.cy+m.offY,m.cz+m.offZ); for(const et of v.list){ if(!(et instanceof CompoundTag)) continue; const entity=et.copy(); entity.map.delete('VMOD SCHEM COMPAT'); const rel=readDoubleListVec(entity.get('Pos'), new V3()).add(shift); writeDoubleListVec(entity,'Pos', previousCenter.add(rel)); if(adjustContraptionAnchor) adjustCreateContraptionAnchor(entity, shift); const item=new CompoundTag(); item.put('posx', new DoubleTag(rel.x)); item.put('posy', new DoubleTag(rel.y)); item.put('posz', new DoubleTag(rel.z)); item.put('entity', entity); outList.list.push(item); } } } catch(ex){ console.warn('failed to convert old Create compat data', ex); } }
function oldShipyardCenter(m){ return new V3(oldGetCenterPosX(Math.trunc(m.minX+m.offX)),0,oldGetCenterPosZ(Math.trunc(m.minZ+m.offZ))); }
function oldGetCenterPosX(x){ return ((javaIntDiv(javaIntDiv(x,16),256)-1)*256+128)*16; }
function oldGetCenterPosZ(z){ return ((javaIntDiv(javaIntDiv(z,16),256))*256+128)*16; }
function adjustCreateContraptionAnchor(entity,shift){ const contraption=entity.get('Contraption'); if(!(contraption instanceof CompoundTag)) return; const anchor=contraption.get('Anchor'); if(!(anchor instanceof CompoundTag)) return; const a=new V3(i(anchor,'X'),i(anchor,'Y'),i(anchor,'Z')).add(shift); anchor.put('X', new IntTag(a.x)); anchor.put('Y', new IntTag(a.y)); anchor.put('Z', new IntTag(a.z)); }
function readDoubleListVec(t,def){ if(!(t instanceof ListTag)||t.list.length<3) return def; return new V3(tagNum(t.list[0],def.x),tagNum(t.list[1],def.y),tagNum(t.list[2],def.z)); }
function writeDoubleListVec(comp,key,v){ const lt=new ListTag(6); lt.list.push(new DoubleTag(v.x),new DoubleTag(v.y),new DoubleTag(v.z)); comp.put(key,lt); }
function tagNum(t,def){ if(t instanceof DoubleTag || t instanceof FloatTag || t instanceof IntTag || t instanceof ShortTag || t instanceof ByteTag) return t.v; if(t instanceof LongTag) return Number(t.v); return def; }

async function convertExtraData(oldExtra, dropOldClockworkCompat, additionalVEntities, metas, dropExtraKeys=new Set()){ const ne=new CompoundTag(); let constraintBytes=null; for(const [k,v] of oldExtra.map){ if(k===OLD_VMOD_CONSTRAINTS && v instanceof ByteArrayTag) constraintBytes=v; else if(dropOldClockworkCompat && k===OLD_CLOCKWORK_COMPAT){} else if(dropExtraKeys.has(k)){} else ne.put(k,v.copy()); } const converted=new Map(); if(constraintBytes) for(const [mid,v] of await convertOldConstraintsToMap(constraintBytes.v, metas)) converted.set(mid,v); let nextSyntheticMid=Math.max(1000000, Math.max(0, ...converted.keys())+1); for(const v of additionalVEntities){ const data=c(v,'data'); let mid=i(data,'mID',nextSyntheticMid); while(converted.has(mid)) mid++; data.put('mID', new IntTag(mid)); converted.set(mid,v); nextSyntheticMid=Math.max(nextSyntheticMid, mid+1); } if(converted.size){ const nr=new CompoundTag(); const list=new ListTag(10); list.list.push(...converted.values()); nr.put('vmod_VEntities', list); ne.put(NEW_VENTITY_KEY, new ByteArrayTag(await gzip(writeNbt('',nr)))); } return ne; }
async function convertOldConstraintsToMap(oldGzNbt, metas){ const old=readNbt(await gunzip(oldGzNbt)); const root=old.tag; const byShip=c(root,'vmod_ships_constraints'); const converted=new Map(); for(const shipListTag of byShip.map.values()){ if(!(shipListTag instanceof ListTag)) continue; for(const t of shipListTag.list){ if(!(t instanceof CompoundTag)) continue; const mid=i(t,'mID', converted.size+1); if(converted.has(mid)) continue; const v=convertMConstraint(t, metas); if(v) converted.set(mid,v); } } return converted; }
function convertMConstraint(mc,metas){ const type=s(mc,'MConstraintType',''); if(type==='ConnectionMConstraint') return convertConnection(mc,metas); if(type==='DisabledCollisionMConstraint') return convertDisabledCollision(mc); console.warn('unsupported old VMod constraint type:',type,'mID='+i(mc,'mID',-1)); return null; }
function convertConnection(mc,metas){ const main=c(mc,'Main'), c1=c(main,'c1'); const out=new CompoundTag(); out.put('VEntityType', new StringTag('ConnectionConstraint')); const data=new CompoundTag(); out.put('data',data); data.put('dimensionId', new StringTag(DEFAULT_DIMENSION)); data.put('mID', new IntTag(i(mc,'mID',0))); const sid0=lng(c1,'shipId0'), sid1=lng(c1,'shipId1'); const p1=vec(d(c1,'localPos0x',0),d(c1,'localPos0y',0),d(c1,'localPos0z',0)); const p2=vec(d(c1,'localPos1x',0),d(c1,'localPos1y',0),d(c1,'localPos1z',0)); data.put('sPos1',p1); data.put('shipId1', new LongTag(BigInt(sid0))); data.put('sPos2',p2); data.put('shipId2', new LongTag(BigInt(sid1))); data.put('Extensions', convertConnectionExtensions(mc,sid0,sid1,p1,p2)); const dirs=connectionDirs(main,p1,p2,metas.get(sid0),metas.get(sid1)); const mp1=modelAnchor(metas.get(sid0),p1), mp2=modelAnchor(metas.get(sid1),p2); let len=mp2.sub(mp1).len(); if(len<1e-9) len=vecVal(p2).sub(vecVal(p1)).len(); if(len<1e-9) len=1; const nm=new CompoundTag(); nm.put('sDir1', vec(dirs[0].x,dirs[0].y,dirs[0].z)); nm.put('connectionMode', new StringTag(modeName(i(main,'mode',0)))); nm.put('distance', new FloatTag(d(c1,'fixedDistance',len))); const c3=main.has('c3')?c(main,'c3'):new CompoundTag(); const r1=invertUnit(quatVal(c3,'localRot0')), r2=invertUnit(quatVal(c3,'localRot1')); nm.put('sRot2', quat(r2.x,r2.y,r2.z,r2.w)); nm.put('compliance', new DoubleTag(d(c1,'compliance',1e-100))); nm.put('sRot1', quat(r1.x,r1.y,r1.z,r1.w)); nm.put('maxForce', new FloatTag(d(c1,'maxForce',-1))); nm.put('damping', new FloatTag(-1)); nm.put('stiffness', new FloatTag(-1)); nm.put('sDir2', vec(dirs[1].x,dirs[1].y,dirs[1].z)); data.put('Main', nm); return out; }
function convertDisabledCollision(mc){ const out=new CompoundTag(); out.put('VEntityType', new StringTag('DisabledCollisionConstraint')); const data=new CompoundTag(); out.put('data',data); data.put('dimensionId', new StringTag(DEFAULT_DIMENSION)); data.put('mID', new IntTag(i(mc,'mID',0))); const oldMain=c(mc,'Main'), main=new CompoundTag(); main.put('shipId1', new LongTag(BigInt(lng(oldMain,'shipId1')))); main.put('shipId2', new LongTag(BigInt(lng(oldMain,'shipId2')))); data.put('Main',main); data.put('Extensions', new CompoundTag()); return out; }
function connectionDirs(main,p1,p2,m1,m2){ if(main.has('c2')){ try{ const c2=c(main,'c2'); const c20=new V3(d(c2,'localPos0x',0),d(c2,'localPos0y',0),d(c2,'localPos0z',0)); const c21=new V3(d(c2,'localPos1x',0),d(c2,'localPos1y',0),d(c2,'localPos1z',0)); const d1=vecVal(p1).sub(c20).norm(); const d2=c21.sub(vecVal(p2)).norm(); if(d1.len()>1e-9 && d2.len()>1e-9) return scaleConnectionDirsForV2(d1,d2,m1,m2); }catch{} } let dir=modelAnchor(m2,p2).sub(modelAnchor(m1,p1)).norm(); if(dir.len()<1e-9) dir=vecVal(p2).sub(vecVal(p1)).norm(); if(dir.len()<1e-9) dir=new V3(1,0,0); return scaleConnectionDirsForV2(dir,dir,m1,m2); }
function scaleConnectionDirsForV2(d1,d2,m1,m2){ return [scaleDirForV2(d1,m1), scaleDirForV2(d2,m2)]; }
function scaleDirForV2(dir,m){ let sc=m?m.sc:1; if(!Number.isFinite(sc)||Math.abs(sc)<1e-12) sc=1; return dir.mul(1/sc); }
function modelAnchor(m,p){ if(!m) return new V3(d(p,'x',0),d(p,'y',0),d(p,'z',0)); return new V3(m.relX+(d(p,'x',0)-(m.cx+m.offX))*m.sc, m.relY+(d(p,'y',0)-(m.cy+m.offY))*m.sc, m.relZ+(d(p,'z',0)-(m.cz+m.offZ))*m.sc); }
function modeName(mode){ return mode===1?'HINGE_ORIENTATION':mode===2?'FREE_ORIENTATION':'FIXED_ORIENTATION'; }
function convertConnectionExtensions(mc,sid0,sid1,p1,p2){ const ex=new CompoundTag(), re=new CompoundTag(), renderer=new CompoundTag(); renderer.put('color', new IntTag((250<<24)|(60<<16)|(66<<8)|64)); renderer.put('fullbright', new ByteTag(0)); renderer.put('texture', new StringTag('the_vmod:textures/misc/white.png')); renderer.put('width', new DoubleTag(0.1)); renderer.put('shipId1', new LongTag(BigInt(sid0))); renderer.put('shipId2', new LongTag(BigInt(sid1))); renderer.put('point1', p1.copy()); renderer.put('point2', p2.copy()); re.put('renderer',renderer); re.put('rendererType', new StringTag('A2BRenderer')); ex.put('RenderableExtension', re); ex.put('Strippable', new CompoundTag()); return ex; }
function vec(x,y,z){ const c=new CompoundTag(); c.put('x',new DoubleTag(x)); c.put('y',new DoubleTag(y)); c.put('z',new DoubleTag(z)); return c; }
function vecVal(comp){ return new V3(d(comp,'x',0),d(comp,'y',0),d(comp,'z',0)); }
function quat(x,y,z,w){ const c=new CompoundTag(); c.put('w',new DoubleTag(w)); c.put('x',new DoubleTag(x)); c.put('y',new DoubleTag(y)); c.put('z',new DoubleTag(z)); return c; }
function quatVal(comp,prefix){ return new Q4(d(comp,prefix+'x',0),d(comp,prefix+'y',0),d(comp,prefix+'z',0),d(comp,prefix+'w',1)); }
function invertUnit(q){ const n=q.x*q.x+q.y*q.y+q.z*q.z+q.w*q.w; return n<1e-20 ? new Q4(0,0,0,1) : new Q4(-q.x/n,-q.y/n,-q.z/n,q.w/n); }
async function parseOldClockworkBearings(oldExtra){ const out=new Map(); const ba=oldExtra.get(OLD_CLOCKWORK_COMPAT); if(!(ba instanceof ByteArrayTag)) return out; try{ const root=readNbt(await gunzip(ba.v)).tag; const data=l(root,'data'); for(const entry of data.list){ if(!(entry instanceof CompoundTag)) continue; const oldSubId=BigInt(lng(entry,'oldId')); const ownerByBearing=new Map(); const pd=entry.get('posData'); if(pd instanceof ListTag) for(const pdc of pd.list) if(pdc instanceof CompoundTag) ownerByBearing.set(i(pdc,'k'), BigInt(lng(pdc,'ship'))); const db=entry.get('data'); if(!(db instanceof ByteArrayTag)) continue; const json=extractJson(db.v); if(!json) continue; const bearingSection=section(json,'"bearingData"'); const re=/"(\d+)"\s*:\s*\{/g; let m; while((m=re.exec(bearingSection))){ const bid=Number(m[1]); const objStart=m.index + m[0].length - 1; const objEnd=findMatchingBrace(bearingSection,objStart); if(objEnd<0) continue; const bj=bearingSection.slice(objStart,objEnd+1); const bi=new BearingInfo(); bi.bearingId=bid; bi.ownerShipId=ownerByBearing.get(bid) ?? LONG_MIN; bi.subShipId=BigInt(longField(bj,'shiptraptionID', Number(oldSubId))); if(bi.subShipId===LONG_MIN || bi.subShipId===0n) bi.subShipId=oldSubId; bi.bearingPosition=vecField(bj,'bearingPosition',new V3()); bi.bearingAxis=vecField(bj,'bearingAxis',new V3(0,1,0)); bi.aligning=boolField(bj,'aligning',false); bi.locked=boolField(bj,'locked',false); bi.angle=numField(bj,'bearingAngle',0); bi.speed=numField(bj,'bearingRPM',0); const attach=objField(bj,'attachConstraint'); if(attach){ bi.attachLocalPos0=vecField(attach,'localPos0',null); bi.attachLocalPos1=vecField(attach,'localPos1',null); } const hinge=objField(bj,'hingeConstraint'); if(hinge){ bi.hingeRot0=quatField(hinge,'localRot0',bi.hingeRot0); bi.hingeRot1=quatField(hinge,'localRot1',bi.hingeRot1); } out.set(bid,bi); } } } catch(ex){ console.warn('failed to parse old Clockwork bearing compat',ex); } return out; }
function transformExtraBlockData(old,bearings){ const nl=new ListTag(old.elemType); for(const t of old.list){ const cp=t.copy(); if(cp instanceof CompoundTag && s(cp,'id','')==='vs_clockwork:phys_bearing'){ const bid=i(cp,'BearingID',0), bi=bearings.get(bid); if(bi) transformPhysBearingTag(cp,bi); } else if(cp instanceof CompoundTag && s(cp,'id','')==='vs_clockwork:flap_bearing') transformFlapBearingTag(cp); nl.list.push(cp); } return nl; }
function transformFlapBearingTag(tag){ const bx=i(tag,'x',0), by=i(tag,'y',0), bz=i(tag,'z',0); const oldSpeed=d(tag,'Speed',0), oldAngle=d(tag,'Angle',0), oldTarget=d(tag,'TargetAngle',oldAngle), oldBearing=d(tag,'BearingAngle',oldAngle), oldRunning=i(tag,'Running',0), oldLocked=i(tag,'IsLocked',0), oldAngular=d(tag,'AngularSpeed',Math.abs(oldSpeed*3/10)); const oldForge=tag.get('ForgeCaps') instanceof CompoundTag ? tag.get('ForgeCaps').copy() : new CompoundTag(); const empty=itemStackAir(); const first=tag.get('FrequencyFirst') instanceof CompoundTag ? tag.get('FrequencyFirst').copy() : empty.copy(); const last=tag.get('FrequencyLast') instanceof CompoundTag ? tag.get('FrequencyLast').copy() : empty.copy(); const dualFirst=tag.get('DualFrequencyFirst') instanceof CompoundTag ? tag.get('DualFrequencyFirst').copy() : empty.copy(); const dualLast=tag.get('DualFrequencyLast') instanceof CompoundTag ? tag.get('DualFrequencyLast').copy() : empty.copy(); tag.map.clear(); tag.put('Speed', new FloatTag(oldSpeed)); tag.put('TargetAngle', new FloatTag(oldTarget)); tag.put('FrequencyFirstfalse', first); tag.put('FrequencyLasttrue', dualLast); tag.put('IsRunning', new ByteTag(oldRunning!==0?1:0)); tag.put('IsLocked', new ByteTag(oldLocked!==0?1:0)); tag.put('LastKnownPosition', new LongTag(blockPosAsLong(bx,by,bz))); tag.put('FrequencyFirsttrue', dualFirst); tag.put('BearingAngle', new FloatTag(oldBearing)); tag.put('FrequencyLastfalse', last); tag.put('x', new IntTag(bx)); tag.put('ForgeCaps', oldForge); tag.put('AngularSpeed', new DoubleTag(oldAngular)); tag.put('y', new IntTag(by)); tag.put('z', new IntTag(bz)); tag.put('id', new StringTag('vs_clockwork:smart_flap_bearing')); }
function itemStackAir(){ const c=new CompoundTag(); c.put('id',new StringTag('minecraft:air')); c.put('Count',new ByteTag(1)); return c; }
function transformPhysBearingTag(tag,bi){ const bx=i(tag,'x',Math.floor(bi.bearingPosition.x)), by=i(tag,'y',Math.floor(bi.bearingPosition.y)), bz=i(tag,'z',Math.floor(bi.bearingPosition.z)); const blockCenter=new V3(bx+0.5,by+0.5,bz+0.5); const axis=bi.bearingAxis||new V3(0,1,0); const bearingPos=bi.attachLocalPos0||bi.bearingPosition; const pose0=bearingPos.sub(axis), pose1=blockCenter.sub(axis); tag.put('aligning', new ByteTag(bi.aligning?1:0)); putVecSuffix(tag,'NewShiptraptionCenter',bearingPos); putVecSuffix(tag,'OldShiptraptionCenter',bearingPos); putVecSuffix(tag,'bearingAxis',axis); tag.put('SequencedAngleLimit', new FloatTag(-1)); tag.put('SequencedAngleProgress', new FloatTag(0)); const fixedMode=bi.locked||bi.aligning; tag.put('followAngleMode', new ByteTag(fixedMode?1:0)); tag.put('Open', new ByteTag(i(tag,'Open',1))); tag.put('Running', new ByteTag(i(tag,'Running',1))); tag.put('ShiptraptionID', new LongTag(bi.subShipId)); tag.put('Angle', new FloatTag(bi.angle)); tag.put('Speed', new FloatTag(bi.speed)); tag.put('ScrollValue', new IntTag(i(tag,'ScrollValue',0))); tag.put('OriginalDirection', new IntTag(directionOrdinalFromState(tag))); putVecSuffix(tag,'bearingPos',bearingPos); tag.put('jointID', new IntTag(-1)); tag.put('OldPos', new LongTag(blockPosAsLong(bx,by,bz))); tag.put('ForgeCaps', new CompoundTag()); tag.map.delete('joint'); tag.map.delete('fjoint'); const jointJson = fixedMode ? fixedJointJson(bi.subShipId,pose0,bi.hingeRot0,bi.ownerShipId===LONG_MIN?null:bi.ownerShipId,pose1,bi.hingeRot1) : revoluteJointJson(bi.subShipId,pose0,bi.hingeRot0,bi.ownerShipId===LONG_MIN?null:bi.ownerShipId,pose1,bi.hingeRot1); tag.put(fixedMode?'fjoint':'joint', new ByteArrayTag(te.encode(jointJson))); }
function fixedJointJson(ship0,p0,r0,ship1,p1,r1){ return `{"type":"fixed","shipId0":${ship0.toString()},"pose0":{"pos":${jsonVec(p0)},"rot":${jsonQuat(r0)}},"shipId1":${ship1===null?'null':ship1.toString()},"pose1":{"pos":${jsonVec(p1)},"rot":${jsonQuat(r1)}},"maxForceTorque":null,"compliance":1.0E-100,"jointType":"FIXED"}`; }
function revoluteJointJson(ship0,p0,r0,ship1,p1,r1){ return `{"type":"revolute","shipId0":${ship0.toString()},"pose0":{"pos":${jsonVec(p0)},"rot":${jsonQuat(r0)}},"shipId1":${ship1===null?'null':ship1.toString()},"pose1":{"pos":${jsonVec(p1)},"rot":${jsonQuat(r1)}},"maxForceTorque":null,"compliance":1.0E-100,"angularLimitPair":null,"driveVelocity":null,"driveForceLimit":null,"driveGearRatio":null,"driveFreeSpin":true,"jointType":"REVOLUTE"}`; }
function jsonVec(v){ return `{"x":${dstr(v.x)},"y":${dstr(v.y)},"z":${dstr(v.z)}}`; }
function jsonQuat(q){ return `{"x":${dstr(q.x)},"y":${dstr(q.y)},"z":${dstr(q.z)},"w":${dstr(q.w)}}`; }
function dstr(x){ return Number(x).toString(); }
function putVecSuffix(tag,prefix,v){ tag.put(prefix+'x', new DoubleTag(v.x)); tag.put(prefix+'y', new DoubleTag(v.y)); tag.put(prefix+'z', new DoubleTag(v.z)); }
function blockPosAsLong(x,y,z){ return (BigInt(x) & 0x3ffffffn) << 38n | (BigInt(z) & 0x3ffffffn) << 12n | (BigInt(y) & 0xfffn); }
function directionOrdinalFromState(tag){ try{ const facing=s(c(tag,'Properties'),'facing',''); return facing==='down'?0:facing==='up'?1:facing==='north'?2:facing==='south'?3:facing==='west'?4:facing==='east'?5:1; }catch{return 1;} }
function extractJson(bytes){ const str=td.decode(bytes); const a=str.indexOf('{'), b=str.lastIndexOf('}'); return a>=0&&b>=a ? str.slice(a,b+1) : ''; }
function section(json,marker){ const p=json.indexOf(marker); return p<0 ? json : json.slice(p); }
function findMatchingBrace(str,open){ let depth=0,inStr=false,esc=false; for(let idx=open; idx<str.length; idx++){ const ch=str[idx]; if(inStr){ if(esc) esc=false; else if(ch==='\\') esc=true; else if(ch==='"') inStr=false; continue; } if(ch==='"') inStr=true; else if(ch==='{') depth++; else if(ch==='}' && --depth===0) return idx; } return -1; }
function objField(json,name){ const k=json.indexOf('"'+name+'"'); if(k<0) return null; const open=json.indexOf('{',k); if(open<0) return null; const close=findMatchingBrace(json,open); return close<0?null:json.slice(open,close+1); }
function vecField(json,name,def){ const o=objField(json,name); if(o===null) return def; return new V3(numField(o,'x',0),numField(o,'y',0),numField(o,'z',0)); }
function quatField(json,name,def){ const o=objField(json,name); if(o===null) return def; return new Q4(numField(o,'x',0),numField(o,'y',0),numField(o,'z',0),numField(o,'w',1)); }
function escRe(s){ return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }
function numField(json,name,def){ const m=new RegExp('"'+escRe(name)+'"\\s*:\\s*(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[Ee][+-]?\\d+)?)').exec(json); return m?Number(m[1]):def; }
function longField(json,name,def){ const m=new RegExp('"'+escRe(name)+'"\\s*:\\s*(-?\\d+)').exec(json); return m?Number(m[1]):def; }
function boolField(json,name,def){ const m=new RegExp('"'+escRe(name)+'"\\s*:\\s*(true|false)').exec(json); return m?m[1]==='true':def; }
