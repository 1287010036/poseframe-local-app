'use strict';
let pf116Draft=null;
// Transient picker choices belong to one draft, not its saved snapshot or another plan.
const pf116Pickers=new WeakMap(),pf116PickerIds=new Set(['pf116Board','pf116Scene','pf116Gear','pf116Env','pf116Template']);
function pf116Picked(d,id,value){return pf116Pickers.get(d)?.[id]===value?'selected':''}
document.addEventListener('change',e=>{const el=e.target;if(!pf116Draft||!el.isConnected||!pf116PickerIds.has(el.id)||!el.closest('.pf116-work'))return;let picks=pf116Pickers.get(pf116Draft);if(!picks){picks=Object.create(null);pf116Pickers.set(pf116Draft,picks)}picks[el.id]=el.value});
function pf116State(){return PF116.portable(settings.pf116Shoots)}
function pf116New(){return {version:1,id:'pf116-'+uid(),parent:null,name:'新拍摄计划',date:'',location:'',notes:'',refs:[],scene:null,environment:null,gear:null,planned:{f:1.8,shutter:125,iso:100,focal:50},actual:null,review:'',status:'planned',created:Date.now()}}
function pf116Entry(){return `<div class="panel pf112-entry"><div><h2>摄影工作台</h2><p class="muted">参考图 · 灯阵 · 器材 · 环境 · 实拍复盘</p></div>${btn('打开摄影工作台','pf116Open','camera','primary')}</div>`}
function pf116Read(){if(!pf116Draft||!document.querySelector('.pf116-work'))return;for(const el of document.querySelectorAll('[data-pf116-field]'))pf116Draft[el.dataset.pf116Field]=el.value;for(const k of ['planned','actual']){if(k==='actual'&&!document.querySelector('#pf116Actual')?.checked){pf116Draft.actual=null;continue}let v={};for(const el of document.querySelectorAll(`[data-pf116-${k}]`))v[el.dataset['pf116'+k[0].toUpperCase()+k.slice(1)]]=el.value===''?NaN:Number(el.value);pf116Draft[k]=v}}
function pf116Delta(d){
 if(!d?.actual)return '';
 try{
  const delta=PF116.delta(d.planned,d.actual).toFixed(2);
  return `实际相对计划曝光设置差 ${delta} EV（不代表实测亮度或闪光曝光差）`;
 }catch{return '请填写有效的计划与实际曝光参数。'}
}
function pf116Exp(k,v){return `<div class="pf116-grid">${[['f','光圈 f'],['shutter','快门分母（1/s）'],['iso','ISO'],['focal','实际焦距 mm']].map(([p,l])=>`<label>${l}<input type="number" step="any" data-pf116-${k}="${p}" value="${esc(String(v[p]))}"></label>`).join('')}</div>`}
function pf116RefLabel(ref,index,refs){
 return refs.some((other,i)=>i!==index&&other.name===ref.name)?`${index+1} · ${ref.name}`:ref.name;
}
function pf116Page(){const d=pf116Draft,st=pf116State();let out=`<header class="top"><div><div class="eyebrow">POSEFRAME / SHOOT WORKSPACE</div><h1>摄影工作台</h1></div>${btn('返回灵感','pf116Close','left','small')}</header><div class="panel"><p>本地拍摄档案；灯阵、器材和环境以独立快照保存。参考图只保存ID与内容摘要；不复制原图，不改变AI标签。</p>${btn('新建拍摄计划','pf116New','plus','primary')}${btn('使用当前选中图片新建','pf116FromSelected','images')}${btn('完整备份','export','download')}</div>`;
if(d){const projects=pf114Data().projects,profiles=pf114Data().profiles,env=pf115State().records;out+=`<div class="panel pf116-work"><h2>编辑拍摄计划</h2><p class="muted">每次保存新增独立快照，不覆盖历史版本。离开前请保存。</p>${[['name','计划名称'],['date','拍摄日期'],['location','地点']].map(([k,l])=>`<label>${l}<input data-pf116-field="${k}" type="${k==='date'?'date':'text'}" maxlength="${k==='name'?120:300}" value="${esc(d[k])}"></label>`).join('')}<label>拍摄状态<select data-pf116-field="status">${[['planned','待拍'],['shot','已拍'],['reviewed','已复盘']].map(([k,l])=>`<option value="${k}" ${d.status===k?'selected':''}>${l}</option>`).join('')}</select></label><label>拍摄计划备注<textarea data-pf116-field="notes" maxlength="4000">${esc(d.notes)}</textarea></label><h3>参考图 (${d.refs.length}/40)</h3><div class="row wrap">${btn('添加当前选中图','pf116AddSelected','plus')}${btn('按合集添加','pf116AddBoard','images')}</div><select id="pf116Board"><option value="">选择现有普通合集</option>${collections.filter(c=>!c.deleted&&!c.smart).map(c=>`<option value="${esc(c.id)}" ${pf116Picked(d,'pf116Board',c.id)}>${esc(c.name)}</option>`).join('')}</select><div class="pf116-refs">${d.refs.map((r,i)=>{const x=PF116.resolve(r,items);return `<div>${x?`<img data-asset="${esc(x.id)}" data-kind="t" alt="${esc(x.name)}">`:'<p class="muted">原图缺失或身份未核实</p>'}<span>${esc(pf116RefLabel(r,i,d.refs))}</span>${btn('移除','pf116Remove:'+q(r.id),'close','small')}</div>`}).join('')}</div><h3>布光、器材与现场环境</h3>${[['Scene','灯阵',projects,p=>p.scene.name,d.scene?.name],['Gear','器材',profiles,p=>p.name,d.gear?.name],['Env','环境',env,p=>p.name,d.environment?.name]].map(([k,l,rows,label,current])=>`<div class="field"><label>${l}快照：${esc(current||'未关联')}</label><select id="pf116${k}"><option value="">选择已保存档案</option>${rows.map(p=>`<option value="${esc(p.id)}" ${pf116Picked(d,'pf116'+k,p.id)}>${esc(label(p))}</option>`).join('')}</select><div class="row wrap">${btn('关联'+l,'pf116Attach'+k,'check')}${btn('清除'+l,'pf116Clear'+k,'close','small')}</div></div>`).join('')}${btn('从120套模板选择','pf116Template','sun')}<select id="pf116Template">${PF112.templates.map(t=>`<option value="${esc(t.id)}" ${pf116Picked(d,'pf116Template',t.id)}>${esc(t.name||t.id)}</option>`).join('')}</select>${d.scene?btn('打开布光快照副本','pf116EditScene','sun'):''}<h3>计划曝光与镜头</h3>${pf116Exp('planned',d.planned)}${d.scene?btn('从灯阵复制曝光','pf116CopyExposure','camera'):''}<h3>实拍复盘</h3><label><input id="pf116Actual" type="checkbox" ${d.actual?'checked':''}>记录实际曝光</label>${pf116Exp('actual',d.actual||d.planned)}<label>复盘与改进<textarea data-pf116-field="review" maxlength="4000">${esc(d.review)}</textarea></label><p id="pf116ExposureDelta" class="muted" role="status" ${d.actual?'':'hidden'}>${pf116Delta(d)}</p><div class="row wrap">${btn('保存拍摄快照','pf116Save','save','primary')}${btn('放弃编辑','pf116Discard','close')}</div></div>`}
return out+`<div class="panel"><h2>历史拍摄快照 (${st.records.length}/100)</h2>${st.records.slice().reverse().map(r=>`<div class="pf116-record"><b>${esc(r.name)}</b><p class="muted">${esc(r.date||'未定日期')} · ${esc(r.status==='planned'?'待拍':r.status==='shot'?'已拍':'已复盘')} · ${r.refs.length}张 · ${r.scene?'有灯阵':'无灯阵'} · ${r.environment?'有环境档案':'无环境档案'}</p><div class="row wrap">${btn('打开/另存版本','pf116Load:'+q(r.id),'camera')}${btn('删除本机快照','pf116Delete:'+q(r.id),'close','small')}</div></div>`).join('')||'<p class="muted">尚无拍摄档案。</p>'}</div>`}
function pf116Add(ids,draft=pf116Draft){let rows=[...new Set(ids)].map(i=>find(i)).filter(x=>x&&!x.deleted);let m=new Map(draft.refs.map(r=>[r.id,r]));for(const x of rows)m.set(x.id,PF116.reference({id:x.id,hash:/^[a-f0-9]{64}$/i.test(x.hash||'')?x.hash:null,name:String(x.name||'参考图').slice(0,300)}));if(m.size>40)throw Error('每份计划最多40张参考图；请分开计划');draft.refs=[...m.values()]}
async function pf116Action(a,g){try{if(a==='pf116Open'){closeViewer();sheet=null;document.querySelector('.overlay')?.remove();page='shoot';return render()}if(a==='pf116FromImage'){if(pf116Draft&&!confirm('替换当前未保存草稿？'))return;pf116Draft=pf116New();pf116Add([g]);closeViewer();sheet=null;document.querySelector('.overlay')?.remove();page='shoot';return render()}if(a==='pf116CaptureScene'){if(!pf114Draft||!pf114Commit())return;if(!pf116Draft)pf116Draft=pf116New();pf116Draft.scene=PF114.validate(pf114Draft);page='shoot';return render()}if(a==='pf116Close'){if(pf116Draft&&!confirm('离开工作台？尚未保存的草稿仍保留在本次会话。'))return;pf116Read();page='inspire';return render()}if(a==='pf116New'||a==='pf116FromSelected'||a==='pf116Load'){if(pf116Draft&&!confirm('替换当前未保存草稿？'))return;const next=a==='pf116Load'?structuredClone(pf116State().records.find(r=>r.id===g)):pf116New();if(!next)throw Error('拍摄档案已不存在');if(a==='pf116Load'){next.parent=next.id;next.id='pf116-'+uid();next.created=Date.now()}if(a==='pf116FromSelected')pf116Add([...selected],next);pf116Draft=next;if(a==='pf116FromSelected'){closeViewer();sheet=null;document.querySelector('.overlay')?.remove();page='shoot'}return render()}if(a==='pf116Delete'){if(!confirm('删除拍摄快照？旧备份文件不变，但新版合并会传播删除。'))return;return await pfManualEdit(async()=>{let st=pf116State();st.records=st.records.filter(r=>r.id!==g);settings.pf116Shoots=PF116.portable(st);await saveSettings();render()})}if(!pf116Draft)return;if(a==='pf116Discard'){if(confirm('放弃当前草稿？')){pf116Draft=null;render()}return}pf116Read();let d=pf116Draft;if(a==='pf116AddSelected')pf116Add([...selected]);else if(a==='pf116AddBoard'){let c=collections.find(c=>c.id===document.querySelector('#pf116Board').value&&!c.deleted&&!c.smart);if(c)pf116Add(proBoardOrder(c))}else if(a==='pf116Remove')d.refs=d.refs.filter(r=>r.id!==g);else if(a==='pf116AttachScene'){let p=pf114Data().projects.find(p=>p.id===document.querySelector('#pf116Scene').value);if(p)d.scene=PF114.validate(p.scene)}else if(a==='pf116AttachGear'){let p=pf114Data().profiles.find(p=>p.id===document.querySelector('#pf116Gear').value);if(p)d.gear=structuredClone(p)}else if(a==='pf116AttachEnv'){let p=pf115State().records.find(p=>p.id===document.querySelector('#pf116Env').value);if(p)d.environment=structuredClone(p)}else if(a==='pf116ClearScene')d.scene=null;else if(a==='pf116ClearGear')d.gear=null;else if(a==='pf116ClearEnv')d.environment=null;else if(a==='pf116Template')d.scene=PF114.make(PF112.get(document.querySelector('#pf116Template').value));else if(a==='pf116CopyExposure'){Object.assign(d.planned,{f:d.scene.current.f,iso:d.scene.current.iso,shutter:d.scene.current.shutter})}else if(a==='pf116EditScene'){if(pf114Draft&&pf114Dirty&&!confirm('现有布光草稿尚未另存，替换？'))return;pf114OpenDraft(PF114.clone(d.scene));pf115Open=false;page='lighting';return render()}else if(a==='pf116Save'){if(typeof PF120!=='undefined'&&PF120.validate(settings.pf120Sync).deleted.shoots.includes(d.id)){if(!confirm('该草稿原档案已删除。保留删除历史并另存为新拍摄档案？'))return;d.parent=d.id;d.id='pf116-'+uid();d.created=Date.now()}const r=PF116.record(d);return await pfManualEdit(async()=>{settings.pf116Shoots=PF116.merge(settings.pf116Shoots,{version:1,records:[r]});await saveSettings();pf116Draft=null;render();toast('拍摄快照已保存')})}render()}catch(e){toast('摄影工作台：'+e.message)}}
// Read draft values and update the exposure status without replacing the form.
document.addEventListener('input',e=>{
 if(!e.target.closest('.pf116-work'))return;
 pf116Read();
 const result=document.querySelector('#pf116ExposureDelta');
 if(!result)return;
 const message=pf116Delta(pf116Draft);
 result.hidden=!message;
 if(result.textContent!==message)result.textContent=message;
});

