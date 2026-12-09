'use strict';
let ltIndex=new Map(),ltIndexRef=null,ltIndexLen=-1;function ltFind(id){if(ltIndexRef!==items||ltIndexLen>items.length){ltIndex=new Map();ltIndexRef=items;ltIndexLen=0}for(let i=ltIndexLen;i<items.length;i++){let x=items[i];ltIndex.set(x.id,x)}ltIndexLen=items.length;return ltIndex.get(id)}
let ltDevice='',ltUndo=[],ltTagUndo=null,ltTagJob=null,ltRestoreJob=null,ltPage=0,ltStats=null,ltOverlay=false,ltCompare=null,ltSessionTimer;
const ltActive=()=>items.filter(x=>!x.deleted);
const ltQuality=()=>settings.quality||'balanced';
function ltBytes(n){return n>=1e9?(n/1e9).toFixed(2)+' GB':(n/1e6).toFixed(1)+' MB'}
async function ltInit(){for(let x of items)if(Array.isArray(x.ai?.vec))x.ai.vec=Float32Array.from(x.ai.vec);let d=await get('config','device');if(!d){d={id:'device',value:uid()};await put('config',d)}ltDevice=d.value;ltShareAutoEnabled=(await get('config','shareAutoPreference'))?.enabled!==false;ltTagUndo=await get('config','tagUndoJob');if(ltTagUndo?.done)ltTagUndo=null;ltTagJob=await get('config','tagJob');if(ltTagJob?.done)ltTagJob=null;ltRestoreJob=await get('config','restoreJob');if(ltRestoreJob?.done)ltRestoreJob=null;settings.quality??='balanced';let s=await get('config','session');if(s){filter=s.filter||{};groupOps=s.ops||{};outer=s.outer||'and';quick=['all','liked','untagged'].includes(s.quick)?s.quick:'all';query=typeof s.query==='string'?s.query:'';activeCollection=s.collection&&collections.some(c=>c.id===s.collection&&!c.deleted)?s.collection:null;drawHistory=Array.isArray(s.history)?s.history:[];drawPos=Math.max(-1,Math.min(Number.isInteger(s.pos)?s.pos:-1,drawHistory.length-1));drawBatch=Array.isArray(s.batch)?s.batch.filter(id=>drawHistory.includes(id)):[];drawCount=[1,3,6,9].includes(s.count)?s.count:1;drawMode=['all','liked','untried'].includes(s.mode)?s.mode:'all';settings.drawStyle=s.style||'random';if(s.collection&&!activeCollection)resetDraw();else pfPruneDraw()}if(navigator.storage?.persisted&&!(await navigator.storage.persisted()))navigator.storage.persist?.().catch(()=>{});}
function ltSession(){if(!ltDevice)return;clearTimeout(ltSessionTimer);ltSessionTimer=setTimeout(()=>put('config',{id:'session',filter,ops:groupOps,outer,quick,query,collection:activeCollection,history:drawHistory,pos:drawPos,batch:drawBatch,count:drawCount,mode:drawMode,style:settings.drawStyle}).catch(()=>{}),100)}
async function ltPrepare(file,p,quality=ltQuality()){let phash='';let bm,c;try{bm=await pfBitmap(file);c=document.createElement('canvas');c.width=9;c.height=8;let cx=c.getContext('2d',{willReadFrequently:true});cx.drawImage(bm,0,0,9,8);let a=cx.getImageData(0,0,9,8).data,gray=i=>a[i*4]*.299+a[i*4+1]*.587+a[i*4+2]*.114;for(let y=0;y<8;y++)for(let x=0;x<8;x++)phash+=gray(y*9+x)>gray(y*9+x+1)?'1':'0';let max=PF_LONG.tiers[quality];if(!max||!/^image\/(jpeg|png)$/i.test(file.type))return {blob:file,phash,w:p.w,h:p.h};let mime='image/jpeg';if(file.type==='image/png'){let info=await ltPngInfo(file);if(info.animated||!info.valid)return {blob:file,phash,w:p.w,h:p.h};if(info.alpha)mime='image/png';} // preserve alpha/animated formats rather than silently flattening
if(Math.max(p.w,p.h)<=max&&file.size<600000)return {blob:file,phash,w:p.w,h:p.h};let scale=Math.min(1,max/Math.max(p.w,p.h));c.width=Math.max(1,Math.round(p.w*scale));c.height=Math.max(1,Math.round(p.h*scale));c.getContext('2d').drawImage(bm,0,0,c.width,c.height);let b=await pfEncodeCanvas(c,mime,quality==='high'?.90:quality==='small'?.73:.83);return b&&b.size<file.size?{blob:b,phash,w:c.width,h:c.height}:{blob:file,phash,w:p.w,h:p.h};}catch{return {blob:file,phash,w:p.w,h:p.h}}finally{bm?.close?.();if(c)c.width=c.height=0}}
// Each row commits independently so large galleries do not require one huge transaction.
// A stopped batch must report the actual committed count and retain uncommitted rows.
function ltBatchInterrupted(label,done,total,e){return Error(`${label}中断：已完成 ${done}/${total} 张，剩余 ${total-done} 张未完成。${e?.message||e}`)}
async function ltTrash(ids){if(busy||pfJob)return toast('请先结束任务');const targets=[...new Set(ids)].filter(id=>{const x=find(id);return x&&!x.deleted});if(!targets.length)return toast('没有可移至最近删除的图片');busy=true;let before=[];try{for(let id of targets){let x=find(id);let next={...x,deleted:Date.now()};await put('items',next);Object.assign(x,next);before.push(id);selected.delete(id)}toast(`已移至最近删除 ${before.length} 张，可恢复`)}catch(e){throw ltBatchInterrupted('删除',before.length,targets.length,e)}finally{if(before.length)ltUndo=before;busy=false;if(before.length){closeViewer();sheet=null;document.querySelector('.overlay')?.remove()}render()}}
async function ltRestore(ids){if(busy||pfJob)return toast('请先结束任务');const targets=[...new Set(ids)].filter(id=>{const x=find(id);return x?.deleted&&!x.purged});busy=true;let restored=0,skipped=0;try{for(let id of targets){let x=find(id);if(!(await get('assets',id))?.original?.size){skipped++;continue}let next={...x,deleted:0};await put('items',next);Object.assign(x,next);restored++}toast(restored?`已恢复 ${restored} 张${skipped?' · '+skipped+' 张缺少原图，未恢复':''}`:skipped?`没有可恢复图片（${skipped} 张缺少原图）`:'没有可恢复图片')}catch(e){throw ltBatchInterrupted('恢复',restored,targets.length,e)}finally{busy=false;render()}}
async function ltPurgeDeleted(){const targets=items.filter(x=>x.deleted&&!x.purged);if(!targets.length)return toast('没有待释放的最近删除图片');if(!confirm(`彻底释放 ${targets.length} 张最近删除图片的文件？删除记录仍保留用于同步。已释放文件不可恢复。`))return;busy=true;let done=0;try{for(let x of targets){let next={...x,purged:true};await pfVersionedWrite('items',next,false,['assets'],t=>t.objectStore('assets').delete(x.id));Object.assign(x,next);done++;invalidateAssetUrls(x.id);pfInvalidate()}toast(`已释放 ${done} 张图片的文件（不可恢复）`)}catch(e){throw ltBatchInterrupted('释放文件',done,targets.length,e)}finally{busy=false;ltStats=null;render()}}
let ltStoragePending=false;
async function ltStorage(){if(ltStoragePending)return toast('正在统计实际空间，请稍候');ltStoragePending=true;ltStats=null;const refresh=()=>{if(page==='settings'&&!busy&&!pfJob&&!sheet&&!viewer&&!pfEditActive){const panel=document.getElementById('ltStoragePanel');if(panel)panel.outerHTML=ltPanel()}};refresh();try{let stats={image:0,thumb:0,original:0,meta:0,count:0};for(let x of items){let a=await get('assets',x.id);stats.image+=a?.original?.size||0;stats.thumb+=a?.thumb?.size||0;stats.original+=a?.retained?.size||0;stats.meta+=new Blob([JSON.stringify(ltBackupRow(x),(k,v)=>ArrayBuffer.isView(v)?Array.from(v):v)]).size;stats.count++}let est=await navigator.storage?.estimate?.();let persisted=await navigator.storage?.persisted?.();ltStats={...stats,est,persisted};}catch(e){ltStats=null;toast('空间统计失败：'+e.message)}finally{ltStoragePending=false;refresh()}}
function ltPanel(){let st=ltStats,days=settings.lastBackup?Math.floor((Date.now()-settings.lastBackup)/86400000):null;return `<div id="ltStoragePanel" class="panel settings-list"><h2>存储与图库安全</h2><p class="muted">${ltActive().length} 张参考 · ${items.length-ltActive().length} 张最近删除 · ${days===null?'尚未记录备份':days+' 天前生成备份'}</p><div class="field"><label>导入质量</label><select id="ltQuality">${[['original','原图'],['high','超高清 · 2560px'],['balanced','均衡 · 1920px'],['small','节省 · 1280px']].map(([v,l])=>`<option value="${v}" ${ltQuality()===v?'selected':''}>${l}</option>`).join('')}</select></div><label class="switchrow">同时保留原图<input type="checkbox" id="ltKeep" ${settings.keepOriginal?'checked':''}></label><p class="muted">JPEG/静态PNG按所选质量缩小，透明PNG保留透明通道；动图及其他格式先保留原文件。开启保留原图会增加占用。</p><p class="muted">备份包含图库、摄影档案及可移植个人模型候选；不包含模型权重。AI日常反馈日志、完整训练历史、双模型校准、偏好及专项档案，请在AI训练中心分别导出，避免遗漏。</p>${st?`<p>参考图 ${ltBytes(st.image)} · 缩略图 ${ltBytes(st.thumb)} · 保留原图 ${ltBytes(st.original)} · 元数据估算 ${ltBytes(st.meta)}</p><p class="muted">系统站点占用 ${st.est?ltBytes(st.est.usage):'未知'} · 持久存储 ${st.persisted?'已授予':'未授予或未知'}</p>`:''}${globalThis.Capacitor?.Plugins?.PoseFrameShare?`<label class="switchrow">自动接收系统分享<input type="checkbox" id="ltAutoShare" ${ltShareAutoEnabled?'checked':''} ${ltSharePreferenceBusy?'disabled':''}></label><p class="muted">关闭后停止自动检查；正在保存的单张图片安全完成后停止继续导入，未处理暂存保留，可手动重试。仅影响本机。</p>`+btn('重试未完成的分享导入','ltRetryShare','upload')+btn('清理未完成的分享暂存','ltDiscardShares','trash'):''}${btn('统计实际空间','ltStorage','info')}${btn('压缩已有JPEG/PNG','ltCompress','images')}${btn('清理缩略图与临时导出','ltClean','trash')}${btn('最近删除与恢复','ltTrashList','trash')}${btn('撤销上次删除','ltUndo','left')}${btn('撤销上次批量标签操作','ltUndoTags','left')}${ltTagJob?`<p class="muted">有未结束的批量标签任务（已提交记录保留）。</p>${btn('继续上次批量标签任务','ltResumeTags','check')}${btn('结束任务（保留已修改图片）','ltDiscardTagJob','close')}`:''}${btn('视觉重复候选','ltDuplicates','images')}${btn('完整分卷备份','ltBackup','download')}${btn('按日期增量导出','ltDelta','download')}${ltRestoreJob?`<p class="muted">未完成备份恢复：图片 ${ltRestoreJob.pos}/${ltRestoreJob.total}，合集 ${ltRestoreJob.collectionPos}/${ltRestoreJob.collectionTotal}。请重新选择原来的全部分卷。</p>${btn('继续备份恢复（重新选择全部分卷）','restore','upload')}${btn('结束备份恢复（保留已提交内容）','ltDiscardRestore','close')}`:btn('导入备份（可多选分卷）','restore','upload')}${btn('标签合并、别名及模板','ltTags','tags')}</div>`}
function ltSheet(){if(sheet.type==='ltTrash'){const rows=items.filter(x=>x.deleted&&!x.purged),size=100,pages=Math.max(1,Math.ceil(rows.length/size));sheet.trashPage=Math.max(0,Math.min(Number.isInteger(sheet.trashPage)?sheet.trashPage:0,pages-1));const start=sheet.trashPage*size;const nav=rows.length>size?`<div class="row wrap" aria-label="最近删除分页">${sheet.trashPage>0?btn('上一页','ltTrashPage:-1','left','small'):''}<span class="grow">第 ${sheet.trashPage+1} / ${pages} 页 · 共 ${rows.length} 张</span>${sheet.trashPage+1<pages?btn('下一页','ltTrashPage:1','right','small'):''}</div>`:'';return ['最近删除',nav+(rows.slice(start,start+size).map(x=>`<div class="row wrap"><span class="grow">${esc(x.name)}</span>${btn('恢复','ltRecover:'+q(x.id),'check','small')}</div>`).join('')||'<p>没有已删除图片</p>'),btn('恢复全部','ltRecoverAll','check')+btn('释放全部已删除图片的文件','ltPurge','trash')]}
if(sheet.type==='ltDuplicates')return ['视觉重复候选',(sheet.scan?`<p class="muted">${esc(sheet.scan)}</p>`:'')+((sheet.pairs||[]).map(([a,b,d])=>`<div class="panel"><div class="drawbatch">${[a,b].map(id=>`<button data-act="open:${q(id)}"><img data-asset="${esc(id)}" data-kind="t" alt="候选图"></button>`).join('')}</div><small>差异 ${d}/64，仅供人工判断</small>${btn('移除第二张','ltDrop:'+q(b),'trash','small')}</div>`).join('')||'<p>本次检查未发现候选（只检查具有有效视觉指纹的图片）</p>'),''];
if(sheet.type==='ltTags')return ['标签工具',`<p>标签格式：分类/标签。例如 姿势/站姿。</p>${btn('合并 / 重命名标签','ltMerge','tags')}${btn('批量移除选中图的标签','ltBatchRemove','tags')}${btn('设置搜索别名','ltAlias','search')}${btn('保存当前筛选为模板','ltTemplate','bookmark')}${Object.keys(settings.templates||{}).map(n=>btn(n,'ltUse:'+q(n),'bookmark')).join('')}`,''];
if(sheet.type==='ltCompare')return ['双图对比',`<div class="ltCompare">${sheet.ids.map(id=>`<img data-asset="${esc(id)}" data-kind="o" alt="参考图">`).join('')}</div>`,''];return null}
async function ltCompress(){if(busy||pfJob)return toast('请先结束任务');if(!confirm('按当前质量压缩已有 JPEG/PNG？未保留原图时不可逆。建议先备份。'))return;busy=true;let n=0,saved=0;try{for(let x of ltActive()){let a=await get('assets',x.id);if(!a?.original||!/^image\/(jpeg|png)$/i.test(a.original.type))continue;let p=await ltPrepare(a.original,x);if(p.blob.size>=a.original.size)continue;if(settings.keepOriginal&&!a.retained)a.retained=a.original;let old=a.original.size;let next={...x,size:p.blob.size,type:p.blob.type,w:p.w,h:p.h,phash:p.phash||x.phash};a={...a,original:p.blob};await pairPut(next,a);Object.assign(x,next);n++;saved+=old-p.blob.size;for(let k of [x.id+':t',x.id+':o'])if(urls.has(k)){URL.revokeObjectURL(urls.get(k));urls.delete(k)}if(n%20===0)toast(`已处理 ${n} 张`)}toast(`压缩 ${n} 张 · 文件减少 ${ltBytes(saved)}（不扣保留原图）`)}finally{busy=false;ltStats=null;render()}}
// Compute both integrity codes in one bounded pass, without duplicating image payloads.
async function ltDigestCrc(blob,onChunk){
 let crc=0xffffffff;
 const sha=await PF_PRO.sha256Blob(blob,bytes=>{
  for(const x of bytes)crc=crcTable[(crc^x)&255]^(crc>>>8);
  if(onChunk)onChunk(bytes);
 });
 return {sha,crc:(crc^0xffffffff)>>>0};
}
function ltStoredBackupSource(entry){
 return {
  size:entry.uncompressed,
  slice:(a=0,b=entry.uncompressed)=>entry.file.slice(entry.start+a,entry.start+Math.min(b,entry.uncompressed))
 };
}
async function ltVerifyBackupImage(entries,name,expected,type){
 try{
  const entry=entries.get(name);
  let blob;
  if(!entry?.blob&&entry?.method===0&&expected!==undefined){
   // Read provider files at absolute offsets and retain independent chunks for decoding.
   const chunks=[];
   const {sha,crc}=await ltDigestCrc(ltStoredBackupSource(entry),bytes=>{if(bytes.length)chunks.push(new Blob([bytes]))});
   if(crc!==entry.crc)throw Error('文件 CRC 校验失败');
   if(sha!==expected)throw Error('图片文件 SHA256 不匹配');
   blob=new Blob(chunks,{type});
  }else{
   blob=await verifiedEntry(entries,name,type);
   if(expected!==undefined&&await PF_PRO.sha256Blob(blob)!==expected)throw Error('图片文件 SHA256 不匹配');
  }
  if(!blob.size)throw Error('空图片');
  return await pfReadImageSize(blob);
 }catch(e){throw Error('无法恢复参考图 '+name+'：'+e.message)}
}
async function ltVerifyBackupAsset(entries,name,expected){
 const entry=entries.get(name);
 if(!entry?.blob&&entry?.method===0){
  const source=ltStoredBackupSource(entry);
  if(name.startsWith('images/')&&!source.size)throw Error('空图片：'+name);
  const digest=expected===undefined?{crc:await crcBlob(source)}:await ltDigestCrc(source);
  if(digest.crc!==entry.crc)throw Error('文件 CRC 校验失败 '+name);
  if(expected!==undefined&&digest.sha!==expected)throw Error('图片文件 SHA256 不匹配：'+name);
  return;
 }
 const blob=await verifiedEntry(entries,name);
 if(name.startsWith('images/')&&!blob.size)throw Error('空图片：'+name);
 if(expected!==undefined&&await PF_PRO.sha256Blob(blob)!==expected)throw Error('图片文件 SHA256 不匹配：'+name);
}
const ltManifestLimit=128*1024*1024;
async function ltBackupManifest(e){const ent=e.get('manifest.json');if(ent&&ent.uncompressed>ltManifestLimit)throw Error('备份清单超过128 MiB，无法安全解析');const raw=await verifiedEntry(e,'manifest.json');if(raw.size>ltManifestLimit)throw Error('备份清单超过128 MiB，无法安全解析');return JSON.parse(await raw.text())}
// Old V1 exporter serialized Float32Array as an object with numeric keys. Recover only
// an exact dense finite numeric sequence; malformed objects still fail normal validation.
function ltNormalizeLegacyVectors(m){if(m.version!==1||!Array.isArray(m.items))return;for(const x of m.items){const v=x?.ai?.vec;if(!v||typeof v!=='object'||Array.isArray(v))continue;const keys=Object.keys(v);if(keys.length<=65536&&keys.every((k,i)=>k===String(i)&&typeof v[k]==='number'&&Number.isFinite(v[k])))x.ai.vec=keys.map(k=>v[k])}}
function ltBackupRow(x){return PF_LONG.validNoteHistory(x.noteHistory)?x:{...x,noteHistory:PF_LONG.noteHistory(x.noteHistory)}}
const ltBackupJson=(key,value)=>ArrayBuffer.isView(value)?Array.from(value):value;
let ltMultipartBackup=null;

