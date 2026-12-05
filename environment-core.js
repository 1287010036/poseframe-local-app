/* V1.1.6 offline environment calculations; no sensor calibration implied. */
(function(root){'use strict';
const finite=(v,min,max)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('数值超出范围');return v};
const opt=(v,min,max)=>v==null?null:finite(v,min,max);
const ev=(f,iso,t)=>Math.log2(finite(f,.7,64)**2*finite(t,.25,32000)*100/finite(iso,25,409600));
const luxEV=(lux,C=250)=>Math.log2(finite(lux,.001,1e8)*100/finite(C,100,600));
const isoFor=(ambient,f,t,offset=0,nd=0)=>100*finite(f,.7,64)**2*finite(t,.25,32000)*2**(finite(offset,-10,10)+finite(nd,0,20)-finite(ambient,-15,30));
const mired=(from,to)=>1e6/finite(to,1000,40000)-1e6/finite(from,1000,40000);
const loss=p=>-Math.log2(finite(p,.001,100)/100);
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const srgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
function sample(bytes){if(!bytes||bytes.length<64||bytes.length%4)throw Error('灰卡样本不足');let rgb=[0,0,0],n=0,clipped=0;for(let i=0;i<bytes.length;i+=4){if(bytes[i+3]<250)continue;n++;if([0,1,2].some(j=>bytes[i+j]<8||bytes[i+j]>247))clipped++;for(let j=0;j<3;j++)rgb[j]+=linear(bytes[i+j]/255)}if(n<16||clipped/n>.05)throw Error('样本过暗、溢出或透明，重新取样');rgb=rgb.map(v=>v/n);let mean=(rgb[0]+rgb[1]+rgb[2])/3,gain=rgb.map(v=>mean/v);if(gain.some(v=>v<.25||v>4))throw Error('偏色过强或非中性目标，请重新取样');return {rgb,gain,clipped:clipped/n,n,spread:(Math.max(...rgb)-Math.min(...rgb))/mean}}
function correct(bytes,gains){if(!Array.isArray(gains)||gains.length!==3)throw Error('增益无效');gains.forEach(v=>finite(v,.25,4));let out=new Uint8ClampedArray(bytes),clipped=0,n=0;for(let i=0;i<out.length;i+=4){if(!out[i+3])continue;n++;let vals=gains.map((g,j)=>linear(bytes[i+j]/255)*g);if(vals.some(v=>v>1))clipped++;vals.forEach((v,j)=>out[i+j]=255*srgb(Math.max(0,Math.min(1,v))))}return {bytes:out,clipped:n?clipped/n:0}}
// Bounded TIFF/EXIF parser, metadata only. No maker-note interpretation or RAW demosaicing.
function metadata(buffer){const b=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer),d=new DataView(b.buffer,b.byteOffset,b.byteLength);let base=0,end=b.length,container='TIFF';const need=(p,n)=>{if(!Number.isSafeInteger(p)||p<0||n<0||p+n>end)throw Error('元数据截断或超出读取范围')};if(b[0]===255&&b[1]===216){container='JPEG';let p=2,found=false;while(p+4<=end&&b[p]===255){let marker=b[p+1];if(marker===218||marker===217)break;let len=d.getUint16(p+2);if(len<2||p+2+len>end)break;if(marker===225&&len>=8&&String.fromCharCode(...b.slice(p+4,p+10))==='Exif\0\0'){base=p+10;end=p+2+len;found=true;break}p+=2+len}if(!found)return {container,metadata:false}}need(base,8);let le=b[base]===73&&b[base+1]===73;if(!le&&!(b[base]===77&&b[base+1]===77))throw Error('不是支持的 JPEG EXIF 或 TIFF/RAW 元数据');const u16=p=>{need(p,2);return d.getUint16(p,le)},u32=p=>{need(p,4);return d.getUint32(p,le)},s32=p=>{need(p,4);return d.getInt32(p,le)};if(u16(base+2)!==42)throw Error('非标准 TIFF 头；该 RAW 格式尚未支持');let result={container,metadata:true},tags={271:'make',272:'model',33434:'time',33437:'f',34855:'iso',37380:'bias',37385:'flash',37386:'focal',41987:'whiteBalance',50706:'dngVersion',50728:'asShotNeutral',50729:'asShotWhiteXY',50778:'calibrationIlluminant1',50779:'calibrationIlluminant2'},seen=new Set(),queue=[u32(base+4)];while(queue.length&&seen.size<16){let rel=queue.shift();if(!rel||seen.has(rel))continue;seen.add(rel);let p=base+rel,n=u16(p);if(n>2048)throw Error('IFD 条目过多');need(p+2,n*12+4);for(let i=0;i<n;i++){let a=p+2+i*12,tag=u16(a),type=u16(a+2),count=u32(a+4),size={1:1,2:1,3:2,4:4,5:8,9:4,10:8}[type];if(tag===34665&&type===4&&count===1){queue.push(u32(a+8));continue}if(!tags[tag]||!size||!count||count>512)continue;let pos=count*size<=4?a+8:base+u32(a+8);need(pos,count*size);let vals=[];for(let j=0;j<count;j++){let x=pos+j*size,v;if(type===1||type===2)v=b[x];else if(type===3)v=u16(x);else if(type===4)v=u32(x);else if(type===9)v=s32(x);else{let den=type===5?u32(x+4):s32(x+4);v=den?(type===5?u32(x):s32(x))/den:null}vals.push(v)}result[tags[tag]]=type===2?String.fromCharCode(...vals).replace(/\0.*$/,'').slice(0,160):count===1?vals[0]:vals} }if(result.dngVersion)result.container='DNG';return result}
const styles=[['极暗调',-3],['经典暗调',-2],['CG暗调',-1.5],['灰调',-.7],['自然场照',0],['通透亮调',.7],['高亮调',1]];
function record(r){if(!r||typeof r.id!=='string'||!/^pf115-[\w-]{8,100}$/.test(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>120||!['meter','incident','reference'].includes(r.source))throw Error('现场档案无效');let gains=r.gains??null;if(gains!==null){if(!Array.isArray(gains)||gains.length!==3)throw Error('增益格式无效');gains=gains.map(v=>finite(v,.25,4))}return {id:r.id,name:r.name,source:r.source,ev:finite(r.ev,-15,30),kelvin:opt(r.kelvin,1000,40000),tint:opt(r.tint,-150,150),gains,created:finite(r.created,0,9e15)}}
function portable(v){if(v===undefined)return {version:1,records:[]};if(v?.version!==1||!Array.isArray(v.records)||v.records.length>100)throw Error('环境档案备份无效');let records=v.records.map(record);if(new Set(records.map(r=>r.id)).size!==records.length)throw Error('重复现场档案');return {version:1,records,...(v.colorArchives===undefined?{}:{colorArchives:root.PF119Color.records(v.colorArchives)})}}
function merge(a,b){a=portable(a);b=portable(b);let m=new Map(a.records.map(r=>[r.id,r]));for(let r of b.records){if(m.has(r.id)&&JSON.stringify(m.get(r.id))!==JSON.stringify(r))throw Error('环境档案同ID冲突');m.set(r.id,r)}return portable({version:1,records:[...m.values()],...(a.colorArchives===undefined&&b.colorArchives===undefined?{}:{colorArchives:root.PF119Color.merge(a.colorArchives,b.colorArchives)})})}
const api={ev,luxEV,isoFor,mired,loss,sample,correct,metadata,styles,record,portable,merge};root.PF115=Object.freeze(api);if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);

