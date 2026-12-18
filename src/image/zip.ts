/// <reference lib="dom" />
// NovelAI archives are read in memory. Never materialize an entry on disk.
namespace TAImageZip {
  export const maxFiles=16, maxFileBytes=16*1024*1024, maxBytes=32*1024*1024;
  const fail:(code:string)=>never=TAImageProviders.fail;
  export function imageType(bytes:Uint8Array) {
    if ([137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)) return 'image/png';
    if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
    if (String.fromCharCode(...bytes.subarray(0,4))==='RIFF' &&
        String.fromCharCode(...bytes.subarray(8,12))==='WEBP') return 'image/webp';
    return '';
  }
  const crcTable=Uint32Array.from({length:256},(_,index)=>{
    let crc=index;
    for (let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1) ? 0xedb88320 : 0);
    return crc;
  });
  function crc32(bytes:Uint8Array) {
    let crc=0xffffffff;
    for (const byte of bytes) crc=(crc>>>8)^crcTable[(crc^byte)&255]!;
    return (crc^0xffffffff)>>>0;
  }

  type Zlib = {
    inflateRawSync(bytes:Uint8Array, options:{maxOutputLength:number; info:true}):
      {buffer:Uint8Array; engine:{bytesWritten:number}};
  };
  async function inflate(bytes:Uint8Array,expected:number) {
    const node=(globalThis as {process?:{getBuiltinModule(name:'node:zlib'):Zlib}}).process;
    if (node?.getBuiltinModule) {
      // Never trust the size claimed in the central directory. Stop the decoder
      // itself if even one more byte than promised is produced.
      const {buffer,engine}=node.getBuiltinModule('node:zlib').inflateRawSync(bytes,{
        maxOutputLength:Math.max(1,expected),info:true,
      });
      if (engine.bytesWritten!==bytes.length) fail('invalid-zip');
      return new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength);
    }
    // Feed small chunks to the browser decoder so a single write can't expand
    // arbitrarily before the reader has a chance to enforce the output limit.
    let position=0;
    const stream=new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        if (position>=bytes.length) return controller.close();
        controller.enqueue(bytes.slice(position,position+4096));
        position+=4096;
      },
    });
    const reader=stream.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const output=new Uint8Array(expected);
    let offset=0;
    try {
      for (;;) {
        const {value,done}=await reader.read();
        if (done) break;
        if (value.length>expected-offset) {
          await reader.cancel().catch(()=>{});
          fail('too-large');
        }
        output.set(value,offset);
        offset+=value.length;
      }
    } finally {reader.releaseLock();}
    if (offset!==expected) fail('invalid-zip');
    return output;
  }

  interface Entry {
    name:string; local:number; data:number; end:number; size:number; method:number; crc:number;
  }
  function directory(bytes:Uint8Array) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=(i:number)=>view.getUint16(i,true), u32=(i:number)=>view.getUint32(i,true);
    let eocd=bytes.length-22;
    const min=Math.max(0,eocd-65535);
    while (eocd>=min && (u32(eocd)!==0x06054b50 || eocd+22+u16(eocd+20)!==bytes.length)) eocd--;
    if (eocd<min || u32(eocd+4)!==0 || u16(eocd+8)!==u16(eocd+10)) fail('invalid-zip');
    const count=u16(eocd+10), start=u32(eocd+16);
    if (count>maxFiles) fail('too-large');
    if (!count || start+u32(eocd+12)!==eocd) fail('invalid-zip');
    const entries:Entry[]=[], names=new Set<string>();
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let pos=start, total=0;
    for (let index=0;index<count;index++) {
      if (pos+46>eocd || u32(pos)!==0x02014b50 || u16(pos+34)) fail('invalid-zip');
      const flags=u16(pos+8), method=u16(pos+10), crc=u32(pos+16);
      const compressed=u32(pos+20), size=u32(pos+24), length=u16(pos+28), local=u32(pos+42);
      if (size>maxFileBytes || (total+=size)>maxBytes) fail('too-large');
      // Stored and raw DEFLATE only, plus UTF-8 names and optional data descriptors.
      if (method!==0 && method!==8 || flags & ~0x080e || method===0 && (size!==compressed || flags&6) ||
          !length || length>4096 || (u16(pos+40)&0xf000)===0xa000) fail('invalid-zip');
      const nameBytes=bytes.subarray(pos+46,pos+46+length), name=decoder.decode(nameBytes);
      const path=name.replace(/\/$/,'');
      // Reject traversal and Windows' trailing-space/dot names even for records
      // we will ultimately ignore (for example a non-image manifest).
      if (/[\\:\u0000-\u001f\u007f]|%(?:2e|2f|5c)/i.test(name) || names.has(name) ||
          name.endsWith('/') && size!==0 || path.split('/').some(part=>!part || /[ .]$/.test(part))) fail('invalid-zip');
      names.add(name);
      pos+=46+length+u16(pos+30)+u16(pos+32);
      if (pos>eocd || local+30>start || u32(local)!==0x04034b50 || u16(local+6)!==flags ||
          u16(local+8)!==method || u16(local+26)!==length ||
          !nameBytes.every((byte,i)=>byte===bytes[local+30+i])) fail('invalid-zip');
      const data=local+30+length+u16(local+28), end=data+compressed;
      if (end>start) fail('invalid-zip');
      const fields=[crc,compressed,size];
      if (!fields.every((value,i)=>{
        const localValue=u32(local+14+4*i);
        return localValue===value || (flags&8)!==0 && localValue===0;
      })) fail('invalid-zip');
      entries.push({name,local,data,end,size,method,crc});
    }
    if (pos!==eocd) fail('invalid-zip');
    // Account for every byte. Disallow overlapping entries and hidden local records.
    let next=0;
    for (const item of entries.slice().sort((a,b)=>a.local-b.local)) {
      if (item.local!==next) fail('invalid-zip');
      next=item.end;
      if (u16(item.local+6)&8) {
        if (u32(next)===0x08074b50) next+=4;
        if (u32(next)!==item.crc || u32(next+4)!==item.end-item.data || u32(next+8)!==item.size) fail('invalid-zip');
        next+=12;
      }
    }
    if (next!==start) fail('invalid-zip');
    return entries;
  }
  export async function extract(bytes:Uint8Array):Promise<Uint8Array[]> {
    if (bytes.byteLength>maxBytes) fail('too-large');
    try {
      const images:Uint8Array[]=[];
      // Check all entry counts, paths, sizes and ranges before starting any decoder.
      for (const entry of directory(bytes)) {
        const compressed=bytes.subarray(entry.data,entry.end);
        const file=entry.method===0 ? compressed.slice() : await inflate(compressed,entry.size);
        if (file.length!==entry.size || crc32(file)!==entry.crc) fail('invalid-zip');
        if (imageType(file)) images.push(file);
        else if (/\.(?:png|jpe?g|webp|svg)$/i.test(entry.name)) fail('invalid-image');
      }
      if (!images.length) fail('invalid-image');
      return images;
    } catch (error) {
      const code=(error as {code?:string})?.code;
      if (code==='too-large' || code==='ERR_BUFFER_TOO_LARGE') fail('too-large');
      fail(code==='invalid-image' ? code : 'invalid-zip');
    }
  }
}