// V1.1.7: local-only draft checkpoint and reference-driven template candidates.
let pf117Loaded=false,pf117DraftStatus='尚未写入本机恢复点',pf117Match=null,pf117Task=null,pf117Selection=null;
function pf117Checkpoint(){try{PF117.storeDraft(localStorage,pf116Draft);pf117DraftStatus=pf116Draft?'有效草稿已保存到本机恢复点':'无未保存草稿'}catch(e){pf117DraftStatus='草稿恢复点未更新：'+e.message}const el=document.querySelector('#pf117DraftStatus');if(el)el.textContent=pf117DraftStatus}
function pf117Restore(){if(pf117Loaded)return;pf117Loaded=true;try{if(!pf116Draft){pf116Draft=PF117.loadDraft(localStorage);if(pf116Draft&&pf116State().records.some(r=>r.id===pf116Draft.id)){pf116Draft=null;pf117Checkpoint()}else if(pf116Draft)pf117DraftStatus='已恢复上次本机有效草稿'}}catch(e){pf117DraftStatus='本机恢复点不可读：'+e.message}}

const pf117Inputs={pf117Ref:'ref',pf117Style:'style',pf117Env:'env',pf117Cos:'cos',pf117Offset:'offset'};
function pf117Options(d){
 if(pf117Selection?.draft!==d)pf117Selection={draft:d,ref:d.refs[0]?.id||'',style:'',env:'',cos:false,offset:'0',message:''};
 if(!d.refs.some(ref=>ref.id===pf117Selection.ref))pf117Selection.ref=d.refs[0]?.id||'';
 return pf117Selection;
}
function pf117SyncControls(){
 const running=pf117Task?.draft===pf116Draft&&!!pf117Task;
 const start=document.querySelector('[data-act="pf116Recommend"]'),cancel=document.querySelector('[data-act="pf116CancelRec"]');
 if(start)start.disabled=running;if(cancel)cancel.disabled=!running;
}
function pf117CancelTask(d){
 if(pf117Task?.draft===d){pf117Task.cancelled=true;pf117Task=null;pf117SyncControls()}
}
function pf117Status(d,message){
 pf117Options(d).message=message;
 const el=document.querySelector('#pf117AnalysisStatus');
 if(el&&el.textContent!==message)el.textContent=message;
}
function pf117Invalidate(d,message){
 pf117CancelTask(d);
 if(pf117Match?.draft===d)pf117Match=null;
 document.querySelector('#pf117Candidates')?.replaceChildren();
 pf117Status(d,message);
}
function pf117Leave(){
 if(pf117Task?.draft===pf116Draft&&pf116Draft&&!pf117Task.cancelled){
  pf117Invalidate(pf116Draft,'已停止分析，可返回工作台后重试。');
 }
}
function pf117SyncInput(el){
 if(!Object.hasOwn(pf117Inputs,el.id))return;
 const key=pf117Inputs[el.id],d=pf116Draft;
 if(!d)return;
 const opts=pf117Options(d),value=key==='cos'?el.checked:el.value;
 if(opts[key]===value)return;
 opts[key]=value;
 if(key!=='offset'&&(pf117Match?.draft===d||pf117Task?.draft===d)){
  pf117Invalidate(d,'推荐条件已修改，请重新分析。');
 }
}
document.addEventListener('change',event=>pf117SyncInput(event.target));
document.addEventListener('visibilitychange',()=>{if(document.hidden)pf117Leave()});