/* V1.1.8: bounded CFA sensor inspection, measured gel comparison, display-space chart calibration. */
(function(root){'use strict';
const finite=(x,a,b)=>{if(typeof x!=='number'||!Number.isFinite(x)||x<a||x>b)throw Error('校准数值无效');return x};
const triplet=(x,a=0,b=1)=>{if(!Array.isArray(x)||x.length!==3)throw Error('需三个通道');return x.map(v=>finite(v,a,b))};
const lin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4, enc=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
function neutral(rgb){let [r,g,b]=triplet(rgb,1e-6,1),m=(r+g+b)/3;return {spread:(Math.max(r,g,b)-Math.min(r,g,b))/m,green:Math.log2(g/Math.sqrt(r*b)),rg:Math.log2(r/g),bg:Math.log2(b/g)}}
function retest(before,after){let a=neutral(before),b=neutral(after);return {before:a,after:b,improvement:a.spread-b.spread,brightnessEV:Math.log2(after.reduce((x,y)=>x+y)/before.reduce((x,y)=>x+y))}}
function gel(from,to,greenDelta,rows){let shift=root.PF115.mired(from,to);finite(greenDelta,-4,4);if(!Array.isArray(rows)||rows.length>100)throw Error('色片档案最多100条');return rows.map(r=>{if(!r||typeof r.name!=='string'||!r.name.trim()||r.name.length>120)throw Error('色片名称无效');let m=finite(r.mired,-1000,1000),g=finite(r.green,-4,4),t=finite(r.trans,.01,100);let residual=shift-m,greenResidual=greenDelta-g;return {name:r.name,mired:m,green:g,trans:t,residual,greenResidual,loss:root.PF115.loss(t),score:Math.hypot(residual/20,greenResidual/.1)}}).sort((a,b)=>a.score-b.score||a.loss-b.loss).slice(0,5)}
function solve(A,b){A=A.map((r,i)=>[...r,b[i]]);for(let i=0;i<3;i++){let p=i;for(let j=i+1;j<3;j++)if(Math.abs(A[j][i])>Math.abs(A[p][i]))p=j;[A[i],A[p]]=[A[p],A[i]];let d=A[i][i];if(Math.abs(d)<1e-7)throw Error('色块颜色跨度不足');for(let k=i;k<4;k++)A[i][k]/=d;for(let j=0;j<3;j++)if(j!==i){let q=A[j][i];for(let k=i;k<4;k++)A[j][k]-=q*A[i][k]}}return A.map(r=>r[3])}
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), apply=(m,x)=>m.map(r=>dot(r,x));
function chart(pairs){if(!Array.isArray(pairs)||pairs.length<8||pairs.length>48)throw Error('至少8个、最多48个已知色块');let p=pairs.map(x=>({input:triplet(x.input,0,1),target:triplet(x.target,0,1)}));if(new Set(p.map(x=>x.target.join(','))).size<8)throw Error('至少8种不同参考色');function fit(rows){let A=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>rows.reduce((s,r)=>s+r.input[i]*r.input[j],0)));return [0,1,2].map(k=>solve(A,[0,1,2].map(i=>rows.reduce((s,r)=>s+r.input[i]*r.target[k],0))))}let e0=0,e1=0;for(let i=0;i<p.length;i++){let m=fit(p.filter((_,j)=>j!==i)),r=p[i];for(let k=0;k<3;k++){e0+=(r.input[k]-r.target[k])**2;e1+=(apply(m,r.input)[k]-r.target[k])**2}}let matrix=fit(p),before=Math.sqrt(e0/(p.length*3)),after=Math.sqrt(e1/(p.length*3));return {matrix,before,after,accepted:after<before*.95&&matrix.flat().every(x=>Math.abs(x)<=4),count:p.length}}
function preview(bytes,m){if(!Array.isArray(m)||m.length!==3)throw Error('矩阵无效');m=m.map(r=>triplet(r,-4,4));let out=new Uint8ClampedArray(bytes),clip=0,n=0;for(let i=0;i<out.length;i+=4){if(!out[i+3])continue;let v=apply(m,[0,1,2].map(k=>lin(bytes[i+k]/255)));n++;if(v.some(x=>x<0||x>1))clip++;v.forEach((x,k)=>out[i+k]=255*enc(Math.max(0,Math.min(1,x))))}return {bytes:out,clipped:n?clip/n:0}}
// Deliberately limited to uncompressed, 16-bit, rectangular RGB Bayer DNG strips. Never guess unsupported layout.
function raw(buffer,options=null){let b=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);if(b.length>128*1024**2||b.length<8)throw Error('RAW大小超限');let d=new DataView(b.buffer,b.byteOffset,b.byteLength),le=b[0]===73&&b[1]===73;const need=(p,n)=>{if(!Number.isSafeInteger(p)||!Number.isSafeInteger(n)||p<0||n<0||p+n>b.length)throw Error('RAW数据越界')},u16=p=>{need(p,2);return d.getUint16(p,le)},u32=p=>{need(p,4);return d.getUint32(p,le)};if((!le&&!(b[0]===77&&b[1]===77))||u16(2)!==42)throw Error('仅支持标准TIFF型DNG');let seen=new Set(),q=[u32(4)],rows=[],primary=null,isDng=false,metadataRanges=[[0,8]];while(q.length){let p=q.shift();if(!p||seen.has(p))continue;if(seen.size>=16)throw Error('IFD过多');seen.add(p);let n=u16(p);if(n>2048)throw Error('IFD过大');need(p+2,n*12+4);metadataRanges.push([p,p+2+n*12+4]);let t=new Map();for(let i=0;i<n;i++){let a=p+2+i*12,tag=u16(a),type=u16(a+2),cnt=u32(a+4);if(t.has(tag))throw Error('重复RAW标签');let bytes=({1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8,11:4,12:8,13:4}[type]||0)*cnt;if(bytes>4){let off=u32(a+8);need(off,bytes);metadataRanges.push([off,off+bytes])}t.set(tag,{a,type,cnt})}function get(tag){let r=t.get(tag);if(!r)return [];let size={1:1,3:2,4:4,5:8,13:4}[r.type]||([50715,50716,50721,50722,50723,50724,50964,50965].includes(tag)&&r.type===10?8:0);if(!size||!r.cnt||r.cnt>65536)throw Error('不支持的RAW标签类型');let x=r.cnt*size<=4?r.a+8:u32(r.a+8);need(x,r.cnt*size);return Array.from({length:r.cnt},(_,i)=>{let p=x+i*size;return r.type===1?b[p]:r.type===3?u16(p):r.type===5?u32(p)/u32(p+4):r.type===10?d.getInt32(p,le)/d.getInt32(p+4,le):u32(p)})}if(primary===null)primary={t,get};let v=get(50706);if(v.length===4&&v[0]===1)isDng=true;let children=get(330);if(children.length>16||q.length+children.length>32)throw Error("IFD引用过多");q.push(...children,u32(p+2+n*12));if(get(262)[0]===32803)rows.push({t,get})}if(!isDng||rows.length!==1)throw Error('需要唯一的DNG CFA原始图层');let {t,get}=rows[0],one=(tag,def)=>{let a=get(tag);if(!a.length)return def;if(a.length!==1)throw Error('RAW单值标签无效');return a[0]},w=one(256),h=one(257),rp=one(278,h),pat=get(33422),dim=get(33421),planes=get(50710);if(!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w%2||h%2||w*h>32e6||one(258)!==16||one(259,1)!==1||one(277,1)!==1||one(284,1)!==1||one(339,1)!==1||one(50711,1)!==1||one(317,1)!==1||one(266,1)!==1||one(50975,1)!==1||(t.has(50974)&&get(50974).join()!=='1,1')||dim.join()!=='2,2'||pat.length!==4||!['0,1,1,2','1,0,2,1','1,2,0,1','2,1,1,0'].includes(pat.join())||(planes.length&&planes.join()!=='0,1,2')||!Number.isInteger(rp)||rp<1||[322,323,324,325,50830,51008,51009,51022].some(k=>t.has(k)))throw Error('不支持的CFA布局、压缩、校正或尺寸');const sensorWidth=w,sensorHeight=h,bd=get(50713),blackDim=bd.length?bd:[1,1],blackLevels=t.has(50714)?get(50714):[0],white=one(50717);
if(!['1,1','2,2'].includes(blackDim.join())||blackLevels.length!==blackDim[0]*blackDim[1]||!Number.isFinite(white)||white>65535||blackLevels.some(v=>!Number.isFinite(v)||v<0||v>=white))throw Error('黑白电平无效（仅支持1×1或2×2重复黑电平）');
const active=t.has(50829)?get(50829):[0,0,h,w];
if(active.length!==4||active.some(v=>!Number.isInteger(v))||active[0]<0||active[1]<0||active[2]>h||active[3]>w||active[2]-active[0]<2||active[3]-active[1]<2)throw Error('ActiveArea有效区域无效');
// RC6: these three correction tags belong to the Raw IFD. Keep old per-site scale for
// old files by default; corrected files always use a common DNG sample-plane scale.
const activeW=active[3]-active[1],activeH=active[2]-active[0];
const correctionTag=(tag,type,count)=>{if(!t.has(tag))return null;const entry=t.get(tag);if(entry.type!==type||!entry.cnt||entry.cnt>65536||(count!==null&&entry.cnt!==count))throw Error('RAW校正标签类型或数量无效: '+tag);return get(tag)};
const lut=correctionTag(50712,3,null),deltaH=correctionTag(50715,10,activeW),deltaV=correctionTag(50716,10,activeH);
if(lut&&(lut.length<2||lut.some((v,i)=>i>0&&v<lut[i-1])||lut[lut.length-1]<white))throw Error('RAW线性化表无效或不覆盖白电平');
if([deltaH,deltaV].some(a=>a&&a.some(v=>!Number.isFinite(v)||Math.abs(v)>65535)))throw Error('RAW行列黑电平增量无效');
if(options?.useStandardScale!==undefined&&typeof options.useStandardScale!=='boolean')throw Error('RAW归一化模式无效');
const standardScale=Boolean(lut||deltaH||deltaV||options?.useStandardScale);
// Find extrema within each repeat phase, including all-negative delta tables.
// O(width+height), not another full image pass.
const extrema=(a,period)=>{const min=Array(period).fill(a?Infinity:0),max=Array(period).fill(a?-Infinity:0);if(a)for(let i=0;i<a.length;i++){const k=i%period;min[k]=Math.min(min[k],a[i]);max[k]=Math.max(max[k],a[i])}return {min,max}};
const eh=extrema(deltaH,blackDim[1]),ev=extrema(deltaV,blackDim[0]);let minBlack=Infinity,maxBlack=-Infinity;
for(let y=0;y<blackDim[0];y++)for(let x=0;x<blackDim[1];x++){const v=blackLevels[y*blackDim[1]+x];minBlack=Math.min(minBlack,v+eh.min[x]+ev.min[y]);maxBlack=Math.max(maxBlack,v+eh.max[x]+ev.max[y])}
if(!Number.isFinite(minBlack)||!Number.isFinite(maxBlack)||minBlack<0||maxBlack>=white)throw Error('RAW校正后黑电平超出支持范围');
const blackAt=(x,y)=>blackLevels[(y%blackDim[0])*blackDim[1]+x%blackDim[1]]+(deltaH?deltaH[x]:0)+(deltaV?deltaV[y]:0),black=blackLevels.length===1&&!deltaH&&!deltaV?blackLevels[0]:null;
const normalize=(v,level)=>Math.max(0,Math.min(1,(v-level)/(white-(standardScale?maxBlack:level))));
const shared=tag=>primary.t.has(tag)?primary.get(tag):get(tag),ori=shared(274),orientation=ori.length?ori[0]:1;
if((ori.length&&ori.length!==1)||!Number.isInteger(orientation)||orientation<1||orientation>8)throw Error('DNG方向无效');
const neutral=shared(50728),suggested=neutral.length===3&&neutral.every(v=>Number.isFinite(v)&&v>0)?neutral.map(v=>neutral[1]/v):null,asShotGains=suggested&&suggested.every(v=>Number.isFinite(v)&&v>=.125&&v<=8)?suggested:null;const profile=options?.useDngMatrix===true?dngProfile(primary,rows[0],shared,neutral,asShotGains,options):null;let offsets=get(273),counts=get(279);if(offsets.length!==Math.ceil(h/rp)||counts.length!==offsets.length)throw Error('条带数量错误');let ranges=[];for(let i=0;i<offsets.length;i++){let n=Math.min(rp,h-i*rp)*w*2;if(counts[i]!==n)throw Error('条带长度不符');need(offsets[i],n);ranges.push([offsets[i],offsets[i]+n])}ranges.sort((a,b)=>a[0]-b[0]);if(ranges.some((r,i)=>i&&r[0]<ranges[i-1][1]))throw Error('条带重叠');const sortedMeta=metadataRanges.sort((a,b)=>a[0]-b[0]);let mi=0;for(const [start,end] of ranges){while(mi<sortedMeta.length&&sortedMeta[mi][1]<=start)mi++;if(mi<sortedMeta.length&&sortedMeta[mi][0]<end)throw Error("RAW条带与元数据重叠")}let read=(x,y)=>{const sy=y+active[0],sx=x+active[1];const v=u16(offsets[Math.floor(sy/rp)]+((sy%rp)*sensorWidth+sx)*2);return lut?lut[Math.min(v,lut.length-1)]:v};w=active[3]-active[1];h=active[2]-active[0];let sum=[0,0,0],num=[0,0,0],sat=[0,0,0],under=[0,0,0],refClip=[0,0,0],hist=Array.from({length:3},()=>new Uint32Array(256));for(let y=0;y<h;y++)for(let x=0;x<w;x++){let k=pat[(y%2)*2+x%2],v=read(x,y);num[k]++;sat[k]+=Number(v>=white);const level=blackAt(x,y);under[k]+=Number(v<=level);let normalized=normalize(v,level);refClip[k]+=Number(normalized>=1);sum[k]+=normalized;hist[k][Math.floor(normalized*255)]++}const quantile=(h,n,q)=>{let count=0;for(let i=0;i<256;i++){count+=h[i];if(count>=Math.ceil(n*q))return Math.min(1,(i+1)/255)}return 1};let p99Upper=hist.map((h,i)=>quantile(h,num[i],.99));return { ...(options===null?{}:{preview:rawPreview(read,w,h,pat,blackAt,normalize,options,orientation,asShotGains,profile)}),width:w,height:h,sensorWidth,sensorHeight,activeArea:active,orientation,orientationPresent:ori.length>0,black,blackLevels,blackDim,white,correction:{linearizationEntries:lut?lut.length:0,deltaColumns:deltaH?deltaH.length:0,deltaRows:deltaV?deltaV.length:0,minBlack,maxBlack,normalization:standardScale?'dng-common-scale':'legacy-per-site',referenceScale:standardScale?1/(white-maxBlack):null},referenceClipped:refClip.map((v,i)=>v/num[i]),asShotGains,p99Upper,headroomEV:p99Upper.map(v=>v===1?0:-Math.log2(v)),histogram:hist.map(h=>Array.from(h)),mean:sum.map((x,i)=>x/num[i]),saturated:sat.map((x,i)=>x/num[i]),belowBlack:under.map((x,i)=>x/num[i]),count:num,notice:'ActiveArea传感器CFA通道统计（不含外部边缘）；非成片、非色温、直方图为256档，P99及余量为归一化参考值的保守近似；saturated为线性化后白电平比例，referenceClipped为归一化到1的比例；未做去马赛克/色彩空间转换'} }

