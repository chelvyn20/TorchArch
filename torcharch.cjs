'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'), {pathToFileURL}=require('node:url'), {spawn}=require('node:child_process');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const fileHash=p=>hash(fs.readFileSync(p));
const root=__dirname;
const ENGINE='1ece7b941ef5f4a178b0adcb73c47c3c46394e1ff3ef7eb567fbc4a1b03ca47a', UI='e8875c635548693f959f3a09e87b0855db44fcf37d2ca78bd50001e2736ec78f';
if(fileHash(path.join(root,'core.cjs'))!==ENGINE) throw Error('Bundled graph engine checksum mismatch');
const NN=require('./core.cjs');
const API='torcharch-ai/1';
const MAX=8*1024*1024, MAX_NODES=20000, MAX_DEPTH=8, MAX_PORTS=128;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const clone=x=>JSON.parse(JSON.stringify(x));
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const usage={
 help:'List commands and examples',schema:'Describe graph, patch and response schema',
 inspect:'inspect <graph.json> [--summary]  Full graph, hierarchy, typed inputs/outputs and evidence',
 validate:'validate <graph.json>  Strict structural and Torch Canvas shape diagnostics',
 export:'export <graph.json> --format json|py --out <NEW FILE>  Never overwrites; opaque graph cannot export runnable code',
 patch:'patch <graph.json> --ops <patch.json> --expect-sha256 <sha256> --out <NEW graph.json> [--dry-run]  Check then write a new version',
 preview:'preview <graph.json> --out <NEW preview.html> [--sources <explicit source bundle.json>] [--launch]  Offline graph + optional read-only linked-source navigator'
};
function fail(msg){throw Error(msg);}
function readLocal(p,ext){
 if(typeof p!=='string'||!p||/^[a-z]+:\/\//i.test(p))fail('Explicit local file path required');
 const abs=path.resolve(p);if(ext&&path.extname(abs).toLowerCase()!==ext)fail('Expected '+ext+' file');
 const s=fs.statSync(abs);if(!s.isFile()||s.size>MAX)fail('Expected regular file <=8 MiB: '+abs);
 const b=fs.readFileSync(abs);
 return {path:abs,bytes:b.length,sha256:hash(b),text:b.toString('utf8').replace(/^\ufeff/,'')};
}
const dangerous=new Set(['__proto__','constructor','prototype']);
function checkJSON(v,d=0){if(d>60)fail('JSON nesting exceeds safety limit');
 if(Array.isArray(v)){if(v.length>100000)fail('Array too large');for(const z of v)checkJSON(z,d+1);}
 else if(object(v)){for(const k of Object.keys(v)){if(dangerous.has(k))fail('Forbidden JSON key: '+k);checkJSON(v[k],d+1);}}
}
function jsonFile(p){const f=readLocal(p,'.json');let value;try{value=JSON.parse(f.text);}catch(e){fail('Invalid JSON: '+e.message);}checkJSON(value);return {...f,value};}
function model(p){const f=jsonFile(p);if(!object(f.value)||!Array.isArray(f.value.nodes)||!Array.isArray(f.value.edges))fail('Expected a TorchArch graph JSON object, not a wrapper');return f;}
function getScopes(g){const result=[];let total=0;
 function walk(scope,ids,depth){
  if(depth>MAX_DEPTH)fail('Hierarchy exceeds supported depth');
  if(!object(scope)||!Array.isArray(scope.nodes)||!Array.isArray(scope.edges))fail('Invalid graph at '+ids.join('/'));
  total+=scope.nodes.length;if(total>MAX_NODES||scope.edges.length>MAX_NODES*4)fail('Graph exceeds node/edge limits');
  result.push({path:ids,graph:scope});
  const blocks=scope.blocks||{};if(!object(blocks))fail('blocks must be object');
  for(const [k,v] of Object.entries(blocks)){if(!object(v)||!object(v.graph))fail('Block without graph: '+k);walk(v.graph,ids.concat(k),depth+1);}
 }
 walk(g,[],0);return result;
}
const opaque=g=>getScopes(g).some(({graph:q})=>/DIAGRAM_ONLY/i.test(q.name||'')||q.nodes.some(n=>n.type==='func'&&/^UNIMPLEMENTED_ARCHIDE_/.test(n.params?.fn||'')));
function structural(g){
 const list=getScopes(g), issues=[], known=new Map();
 const issue=(scope,code,message,node=null)=>issues.push({scope,code,message,node});
 for(const {path,graph:q} of list)for(const [id,b] of Object.entries(q.blocks||{})){
  if(known.has(id))issue(path,'ambiguous_block_id','Duplicate block definition id '+id);
  else known.set(id,b);
 }
 const deps=new Map();
 for(const {path,graph:q} of list){
  const ids=new Map(),edgeIds=new Set(),ports=new Set(),ref=[];
  for(const n of q.nodes){
   if(!object(n)||typeof n.id!=='string'||!n.id||!own(NN.DEFAULTS,n.type)||!object(n.params)){issue(path,'bad_node','Node missing valid id, supported type or params');continue;}
   if(ids.has(n.id))issue(path,'duplicate_node','Duplicate node '+n.id,n.id);else ids.set(n.id,n);
   if(!Number.isFinite(n.x)||!Number.isFinite(n.y))issue(path,'bad_position','Nonfinite node position',n.id);
   const ni=NN.inCount(n), no=n.type==='block'?Math.max(1,+n.params.nOut||1):1;
   if(!Number.isInteger(ni)||ni>MAX_PORTS||!Number.isInteger(no)||no>MAX_PORTS)fail('Unsafe input/output port count');
   if(n.type==='block'){
    const b=known.get(n.params.block);
    if(!b)issue(path,'missing_block','Unresolved block '+n.params.block,n.id);
    else{
     ref.push(n.params.block);
     const rep=+n.params.repeat||1;if(!Number.isInteger(rep)||rep<1||rep>100)fail('Unsafe repeat count');
     const inN=NN.blockInputs(b).length,outN=NN.blockOutputs(b).length;
     if(ni!==inN||no!==outN)issue(path,'block_port_mismatch','Declared '+ni+'/'+no+' but definition '+inN+'/'+outN,n.id);
    }
   }
  }
  if(path.length)deps.set(path.at(-1),ref);
  for(const e of q.edges){
   if(!object(e)||typeof e.id!=='string'||!e.id){issue(path,'bad_edge','Edge missing id');continue;}
   if(edgeIds.has(e.id))issue(path,'duplicate_edge_id','Duplicate edge '+e.id);edgeIds.add(e.id);
   const a=ids.get(e.from),b=ids.get(e.to);
   if(!a||!b){issue(path,'dangling_edge','Unresolved endpoints for '+e.id);continue;}
   const src=e.out??0, dest=e.port;
   const no=a.type==='block'?Math.max(1,+a.params.nOut||1):a.type==='output'?0:1;
   if(!Number.isInteger(src)||src<0||src>=no)issue(path,'source_port','Invalid output port on '+e.id);
   if(!Number.isInteger(dest)||dest<0||dest>=NN.inCount(b))issue(path,'target_port','Invalid input port on '+e.id);
   const key=e.to+'@'+dest;if(ports.has(key))issue(path,'duplicate_input_port','Multiple edges to '+key);ports.add(key);
  }
 }
 const visiting=new Set(),done=new Set();
 function dfs(id){if(visiting.has(id))fail('Recursive block definitions are not supported: '+id);if(done.has(id))return;visiting.add(id);for(const child of deps.get(id)||[])dfs(child);visiting.delete(id);done.add(id);}
 for(const id of known.keys())dfs(id);
 return {list,issues,known};
}
const shape=(x,sym)=>x?{symbolic:x.map(String),resolved:x.map(t=>NN.evalDim(t,sym)??String(t))}:null;
function audit(g,full){
 const s=structural(g); const normalized=NN.sanitizeGraph(clone(g));
 let detail=[],validation=s.issues.slice(),nodes=0,edges=0,unknown=0,blockDefs=s.known.size;
 if(s.issues.length===0){
  for(const row of s.list){
   const {path,graph:q}=row, sym=q.symbols||{};
   nodes+=q.nodes.length;edges+=q.edges.length;
   // Match UI: sanitize a COPY, never silently mutate input.
   const prepared=scopeAt(normalized,path); if(!prepared)fail('TorchArch sanitize rejected graph');
   // Definitions can refer to blocks stored at root, not duplicated locally.
   if(path.length)prepared.blocks={...Object.fromEntries(s.known),...(prepared.blocks||{})};
   const r=NN.inferShapes(prepared);
   for(const [id,m] of r.errors)validation.push({scope:path,code:'shape_error',node:id,message:m});
   for(const [id,m] of r.conflicts)validation.push({scope:path,code:'shape_conflict',node:id,message:m.msg||String(m)});
   const ix=new Map(q.nodes.map(n=>[n.id,n]));
   const wires=q.edges.map(e=>{const t=shape(r.shapes.get(NN.srcKey(e)),sym);if(!t)unknown++;return {id:e.id,from:{node:e.from,port:e.out??0},to:{node:e.to,port:e.port},tensor:t};});
   const inputPorts=(n)=>Array.from({length:NN.inCount(n)},(_,port)=>({port,tensor:wires.find(e=>e.to.node===n.id&&e.to.port===port)?.tensor??null}));
   const outputPorts=n=>Array.from({length:n.type==='output'?0:n.type==='block'?Math.max(1,+n.params.nOut||1):1},(_,port)=>({port,tensor:shape(r.shapes.get(port?n.id+'@'+port:n.id),sym)}));
   const summary={path,name:q.name||null,symbols:sym,notes:q.notes??null,nodeCount:q.nodes.length,edgeCount:q.edges.length,
    sourceReferences:q.sourceReferences??q.source??null,
    inputs:q.nodes.filter(n=>n.type==='input').map(n=>({id:n.id,name:n.params.name,tensor:shape(NN.parseShape(n.params.shape),sym)})),
    outputs:q.nodes.filter(n=>n.type==='output').map(n=>({id:n.id,name:n.params.name,tensor:inputPorts(n)[0]?.tensor??null})),
    blocks:Object.entries(q.blocks||{}).map(([id,b])=>({id,name:b.name,definitionPath:path.concat(id),labels:b.labels??{},sourceReferences:b.sourceReferences??b.source??null})),
    uses:q.nodes.filter(n=>n.type==='block').map(n=>({node:n.id,block:n.params.block,repeat:n.params.repeat??1})),
    shapeErrorCount:r.errors.size,conflictCount:r.conflicts.size};
   if(full){summary.nodes=q.nodes.map(n=>({id:n.id,type:n.type,label:NN.nodeLabel(n),params:n.params,note:n.note??null,sourceReferences:n.sourceReferences??n.source??n.params?.source??null,inputs:inputPorts(n),outputs:outputPorts(n)}));summary.edges=wires;}
   detail.push(summary);
  }
 } else {nodes=s.list.reduce((n,x)=>n+x.graph.nodes.length,0);edges=s.list.reduce((n,x)=>n+x.graph.edges.length,0);}
 return {valid:validation.length===0,structuralValid:s.issues.length===0,shapeErrors:validation,unknownEdgeShapes:unknown,scopeCount:s.list.length,totalNodes:nodes,totalEdges:edges,blockDefinitions:blockDefs,diagramOnly:opaque(g),executableVerified:false,scopes:detail};
}
function schema(){return {api:API,commands:usage,output:{ok:'boolean',command:'string',api:'string',file:'path,size,sha256',validation:'valid/diagnostics/scopes'},graph:{format:'same .json as desktop; no conversion',required:['name','nodes','edges'],node:{id:'unique id in scope',type:Object.keys(NN.DEFAULTS),params:'node-type parameters',x:'number',y:'number'},edge:{id:'unique string',from:'source node id',out:'output port (zero-based, optional defaults 0)',to:'target node id',port:'input port (zero-based)'},blocks:'map id -> {id,name,graph,labels}',sourceReferences:'returned only if present; not fabricated'},patch:{array:[{op:'set-note',scope:[],node:'id',value:'text'},{op:'set-title',scope:[],node:'id',value:'title'},{op:'move',scope:[],node:'id',x:0,y:0},{op:'set-param',scope:[],node:'id',key:'existing parameter',value:'scalar'},{op:'connect',scope:[],edge:{id:'new-id',from:'id',out:0,to:'id',port:0}},{op:'disconnect',scope:[],edge:'id'},{op:'rename-model',scope:[],value:'name'}]},limitations:['Graph and tensor-shape checks are static, not PyTorch execution or scientific validation.','Opaque functions are diagram-only; cannot export runnable Python.','No remote access, no active-window mutation, no network, no arbitrary code execution.']};}
function scopeAt(g,p){let q=g;if(!Array.isArray(p)||p.some(k=>typeof k!=='string'||dangerous.has(k)))fail('Scope must be an array of block IDs');for(const k of p){if(!own(q.blocks||{},k))fail('Unknown scope '+k);q=q.blocks[k].graph;}return q;}
function applyOps(g,ops){
 if(!Array.isArray(ops)||!ops.length||ops.length>100)fail('Patch must contain 1..100 operations');
 for(const o of ops){
  if(!object(o)||typeof o.op!=='string')fail('Invalid patch operation');
  const q=scopeAt(g,o.scope??[]),n=q.nodes.find(x=>x.id===o.node);
  const txt=(v)=>{if(typeof v!=='string'||v.length>4096)fail('Expected bounded text');return v;};
  switch(o.op){
   case 'set-note': if(!n)fail('Unknown node');n.note=txt(o.value);break;
   case 'set-title': if(!n)fail('Unknown node');n.params.title=txt(o.value);break;
   case 'move':if(!n||!Number.isFinite(o.x)||!Number.isFinite(o.y)||Math.max(Math.abs(o.x),Math.abs(o.y))>1e6)fail('Invalid node or position');n.x=o.x;n.y=o.y;break;
   case 'set-param':if(!n||typeof o.key!=='string'||!own(n.params,o.key)||['block','nIn','nOut','repeat','fn'].includes(o.key)||!(o.value===null||['string','number','boolean'].includes(typeof o.value)))fail('Existing scalar parameter required (cannot change opaque operation or block contract)');n.params[o.key]=o.value;break;
   case 'connect':if(!object(o.edge)||typeof o.edge.id!=='string'||q.edges.some(e=>e.id===o.edge.id))fail('Unique edge id required');q.edges.push(clone(o.edge));break;
   case 'disconnect':{const i=q.edges.findIndex(e=>e.id===o.edge);if(i<0)fail('Unknown edge');q.edges.splice(i,1);break;}
   case 'rename-model':q.name=txt(o.value);break;
   default:fail('Unsupported patch operation '+o.op);
  }
 }
}
function output(p,ext,data,dry=false){if(typeof p!=='string'||!p)fail('--out required');const abs=path.resolve(p);if(path.extname(abs).toLowerCase()!==ext)fail('Output must end in '+ext);if(fs.existsSync(abs))fail('Refusing to overwrite '+abs);const bytes=Buffer.from(data,'utf8');if(!dry)fs.writeFileSync(abs,bytes,{flag:'wx'});return {path:abs,bytes:bytes.length,sha256:hash(bytes),written:!dry};}
function fileMeta(f){return {path:f.path,bytes:f.bytes,sha256:f.sha256};}
function parse(argv){const [cmd='help',...rest]=argv,opts={},pos=[];for(let i=0;i<rest.length;i++){const a=rest[i];if(!a.startsWith('--'))pos.push(a);else{const key=a.slice(2);if(own(opts,key))fail('Repeated option '+key);if(['dry-run','summary','launch'].includes(key))opts[key]=true;else{if(!rest[i+1]||rest[i+1].startsWith('--'))fail('Missing value for '+a);opts[key]=rest[++i];}}}return {cmd,opts,pos};}
function main(){
 const {cmd,opts,pos}=parse(process.argv.slice(2)), result={api:API,command:cmd};
 if(!own(usage,cmd))fail('Unknown command '+cmd);
 if(cmd==='help'||cmd==='schema')return {...result,ok:true,...schema()};
 const allowed={inspect:['summary'],validate:[],export:['format','out'],patch:['ops','expect-sha256','out','dry-run'],preview:['out','launch','sources']}[cmd];
 if(pos.length!==1||Object.keys(opts).some(k=>!allowed.includes(k)))fail('Unexpected arguments; see help');
 const f=model(pos[0]),g=f.value;result.file=fileMeta(f);
 const v=audit(g,cmd==='inspect'&&!opts.summary);
 result.validation=v;
 if(cmd==='inspect'){if(!opts.summary)result.graph=g;return {...result,ok:v.valid};}
 if(cmd==='validate')return {...result,ok:v.valid};
 if(!v.valid)fail('Input graph has structural or shape errors; see validate');
 if(cmd==='export'){
  if(opts.format==='json')result.output=output(opts.out,'.json',JSON.stringify(g,null,2)+'\n');
  else if(opts.format==='py'){
   if(v.diagramOnly)fail('Diagram-only graph: runnable PyTorch export is disabled');
   const generated=NN.generate(NN.sanitizeGraph(clone(g)),{});
   result.output=output(opts.out,'.py',generated.code);result.warnings=generated.warnings??[];result.runnableVerified=false;
  } else fail('Use --format json or py');
 }
 if(cmd==='patch'){
  if(!opts['expect-sha256']||opts['expect-sha256'].toLowerCase()!==f.sha256)fail('Input SHA-256 mismatch; inspect original before patch');
  const opFile=jsonFile(opts.ops),next=clone(g);applyOps(next,opFile.value);const after=audit(next,false);
  if(!after.valid)fail('Patch rejected: '+JSON.stringify(after.shapeErrors.slice(0,8)));
  if(fileHash(f.path)!==f.sha256)fail('Input changed while patching');
  result.after=after;result.operations=opFile.value.length;result.output=output(opts.out,'.json',JSON.stringify(next,null,2)+'\n',!!opts['dry-run']);
 }
 if(cmd==='preview'){
  const ui=path.join(root,'index.html');if(fileHash(ui)!==UI)fail('Bundled UI checksum mismatch');
  const payload=Buffer.from(f.text,'utf8').toString('base64');
   let sourcePayload='',sourceMeta=null;
   if(opts.sources){
    const sf=jsonFile(opts.sources);const nav=require('./source-navigator.cjs');
    const si=nav.indexBundle(sf.value);
    sourcePayload=Buffer.from(JSON.stringify(sf.value),'utf8').toString('base64');
    sourceMeta={path:sf.path,sha256:sf.sha256,entry:si.entry,files:si.files.size};
   }

  const script='\n<script id="ta-ai-preview">(async()=>{const bytes=Uint8Array.from(atob("'+payload+'"),c=>c.charCodeAt(0));const graph=new TextDecoder().decode(bytes);const r=await window.torchCanvas.load(graph,{quiet:true});document.documentElement.dataset.torcharchAiPreview=r.ok?"loaded":"failed";if(r.ok){document.title="TorchArch Desktop AI";const focus=document.getElementById("taFocus");if(focus&&!document.body.classList.contains("ta-focus"))focus.click();document.getElementById("zFit").click();}})().catch(e=>{document.documentElement.dataset.torcharchAiPreview="failed";console.error(e)});</script>\n';
  const sourceScript=sourcePayload?'\n<script id="ta-ai-source-bundle">(async()=>{const raw=Uint8Array.from(atob("'+sourcePayload+'"),c=>c.charCodeAt(0));const bundle=JSON.parse(new TextDecoder().decode(raw));window.TorchArchSourceNav.load(bundle);const until=Date.now()+12000;while(document.documentElement.dataset.torcharchAiPreview!=="loaded"&&Date.now()<until)await new Promise(r=>setTimeout(r,40));const f=document.getElementById("taFocus");if(f&&document.body.classList.contains("ta-focus"))f.click();document.getElementById("zFit").click();document.title="TorchArch V1.5 - Linked source";})().catch(e=>console.error("Linked source bundle:",e));</script>\n':'';
    result.output=output(opts.out,'.html',fs.readFileSync(ui,'utf8')+script+sourceScript);
    if(sourceMeta)result.linkedSources=sourceMeta;
  result.snapshotOf=f.sha256;result.note='Local embedded snapshot; editing does not change input file. Export a new version through the app or CLI.';
  if(opts.launch){
   const candidates=[path.join(process.env.ProgramFiles||'C:\\Program Files','Google','Chrome','Application','chrome.exe'),path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft','Edge','Application','msedge.exe')];
   const browser=candidates.find(x=>fs.existsSync(x));if(!browser)fail('No supported installed browser; preview HTML exists');
   const child=spawn(browser,['--app='+pathToFileURL(result.output.path).href,'--start-maximized','--user-data-dir='+path.join(root,'DesktopProfile')],{detached:true,stdio:'ignore',windowsHide:false});child.unref();result.launch={started:true,pid:child.pid};
  }
 }
 return {...result,ok:true};
}
try{const r=main();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=2;}catch(e){console.log(JSON.stringify({api:API,ok:false,error:String(e.message||e)}));process.exitCode=1;}