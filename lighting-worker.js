/* RC10: one-shot portrait worker; revision is checked on both sides. */
'use strict';
importScripts('./lighting-core.js?v=1363');
self.onmessage=e=>{const m=e.data;try{if(m?.revision!==1363||m.type!=='portrait')throw Error('光照工作线程版本不匹配');const r=PF129Portrait.preview(...m.args);self.postMessage({revision:1363,ok:true,result:r},[r.pixels.buffer]);}catch(err){self.postMessage({revision:1363,ok:false,error:String(err.message||err)});}};