function pf117Reference(d,ref){
 const selected=d.refs.find(row=>row.id===ref);
 return selected?PF116.resolve(selected,items):null;
}
function pf117Current(r,d){
 if(r?.draft!==d||r.profile!==d.gear||r.cancelled)return false;
 const opts=pf117Options(d);
 if(r.ref!==opts.ref||r.style!==opts.style||r.env!==opts.env||r.cos!==opts.cos)return false;
 const x=pf117Reference(d,r.ref);
 return !!x&&x.id===r.asset&&assetStamp(x)===r.stamp&&assetEpoch(x.id)===r.epoch;
}
function pf117Panel(d){
 const opts=pf117Options(d),r=pf117Current(pf117Match,d)?pf117Match:null;
 const rowHtml=r?r.rows.map(x=>`<div class="pf116-record"><b>${esc(PF112.get(x.id).name)}</b><p class="muted">${esc(x.reason.join('；'))} · ${x.lights}盏</p>${btn('采用候选灯阵','pf116UseRec:'+q(x.id),'check')}</div>`).join(''):'';
 return `<section class="field"><h3>参考图灯阵推荐</h3>
 <p class="muted">离线分析缩略图的亮度、反差及饱和度，仅匹配外观；不推断真实灯位、数量、光功率或环境EV。</p>
 <label>参考图<select id="pf117Ref">${d.refs.map((x,i)=>`<option value="${esc(x.id)}" ${opts.ref===x.id?'selected':''}>${esc(pf116RefLabel(x,i,d.refs))}</option>`).join('')}</select></label>
 <label>目标风格<select id="pf117Style"><option value="">按影调建议</option>${PF112.STYLES.map(v=>`<option ${opts.style===v?'selected':''}>${esc(v)}</option>`).join('')}</select></label>
 <label>现场<select id="pf117Env"><option value="">未确认</option>${['室内','室外'].map(v=>`<option ${opts.env===v?'selected':''}>${v}</option>`).join('')}</select></label>
 <label><input type="checkbox" id="pf117Cos" ${opts.cos?'checked':''}>仅COS模板</label>
 <div class="row wrap">${btn('分析参考图并推荐','pf116Recommend','sun').replace('<button ',pf117Task?.draft===d?'<button disabled ':'<button ')}${btn('停止分析','pf116CancelRec','close').replace('<button ',pf117Task?.draft===d?'<button ':'<button disabled ')}</div>
 <p class="muted">${d.gear?'按已关联器材的灯种及数量过滤':'未关联器材，无法保证灯具可用'}</p>
 <p id="pf117AnalysisStatus" class="muted" role="status">${esc(opts.message)}</p>
 <div id="pf117Candidates">${r?`<p>画面亮度中位 ${Math.round(r.appearance.median*100)}% · 反差跨度 ${Math.round(r.appearance.contrast*100)}% · 饱和度 ${Math.round(r.appearance.saturation*100)}% · ${esc(r.appearance.style||'影调未定')}</p>${rowHtml||'<p>没有满足全部限制的模板，请调整条件。</p>'}`:''}</div>
 <h3>器材与环境曝光联动</h3>
 <p class="muted">按当前计划光圈和快门、灯阵ND、已关联环境EV及器材档案换算。不会覆盖原模板或自动写入图库。</p>
 <label>环境风格偏移<select id="pf117Offset">${PF115.styles.map(([n,v])=>`<option value="${v}" ${String(v)===opts.offset?'selected':''}>${esc(n)} (${v} EV)</option>`).join('')}</select></label>
 ${btn('换算并应用到当前草稿','pf116Adapt','camera')}</section>`;
}
const pf116PageBase=pf116Page;pf116Page=function(){let html=pf116PageBase();if(pf116Draft)html=html.replace('<h3>计划曝光与镜头</h3>',`<p id="pf117DraftStatus" class="muted">${esc(pf117DraftStatus)}</p>${pf117Panel(pf116Draft)}<h3>计划曝光与镜头</h3>`);return html.replace('离开前请保存。','有效草稿本机自动保存（不跨设备、不进备份）；正式档案请手动保存。')};