// RC5: one embedded ColorMatrix1, no ForwardMatrix or multi-illuminant interpolation.
// XYZtoCamera = AnalogBalance * ColorMatrix1 (individual calibration must be identity).
// Estimate capture white from AsShotNeutral, adapt to D65 and compose with inverse WB
// so the existing white-balanced preview pipeline does not apply WB twice.
function dngProfile(primary,raw,shared,neutral,gains,options){
 const has=k=>primary.t.has(k)||raw.t.has(k),type=k=>(primary.t.get(k)||raw.t.get(k))?.type;
 if(options.useExtendedDngProfile===true)return extendedDngProfile(primary,raw,shared,neutral,gains,options);
 if([50722,50724,50725,50726,50779,50964,50965,52529,52530,52531,52532,52533,52534,52535,52538].some(has))throw Error('内嵌矩阵模式暂不支持多光源、ForwardMatrix或第三组校准');
 if(!has(50721)||type(50721)!==10||!has(50778)||type(50778)!==3)throw Error('需要有效的单光源 ColorMatrix1 / CalibrationIlluminant1');
 const light=shared(50778);if(light.length!==1||![1,2,3,4,9,10,11,12,13,14,15,17,18,19,20,21,22,23,24].includes(light[0]))throw Error('不支持的标定光源');
 if(!gains||type(50728)!==5||has(50729))throw Error('内嵌矩阵模式需要唯一有效的AsShotNeutral');
 const cm=shared(50721),cc=shared(50723),ab=has(50727)?shared(50727):[1,1,1];
 if(has(50723)&&(type(50723)!==10||cc.length!==9||cc.some((v,i)=>v!==(i%4===0?1:0))))throw Error('暂不支持非单位CameraCalibration1');
 if(has(50727)&&type(50727)!==5)throw Error('AnalogBalance类型无效');
 return singleColorMatrix(cm,ab,neutral,gains,light[0]);
}
// RC7: explicit reciprocal-temperature interpolation (no inferred/measured CCT).
// Identity individual camera calibration only. ForwardMatrix maps white-balanced
// reference-camera RGB into XYZ D50. With identity calibration, diagonal AB
// cancels in the reference-neutral scaling after AsShotNeutral WB.
// RC8: Robertson (1968) isotemperature line data, CIE 1960 UCS.
// Data reference: https://colour.readthedocs.io/en/v0.4.7/_modules/colour/temperature/robertson1968.html
// Includes the published correction to u at 325 mired. Limited interval intentionally.
const rc8IsoLines=[[80,.18740,.28668,-.40955],[90,.18880,.28997,-.44278],[100,.19032,.29326,-.47888],[125,.19462,.30141,-.58204],[150,.19962,.30921,-.70471],[175,.20525,.31647,-.84901],[200,.21142,.32312,-1.0182],[225,.21807,.32909,-1.2168],[250,.22511,.33439,-1.4512],[275,.23247,.33904,-1.7298],[300,.24010,.34308,-2.0637],[325,.24792,.34655,-2.4681],[350,.25591,.34951,-2.9641],[375,.26400,.35200,-3.5814],[400,.27218,.35407,-4.3633],[425,.28039,.35577,-5.3762],[450,.28863,.35714,-6.7262],[475,.29685,.35823,-8.5955],[500,.30505,.35907,-11.324],[525,.31320,.35968,-15.628],[550,.32129,.36011,-23.325]];
function estimateWhiteCCT(xy){
 if(!Array.isArray(xy)||xy.length!==2||xy.some(v=>!Number.isFinite(v)||v<=0)||xy[0]+xy[1]>=1)throw Error('自动色温白点无效');
 const [x,y]=xy,den=1.5-x+6*y,u=2*x/den,v=3*y/den;
 const dist=([r,a,b,s])=>((v-b)-(u-a)*s)/Math.hypot(1,s);
 for(let i=1;i<rc8IsoLines.length;i++){
  const a=rc8IsoLines[i-1],b=rc8IsoLines[i],da=dist(a),db=dist(b);
  if(da>=0&&db<=0&&da-db>0){const f=da/(da-db),lerp=j=>a[j]+f*(b[j]-a[j]),t=1e6/lerp(0),offset=Math.hypot(u-lerp(1),v-lerp(2));if(!Number.isFinite(t)||offset>.025)throw Error('自动色温白点偏离黑体轨迹，改用手动参考色温');return {temperatureK:t,uvDistance:offset};}
 }
 throw Error('自动色温超出支持范围，改用手动参考色温');
}
function extendedDngProfile(primary,raw,shared,neutral,gains,options){
 const has=k=>primary.t.has(k)||raw.t.has(k),type=k=>(primary.t.get(k)||raw.t.get(k))?.type;
 const read=(k,t,n)=>{if(!has(k)||type(k)!==t)throw Error('扩展DNG标签类型或缺失: '+k);const a=shared(k);if(a.length!==n||a.some(v=>!Number.isFinite(v)))throw Error('扩展DNG标签数值或数量无效: '+k);return a};
 if([50725,50726,52529,52530,52531,52532,52533,52534,52535,52538].some(has))throw Error('不支持第三组校准或ReductionMatrix');
 if(!gains||type(50728)!==5||has(50729))throw Error('扩展DNG模式需要唯一有效的AsShotNeutral');
 for(const k of [50723,50724])if(has(k)&&read(k,10,9).some((v,i)=>v!==(i%4===0?1:0)))throw Error('不支持非单位CameraCalibration');
 const ab=has(50727)?read(50727,5,3):[1,1,1],cm1=read(50721,10,9),l1=read(50778,3,1)[0],dual=has(50722)||has(50779),temps={17:2850,20:5500,21:6500,22:7500,23:5000};
 if(![1,2,3,4,9,10,11,12,13,14,15,17,18,19,20,21,22,23,24].includes(l1))throw Error('不支持的标定光源');
 const f1=has(50964)?read(50964,10,9):null,f2=has(50965)?read(50965,10,9):null;
 if(options.useAutoDngTemperature&&!dual)throw Error('自动参考色温需要双光源配置');
 if(!dual&&(f2||has(50724)))throw Error('缺少第二组色彩校准');
 if(!dual&&!f1)return singleColorMatrix(cm1,ab,neutral,gains,l1);
 // Validate endpoint matrices even when interpolation clamps to the other endpoint.
 const validateCM=m=>{if(m.some(v=>Math.abs(v)>16))throw Error('色彩矩阵超限');const [a,b,c,d,e,f,g,h,i]=m;if(Math.abs(a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g))<1e-9)throw Error('色彩矩阵不可逆')};
 validateCM(cm1);
 const d50=[.3457/.3585,1,(1-.3457-.3585)/.3585];
 const validateFM=m=>{if(!m)return;validateCM(m);for(let i=0;i<3;i++)if(Math.abs(m.slice(i*3,i*3+3).reduce((a,b)=>a+b,0)-d50[i])>.005)throw Error('ForwardMatrix未映射中性白至D50')};
 validateFM(f1);validateFM(f2);
 let cm=cm1,fm=f1,w=1,l2=null,t=null,solver=null;
 if(dual){const cm2=read(50722,10,9);validateCM(cm2);l2=read(50779,3,1)[0];if(!temps[l1]||!temps[l2]||temps[l1]===temps[l2])throw Error('双光源仅支持不同的A/D50/D55/D65/D75');if(Boolean(f1)!==Boolean(f2))throw Error('双光源需要成对ForwardMatrix或均不提供');const weight=t=>Math.max(0,Math.min(1,(1/t-1/temps[l2])/(1/temps[l1]-1/temps[l2]))),mix=(a,b,w)=>a.map((v,i)=>w*v+(1-w)*b[i]);
  if(options.useAutoDngTemperature===true){
   // Solve w = weight(CCT(xy(inverse(AB*CM(w))*neutral))) by bounded bisection.
   // No extrapolation or unverified fallback: final residual must pass.
   const evaluate=w=>{const p=singleColorMatrix(mix(cm1,cm2,w),ab,neutral,gains,l1),e=estimateWhiteCCT(p.sourceWhiteXY);return {...e,residual:weight(e.temperatureK)-w}};
   let lo=0,hi=1,e=null,iterations=0;
   for(let i=0;i<40;i++){iterations=i+1;w=(lo+hi)/2;e=evaluate(w);if(Math.abs(e.residual)<=1e-8)break;if(e.residual>0)lo=w;else hi=w;}
   if(!e||Math.abs(e.residual)>1e-8||e.temperatureK<2000||e.temperatureK>10000)throw Error('自动参考色温未收敛或超出2000–10000 K，改用手动参考色温');
   t=e.temperatureK;w=weight(t);const final=evaluate(w);if(Math.abs(final.residual)>1e-7||final.temperatureK<2000||final.temperatureK>10000)throw Error('自动白点复核失败，改用手动参考色温');
   solver={iterations,residual:Math.abs(final.residual),uvDistance:final.uvDistance,estimatedTemperatureK:final.temperatureK};
  }else{t=options.dngTemperature;if(typeof t!=='number'||!Number.isFinite(t)||t<1000||t>40000)throw Error('请输入1000–40000 K参考色温');w=weight(t);}
  cm=mix(cm1,cm2,w);fm=f1?mix(f1,f2,w):null;}
 const result=singleColorMatrix(cm,ab,neutral,gains,l1,fm);
 return {...result,method:fm?(dual?'dual-ForwardMatrix-D50-D65':'single-ForwardMatrix-D50-D65'):'dual-ColorMatrix-Bradford-D65',calibrationIlluminants:dual?[l1,l2]:[l1],referenceTemperatureK:t,calibrationTemperaturesK:dual?[temps[l1],temps[l2]]:null,weightFirst:w,temperatureSource:dual?(solver?'estimated-camera-neutral':'user-input'):null,...(solver?{autoTemperatureSolver:solver}:{})};
}
function singleColorMatrix(cm,ab,neutral,gains,illuminant,forward=null){
 const checked=(v,n,lo,hi)=>Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi);
 if(!checked(cm,9,-16,16)||!checked(ab,3,.125,8)||!checked(neutral,3,1e-9,1e9)||!checked(gains,3,.125,8))throw Error('DNG内嵌矩阵或白平衡无效');
 if(gains.some((x,i)=>Math.abs(x-neutral[1]/neutral[i])>1e-9))throw Error('内嵌矩阵白平衡不一致');
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),mv=(m,v)=>m.map(r=>dot(r,v)),mm=(a,b)=>a.map(r=>b[0].map((_,j)=>dot(r,b.map(x=>x[j])))),diag=v=>v.map((x,i)=>v.map((_,j)=>i===j?x:0));
 const inv=m=>{const [[a,b,c],[d,e,f],[g,h,i]]=m,adj=[[e*i-f*h,c*h-b*i,b*f-c*e],[f*g-d*i,a*i-c*g,c*d-a*f],[d*h-e*g,b*g-a*h,a*e-b*d]],det=a*adj[0][0]+b*adj[1][0]+c*adj[2][0];if(!Number.isFinite(det)||Math.abs(det)<1e-9)throw Error('DNG色彩矩阵不可逆');let out=adj.map(r=>r.map(x=>x/det)),norm=x=>Math.max(...x.map(r=>r.reduce((s,v)=>s+Math.abs(v),0)));if(norm(m)*norm(out)>1e4)throw Error('DNG色彩矩阵病态');return out};
 const xyzToCam=mm(diag(ab),[cm.slice(0,3),cm.slice(3,6),cm.slice(6,9)]),camToXYZ=inv(xyzToCam),white=mv(camToXYZ,neutral.map(v=>v/neutral[1]));
 if(white.some(v=>!Number.isFinite(v)||v<=1e-8))throw Error('DNG推导白点无效');
 const sourceWhite=white.map(v=>v/white[1]),sum=sourceWhite.reduce((a,b)=>a+b,0),xy=[sourceWhite[0]/sum,1/sum];
 if(xy.some(v=>v<.05||v>.8)||xy[0]+xy[1]>=.99)throw Error('DNG推导白点超出支持范围');
 const bradford=[[.8951,.2664,-.1614],[-.7502,1.7135,.0367],[.0389,-.0685,1.0296]],d65=[.3127/.329,1,(1-.3127-.329)/.329],src=mv(bradford,sourceWhite),dst=mv(bradford,d65),ratios=dst.map((v,i)=>v/src[i]);
 if(!checked(ratios,3,.125,8))throw Error('DNG白点适配超限');
 const adapt=mm(mm(inv(bradford),diag(ratios)),bradford),xyzToRGB=[[3.2409699419,-1.5373831776,-.4986107603],[-.9692436363,1.8759675015,.0415550574],[.0556300797,-.2039769589,1.0569715142]];
 let matrix=mm(mm(mm(xyzToRGB,adapt),camToXYZ),diag(gains.map(v=>1/v/white[1])));
 if(forward!==null){const d50=[.3457/.3585,1,(1-.3457-.3585)/.3585],source=mv(bradford,d50),cat=mm(mm(inv(bradford),diag(dst.map((v,i)=>v/source[i]))),bradford),f=[forward.slice(0,3),forward.slice(3,6),forward.slice(6,9)];inv(f);const normalized=f.map((r,i)=>r.map(v=>v*d50[i]/r.reduce((a,b)=>a+b,0)));matrix=mm(mm(xyzToRGB,cat),normalized);}

 if(matrix.flat().some(v=>!Number.isFinite(v)||Math.abs(v)>8))throw Error('DNG转换矩阵超限');
 if(mv(matrix,[1,1,1]).some(v=>Math.abs(v-1)>1e-6))throw Error('DNG转换白点校验失败');
 return {matrix,sourceWhiteXY:xy,calibrationIlluminant:illuminant,analogBalance:ab.slice(),method:'single-ColorMatrix1-Bradford-D65',calibrated:false};
}
// RC3: bounded sampled bilinear demosaic, explicit camera-space gains and optional user matrix.
function rawPreview(read,w,h,pat,blackAt,normalize,options,orientation,asShotGains,profile){
 const {maxSide=640,gains:manualGains=[1,1,1],ev=0,matrix:userMatrix=null,useAsShot=false,applyOrientation=true,useDngMatrix=false}=options;
 if(options.useAutoDngTemperature!==undefined&&(typeof options.useAutoDngTemperature!=='boolean'||(options.useAutoDngTemperature&&(!options.useExtendedDngProfile||!useDngMatrix))))throw Error('自动参考色温须启用内嵌及扩展矩阵');
 if(options.useExtendedDngProfile!==undefined&&(typeof options.useExtendedDngProfile!=='boolean'||(options.useExtendedDngProfile&&!useDngMatrix)))throw Error('扩展DNG模式须启用内嵌矩阵');
 if(typeof useDngMatrix!=='boolean'||(useDngMatrix&&(!useAsShot||userMatrix!==null||!profile)))throw Error('内嵌矩阵模式必须使用拍摄时白平衡，不能叠加用户矩阵');
 const matrix=useDngMatrix?profile.matrix:userMatrix;
 if(typeof useAsShot!=='boolean'||typeof applyOrientation!=='boolean')throw Error('RAW预览模式无效');
 if(useAsShot&&!asShotGains)throw Error('文件没有可用的AsShotNeutral白平衡（或增益超限）');
 const gains=useAsShot?asShotGains:manualGains;
 if(!Number.isInteger(maxSide)||maxSide<16||maxSide>1024||!Array.isArray(gains)||gains.length!==3||gains.some(x=>!Number.isFinite(x)||x<.125||x>8)||!Number.isFinite(ev)||Math.abs(ev)>5)throw Error('RAW预览参数超限');
 if(matrix!==null){if(!Array.isArray(matrix)||matrix.length!==3||matrix.some(r=>!Array.isArray(r)||r.length!==3||r.some(x=>!Number.isFinite(x)||Math.abs(x)>8)))throw Error('需有效的3×3相机RGB到线性sRGB矩阵');const [a,b,c]=matrix,det=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]);if(Math.abs(det)<1e-6)throw Error('色彩矩阵不可逆');}
 const scale=Math.min(1,maxSide/Math.max(w,h)),width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale)),pixels=new Uint8ClampedArray(width*height*4),exposure=2**ev;
 const encode=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));let clipped=0,negative=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const sx=Math.min(w-1,Math.floor((x+.5)*w/width)),sy=Math.min(h-1,Math.floor((y+.5)*h/height)),center=pat[(sy%2)*2+sx%2],sum=[0,0,0],n=[0,0,0];
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){let xx=sx+dx,yy=sy+dy;if(xx<0||xx>=w||yy<0||yy>=h)continue;let k=pat[(yy%2)*2+xx%2];if(k===center&&(dx||dy))continue;if(center!==1&&k===1&&dx&&dy)continue;const level=blackAt(xx,yy);sum[k]+=normalize(read(xx,yy),level);n[k]++;}
  let rgb=sum.map((v,k)=>v/n[k]*gains[k]*exposure);if(matrix)rgb=matrix.map(r=>r.reduce((a,b,k)=>a+b*rgb[k],0));
  if(rgb.some(v=>v>1))clipped++;if(rgb.some(v=>v<0))negative++;const i=(y*width+x)*4;for(let k=0;k<3;k++)pixels[i+k]=encode(Math.max(0,Math.min(1,rgb[k])));pixels[i+3]=255;
 }
 const o=applyOrientation?orientation:1,ow=o>=5?height:width,oh=o>=5?width:height,out=o===1?pixels:new Uint8ClampedArray(pixels.length);
 if(o!==1)for(let y=0;y<height;y++)for(let x=0;x<width;x++){const [dx,dy]=o===2?[width-1-x,y]:o===3?[width-1-x,height-1-y]:o===4?[x,height-1-y]:o===5?[y,x]:o===6?[height-1-y,x]:o===7?[height-1-y,width-1-x]:[y,width-1-x];out.set(pixels.subarray((y*width+x)*4,(y*width+x)*4+4),(dy*ow+dx)*4)}
 return {width:ow,height:oh,pixels:out,orientationApplied:o,gainsUsed:gains,whiteBalanceMode:useAsShot?'as-shot':'manual',clipped:clipped/(width*height),negative:negative/(width*height),calibrated:false,matrixApplied:matrix!==null,colorMode:useDngMatrix?(profile.method==='single-ColorMatrix1-Bradford-D65'?'dng-single-matrix':'dng-extended-matrix'):matrix?'user-matrix':'camera-rgb',profile:useDngMatrix?profile:null,notice:useDngMatrix?(profile.method==='single-ColorMatrix1-Bradford-D65'?'DNG单光源矩阵与Bradford D65白点适配近似；非完整ICC/DCP/厂商色彩，未实拍校准。':`DNG扩展矩阵 ${profile.method}；${profile.referenceTemperatureK===null?'单光源':(profile.temperatureSource==='estimated-camera-neutral'?'白平衡推导参考色温（非实测） '+Math.round(profile.referenceTemperatureK):'用户参考色温 '+profile.referenceTemperatureK)+' K'}；非完整ICC/DCP，未实拍校准。`):matrix?'用户矩阵预览；未验证矩阵来源及光源，非ICC/DCP校色。':'相机RGB近似显示（未做相机色彩转换），不可用于准确判断颜色。'};
}

