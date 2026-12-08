/* PoseFrame R8 task-based model router.
 * Candidate-only: selects models per task and per manually confirmed image type.
 * It never applies tags, changes labels, or treats raw scores as probabilities.
 */
(function(root){
'use strict';
const MODEL_IDS=['clip','siglip','pose','posefull','poseheavy','anime','swin','face','hand','detector'];
const TASKS={
  balanced:'均衡',type:'图片类型',pose:'人体姿势',framing:'景别/全身',people:'人数/主体',face:'面部',hand:'手部',illustration:'二次元标签',props:'道具/场景语义',full:'全模型诊断'
};
const VALID_TYPES=['真人','插画','3D','线稿'];
function manualType(item){
  const tags=(item?.tags?.['图片类型']||[]).filter(t=>VALID_TYPES.includes(t)&&item?.aiManual?.[JSON.stringify(['图片类型',t])]===true&&!item?.aiBlocked?.[JSON.stringify(['图片类型',t])]);
  return tags.length===1?tags[0]:null;
}
function makeAvailable(input){
  if(typeof input==='function')return input;
  const set=new Set(Array.isArray(input)?input:MODEL_IDS);
  return id=>set.has(id);
}
function plan(task='balanced',options={}){
  const available=makeAvailable(options.available),quality=options.quality==='high'?'high':'compat';
  const pick=(...ids)=>ids.find(id=>available(id))||null;
  if(options.selectedModel){return available(options.selectedModel)?[options.selectedModel]:[]}
  let ids=[];
  switch(TASKS[task]?task:'balanced'){
    case 'type': ids=[pick('siglip','clip')];break;
    case 'pose': ids=[options.manualType==='插画'||options.manualType==='线稿'?pick('anime','swin'):pick('posefull','pose','poseheavy')];break;
    case 'framing': ids=options.manualType==='插画'||options.manualType==='线稿'?[pick('swin','anime')]:[pick('posefull','pose','poseheavy'),pick('detector')];break;
    case 'people': ids=[pick('detector')];break;
    case 'face': ids=[pick('face')];break;
    case 'hand': ids=[pick('hand')];break;
    case 'illustration': ids=[pick('anime'),pick('swin')];break;
    case 'props': ids=[pick('clip','siglip')];break;
    case 'full': ids=MODEL_IDS.filter(available);break;
    default:
      ids=[pick('siglip','clip'),pick('detector')];
      if(options.manualType==='插画'||options.manualType==='线稿')ids.push(pick('anime'),pick('swin'));
      else ids.push(pick('posefull','pose'));
      if(quality==='high'&&options.manualType==='真人')ids.push(pick('face'),pick('hand'));
      break;
  }
  return [...new Set(ids.filter(Boolean))];
}
function planForItem(task,item,options={}){
  const type=options.manualType??manualType(item);
  const models=plan(task,{...options,manualType:type});
  return {task:TASKS[task]?task:'balanced',label:TASKS[task]||TASKS.balanced,manualType:type,models,allowUnconfirmedIllustration:['illustration','full'].includes(task)||['anime','swin'].includes(options.selectedModel),autoApply:false,reviewOnly:true};
}
function routeType(clipRows,siglipRows,policy){
  if(!root.PF_PRECISION?.route) return {type:'待确认',selected:null,allowWD:false,autoApply:false,reason:'R8类型路由不可用'};
  return root.PF_PRECISION.route(clipRows,siglipRows,policy);
}
root.PF_R8=Object.freeze({VERSION:'r8-task-router-1',MODEL_IDS,TASKS,VALID_TYPES,manualType,plan,planForItem,routeType});
})(typeof globalThis!=='undefined'?globalThis:this);