function ltPortablePersonalProfiles(){
 if(typeof PF111==='undefined')return [];
 const active=PF111.portable(settings.pf111Profiles);
 const imported=PF111.validatePortable(settings.pf111Imported||[]);
 const out=[],seen=new Set();
 // Prefer a locally active profile over a same-target imported candidate; keep
 // other imported candidates so a restore -> backup relay does not silently drop them.
 for(const p of [...active,...imported]){
  const key=PF111.specKey(p.spec);
  if(seen.has(key))continue;
  seen.add(key);out.push(p);
 }
 if(out.length>32)throw Error('可移植个人模型超过32项；请先单独导出并整理训练档案');
 return out;
}
function ltBackupSettings(){
 return {
  custom:settings.custom,hidden:settings.hidden,aliases:settings.aliases,templates:settings.templates,
  ...(typeof PF120!=='undefined'?{pf120Sync:PF120.validate(settings.pf120Sync)}:{}),
  ...(typeof PF116!=='undefined'?{pf116Shoots:PF116.portable(settings.pf116Shoots)}:{}),
  ...(typeof PF115!=='undefined'?{pf115Environment:PF115.portable(settings.pf115Environment)}:{}),
  pf111Portable:ltPortablePersonalProfiles(),
  ...(typeof PF112!=='undefined'?{pf112Studio:PF112.normalizeState(settings.pf112Studio)}:{})
 };
}
function ltBackupHasData(){
 if(items.length||collections.length)return true;
 // User taxonomy and filter templates are portable even with an empty gallery.
 if([settings.custom,settings.hidden].some(o=>Object.values(o||{}).some(a=>Array.isArray(a)&&a.length))||[settings.aliases,settings.templates].some(o=>Object.keys(o||{}).length))return true;
 if(ltPortablePersonalProfiles().length)return true;
 if(typeof PF120!=='undefined'&&PF120.hasHistory(settings.pf120Sync))return true;
 if(typeof PF116!=='undefined'&&PF116.portable(settings.pf116Shoots).records.length)return true;
 if(typeof PF115!=='undefined'){
  const env=PF115.portable(settings.pf115Environment);
  if(env.records.length||env.colorArchives?.length)return true;
 }
 if(typeof PF112!=='undefined'){
  const state=PF112.normalizeState(settings.pf112Studio);
  return state.favorites.length||state.editor?.projects.length||state.editor?.profiles.length||state.editor?.calibrations?.length;
 }
 return false;
}
function ltBackupName(job){
 return `PoseFrame-${job.batch.slice(0,8)}-${String(job.part+1).padStart(3,'0')}-of-${job.parts.length}.poseframe`;
}
function ltBackupCheckCancelled(job){
 if(job.cancelled)throw Error('已取消本次备份');
}
async function ltBackupPartEntries(job){
 const rows=job.parts[job.part],xrows=rows.map(row=>{
  const x=find(row.id);if(!x||!pfSameVersion(x,row.version))throw Error('备份期间图库记录已改变，请结束并重新生成全部分卷');return ltBackupRow(x);
 });
 const m={format:'poseframe',version:2,batch:job.batch,part:job.part+1,total:job.parts.length,
          incremental:job.since!==null,items:xrows,assetSha256:{},
          collections:job.part===0?collections:[],settings:job.part===0?ltBackupSettings():{}};
 const entries=[];
 for(let i=0;i<xrows.length;i++){
  const x=xrows[i],row=rows[i];ltBackupCheckCancelled(job);
  const a=await get('assets',x.id);
  if(row.assetRevision!==a?.assetRevision||row.version?._pfWrite||row.version?.rev){
   const stored=await get('items',x.id);
   if(row.assetRevision!==a?.assetRevision||!pfSameVersion(stored,row.version))throw Error('备份期间图库记录或图片文件已改变，请结束并重新生成全部分卷');
  }
  if(!a?.original?.size&&!x.deleted)throw Error('缺少图片 '+x.name);
  for(const [k,blob] of [['images',a?.original],['thumbs',a?.thumb],['retained',a?.retained]]){
   if(!blob)continue;
   ltBackupCheckCancelled(job);
   const name=k+'/'+x.id,d=await ltDigestCrc(blob);
   m.assetSha256[name]=d.sha;
   entries.push([name,blob,d.crc]);
  }
 }
 ltBackupCheckCancelled(job);
 const manifest=new Blob([JSON.stringify(m,ltBackupJson)]);
 if(manifest.size>ltManifestLimit)throw Error('备份清单超过128 MiB，无法安全恢复');
 entries.unshift(['manifest.json',manifest]);
 return entries;
}
function ltReleaseBackupVolume(job){
 if(job.url)URL.revokeObjectURL(job.url);
 job.url=null;
 job.file=null;
 job.entries=null;
}
function ltEndMultipart(job,message){
 if(ltMultipartBackup!==job)return;
 ltReleaseBackupVolume(job);
 ltMultipartBackup=null;
 busy=false;
 toast(message);
 render();
}
function ltBackupShareFile(blob,name){
 if(typeof File==='undefined'||!navigator.canShare||!navigator.share)return null;
 try{
  const file=new File([blob],name,{type:'application/zip'});
  return navigator.canShare({files:[file]})?file:null;
 }catch{return null}
}
async function ltPrepareMultipartVolume(job){
 ltReleaseBackupVolume(job);
 job.phase='preparing';
 job.offered=false;
 job.error='';
 job.name=ltBackupName(job);
 render();
 try{
  const entries=await ltBackupPartEntries(job);
  if(pfCanNativeExport()){
   ltBackupCheckCancelled(job);
   job.entries=entries;
  }else{
   const blob=await makeZip(entries);
   ltBackupCheckCancelled(job);
   job.url=URL.createObjectURL(blob);
   job.file=ltBackupShareFile(blob,job.name);
  }
  job.phase='ready';
 }catch(e){
  if(job.cancelled)return ltEndMultipart(job,'已结束。请在下次备份时保存完整的一批分卷。');
  ltReleaseBackupVolume(job);
  job.phase='error';
  job.error=e.message;
 }
 render();
}
async function ltBackup(since=null){
 if(ltMultipartBackup){page='settings';render();window.scrollTo?.(0,0);return}
 if(busy||pfJob||ltRestoreJob||ltTagJob||pfEditActive||
    (typeof ltShareBusy!=='undefined'&&ltShareBusy))return toast('请先结束当前任务');
 let hasData=false;try{hasData=ltBackupHasData()}catch(e){return toast('备份预检失败：'+e.message)}if(!hasData)return toast('没有可备份的图库、标签设置、摄影档案或个人模型数据');
 busy=true;
 try{
  const rows=[];
  for(const x of items.filter(x=>since===null||Math.max(x.changed||0,x.updated||0,x.added||0)>=since)){
   const a=await get('assets',x.id);
   if(!a?.original?.size&&!x.deleted)throw Error('缺少图片 '+x.name);
   const metadata=new Blob([JSON.stringify(ltBackupRow(x),ltBackupJson)]).size;
   rows.push({id:x.id,version:{_pfWrite:x._pfWrite,rev:pfCopy(x.rev)},assetRevision:a?.assetRevision,bytes:(a?.original?.size||0)+(a?.thumb?.size||0)+(a?.retained?.size||0)+metadata+512});
  }
  const job={parts:PF_LONG.parts(rows),batch:uid(),part:0,since};
  if(job.parts.length>1){
   ltMultipartBackup=job;
   page='settings';
   window.scrollTo?.(0,0);
   await ltPrepareMultipartVolume(job);
   return;
  }
  await pfSaveZip(await ltBackupPartEntries(job),ltBackupName(job));
  if(since===null){
   if(!confirm('请核对文件已完整保存。确认已保存本次完整备份？取消将保留上次备份日期。'))return toast('文件保存未确认，未更新完整备份日期');
   settings.lastBackup=Date.now();await saveSettings();
  }
  toast('文件已生成，请核对保存结果');
 }catch(e){
  if(ltMultipartBackup)ltReleaseBackupVolume(ltMultipartBackup);
  ltMultipartBackup=null;
  toast('备份未完成：'+e.message);
 }finally{if(!ltMultipartBackup){busy=false;render()}}
}
const ltMultipartActions=new Set(['ltMultipartShare','ltMultipartNext','ltMultipartRetry','ltMultipartStop']);
function ltMultipartBackupHtml(){
 const job=ltMultipartBackup;
 if(!job)return '';
 const n=job.part+1,total=job.parts.length;
 let body;
 if(job.cancelled)body='<p class="muted" role="status">正在结束备份…</p>';
 else if(job.phase==='error')body=`<p role="status">第 ${n} 卷准备失败：${esc(job.error)}</p>${btn('重试本卷','ltMultipartRetry','','small')}`;
 else if(job.phase==='preparing')body=`<p class="muted" role="status">正在准备第 ${n} 卷，请保持拾姿打开。</p>`;
 else if(job.phase==='saving')body=`<p class="muted" role="status">正在打开第 ${n} 卷的保存面板。</p>`;
 else if(job.phase==='finishing')body='<p class="muted" role="status">正在记录完整备份时间。</p>';
 else{
  const save=job.entries||job.file?btn(`存储第 ${n} 卷到文件`,'ltMultipartShare','','primary'):'';
  const download=job.url?`<a class="lt-backup-download" href="${esc(job.url)}" download="${esc(job.name)}" data-lt-volume-download>下载第 ${n} 卷</a>`:'';
  const next=n===total?'已保存，完成备份':'已保存，准备下一卷';
  body=`<p class="muted lt-backup-filename">${esc(job.name)}</p>
   <p class="muted" id="ltMultipartHint" role="status">${esc(job.error||(job.offered?'请到保存位置确认本卷文件完整，再继续。':'保存本卷后，再准备下一卷。'))}</p>
   <div class="row wrap">${save}${download}<button type="button" class="small" id="ltMultipartNext" data-act="ltMultipartNext" ${job.offered?'':'disabled'}>${next}</button></div>`;
 }
 const stop=job.cancelled||job.phase==='saving'||job.phase==='finishing'?'':btn('结束这次备份','ltMultipartStop','','small ghost');
 return `<section class="panel" aria-label="分卷备份"><div class="row wrap space"><h2>备份第 ${n} / ${total} 卷</h2>${stop}</div>
  <p class="muted">已确认保存 ${job.part} / ${total} 卷。恢复时一次选择同一批次的全部分卷。</p>${body}</section>`;
}
function ltMarkMultipartDownload(link){
 const job=ltMultipartBackup;
 if(!job||job.phase!=='ready'||link.getAttribute('href')!==job.url)return;
 // Leave the clicked anchor mounted until its native download action has run.
 job.offered=true;
 job.error='';
 const next=$('#ltMultipartNext'),hint=$('#ltMultipartHint');
 if(next)next.disabled=false;
 if(hint)hint.textContent='请到保存位置确认本卷文件完整，再继续。';
}
async function ltMultipartAction(action){
 const job=ltMultipartBackup;
 if(!job)return;
 if(action==='ltMultipartStop'){
  if(job.phase==='saving'||job.phase==='finishing')return;
  if(job.part&&!confirm('结束本次备份？需要全部分卷才能恢复。'))return;
  if(job.phase==='preparing'){job.cancelled=true;render();return}
  return ltEndMultipart(job,'已结束。请在下次备份时保存完整的一批分卷。');
 }
 if(action==='ltMultipartRetry'&&job.phase==='error')return ltPrepareMultipartVolume(job);
 if(job.phase!=='ready')return;
 if(action==='ltMultipartShare'&&(job.entries||job.file)){
  job.phase='saving';
  job.error='';
  try{
   // Call Web Share in the user's click handler, after preparation of the file.
   const sharing=job.entries?pfSaveZip(job.entries,job.name):navigator.share({files:[job.file]});
   render();
   await sharing;
   job.offered=true;
  }catch(e){
   job.error=e.name==='AbortError'?'已关闭保存面板，可以重新保存这一卷。':'保存未确认：'+e.message;
  }finally{job.phase='ready';render()}
 }else if(action==='ltMultipartNext'&&job.offered){
  if(job.part+1<job.parts.length){
   job.part++;
   return ltPrepareMultipartVolume(job);
  }
  job.phase='finishing';
  try{
   if(job.since===null){settings.lastBackup=Date.now();await saveSettings()}
   ltEndMultipart(job,`已确认保存全部 ${job.parts.length} 卷`);
  }catch(e){
   job.phase='ready';
   job.error='文件已发送，备份日期未能保存：'+e.message;
   render();
  }
 }
}
// Preflight identity collisions before the first write. Retain known hashes even
// if an incoming legacy record has no hash; do not touch the live library.
const ltObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const ltSafeKey=k=>typeof k==='string'&&k.length>0&&k.length<=150&&!(k in Object.prototype)&&k!=='prototype';
const ltClock=(v,flag=false)=>ltObject(v)&&Number.isSafeInteger(v.n)&&v.n>=0&&v.n<Number.MAX_SAFE_INTEGER&&typeof v.d==='string'&&v.d.length<=150&&(!flag||typeof v.on==='boolean');
function ltValidateFilter(f,ops,outer){if(!ltObject(f)||!ltObject(ops)||!['and','or'].includes(outer))throw Error('筛选条件格式错误');for(const [g,d] of Object.entries(f)){if(!ltSafeKey(g)||!ltObject(d))throw Error('筛选条件格式错误');for(const [tag,v] of Object.entries(d))if(!tag||tag.length>150||![1,-1].includes(v))throw Error('筛选标签格式错误')}for(const [g,v] of Object.entries(ops))if(!ltSafeKey(g)||!['and','or'].includes(v))throw Error('筛选运算格式错误')}
function ltValidateSearchScope(c){if(Object.hasOwn(c,'query')&&typeof c.query!=='string')throw Error('搜索条件格式错误');if(Object.hasOwn(c,'quick')&&!['all','liked','untagged'].includes(c.quick))throw Error('快捷筛选格式错误')}
function ltValidateCollection(c){if(!ltObject(c)||!ltSafeKey(c.id)||typeof c.name!=='string'||!Array.isArray(c.ids)||c.ids.some(id=>!ltSafeKey(id)))throw Error('合集记录格式错误');if(c.rev!=null&&!ltClock(c.rev))throw Error('合集修订时钟无效');if(c.members!=null&&(!ltObject(c.members)||Object.entries(c.members).some(([id,v])=>!ltSafeKey(id)||!ltClock(v,true))))throw Error('合集成员时钟无效');if(c.smart){c.ops??={};c.outer??='and';ltValidateFilter(c.filter,c.ops,c.outer);ltValidateSearchScope(c)}if(c.boardOrder!=null&&(!Array.isArray(c.boardOrder)||c.boardOrder.some(id=>!ltSafeKey(id))))throw Error('画板顺序格式错误');for(const [field,type] of [['boardNotes','string'],['boardDone','boolean']])if(c[field]!=null&&(!ltObject(c[field])||Object.entries(c[field]).some(([id,v])=>!ltSafeKey(id)||typeof v!==type)))throw Error('画板记录格式错误');if(c.boardPositions!=null&&(!ltObject(c.boardPositions)||Object.entries(c.boardPositions).some(([id,v])=>!ltSafeKey(id)||!ltObject(v)||!Number.isFinite(v.x)||!Number.isFinite(v.y))))throw Error('画板位置格式错误')}
function ltRemapCollection(c,mapping){const id=x=>mapping.get(x)||x;c.ids=[...new Set(c.ids.map(id))];if(c.members){let m={};for(const [k,v] of Object.entries(c.members)){let mapped=id(k);m[mapped]=PF_LONG.flagWinner(m[mapped],v)}c.members=m;c.ids=[...new Set([...c.ids.filter(k=>!m[k]||m[k].on),...Object.keys(m).filter(k=>m[k].on)])]}if(c.boardOrder)c.boardOrder=[...new Set(c.boardOrder.map(id))];// Board fields have no independent edit clocks. Preserve distinct notes, prefer
// unfinished on disagreement, and choose a stable coordinate pair (x then y).
// Do not infer recency from a membership clock; preserve explicit boardOrder.
for(const field of ['boardNotes','boardDone','boardPositions'])if(c[field]){const groups=new Map();for(const [k,v] of Object.entries(c[field])){const mapped=id(k);if(!groups.has(mapped))groups.set(mapped,[]);groups.get(mapped).push(v)}c[field]=Object.fromEntries([...groups].map(([k,vs])=>{if(vs.length===1)return [k,vs[0]];if(field==='boardNotes'){const notes=[...new Set(vs.filter(v=>v.length))].sort();return [k,notes.join('\n')]}if(field==='boardDone')return [k,vs.every(Boolean)];const pos=vs.slice().sort((a,b)=>a.x-b.x||a.y-b.y)[0];return [k,{x:pos.x,y:pos.y}]}))}return c}
function ltValidateBackupMeta(m){const isObject=v=>v&&typeof v==='object'&&!Array.isArray(v);if(m.settings!=null&&!isObject(m.settings))throw Error('备份设置无效');if(typeof PF120!=='undefined')PF120.validate(m.settings?.pf120Sync);if(m.settings?.pf116Shoots!==undefined&&typeof PF116!=='undefined')PF116.portable(m.settings.pf116Shoots);if(m.settings?.pf115Environment!==undefined&&typeof PF115!=='undefined')PF115.portable(m.settings.pf115Environment);if(m.settings?.pf111Portable!==undefined&&typeof PF111!=='undefined')PF111.validatePortable(m.settings.pf111Portable);if(m.settings?.pf112Studio!==undefined&&typeof PF112!=='undefined')PF112.validatePortable(m.settings.pf112Studio);for(const [k,v] of Object.entries(m.settings||{})){if(!['custom','hidden','aliases','templates'].includes(k))continue;if(!isObject(v))throw Error('备份设置格式错误：'+k);for(const [name,val] of Object.entries(v)){if(name in Object.prototype||name==='prototype')throw Error('非法设置名称');if(['custom','hidden'].includes(k)&&(!Array.isArray(val)||val.some(t=>typeof t!=='string')))throw Error('标签设置格式错误');if(k==='aliases'&&typeof val!=='string')throw Error('标签别名格式错误');if(k==='templates'){if(!isObject(val))throw Error('筛选模板格式错误');ltValidateFilter(val.filter,val.ops,val.outer);ltValidateSearchScope(val)}}}if(m.assetSha256!=null&&!isObject(m.assetSha256))throw Error('图片 SHA256 清单无效');if(m.collections!=null&&!Array.isArray(m.collections))throw Error('合集列表格式错误');for(const c of m.collections||[])ltValidateCollection(c);let ids=new Set();for(const x of m.items){if(!isObject(x))throw Error('无效图片记录');for(const k of ['name','note','type','originalType'])if(x[k]!=null&&typeof x[k]!=='string')throw Error('图片文字字段格式错误：'+k);for(const k of ['w','h','size','deleted'])if(x[k]!=null&&(!Number.isFinite(x[k])||x[k]<0))throw Error('图片数值字段格式错误：'+k);if(!PF_LONG.validNoteHistory(x.noteHistory))throw Error('备注历史格式错误：'+x.id+'；尚未写入任何记录');if(ids.has(x.id))throw Error('同一分卷重复图片记录：'+x.id);ids.add(x.id);if(x.foreignIds!=null&&(!Array.isArray(x.foreignIds)||x.foreignIds.some(v=>typeof v!=='string')))throw Error('图片别名格式错误');PF_PRO.validMetadata({...x,hash:x.hash??null});if(x.rev!=null&&!ltClock(x.rev))throw Error('图片修订时钟无效');if(x.life!=null&&(!ltClock(x.life,true)||x.life.on===!!x.deleted))throw Error('图片生命周期时钟无效');if(Object.values(x.clocks||{}).some(v=>!ltClock(v,true)))throw Error('标签时钟超出可用范围');if(x.ai!=null){if(!isObject(x.ai))throw Error('AI 记录格式错误');if(typeof PF111!=='undefined')PF111.validateFeatures(x);if(x.ai.suggestions!=null&&(!Array.isArray(x.ai.suggestions)||x.ai.suggestions.some(r=>!isObject(r)||typeof r.g!=='string'||typeof r.tag!=='string'||typeof r.source!=='string'||!Number.isFinite(r.score))))throw Error('AI 候选格式错误');if(x.ai.vec!=null&&(!Array.isArray(x.ai.vec)||x.ai.vec.length>65536||x.ai.vec.some(v=>typeof v!=='number'||!Number.isFinite(v))))throw Error('AI 向量格式错误');if(x.ai.done!=null&&(!isObject(x.ai.done)||Object.values(x.ai.done).some(v=>typeof v!=='string')))throw Error('AI 识别状态格式错误');if(x.ai.points!=null&&(!Array.isArray(x.ai.points)||x.ai.points.some(a=>!Array.isArray(a)||a.some(v=>v!=null&&(!isObject(v)||!Number.isFinite(v.x)||!Number.isFinite(v.y))))))throw Error('AI 骨骼格式错误');if(x.ai.reviewSamples!=null&&(!Array.isArray(x.ai.reviewSamples)||x.ai.reviewSamples.some(v=>!isObject(v)||typeof v.g!=='string'||typeof v.tag!=='string'||typeof v.source!=='string'||typeof v.version!=='string'||!Number.isFinite(v.score)||typeof v.accept!=='boolean')))throw Error('AI 人工反馈格式错误')}}}
function ltHashOwners(rows){const hashes=new Map();for(const x of rows)if(x.hash){if(!hashes.has(x.hash))hashes.set(x.hash,x.id);else if(hashes.get(x.hash)!==x.id)hashes.set(x.hash,null)}return hashes}
function ltPreflightIdentities(packs){const records=new Map(items.map(x=>[x.id,{id:x.id,hash:x.hash}])),aliases=new Map(),hashes=ltHashOwners(items);for(const x of items)for(const alias of x.foreignIds||[]){if(!ltSafeKey(alias)||/[\\/]/.test(alias))throw Error('图库已有无效图片别名');const prior=records.get(alias)?.id||aliases.get(alias);if(prior&&prior!==x.id)throw Error('图库已有图片别名冲突 '+alias);aliases.set(alias,x.id)}for(const {m} of packs)for(const x of m.items){let old=records.get(x.id)||records.get(aliases.get(x.id));if(!old&&x.hash){if(hashes.has(x.hash)&&hashes.get(x.hash)===null)throw Error('导入预检：相同原图哈希对应多条本地记录，无法安全合并 '+x.id);old=records.get(hashes.get(x.hash))}if(old?.hash&&x.hash&&old.hash!==x.hash)throw Error('导入预检：同一ID对应不同原图 '+x.id+'；尚未写入任何记录');if(old&&!old.hash&&x.hash&&hashes.has(x.hash)&&hashes.get(x.hash)!==old.id)throw Error('导入预检：旧记录补充原图哈希时与其他图片身份冲突 '+x.id+'；尚未写入任何记录');const id=old?.id||x.id,hash=old?.hash||x.hash;records.set(id,{id,hash});for(const alias of [x.id,...(Array.isArray(x.foreignIds)?x.foreignIds:[])]){if(!ltSafeKey(alias)||/[\\/]/.test(alias))throw Error('无效图片别名');const previous=records.get(alias)?.id||aliases.get(alias);if(previous&&previous!==id)throw Error('导入预检：图片别名冲突 '+alias);aliases.set(alias,id)}if(hash&&!hashes.has(hash))hashes.set(hash,id)}}
// Restore cursors and record changes share a transaction; never advance on failure.
// Compare record content independent of property order; local storage token and receipt time are not content.
function ltEqualRecord(a,b,root=true){if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;if(ArrayBuffer.isView(a)||ArrayBuffer.isView(b)){if(!ArrayBuffer.isView(a)||!ArrayBuffer.isView(b)||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true}if(Array.isArray(a)!==Array.isArray(b))return false;const keys=x=>Object.keys(x).filter(k=>x[k]!==undefined&&(!root||!['_pfWrite','changed'].includes(k))).sort();const ak=keys(a),bk=keys(b);return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&ltEqualRecord(a[k],b[k],false))}
function ltRestoreGuard(t,abort,job,work){const st=t.objectStore('config'),r=st.get('restoreJob');r.onsuccess=()=>{try{const old=r.result;if(!old||old.done||old.jobId!==job.jobId||old.identity!==job.identity||old.pos!==job.pos||old.collectionPos!==job.collectionPos||old.total!==job.total||old.collectionTotal!==job.collectionTotal)throw Error('备份恢复任务已被其他页面修改，请重新打开图库');work(st)}catch(e){abort(e)}}}
async function ltRestoreWrite(n,v,asset,field){const prior=ltRestoreJob,job={...prior,[field]:prior[field]+1},live=n==='items'?find(v.id):collections.find(c=>c.id===v.id),unchanged=!!live&&!asset&&ltEqualRecord(live,v);if(unchanged){v._pfWrite=live._pfWrite;v.changed=live.changed}else if(n==='items')v.changed=Math.max(live?.changed||0,Date.now());await pfVersionedWrite(n,v,true,asset?['assets','config']:['config'],(t,written,abort)=>ltRestoreGuard(t,abort,prior,st=>{if(asset)t.objectStore('assets').put({...asset,assetRevision:uid()});st.put(job)}),unchanged);ltRestoreJob=job;if(asset)invalidateAssetUrls(v.id);if(n==='items'&&!unchanged)pfInvalidate()}
function ltKnownAliases(){
 return new Map(items.flatMap(x=>(x.foreignIds||[]).filter(id=>id!==x.id).map(id=>[id,x.id])));
}
async function ltRebindCollections(mapping){
 if(!mapping.size)return;
 for(let i=0;i<collections.length;i++){
  const c=collections[i];
  const isAlias=id=>mapping.has(id);
  if(!c.ids.some(isAlias)&&!c.boardOrder?.some(isAlias)&&
     !['members','boardNotes','boardDone','boardPositions'].some(field=>Object.keys(c[field]||{}).some(isAlias)))continue;
  const next=ltRemapCollection(pfCopy(c),mapping);
  const job=ltRestoreJob;
  await pfVersionedWrite('collections',next,true,['config'],(t,written,abort)=>ltRestoreGuard(t,abort,job,()=>{}));
  collections[i]=next;
 }
}
async function ltFinishRestore(next){const job=ltRestoreJob;await writeTx(['config'],(t,abort)=>ltRestoreGuard(t,abort,job,st=>pfSettingsTx(t,abort,next,()=>st.put({id:'restoreJob',done:true}))));settings=next;pfCommittedSettings=pfCopy(next);ltRestoreJob=null}
async function ltDiscardRestore(){if(busy||!ltRestoreJob||!confirm('结束备份恢复？已经提交的图片及合集不会自动撤销。'))return;busy=true;try{await ltRebindCollections(ltKnownAliases());const next=pfCopy(settings),known=typeof allKnownCats==='function'?allKnownCats():cats();for(const x of items)for(const [g,ts] of Object.entries(x.tags||{})){if(!ltSafeKey(g)||!Array.isArray(ts))continue;const missing=ts.filter(t=>ltSafeKey(t)&&!(known[g]||[]).includes(t)&&!(next.hidden[g]||[]).includes(t));if(missing.length){next.custom[g]=[...new Set([...(next.custom[g]||[]),...missing])];known[g]=[...new Set([...(known[g]||[]),...missing])]}}await ltFinishRestore(next)}finally{busy=false;render()}}
// Validate the union before creating a restore checkpoint or committing any rows.
// Keep the existing same-target precedence, but never silently truncate distinct targets.
function ltMergeImportedProfiles(packs){
 if(typeof PF111==='undefined'||!packs.some(({m})=>m.settings?.pf111Portable!==undefined))return null;
 let merged=Array.isArray(settings.pf111Imported)?settings.pf111Imported:[];
 for(const {m} of packs){if(m.settings?.pf111Portable===undefined)continue;const incoming=PF111.validatePortable(m.settings.pf111Portable);merged=[...new Map([...incoming,...merged].map(p=>[PF111.specKey(p.spec),p])).values()]}
 if(merged.length>32)throw Error('合并后待验证个人模型超过32项；请先单独备份并整理待验证模型，再重新导入。未截断任何参数');
 return merged;
}
function ltRequireCompleteVolumes(groups){
 for(const {parts,total} of groups.values()){
  if(parts.size===total)continue;
  const missing=[];
  // Report only a few examples, even for a manifest declaring many volumes.
  for(let part=1;part<=total&&missing.length<6;part++)if(!parts.has(part))missing.push(part);
  const others=missing.length<total-parts.size?'等':'';
  const mixed=groups.size>1?'所选文件含多个批次。':'';
  throw Error(mixed+`分卷不完整，已选 ${parts.size}/${total} 卷，缺第 ${missing.join('、')} 卷${others}。请补齐该批次的分卷`);
 }
}
async function ltImport(files){if(busy||pfJob||ltTagJob)return toast('请先结束当前任务（含未完成标签任务）');if(!files.length)return;busy=true;let committed=0;try{let packs=[];for(let f of files){let e=await readZip(f),m=await ltBackupManifest(e);ltNormalizeLegacyVectors(m);if(m.format!=='poseframe'||![1,2].includes(m.version)||!Array.isArray(m.items))throw Error('不支持的图库版本');packs.push({e,m,digest:await PF_PRO.sha256Blob(f)})}const order=packs.map(p=>p.digest),identity=JSON.stringify([...order].sort());if(new Set(order).size!==order.length)throw Error('重复选择了同一备份文件');if(ltRestoreJob){if(ltRestoreJob.identity!==identity)throw Error('分卷与未完成任务不同，请选择原来的全部分卷或结束旧任务');const sequence=ltRestoreJob.order;if(!Array.isArray(sequence)||JSON.stringify([...sequence].sort())!==identity)throw Error('备份恢复分卷顺序检查点无效');const byHash=new Map(packs.map(p=>[p.digest,p]));packs=sequence.map(d=>byHash.get(d))}let groups=new Map();for(let {m} of packs){if(m.version!==2)continue;let g=groups.get(m.batch)||{total:m.total,incremental:!!m.incremental,parts:new Set(),ids:new Set(),collectionIds:new Set()};if(typeof m.batch!=='string'||!m.batch||!Number.isSafeInteger(m.total)||m.total<1||!Number.isSafeInteger(m.part)||m.part<1||m.part>m.total||g.total!==m.total||g.incremental!==!!m.incremental||(m.incremental!==undefined&&typeof m.incremental!=='boolean')||g.parts.has(m.part))throw Error('无效或重复分卷');g.parts.add(m.part);for(const x of m.items){if(g.ids.has(x?.id))throw Error('同一批次重复图片记录');g.ids.add(x?.id)}if(Array.isArray(m.collections))for(const c of m.collections){if(g.collectionIds.has(c?.id))throw Error('同一批次重复合集记录');g.collectionIds.add(c?.id)}groups.set(m.batch,g)}ltRequireCompleteVolumes(groups);let total=packs.reduce((n,p)=>n+p.m.items.length,0);if(!confirm(ltRestoreJob?`继续未完成恢复？已提交 ${ltRestoreJob.pos}/${total} 条图片记录。`:`合并 ${total} 条记录？不会清空现有图库。`))return;for(let {e,m} of packs){ltValidateBackupMeta(m);if(m.assetSha256){const ids=new Set(m.items.map(x=>x.id));const actual=[...e.keys()].filter(n=>/^(images|thumbs|retained)\//.test(n)).sort(),expected=Object.keys(m.assetSha256).sort();if(actual.length!==expected.length||actual.some((v,i)=>v!==expected[i]||!ids.has(v.slice(v.indexOf('/')+1))))throw Error('图片 SHA256 清单与文件不符')}}
const mergedImportedProfiles=ltMergeImportedProfiles(packs);ltPreflightIdentities(packs);
const imageSizes=new WeakMap();
for(let {e,m} of packs)for(let x of m.items){if(!x||typeof x.id!=='string'||!x.id||x.id.length>150||x.id in Object.prototype||/[\\/]/.test(x.id)||!x.tags||typeof x.tags!=='object'||Array.isArray(x.tags)||(!x.deleted&&!e.has('images/'+x.id)))throw Error('记录不完整');for(let k of ['images','thumbs','retained'])if(e.has(k+'/'+x.id)){const name=k+'/'+x.id,expected=m.assetSha256?m.assetSha256[name]:undefined;if(m.assetSha256&&!/^[a-f0-9]{64}$/.test(expected||''))throw Error('图片文件 SHA256 不匹配：'+name);if(k==='images')imageSizes.set(x,await ltVerifyBackupImage(e,name,expected,x.type||'image/jpeg'));
else await ltVerifyBackupAsset(e,name,expected)
}}
const archiveMerge=typeof PF120!=='undefined'?PF120.mergeAll(settings,packs.map(({m})=>m.settings||{})):null;if(archiveMerge&&!ltRestoreJob){const removed=PF120.removalCount(settings,archiveMerge);if(removed&&!confirm(`此新版备份包含 ${removed} 份本机档案的删除记录，合并后会移除这些档案。请确认已备份本机数据。继续？`))throw Error('已取消档案删除同步')}if(!archiveMerge){if(typeof PF112!=='undefined'){let merged=settings.pf112Studio;for(const {m} of packs)if(m.settings?.pf112Studio!==undefined)merged=PF112.mergeState(merged,m.settings.pf112Studio)}if(typeof PF115!=='undefined'){let merged=settings.pf115Environment;for(const {m} of packs)if(m.settings?.pf115Environment!==undefined)merged=PF115.merge(merged,m.settings.pf115Environment)}if(typeof PF116!=='undefined'){let merged=settings.pf116Shoots;for(const {m} of packs)if(m.settings?.pf116Shoots!==undefined)merged=PF116.merge(merged,m.settings.pf116Shoots)}}const collectionTotal=packs.reduce((n,p)=>n+(p.m.collections||[]).length,0);if(!ltRestoreJob){const job={id:'restoreJob',jobId:uid(),identity,order,total,collectionTotal,pos:0,collectionPos:0};await writeTx(['config'],(t,abort)=>ltExclusiveJob(t,abort,st=>st.put(job)));ltRestoreJob=job}if(ltRestoreJob.total!==total||ltRestoreJob.collectionTotal!==collectionTotal||!Number.isInteger(ltRestoreJob.pos)||ltRestoreJob.pos<0||ltRestoreJob.pos>total||!Number.isInteger(ltRestoreJob.collectionPos)||ltRestoreJob.collectionPos<0||ltRestoreJob.collectionPos>collectionTotal||(ltRestoreJob.collectionPos&&ltRestoreJob.pos!==total))throw Error('备份恢复检查点无效');committed=ltRestoreJob.pos;let rowPos=0,collectionPos=0;const nextSettings=pfCopy(archiveMerge||settings);if(mergedImportedProfiles!==null)nextSettings.pf111Imported=mergedImportedProfiles;let mapping=ltKnownAliases(),positions=new Map(items.map((x,i)=>[x.id,i])),hashOwners=ltHashOwners(items),incomingCollections=[];for(let {e,m} of packs){for(let x of m.items){if(rowPos++<ltRestoreJob.pos)continue;x.tags=sanitizeTags(x.tags);let existing=find(x.id)||find(mapping.get(x.id))||(x.hash&&find(hashOwners.get(x.hash)));if(Array.isArray(x.ai?.vec))x.ai.vec=Float32Array.from(x.ai.vec);let y=PF_LONG.merge(existing||x,x);if(typeof y.name!=='string'||!y.name)y.name=existing?.name||'参考图';if(existing?.noteHistory!=null||x.noteHistory!=null||(existing?.note&&x.note&&existing.note!==x.note))y.noteHistory=PF_LONG.mergeNoteHistory(existing,x);if(existing&&existing.hash&&x.hash&&existing.hash!==x.hash)throw Error('同一ID对应不同原图，请检查备份');for(const alias of [x.id,...(x.foreignIds||[])])if(alias!==y.id)mapping.set(alias,y.id);y.foreignIds=[...new Set([...(existing?.foreignIds||[]),...(x.foreignIds||[]),x.id])].filter(id=>id!==y.id);let a=existing?await get('assets',existing.id):null;const keptLocal=!!a?.original?.size;let assetDirty=!keptLocal;const keepPurged=!!(existing?.purged&&existing.deleted&&y.deleted&&!keptLocal);if(keepPurged){y.purged=true;await ltRestoreWrite('items',y,null,'pos')}else{if(!keptLocal&&e.has('images/'+x.id)){a={id:y.id,original:await verifiedEntry(e,'images/'+x.id,x.type||'image/jpeg'),thumb:e.has('thumbs/'+x.id)?await verifiedEntry(e,'thumbs/'+x.id,'image/jpeg'):null};if(e.has('retained/'+x.id))a.retained=await verifiedEntry(e,'retained/'+x.id,x.originalType||x.type||'image/jpeg')}if(a?.original?.size){if(!a.retained&&e.has('retained/'+x.id)){a.retained=await verifiedEntry(e,'retained/'+x.id,x.originalType||x.type||'image/jpeg');assetDirty=true}if(keptLocal){y.w=existing.w;y.h=existing.h;y.phash=existing.phash||y.phash;}else{const size=imageSizes.get(x);y.w=size.w;y.h=size.h;y.phash=x.phash||y.phash;}y.size=a.original.size;y.type=a.original.type;y.purged=false;await ltRestoreWrite('items',y,assetDirty?a:null,'pos')}else{if(!y.deleted)throw Error('活动记录缺少原图：'+y.id);await ltRestoreWrite('items',y,null,'pos')}}committed++;if(existing)items[positions.get(existing.id)]=y;else{positions.set(y.id,items.length);items.push(y)}if(y.hash&&!hashOwners.has(y.hash))hashOwners.set(y.hash,y.id);ltIndex.set(y.id,y);ltIndexRef=items;ltIndexLen=items.length}incomingCollections.push(...(Array.isArray(m.collections)?m.collections:[]));if(!archiveMerge){if(m.settings?.pf116Shoots!==undefined&&typeof PF116!=='undefined')nextSettings.pf116Shoots=PF116.merge(nextSettings.pf116Shoots,m.settings.pf116Shoots);if(m.settings?.pf115Environment!==undefined&&typeof PF115!=='undefined')nextSettings.pf115Environment=PF115.merge(nextSettings.pf115Environment,m.settings.pf115Environment);if(m.settings?.pf112Studio!==undefined&&typeof PF112!=='undefined')nextSettings.pf112Studio=PF112.mergeState(nextSettings.pf112Studio,m.settings.pf112Studio);}for(let k of ['aliases','templates','hidden'])if(m.settings?.[k]&&typeof m.settings[k]==='object'){nextSettings[k]??={};for(let [name,val] of Object.entries(m.settings[k]))if(!(name in Object.prototype)&&!Object.prototype.hasOwnProperty.call(nextSettings[k],name))nextSettings[k][name]=val;}for(let [g,ts] of Object.entries(m.settings?.custom||{}))if(!(g in Object.prototype)&&Array.isArray(ts))nextSettings.custom[g]=[...new Set([...(nextSettings.custom[g]||[]),...ts.filter(t=>typeof t==='string')])];}
await ltRebindCollections(mapping);
for(let c of incomingCollections){if(collectionPos++<ltRestoreJob.collectionPos)continue;if(typeof c.id!=='string'||typeof c.name!=='string'||!Array.isArray(c.ids))continue;ltRemapCollection(c,mapping);let old=collections.find(y=>y.id===c.id),merged=PF_LONG.mergeCollection(old,c);await ltRestoreWrite('collections',merged,null,'collectionPos');if(old)collections[collections.indexOf(old)]=merged;else collections.push(merged)}const known=typeof allKnownCats==='function'?allKnownCats():cats();for(const x of items)for(const [g,ts] of Object.entries(x.tags||{}))if(ltSafeKey(g)&&Array.isArray(ts))for(const tag of ts)if(ltSafeKey(tag)&&!(known[g]||[]).includes(tag)&&!(nextSettings.hidden[g]||[]).includes(tag)){nextSettings.custom[g]=[...new Set([...(nextSettings.custom[g]||[]),tag])];known[g]=[...new Set([...(known[g]||[]),tag])]}await ltFinishRestore(nextSettings);toast('合并完成')}catch(e){toast('导入停止：'+e.message+'；已提交 '+(ltRestoreJob?.pos??committed)+' 条图片记录，已提交内容保留。若有未完成任务，请重新选择原分卷继续')}finally{busy=false;render()}}
// A durable plan and a small cursor. Each row and cursor commit in one IDB transaction.
async function ltStartAddTagJob(list,pending){if(ltTagJob)throw Error('已有未完成的标签任务');const tags=pfCopy(pending),undo=ltMakeUndo(list);const job={id:'tagJob',jobId:uid(),undoId:undo.jobId,kind:'add',tags,rows:list.map(x=>({id:x.id,_pfWrite:x._pfWrite,rev:pfCopy(x.rev)}))};await ltCreateTagJob(job,undo);return ltRunTagJob()}
async function ltStartTagJob(list,cat,tag,cg,ct,merge){if(ltTagJob)throw Error('已有未完成的标签任务，请先继续或结束');if(!list.length)return toast('没有符合条件的图片，未修改标签或撤销记录');const undo=ltMakeUndo(list),job={id:'tagJob',jobId:uid(),undoId:undo.jobId,cat,tag,cg,ct,merge,rows:list.map(x=>({id:x.id,_pfWrite:x._pfWrite,rev:pfCopy(x.rev)}))};let next=null;if(merge){next=pfCopy(settings);next.custom[cg]??=[];if(!cats()[cg]?.includes(ct)&&!next.custom[cg].includes(ct))next.custom[cg].push(ct);if(next.hidden[cg])next.hidden[cg]=next.hidden[cg].filter(t=>t!==ct)}await ltCreateTagJob(job,undo,next);return ltRunTagJob()}
function ltExclusiveJob(t,abort,work){const st=t.objectStore('config'),r=st.get('tagJob');r.onsuccess=()=>{try{if(r.result&&!r.result.done)throw Error('已有未完成标签任务，请重新打开图库');const s=st.get('restoreJob');s.onsuccess=()=>{try{if(s.result&&!s.result.done)throw Error('已有未完成备份恢复，请重新打开图库');work(st)}catch(e){abort(e)}}}catch(e){abort(e)}}}
async function ltCreateTagJob(job,undo,next=null){await writeTx(['config'],(t,abort)=>ltExclusiveJob(t,abort,st=>{const commit=()=>{st.put(undo);st.put(job)};if(next)pfSettingsTx(t,abort,next,commit);else commit()}));if(next){settings=next;pfCommittedSettings=pfCopy(next)}ltTagUndo=undo;ltTagJob=job}
function ltTagGuard(t,abort,job,pos,work){const st=t.objectStore('config'),r=st.get('tagJob');r.onsuccess=()=>{try{if(!r.result||r.result.done||r.result.jobId!==job.jobId)throw Error('标签任务已被其他页面修改，请重新打开图库');if(pos===null){work(st);return}const c=st.get('tagCursor');c.onsuccess=()=>{try{const saved=c.result?.jobId===job.jobId?c.result.pos:0;if(saved!==pos)throw Error('标签任务检查点已变化，请重新打开图库');work(st)}catch(e){abort(e)}}}catch(e){abort(e)}}}
async function ltRunTagJob(){const job=ltTagJob;if(!job)return toast('没有未完成的标签任务');if(job.merge&&!cats()[job.cg]?.includes(job.ct))return toast('目标标签不可见，请先恢复该标签或结束任务');const saved=await get('config','tagCursor');let pos=saved?.jobId===job.jobId?saved.pos:0;if(!Number.isInteger(pos)||pos<0||pos>job.rows.length)throw Error('标签任务检查点无效');try{for(;pos<job.rows.length;pos++){const row=job.rows[pos],x=find(row.id);if(!x||!pfSameVersion(x,row))throw Error('待处理记录已变化，请结束任务后重新选择');const next=pfCopy(x);if(job.kind==='add'){for(const [g,ts] of Object.entries(job.tags))for(const t of ts)pfApplyManual(next,g,t,true);if(Object.entries(job.tags).some(([g,ts])=>g!=='收藏状态'&&ts.length))pfApplyManual(next,'收藏状态','待分类',false)}else{if(job.merge)pfApplyManual(next,job.cg,job.ct,true);pfApplyManual(next,job.cat,job.tag,false);}await pfVersionedWrite('items',next,false,['config'],(t,written,abort)=>ltTagGuard(t,abort,job,pos,st=>{st.put({id:'tagCursor',jobId:job.jobId,pos:pos+1});if(ltTagUndo?.jobId&&ltTagUndo.jobId===job.undoId)ltRecordUndo(t,written,pos)}));Object.assign(x,next);pfInvalidate();if(pos%32===31)await PF_PRO.pause()}const nextSettings=pfCopy(settings);let sourceHidden=null;if(job.merge&&!items.some(x=>!x.purged&&has(x,job.cat,job.tag))){nextSettings.hidden[job.cat]??=[];if(!nextSettings.hidden[job.cat].includes(job.tag)){nextSettings.hidden[job.cat].push(job.tag);sourceHidden=[job.cat,job.tag]}}const undo=ltTagUndo?.jobId&&ltTagUndo.jobId===job.undoId?{...ltTagUndo,sourceHidden}:null;await writeTx(['config'],(t,abort)=>ltTagGuard(t,abort,job,pos,st=>pfSettingsTx(t,abort,nextSettings,()=>{st.put({id:'tagJob',done:true});if(undo)st.put(undo)})));settings=nextSettings;if(typeof pfCommittedSettings!=='undefined')pfCommittedSettings=pfCopy(settings);if(undo)ltTagUndo=undo;ltTagJob=null;toast(`已更新 ${job.rows.length} 张`)}catch(e){toast('标签任务已停止，已提交 '+pos+' 张；可在设置继续：'+e.message)}finally{render()}}
async function ltDiscardTagJob(){if(!ltTagJob)return;if(!confirm('结束剩余任务？已提交的修改不会自动撤销。'))return;const job=ltTagJob;await writeTx(['config'],(t,abort)=>ltTagGuard(t,abort,job,null,st=>st.put({id:'tagJob',done:true})));ltTagJob=null;render()}
function ltLocalBackupStart(text){
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
 if(!match)return null;
 const [year,month,day]=match.slice(1).map(Number);
 if(year<1)return null;
 // Date normalizes overflow. Compare each component to reject impossible dates.
 const date=new Date(2000,0,1);
 date.setFullYear(year,month-1,day);
 date.setHours(0,0,0,0);
 if(date.getFullYear()!==year||date.getMonth()+1!==month||date.getDate()!==day)return null;
 return date.getTime();
}
function ltPromptIncrementalBackup(){
 const text=prompt('从哪一天开始导出？输入本机日期 YYYY-MM-DD（接收方需已有完整备份）');
 if(text===null)return;
 const start=ltLocalBackupStart(text);
 if(start===null)return toast('日期无效。请输入真实日期，格式 YYYY-MM-DD。');
 return ltBackup(start);
}
async function ltAction(a,g,t){if(busy||pfJob)return toast('请先结束当前任务');switch(a){case 'ltDiscardRestore':return ltDiscardRestore();case 'ltResumeTags':return ltRunTagJob();case 'ltDiscardTagJob':return ltDiscardTagJob();case 'ltRetryShare':return ltReceiveShare(true);case 'ltDiscardShares':return ltDiscardShares();case 'ltStorage':return ltStorage();case 'ltCompress':return ltCompress();case 'ltClean':{if(!confirm('清理可重建缩略图和临时导出文件？请先确认已保存备份。'))return;busy=true;assetGeneration++;assetVersions.clear();try{for(let x of items)await pfClearThumb(x.id);let fs=globalThis.Capacitor?.Plugins?.Filesystem;if(fs)await fs.rmdir({path:'exports',directory:'CACHE',recursive:true}).catch(()=>{});for(let u of urls.values())URL.revokeObjectURL(u);urls.clear();if(typeof assetUrlBytes!=='undefined')assetUrlBytes.clear();ltStats=null;toast('缓存已清理，缩略图按需重建')}finally{busy=false;render()}return}case 'ltTrashList':return openSheet('ltTrash',{trashPage:0});case 'ltTrashPage':{if(sheet?.type!=='ltTrash'||!['-1','1'].includes(g))return;sheet.trashPage=(sheet.trashPage||0)+Number(g);const body=document.querySelector('.sheetbody');if(body)body.scrollTop=0;sheet._scrollTop=0;return rerenderSheet()}case 'ltUndo':return ltRestore(ltUndo);case 'ltUndoTags':return ltUndoTags();case 'ltRecover':return ltRestore([g]);case 'ltRecoverAll':return ltRestore(items.filter(x=>x.deleted).map(x=>x.id));case 'ltPurge':return ltPurgeDeleted();case 'ltBackup':return ltBackup();case 'ltDelta':return ltPromptIncrementalBackup();case 'ltDuplicates':{const current=sheet,startPage=page;busy=true;toast('正在检查视觉重复候选…');try{const r=await PF_LONG.visualDuplicates(items,{stop:()=>sheet!==current||page!==startPage||document.hidden,yieldNow:PF_PRO.pause});if(r.reason==='cancelled'||sheet!==current||page!==startPage||document.hidden)return;const status=r.reason==='complete'?'已完成指纹检查':r.reason==='limit'?'已达到100组候选展示上限，未扫描全部图片':'达到本次比较预算，结果不完整；可先人工处理候选';return openSheet('ltDuplicates',{pairs:r.pairs,scan:`${status} · 已完整检查 ${r.checked}/${r.eligible} 张有指纹的图片。仅供人工判断。`})}finally{busy=false}}case 'ltDrop':return confirm('将第二张移入最近删除？')?ltTrash([g]):undefined;case 'ltTags':return openSheet('ltTags');case 'ltMerge':case 'ltBatchRemove':{let s=prompt('原标签（分类/标签）');if(s===null)return;const parse=v=>{const parts=v.split('/');return parts.length===2&&parts.every(k=>k.trim()&&k.length<=100&&ltSafeKey(k))?parts:null};let source=parse(s);if(!source)return toast('请输入唯一的分类/标签，名称不能为空且最多100字');let [cat,tag]=source;if(!cats()[cat]?.includes(tag))return toast('标签不存在');let dest=a==='ltMerge'?prompt('目标标签（分类/标签）'):null;if(a==='ltMerge'&&dest===null)return;const target=dest===null?['','']:parse(dest);if(!target)return toast('请输入唯一的目标分类/标签，名称不能为空且最多100字');let [cg,ct]=target;if(cg===cat&&ct===tag)return;let list=ltActive().filter(x=>has(x,cat,tag)&&(a==='ltMerge'||selected.has(x.id)));if(!list.length)return toast('没有符合条件的图片，未修改标签或撤销记录');if(!confirm('批量修改标签？人工标记将优先于AI。'))return;return ltStartTagJob(list,cat,tag,cg,ct,!!dest)}case 'ltAlias':{let s=prompt('输入别名，例如 冷感');if(!s)return;let t=prompt('匹配现有标签，例如 清冷');if(!t)return;settings.aliases??={};if(s in Object.prototype)return;settings.aliases[s]=t;await saveSettings();return toast('别名已保存')}case 'ltTemplate':{if(activeCollection)return toast('请先退出当前合集，再保存全图库筛选模板');if(!pfFlushSearch())return toast('请先完成搜索输入');let n=prompt('筛选模板名称');if(!n||n in Object.prototype)return;settings.templates??={};settings.templates[n]={filter:JSON.parse(JSON.stringify(filter)),ops:{...groupOps},outer,query,quick};await saveSettings();return rerenderSheet()}case 'ltUse':{let z=settings.templates?.[g];if(!z)return;filter=JSON.parse(JSON.stringify(z.filter));groupOps={...(z.ops||{})};outer=z.outer;query=typeof z.query==='string'?z.query:'';quick=['all','liked','untagged'].includes(z.quick)?z.quick:'all';activeCollection=null;resetDraw();sheet=null;document.querySelector('.overlay')?.remove();page='gallery';return render()}case 'ltCompare':{let ids=selected.size===2?[...selected]:viewer?[viewer.id,viewer.ids.find(id=>id!==viewer.id)]:[];if(ids.length!==2||!ids[1])return toast('请选择两张图进行对比');return openSheet('ltCompare',{ids})}case 'ltGrid':if(viewer){viewer.grid=!viewer.grid;renderViewer();loadImages()}return;case 'ltPose':if(viewer){viewer.pose=!viewer.pose;renderViewer();loadImages()}return;case 'ltPage':ltPage=Math.max(0,ltPage+Number(g));render();window.scrollTo?.(0,0);return;case 'ltRelax':delete filter[g];resetDraw();ltPage=0;return render();}}
function ltRelaxHtml(){let arr=[];for(let g of Object.keys(filter)){let f={...filter};delete f[g];let n=ltActive().filter(x=>match(x,f,groupOps,outer)).length;if(n)arr.push(btn('不限'+g+'（约'+n+'张）','ltRelax:'+q(g),'filter','small'))}return arr.length?`<div class="chips">${arr.join('')}</div>`:''}
function ltGuide(x){if(!viewer?.grid&&!viewer?.pose)return '';let p=x.ai?.points?.[0]||[],edges=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];return `<svg class="ltGuide" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${viewer.grid?'<path d="M33.33 0V100M66.67 0V100M0 33.33H100M0 66.67H100" stroke="white" stroke-opacity=".7" stroke-width=".3"/>':''}${viewer.pose?edges.filter(([a,b])=>p[a]&&p[b]&&Number.isFinite(p[a].x)&&Number.isFinite(p[b].x)).map(([a,b])=>`<line x1="${100*p[a].x}" y1="${100*p[a].y}" x2="${100*p[b].x}" y2="${100*p[b].y}" stroke="#a8ffb0" stroke-width=".6"/>`).join(''):''}</svg>`}
function ltPersonal(x,rows,samples=null){if(!settings.pfPersonal||!x.ai?.vec?.length)return rows;const key=x.ai.vecModel||x.ai.done?.clip;let candidates=(samples||ltActive().filter(y=>Object.keys(y.aiManual||{}).length||Object.keys(y.aiBlocked||{}).length).slice(-500)).filter(y=>y.id!==x.id&&y.ai?.vec?.length===x.ai.vec.length&&(y.ai.vecModel||y.ai.done?.clip)===key),scores=new Map();for(const y of candidates){let sim=PF_AI.cosine(x.ai.vec,y.ai.vec);if(sim<.7)continue;for(const [on,dict] of [[1,y.aiManual],[-1,y.aiBlocked]])for(const k of Object.keys(dict||{})){let a=scores.get(k)||[0,0];a[on===1?0:1]=Math.max(a[on===1?0:1],sim);scores.set(k,a)}}let out=rows.slice(),active=cats();for(const [k,[p,n]] of scores){if(p<.82||p-n<.08)continue;let [g,tag]=JSON.parse(k);if(active[g]?.includes(tag))out.push({g,tag,score:p,source:'个人样本'})}return out}

async function ltPngInfo(file){let header=new Uint8Array(await file.slice(0,33).arrayBuffer());if(header.length<33||header[0]!==137||header[1]!==80||header[2]!==78||header[3]!==71)return {valid:false};let alpha=[4,6].includes(header[25]),animated=false,off=8;while(off+12<=file.size){let a=new DataView(await file.slice(off,off+8).arrayBuffer()),len=a.getUint32(0),type=a.getUint32(4);if(off+12+len>file.size)return {valid:false};if(type===0x6163544c)animated=true;if(type===0x74524e53)alpha=true;if(type===0x49444154)break;off+=12+len;}return {valid:true,alpha,animated}}
let ltShareBusy=false,ltSharePolling=false,ltShareFailures=0,ltShareRetryAt=0;
let ltShareAutoEnabled=true,ltSharePreferenceBusy=false,ltShareTimer=null,ltShareAutoEpoch=0,ltSharePageActive=true,ltShareLifecycleReady=false;
function ltShareAutoAllowed(){return ltShareAutoEnabled&&ltSharePageActive&&!document.hidden&&!!globalThis.Capacitor?.Plugins?.PoseFrameShare;}
function ltStopShareTimer(){if(ltShareTimer!==null){clearInterval(ltShareTimer);ltShareTimer=null;}ltShareAutoEpoch++;}
function ltSyncShareTimer(checkNow=false){
 if(!ltShareAutoAllowed()){if(ltShareTimer!==null)ltStopShareTimer();return;}
 if(ltShareTimer===null)ltShareTimer=setInterval(()=>{if(ltShareAutoAllowed())void ltReceiveShare();},2500);
 if(checkNow)void ltReceiveShare();
}
function ltInitShareLifecycle(){
 if(ltShareLifecycleReady)return;ltShareLifecycleReady=true;
 document.addEventListener('visibilitychange',()=>{if(document.hidden){ltStopShareTimer();ltSession();}else ltSyncShareTimer(true);});
 window.addEventListener('focus',()=>ltSyncShareTimer(true));
 window.addEventListener('pagehide',()=>{ltSharePageActive=false;ltStopShareTimer();});
 window.addEventListener('pageshow',()=>{ltSharePageActive=true;ltSyncShareTimer(true);});
 ltSyncShareTimer(true);
}
function ltRefreshShareSwitch(){const el=document.getElementById('ltAutoShare');if(el){el.checked=ltShareAutoEnabled;el.disabled=ltSharePreferenceBusy;}}
async function ltSetAutoShare(enabled){
 if(!globalThis.Capacitor?.Plugins?.PoseFrameShare||ltSharePreferenceBusy){ltRefreshShareSwitch();return;}
 if(enabled===ltShareAutoEnabled){ltRefreshShareSwitch();return;}
 const prev=ltShareAutoEnabled;ltSharePreferenceBusy=true;
 // Stop immediately; never release native staged files merely because auto mode was turned off.
 if(!enabled){ltShareAutoEnabled=false;ltStopShareTimer();}ltRefreshShareSwitch();
 try{await put('config',{id:'shareAutoPreference',enabled});ltShareAutoEnabled=enabled;ltSyncShareTimer(enabled);toast(enabled?'已开启自动接收分享':'已停止自动接收分享；当前图片安全保存后停止');}
 catch(e){ltShareAutoEnabled=prev;ltSyncShareTimer(prev);toast('分享设置保存失败，已恢复原状态：'+e.message);}
 finally{ltSharePreferenceBusy=false;ltRefreshShareSwitch();}
}

const ltSharePausedTokens=new Set();
let ltSharePendingWarning='';
// Native providers may never answer. Bound each bridge call; late replies cannot resume the old JS task.
async function ltShareRequest(work,ms=30000){let timer;try{return await Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('分享读取超时，请重新尝试')),ms)})])}finally{clearTimeout(timer)}}
async function ltReadSharedFile(plugin,x,timeout=30000,total=600000){const limit=64*1024*1024,deadline=Date.now()+total;let chunks=[],off=0,complete=false;if(!x||typeof x.token!=='string'||!x.token||!Number.isSafeInteger(x.size)||x.size< -1)throw Error('分享图片元数据无效');if(x.size>limit)throw Error('分享图片超过64 MiB');while(off<limit){const remaining=deadline-Date.now();if(remaining<=0)throw Error('分享读取总时限已到');let z=await ltShareRequest(()=>plugin.chunk({token:x.token,offset:off}),Math.min(timeout,remaining));if(typeof z?.data!=='string'||typeof z.eof!=='boolean'||z.data.length>350000)throw Error('分享图片数据块无效');const bytes=Uint8Array.from(atob(z.data),c=>c.charCodeAt(0));if(bytes.length>256*1024||off+bytes.length>limit||x.size>=0&&off+bytes.length>x.size)throw Error('分享图片长度异常');chunks.push(bytes);off+=bytes.length;if(z.eof){complete=true;break}if(x.size>=0&&off===x.size)throw Error('分享图片声明长度与实际内容不符');if(!bytes.length)throw Error('分享图片读取中断')}if(!off||!complete||x.size>=0&&off!==x.size)throw Error('分享图片不完整或超过64 MiB');return new File(chunks,x.name,{type:x.type})}
function ltCanReceiveShare(){
 return ltDevice&&!busy&&!pfJob&&!ltShareBusy&&
  (typeof pfEditActive==='undefined'||!pfEditActive)&&
  (typeof ltRestoreJob==='undefined'||!ltRestoreJob)&&
  (typeof ltTagJob==='undefined'||!ltTagJob);
}