async function pf117Analyze(d){
 if(pf117Task)return;
 pf117Invalidate(d,'');
 const {ref,style,env,cos}=pf117Options(d),x=pf117Reference(d,ref);
 if(!x)return pf117Status(d,'参考图缺失或内容身份未核实，请重新选择。');
 const task={draft:d,ref,style,env,cos,profile:d.gear,asset:x.id,stamp:assetStamp(x),epoch:assetEpoch(x.id),cancelled:false};
 const active=()=>page==='shoot'&&pf116Draft===d&&pf117Task===task&&!task.cancelled;
 pf117Task=task;
 pf117SyncControls();
 pf117Status(d,'正在分析参考图…');
 try{
  const blob=(await get('assets',x.id))?.thumb;
  if(!active())return;
  if(!blob||blob.size>10*1024*1024)throw Error('缺少可用缩略图，请先在图库重建缩略图');
  const img=await createImageBitmap(blob);
  try{
   if(!active())return;
   if(!pf117Current(task,d))throw Error('参考图或器材已变化，请重试');
   const canvas=document.createElement('canvas');
   const scale=Math.min(1,192/Math.max(img.width,img.height));
   canvas.width=Math.max(1,Math.round(img.width*scale));
   canvas.height=Math.max(1,Math.round(img.height*scale));
   const ctx=canvas.getContext('2d');
   ctx.drawImage(img,0,0,canvas.width,canvas.height);
   const appearance=PF117.appearance(ctx.getImageData(0,0,canvas.width,canvas.height).data);
   pf117Match={...task,appearance,rows:PF117.recommend(appearance,{style,env,cos,profile:d.gear})};
   pf117Options(d).message='';
   render();
  }finally{img.close()}
 }catch(e){
  if(active())pf117Status(d,'分析未完成：'+e.message);
 }finally{
  // Only the owning task may release its slot or change the current status.
  if(pf117Task===task){
   pf117Task=null;pf117SyncControls();
   if(pf116Draft===d&&pf117Selection?.message==='正在分析参考图…')pf117Status(d,'已停止分析，请重新分析。');
  }
 }
}