/* R9: candidate-only staged routing. A missing detection is unknown, not a negative. */
(function(root){
'use strict';
const VERSION='r9-evidence-1',WD_POLICY='wd-gap-2',POSE_POLICY='pose-frame-2',ORDER=['siglip','clip','detector','posefull','pose','poseheavy','anime','swin','face','hand'];
const types=['真人','插画','3D','线稿'],art=t=>t==='插画'||t==='线稿';
const key=(g,t)=>JSON.stringify([g,t]);
function typeState(item,e={}){
 const manual=(item?.tags?.['图片类型']||[]).filter(t=>item?.aiManual?.[key('图片类型',t)]===true&&!item?.aiBlocked?.[key('图片类型',t)]);
 if(manual.includes('其他或混合'))return {type:'待确认',manualMixed:true};
 const confirmed=[...new Set(manual.filter(t=>types.includes(t)))];
 if(confirmed.length>1)return {type:'待确认',manualConflict:true};
 if(confirmed.length===1)return {type:confirmed[0],manual:true};
 const r=root.PF_PRECISION.routeReview(e.clip?.typeRows,e.siglip?.typeRows,root.PF110.profile.type);
 return {...r,type:item?.aiBlocked?.[key('图片类型',r.type)]?'待确认':r.type};
}
function point(a,i,v=.55){const q=a?.[i];return q&&Number.isFinite(q.x)&&Number.isFinite(q.y)&&Number.isFinite(q.visibility)&&q.visibility>=v&&(q.presence==null||Number.isFinite(q.presence)&&q.presence>=v)&&q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1}
function angle(a,i,j,k,ar){let A=a[i],B=a[j],C=a[k],u=[(A.x-B.x)*ar,A.y-B.y],w=[(C.x-B.x)*ar,C.y-B.y],n=Math.hypot(...u)*Math.hypot(...w);return n>1e-8?Math.acos(Math.max(-1,Math.min(1,(u[0]*w[0]+u[1]*w[1])/n)))*180/Math.PI:NaN}
function geometry(points,ar,id='posefull'){
 if(!Array.isArray(points)||points.length!==1||!Number.isFinite(ar)||ar<=0||points[0]?.length!==33)return [];
 const a=points[0],out=[];
 if(root.PF_PRECISION.framingEvidence(points,ar,{fullVisibility:id==='posefull'?.5:id==='pose'?.8:.75,boundary:0}))out.push({g:'景别',tag:'全身',score:.8,source:'R9骨骼全身证据',reviewOnly:true});
 // A single visible supporting leg is useful with an upright torso; do not infer the support surface.
 if([11,12,23,24].every(i=>point(a,i))){
  const sx=(a[11].x+a[12].x)*ar/2,sy=(a[11].y+a[12].y)/2,hx=(a[23].x+a[24].x)*ar/2,hy=(a[23].y+a[24].y)/2;
  const upright=hy-sy>.04&&Math.abs(hx-sx)<(hy-sy)*.65;
  const leg=[[11,23,25,27],[12,24,26,28]].some(([s,h,k,b])=>[s,h,k,b].every(i=>point(a,i))&&angle(a,s,h,k,ar)>=150&&angle(a,h,k,b,ar)>=150&&a[h].y+.025<a[k].y&&a[k].y+.025<a[b].y);
  if(upright&&leg)out.push({g:'姿势',tag:'站姿',score:.8,source:'R9单侧支撑腿几何候选',reviewOnly:true});
 }
 return out;
}
function faceBox(points,ar){
 if(!Array.isArray(points)||!Number.isFinite(ar)||ar<=0)return null;
 let best=null,largest=0;
 for(const a of points.slice(0,4)){
  if(a?.length!==33)continue;
  const pts=a.slice(0,11).filter((q,i)=>point(a,i,.35));if(pts.length<3)continue;
  const xs=pts.map(q=>q.x*ar),ys=pts.map(q=>q.y),l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
  const span=Math.max(r-l,b-t),side=span*2.5;if(!(span>=.015&&side<=Math.max(ar,1)*.8))continue;
  const cx=(l+r)/2,cy=(t+b)/2,x=Math.max(0,(cx-side/2)/ar),y=Math.max(0,cy-side/2),x2=Math.min(1,(cx+side/2)/ar),y2=Math.min(1,cy+side/2);
  if(x2-x<.02||y2-y<.02||side<=largest)continue;
  largest=side;best=[x*100,y*100,(x2-x)*100,(y2-y)*100];
 }
 return best;
}
function validBox(b){return Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]>=0&&b[1]>=0&&b[2]>=2&&b[3]>=2&&b[0]+b[2]<=100.000001&&b[1]+b[3]<=100.000001}
function faceRegion(e){for(const id of ['posefull','pose','poseheavy'])if(e[id]?.r9Schema===VERSION&&validBox(e[id].r9FaceBox))return e[id].r9FaceBox.slice();return null}
function wd(rows,id){
 const dict=new Map((rows||[]).filter(r=>r&&typeof r.tag==='string'&&Number.isFinite(r.score)&&r.score>=0&&r.score<=1).map(r=>[r.tag,r.score]));
 if(['no_humans','animal_focus'].some(t=>(dict.get(t)||0)>=.60))return [];
 const base=new Set(['站姿','坐姿','蹲姿','跪姿','躺姿','趴姿']);
 const a=root.PF_PRECISION.wd([...dict].map(([tag,score])=>({tag,score})),.40).map(r=>({...r,g:r.tag==='全身'?'景别':'姿势',source:id==='swin'?'R9 WD SwinV2':'R9 WD ConvNext',reviewOnly:true}));
 // Compare all six raw posture scores before applying the floor. A runner-up
 // just below .40 can still invalidate the .10 lead. Sparse diagnostic rows
 // remain supported; actual WD inference supplies the complete label table.
 const raw=['standing','sitting','squatting','kneeling','lying','on_stomach'].map(t=>dict.get(t)).filter(Number.isFinite).sort((x,y)=>y-x);
 const b=a.filter(r=>base.has(r.tag)).sort((x,y)=>y.score-x.score);
 return a.filter(r=>!base.has(r.tag)||r===b[0]&&(raw.length===1||raw.length>1&&raw[0]-raw[1]>=.10));
}
function evidenceRows(e,id){return e[id]?.r9Schema===VERSION&&Array.isArray(e[id]?.r9Suggestions)?e[id].r9Suggestions.filter(r=>r&&typeof r.g==='string'&&typeof r.tag==='string'&&Number.isFinite(r.score)&&r.score>=0&&r.score<=1&&typeof r.source==='string'):[]}
function scanOrder(task){return task==='framing'?ORDER.map(id=>id==='anime'?'swin':id==='swin'?'anime':id):ORDER.slice()}
function plan(task,item,e={},opts={}){
 const available=typeof opts.available==='function'?opts.available:(id=>(opts.available||ORDER).includes(id));
 const t=typeState(item,e).type,high=opts.quality==='high',pick=(...ids)=>ids.find(available),ids=[];
 if(opts.selectedModel)return available(opts.selectedModel)?[opts.selectedModel]:[];
 if(task==='full')return scanOrder(task).filter(available);
 const semantic=['balanced','pose','framing','type'].includes(task);
 if(semantic){ids.push(pick('siglip','clip'));if(high||t==='待确认')ids.push(pick('clip','siglip'))}
 if(task==='props')ids.push(pick('clip','siglip'));
 if(task==='illustration'||art(t)&&['balanced','pose','framing'].includes(task)){
  const first=task==='framing'?pick('swin','anime'):pick('anime','swin');ids.push(first);
  const needed=task==='balanced'?['姿势','景别']:[task==='framing'?'景别':'姿势'];
  if(task==='illustration'||high||e[first]?.r9Schema===VERSION&&needed.some(g=>!evidenceRows(e,first).some(r=>r.g===g)))ids.push(pick(first==='anime'?'swin':'anime'));
  if(high&&task!=='illustration')ids.push(pick('poseheavy','posefull','pose'));
 }else if(['balanced','pose','framing'].includes(task)&&!art(t)&&(t!=='待确认'||task!=='balanced')){
  if(task!=='pose')ids.push(pick('detector'));
  const first=pick('posefull','pose','poseheavy');ids.push(first);
  const need=task==='framing'?['景别']:task==='pose'?['姿势']:['姿势','景别'];
  const missing=id=>e[id]?.r9Schema===VERSION&&need.some(g=>!evidenceRows(e,id).some(r=>r.g===g)&&(g!=='景别'||!e[id]?.pointCount));
  if(first==='posefull'&&missing(first))ids.push(pick('pose','poseheavy'));
  if(first==='pose'&&missing(first))ids.push(pick('poseheavy'));
  if(high&&missing(first)&&(!available('pose')||missing('pose')))ids.push(pick('poseheavy'));
  if(high&&t==='真人'&&task==='balanced')ids.push(pick('face'),pick('hand'));
 }
 if(task==='people')ids.push(pick('detector'));
 if(task==='face')ids.push(pick('face'));
 if(task==='hand')ids.push(pick('hand'));
 return scanOrder(task).filter(id=>ids.includes(id));
}
function combine(item,e={},opts={}){
 const state=typeState(item,e),t=state.type,base=root.PF110.combine(e,state.manual?t:null);
 const rows=t==='待确认'?[]:base.rows.filter(r=>r.g==='图片类型'?!state.manual&&r.tag===t:!['姿势','景别','人数'].includes(r.g));
 // Unknown type: show only type/diagnostic state, do not manufacture semantic labels.
 if(t==='待确认'&&(!opts.explicit||state.manualMixed||state.manualConflict))return {...base,type:t,route:state,rows:[]};
 // Preserve old semantic posture/framing suggestions only as candidates for a known type.
 if(t!=='待确认')for(const id of ['clip','siglip'])for(const r of e[id]?.suggestions||[])if(r.g!=='图片类型'&&r.g!=='人数')rows.push({...r,reviewOnly:true});
 if(t==='真人'||t==='3D'||opts.explicit||art(t))for(const id of ['posefull','pose','poseheavy'])if(t!=='待确认'||opts.allowPose)rows.push(...evidenceRows(e,id));
 if(art(t)||opts.allowWD&&t==='待确认')for(const id of ['anime','swin'])rows.push(...evidenceRows(e,id));
 if(t==='真人'&&Array.isArray(e.detector?.people)&&e.detector.people.length){const valid=root.PF_PRECISION.validPeople(e.detector.people,root.PF110.profile.models.detector);const n=valid.length;if(n)rows.push({g:'人数',tag:n===1?'单人':n===2?'双人':'多人',score:.7,source:'R9可见人物检测（可能遗漏遮挡）',reviewOnly:true});}
 const out=new Map();for(const r of rows){if(!root.PF110.compact?.[r.g]?.includes(r.tag)&&!root.PF110.catalog()[r.g]?.includes(r.tag))continue;if(!Number.isFinite(r.score)||Math.abs(r.score)>1)continue;const k=key(r.g,r.tag);if(item?.aiBlocked?.[k])continue;const prior=out.get(k);if(prior){prior.evidence=[...new Set([...prior.evidence,r.source||'模型候选'])]}else out.set(k,{...r,evidence:[r.source||'模型候选'],reviewOnly:true,autoApply:false});}
 const a=[...out.values()];for(const row of a)delete row.conflict;
 const groups=[...Object.entries(root.PF110.config.candidatePolicy).filter(([,p])=>p.exclusive).map(([g])=>[g]),['姿势',['站姿','坐姿','蹲姿','跪姿','躺姿','趴姿']],['景别'],['人数'],['光线',['硬光','柔光']],['场景',['室内','室外']]];
 for(const [g,ts] of groups){const z=a.filter(r=>r.g===g&&(!ts||ts.includes(r.tag))),confirmed=(item?.tags?.[g]||[]).filter(tag=>(!ts||ts.includes(tag))&&item?.aiManual?.[key(g,tag)]===true&&!item?.aiBlocked?.[key(g,tag)]);if(new Set([...z.map(r=>r.tag),...confirmed]).size>1)z.forEach(r=>r.conflict=true)}
 for(const [g,none] of [['道具','无道具'],['环境依赖','无设施依赖']]){const z=a.filter(r=>r.g===g),tags=[...z.map(r=>r.tag),...(item?.tags?.[g]||[]).filter(tag=>item?.aiManual?.[key(g,tag)]===true&&!item?.aiBlocked?.[key(g,tag)])];if(tags.includes(none)&&new Set(tags).size>1)z.forEach(r=>r.conflict=true)}
 for(const [g,p] of Object.entries(root.PF110.config.candidatePolicy)){const z=a.filter(r=>r.g===g);if(p.maxCandidates&&z.length>p.maxCandidates)z.forEach(r=>r.conflict=true)}
 return {...base,type:t,route:state,rows:a};
}
root.PF_R9=Object.freeze({VERSION,WD_POLICY,POSE_POLICY,ORDER,scanOrder,typeState,geometry,faceBox,faceRegion,validBox,wd,plan,combine});
})(globalThis);