function ltQueueImportWarning(detail){
 if(!ltSharePendingWarning)ltSharePendingWarning='分享导入未完整结束，可在设置中重试（已保存图片会去重）：'+detail;
}
function ltShowPendingShareWarning(){
 if(!ltSharePendingWarning||document.hidden||!ltCanReceiveShare())return false;
 const message=ltSharePendingWarning;
 ltSharePendingWarning='';
 toast(message);
 return true;
}

async function ltDiscardShares(){
 const plugin=globalThis.Capacitor?.Plugins?.PoseFrameShare;
 if(!plugin?.discard)return;
 if(ltSharePolling||!ltCanReceiveShare())return toast('正在检查或接收分享，请稍后再清理');
 if(!confirm('删除所有未完成的分享暂存？未导入的图片需要重新分享，已保存图库不受影响。'))return;
 ltShareBusy=true;
 try{
  await ltShareRequest(()=>plugin.discard());
  ltSharePausedTokens.clear();ltSharePendingWarning='';ltShareFailures=0;ltShareRetryAt=0;
  toast('已清理分享暂存');
 }catch(e){toast('分享暂存清理未完成：'+e.message)}finally{ltShareBusy=false}
}
async function ltReceiveShare(retry=false){
 const plugin=globalThis.Capacitor?.Plugins?.PoseFrameShare;
 if(!plugin)return;
 const epoch=ltShareAutoEpoch,autoValid=()=>retry||(ltShareAutoAllowed()&&epoch===ltShareAutoEpoch);
 if(!autoValid())return;
 if(ltSharePolling||document.hidden||!ltCanReceiveShare()){
  if(retry&&!document.hidden)toast('正在检查或接收分享，请稍后再重试');
  return;
 }
 if(!retry&&(ltShowPendingShareWarning()||Date.now()<ltShareRetryAt))return;
 ltSharePolling=true;
 let processing=false,saved=0;
 try{
  const result=await ltShareRequest(()=>plugin.take({retry}));
  if(result.staging)return;
  ltShareFailures=0;
  ltShareRetryAt=0;
  // A user task can start while the bridge is checking its queue. The native
  // spool retains staged files until we explicitly release them.
  const errors=Array.isArray(result.errors)?[...result.errors]:[];
  if(!autoValid()||!ltCanReceiveShare()||document.hidden){
   if(errors.length)ltQueueImportWarning(errors[0]);
   return;
  }
  const files=(result.files||[]).filter(x=>retry||!ltSharePausedTokens.has(x.token));
  if(!files.length&&!errors.length)return;
  ltShareBusy=true;
  processing=true;
  let duplicates=0;
  for(const x of files){
   if(!autoValid())break;
   try{
    const imported=await importFiles([await ltReadSharedFile(plugin,x)],true);
    if(!imported||imported.fail||imported.added+imported.restored+imported.dup!==1)throw Error('图片未成功保存');
    saved+=imported.added+imported.restored;
    duplicates+=imported.dup;
    await ltShareRequest(()=>plugin.release({token:x.token}));
    ltSharePausedTokens.delete(x.token);
   }catch(e){
    const deferred=typeof plugin.defer==='function'&&await ltShareRequest(()=>plugin.defer({token:x.token})).then(()=>true,()=>false);
    if(!deferred&&typeof x.token==='string')ltSharePausedTokens.add(x.token);
    errors.push(e.message);
   }
  }
  if(saved&&page==='gallery'&&!sheet&&!viewer&&document.activeElement?.id!=='query')render();
  if(errors.length)ltQueueImportWarning(errors[0]);
  else if(!document.hidden&&(saved||(retry&&duplicates))){
   if(retry)ltSharePendingWarning='';
   if(!ltSharePendingWarning)toast(`分享已导入 ${saved} 张 · 重复跳过 ${duplicates} 张`);
  }
 }catch(e){
  if((retry||!ltShareFailures)&&!ltSharePendingWarning)
   ltSharePendingWarning='分享读取失败，可在设置中重试：'+e.message;
  ltShareFailures++;
  ltShareRetryAt=Date.now()+Math.min(60000,10000*2**Math.min(3,ltShareFailures-1));
 }finally{
  ltSharePolling=false;
  if(processing){
   ltShareBusy=false;
   if(saved>0&&typeof pfSchedule==='function')pfSchedule();
  }
  ltShowPendingShareWarning();
 }
}
function ltTranslate(text,prompts){let v=text;for(let [a,b] of Object.entries(settings.aliases||{}))v=v.split(a).join(b);let rows=[...prompts].sort((a,b)=>b.tag.length-a.tag.length),out=[];for(let r of rows)if(v.includes(r.tag)){out.push(r.p.replace(/^A picture of /,''));v=v.split(r.tag).join(' ')}for(let [k,t] of Object.entries({'宿命感':'fateful dramatic atmosphere','松弛感':'relaxed effortless pose','故事感':'narrative storytelling scene','战斗感':'dynamic combat stance','有气场':'commanding presence','低机位':'low angle view','高机位':'high angle view','回头':'looking over the shoulder','冷感':'cool serene mood','神性':'ethereal divine character'}))if(v.includes(k)){out.push(t);v=v.split(k).join(' ')}let en=v.match(/[A-Za-z][A-Za-z0-9 -]*/g);if(en)out.push(...en);if(!out.length)throw Error('未识别到已支持的中文感觉词，请尝试常用标签或英文');return [...new Set(out)].join(', ')}