const api={neutral,retest,gel,chart,preview,raw,lin,singleColorMatrix,estimateWhiteCCT};root.PF118=Object.freeze(api);if(typeof module==='object'&&module.exports)module.exports={...module.exports,PF118:api};})(globalThis);

// V1.2.0: portable calibration snapshots, revalidate raw measurements on restore.
(function(root){'use strict';
const n=(v,a,b)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<a||v>b)throw Error('色彩档案数值无效');return v};
const t=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('色彩档案文字无效');return v.trim()};
const rgb=(v,min=0)=>{if(!Array.isArray(v)||v.length!==3)throw Error('色彩档案通道无效');return v.map(x=>n(x,min,1))};
function record(r){if(!r||typeof r.id!=='string'||!/^pf119c-[a-zA-Z0-9-]{8,80}$/.test(r.id))throw Error('色彩档案ID无效');let pairs=null,retest=null,gels=null;if(r.pairs!==null){if(!Array.isArray(r.pairs)||r.pairs.length<8||r.pairs.length>48)throw Error('色卡数量无效');pairs=r.pairs.map(x=>({input:rgb(x.input),target:rgb(x.target)}));if(!root.PF118.chart(pairs).accepted)throw Error('色卡未通过留一检验')}if(r.retest!==null){retest={before:rgb(r.retest.before,1e-6),after:rgb(r.retest.after,1e-6)};if(JSON.stringify(retest.before)===JSON.stringify(retest.after))throw Error('重复通道记录不能作为独立复测档案');root.PF118.retest(retest.before,retest.after)}if(r.gels!==null){let g=r.gels;if(!Array.isArray(g.rows)||!g.rows.length||g.rows.length>100)throw Error('色片档案数量无效');gels={from:n(g.from,1000,40000),to:n(g.to,1000,40000),green:n(g.green,-4,4),rows:g.rows.map(x=>({name:t(x.name,120),mired:n(x.mired,-1000,1000),green:n(x.green,-4,4),trans:n(x.trans,.01,100)}))};root.PF118.gel(gels.from,gels.to,gels.green,gels.rows)}if(!pairs&&!retest&&!gels)throw Error('请选择至少一种已完成的校准记录');return {id:r.id,name:t(r.name,120),context:t(r.context,500),pairs,retest,gels}}
function records(v){if(v===undefined)return [];if(!Array.isArray(v)||v.length>100)throw Error('最多100份色彩档案');let a=v.map(record);if(new Set(a.map(x=>x.id)).size!==a.length)throw Error('色彩档案ID重复');return a}
function merge(a,b){let m=new Map(records(a).map(x=>[x.id,x]));for(const x of records(b)){if(m.has(x.id)&&JSON.stringify(m.get(x.id))!==JSON.stringify(x))throw Error('色彩档案同ID冲突');m.set(x.id,x)}return records([...m.values()])}
function inspect(r){r=record(r);return {matrix:r.pairs?root.PF118.chart(r.pairs):null,retest:r.retest?root.PF118.retest(r.retest.before,r.retest.after):null,gels:r.gels?root.PF118.gel(r.gels.from,r.gels.to,r.gels.green,r.gels.rows):null}}
const api=Object.freeze({record,records,merge,inspect});root.PF119Color=api;if(typeof module==='object'&&module.exports)module.exports={...module.exports,PF119Color:api};
})(globalThis);