const pf116ActionBase=pf116Action;
pf116Action=async function(a,g){
 if(['pf116Open','pf116FromImage','pf116FromSelected','pf116CaptureScene'].includes(a))pf117Restore();
 if(a==='pf116Close'&&pf116Draft){
  pf117Leave();
  pf116Read();
  pf117Checkpoint();
  page='inspire';
  return render();
 }
 try{
  const d=pf116Draft;
  if(a==='pf116CancelRec'){if(d&&pf117Task?.draft===d)pf117Invalidate(d,'已停止分析，可重新分析。');return}
  if(['pf116Recommend','pf116UseRec','pf116Adapt'].includes(a)){
   if(!d)return;
   pf116Read();
   for(const id of Object.keys(pf117Inputs)){
    const el=document.getElementById(id);
    if(el)pf117SyncInput(el);
   }
   if(a==='pf116Recommend')return await pf117Analyze(d);
   if(a==='pf116UseRec'){
    const r=pf117Match;
    if(!pf117Current(r,d)||!r.rows.some(row=>row.id===g))return pf117Invalidate(d,'候选已失效，请重新分析。');
    if(d.scene&&!confirm('替换当前灯阵草稿？历史快照不受影响。'))return;
    d.scene=PF114.make(PF112.get(g));
   }else{
    if(!d.scene)throw Error('请先选择灯阵');
    const result=PF117.adapt(d.scene,d.gear,d.environment,d.planned,Number(pf117Options(d).offset));
    if(!confirm(`理论设置 f/${result.planned.f} · 1/${result.planned.shutter}s · ISO ${result.planned.iso.toFixed(1)}\n${result.warnings.join('\n')}\n应用到当前草稿？`))return;
    d.scene=result.scene;
    d.planned=result.planned;
   }
   return render();
  }
  await pf116ActionBase(a,g);
  if(pf116Draft!==d){
   pf117CancelTask(d);
   if(pf117Match?.draft===d)pf117Match=null;
  }else if(d&&((pf117Task?.draft===d&&!pf117Current(pf117Task,d))||(pf117Match?.draft===d&&!pf117Current(pf117Match,d)))){
   pf117Invalidate(d,'参考图或器材已变化，请重新分析。');
  }
 }catch(e){toast('摄影工作台：'+e.message)}
 finally{if(pf117Loaded||pf116Draft)pf117Checkpoint()}
};
document.addEventListener('input',e=>{if(e.target.closest('.pf116-work')&&e.target.matches('[data-pf116-field],[data-pf116-planned],[data-pf116-actual],#pf116Actual'))pf117Checkpoint()});