// One durable undo journal, with per-row commit markers to avoid rewriting a large journal per image.
async function ltRememberTags(list){if(ltTagJob)throw Error('请先继续或结束未完成的标签任务');const job=ltMakeUndo(list);await put('config',job);ltTagUndo=job;return job}
function ltMakeUndo(list){return {id:'tagUndoJob',jobId:uid(),rows:list.map(x=>({id:x.id,tags:pfCopy(x.tags||{}),manual:pfCopy(x.aiManual||{}),blocked:pfCopy(x.aiBlocked||{}),suggestions:pfCopy(x.ai?.suggestions)}))}}
function ltRecordUndo(t,written,index){t.objectStore('config').put({id:'tagUndoRow:'+index,jobId:ltTagUndo.jobId,after:{_pfWrite:written._pfWrite,rev:pfCopy(written.rev)}})}
async function ltWriteUndoable(x,edit,index){const next=pfCopy(x);edit(next);await pfVersionedWrite('items',next,false,['config'],(t,written)=>ltRecordUndo(t,written,index));Object.assign(x,next);pfInvalidate()}
function ltUndoGuard(t,abort,job,work){const st=t.objectStore('config'),r=st.get('tagUndoJob');r.onsuccess=()=>{try{if(!r.result||r.result.done||r.result.jobId!==job.jobId)throw Error('撤销记录已被其他页面修改，请重新打开图库');work(st)}catch(e){abort(e)}}}
async function ltUndoTags(){if(ltTagJob)return toast('请先结束未完成的标签任务');if(!ltTagUndo)return toast('没有可撤销的批量标签操作');if(!confirm('撤销最近一次批量标签操作？'))return;const job=ltTagUndo,done=[];for(let i=0;i<job.rows.length;i++){const mark=await get('config','tagUndoRow:'+i);if(mark?.jobId===job.jobId&&!mark.undone)done.push({i,snap:job.rows[i],mark})}if(done.some(({snap,mark})=>!pfSameVersion(find(snap.id),mark.after)))return toast('部分图片已被后续任务修改，不能安全撤销');for(const {i,snap,mark} of done){const x=find(snap.id),next=pfCopy(x);next.tags=pfCopy(snap.tags);next.aiManual=pfCopy(snap.manual);next.aiBlocked=pfCopy(snap.blocked);if(next.ai){if(snap.suggestions===undefined)delete next.ai.suggestions;else next.ai.suggestions=pfCopy(snap.suggestions)}await pfVersionedWrite('items',next,false,['config'],(t,written,abort)=>ltUndoGuard(t,abort,job,st=>{const r=st.get('tagUndoRow:'+i);r.onsuccess=()=>{try{if(!r.result||r.result.jobId!==job.jobId||r.result.undone||!pfSameVersion(r.result.after,mark.after))throw Error('撤销进度已变化，请重新打开图库');st.put({...mark,undone:true})}catch(e){abort(e)}}}),false,true);Object.assign(x,next);pfInvalidate()}const nextSettings=pfCopy(settings);if(job.sourceHidden){const [g,t]=job.sourceHidden;nextSettings.hidden[g]=(nextSettings.hidden[g]||[]).filter(v=>v!==t)}await writeTx(['config'],(t,abort)=>ltUndoGuard(t,abort,job,st=>pfSettingsTx(t,abort,nextSettings,()=>st.put({id:'tagUndoJob',done:true}))));settings=nextSettings;pfCommittedSettings=pfCopy(settings);ltTagUndo=null;render();toast('已撤销已提交的批量标签修改')}