// Manufacturer reference, separate from measured green-axis candidates. Values from individual LEE product pages (2026-12-05).
(function(root){'use strict';
const catalog=Object.freeze([
['201','Full CTB',-137,34,35,'201-full-c-t-blue'],['202','Half CTB',-78,54.9,53.2,'202-half-c-t-blue'],['203','Quarter CTB',-35,69.3,70.5,'203-quarter-c-t-blue'],['204','Full CTO',159,55.4,62.8,'204-full-c-t-orange'],['205','Half CTO',109,70.8,74.5,'205-half-c-t-orange'],['206','Quarter CTO',64,79.1,82.6,'206-quarter-c-t-orange'],['245','Half Plus Green',null,81.7,81.6,'245-half-plus-green'],['218','Eighth CTB',-18,81.3,80.2,'218-eighth-c-t-blue'],['223','Eighth CTO',26,85.2,85,'223-eighth-c-t-orange'],['246','Quarter Plus Green',null,84.6,85,'246-quarter-plus-green'],['248','Half Minus Green',null,72,71,'248-half-minus-green'],['249','Quarter Minus Green',null,82.4,80.5,'249-quarter-minus-green']].map(([code,name,mired,daylight,tungsten,slug])=>Object.freeze({brand:'LEE',code,name,mired,daylight,tungsten,green:null,url:'https://leefilters.com/colour/'+slug+'/'})));
function match(from,to,source){if(![from,to].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=1000&&x<=40000)||!['daylight','tungsten'].includes(source))throw Error('需要有效色温与厂商参考光源');let target=1e6/to-1e6/from;return catalog.filter(g=>g.mired!==null).map(g=>({...g,residual:Math.abs(target-g.mired),loss:-Math.log2(g[source]/100),estimatedK:1e6/(1e6/from+g.mired)})).filter(g=>Number.isFinite(g.estimatedK)&&g.estimatedK>=1000&&g.estimatedK<=40000).sort((a,b)=>a.residual-b.residual||a.loss-b.loss)}
const api=Object.freeze({catalog,match});root.PF122Gel=api;if(typeof module==='object'&&module.exports)module.exports={...module.exports,PF122Gel:api};})(globalThis);

// Dedicated local RAW worker: same versioned asset, no network or model dependencies.
if(typeof DedicatedWorkerGlobalScope!=='undefined'&&globalThis instanceof DedicatedWorkerGlobalScope){
 let source=null;
 globalThis.onmessage=({data:m})=>{try{if(m.revision!=='1286')throw Error('RAW线程版本不一致');if(m.buffer instanceof ArrayBuffer)source=m.buffer;if(!source)throw Error('未加载DNG');const result=PF118.raw(source,m.options);postMessage({revision:'1286',id:m.id,result},[result.preview.pixels.buffer]);}catch(e){source=null;postMessage({revision:'1286',id:m.id,error:e.message});}};
}

/* RC12: external repeat measurements and user-identified display-space chart patches. */
(function(root){'use strict';
function repeatLux(values,C=250){
 if(!Array.isArray(values)||values.length<3||values.length>15)throw Error('需要3–15次同一位置、同一条件的照度表读数');
 const sorted=values.slice();sorted.forEach(v=>root.PF115.luxEV(v,C));sorted.sort((a,b)=>a-b);
 const n=sorted.length,median=n%2?sorted[(n-1)/2]:(sorted[n/2-1]+sorted[n/2])/2;
 const ev=root.PF115.luxEV(median,C),span=Math.log2(sorted[n-1]/sorted[0]);
 return {count:n,median,min:sorted[0],max:sorted[n-1],ev,span,stable:span<=.5&&ev>=-15&&ev<=30};
}
const lin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
function targetHex(hex){if(typeof hex!=='string'||!/^#[0-9a-f]{6}$/i.test(hex))throw Error('参考色须为已知sRGB #RRGGBB');return [1,3,5].map(i=>lin(parseInt(hex.slice(i,i+2),16)/255))}
function patch(bytes){if(!(bytes instanceof Uint8ClampedArray||bytes instanceof Uint8Array)||bytes.length%4||bytes.length<16*4||bytes.length>256*4)throw Error('色块采样范围无效');let sum=[0,0,0],valid=0,bad=0;for(let i=0;i<bytes.length;i+=4){if(bytes[i+3]<250||[0,1,2].some(k=>bytes[i+k]<=2||bytes[i+k]>=253)){bad++;continue}valid++;for(let k=0;k<3;k++)sum[k]+=lin(bytes[i+k]/255)}if(valid<16||bad/(valid+bad)>.05)throw Error('色块存在明显裁切、透明或样本不足；请重新曝光并选择均匀区域');return sum.map(x=>x/valid)}
function addPatch(pairs,bytes,hex){if(!Array.isArray(pairs)||pairs.length>=48)throw Error('最多48个色块');const target=targetHex(hex);if(pairs.some(p=>Array.isArray(p.target)&&p.target.length===3&&p.target.every((v,k)=>v===target[k])))throw Error('重复参考色，请选择另一个已知色块');return [...pairs,{input:patch(bytes),target}]}
function gelInfo(code,source){if(!['daylight','tungsten'].includes(source))throw Error('参考光源无效');const g=root.PF122Gel.catalog.find(x=>x.code===code);if(!g)throw Error('未知厂家色片编号');return {...g,transmission:g[source],loss:root.PF115.loss(g[source]),direction:g.mired!==null?(g.mired>0?'暖色温':'冷色温'):g.name.includes('Minus')?'减绿方向':'加绿方向'} }
const flashCatalog=Object.freeze([
 ['AD200Pro II',200,'https://cn.godox.com/product-b/Flash/AD200ProII.html'],['AD300Pro II',300,'https://cn.godox.com/product-e/Flash/AD300ProII.html'],['AD400Pro II',400,'https://www.godox.com/product-e/AD400ProII.html'],['AD600BM II',600,'https://www.godox.com/product-b/Flash/AD600BMII.html']
].map(([model,ws,url])=>Object.freeze({brand:'Godox',model,ws,url})));const api=Object.freeze({repeatLux,targetHex,patch,addPatch,gelInfo,flashCatalog});root.PF132=api;if(typeof module==='object'&&module.exports)module.exports={...module.exports,PF132:api};
})(globalThis);
