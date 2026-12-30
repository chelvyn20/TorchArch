/* TorchArch definition navigator — explicit local Python sources, static lexical index. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root&&root.document){root.TorchArchSourceNav=api;api.install(root.document);}
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const ID=/^[A-Za-z_][A-Za-z0-9_]*$/;
  const LINE_ID=/[A-Za-z_][A-Za-z0-9_]*/g;
  const MAX_FILES=128,MAX_TOTAL=8*1024*1024;
  const cleanPath=p=>{
    if(typeof p!=='string'||!p||p.includes('\\')||p.startsWith('/')||p.includes(':')||p.split('/').some(x=>!x||x==='.'||x==='..')||!p.endsWith('.py'))throw Error('Invalid relative Python source path');
    return p;
  };
  function mask(text){
    let a=text.split(''),i=0;
    const hide=j=>{if(a[j]!=='\n'&&a[j]!=='\r')a[j]=' ';};
    while(i<text.length){
      if(text[i]==='#'){while(i<text.length&&text[i]!=='\n')hide(i++);continue;}
      if(text[i]==="'"||text[i]==='"'){
        const q=text[i],triple=text.slice(i,i+3)===q.repeat(3),end=triple?q.repeat(3):q;
        // Conservative: mask the entire string, including f-string expressions.
        const prefix=text.slice(Math.max(0,i-2),i).match(/(?:^|[^A-Za-z0-9_])([fFrRbBuU]{1,2})$/);
        if(prefix){for(let j=i-prefix[1].length;j<i;j++)hide(j);}
        for(let j=0;j<end.length;j++)hide(i++);
        while(i<text.length){
          if(text[i]==='\\'){hide(i++);if(i<text.length)hide(i++);continue;}
          if(text.slice(i,i+end.length)===end){for(let j=0;j<end.length;j++)hide(i++);break;}
          if(!triple&&text[i]==='\n')break;
          hide(i++);
        }
        continue;
      }
      i++;
    }
    return a.join('');
  }
  function normalizeBundle(bundle){
    if(!bundle||!Array.isArray(bundle.files)||bundle.files.length<1||bundle.files.length>MAX_FILES)throw Error('Select 1–128 Python source files');
    let total=0;const files=new Map();
    for(const f of bundle.files){
      const path=cleanPath(f.path);
      if(files.has(path)||typeof f.text!=='string')throw Error('Duplicate or invalid source file: '+path);
      total+=f.text.length;if(total>MAX_TOTAL)throw Error('Source bundle exceeds 8 MiB');
      files.set(path,{path,text:f.text.replace(/\r\n?/g,'\n')});
    }
    const entry=bundle.entry||files.keys().next().value;
    if(!files.has(entry))throw Error('Source entry file missing');
    return {entry,files};
  }
  const indent=s=>{let n=0;for(const ch of s){if(ch===' ')n++;else if(ch==='\t')n+=8-n%8;else break;}return n;};
  const moduleName=p=>p.replace(/\.py$/,'').replace(/\/__init__$/,'').replace(/\//g,'.').replace(/^__init__$/,'');
  const arr=v=>Array.isArray(v)?v:[];
  function indexBundle(bundle){
    const {entry,files}=normalizeBundle(bundle), modules=new Map();
    for(const f of files.values()){
      f.module=moduleName(f.path);f.package=f.path.endsWith('/__init__.py')?f.module:f.module.split('.').slice(0,-1).join('.');
      f.lines=f.text.split('\n');f.safe=mask(f.text).split('\n');f.scopes=[{id:0,parent:null,type:'module',indent:-1,bindings:new Map()}];f.scopeAt=[];f.classes=new Map();
      const old=modules.get(f.module)||[];old.push(f);modules.set(f.module,old);
      const stack=[f.scopes[0]];
      const bind=(scope,name,b)=>{if(!ID.test(name))return;let xs=scope.bindings.get(name)||[];xs.push(b);scope.bindings.set(name,xs);};
      let continuation=0;
      for(let i=0;i<f.safe.length;i++){
        const line=f.safe[i],trim=line.trim(),level=indent(line);
        if(trim&&i>=continuation){while(stack.length>1&&level<=stack[stack.length-1].indent)stack.pop();}
        const scope=stack[stack.length-1];f.scopeAt[i]=scope;
        if(!trim||i<continuation)continue;
        const cls=line.match(/^\s*class\s+([A-Za-z_]\w*)\b/);
        const def=line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
        if(cls){
          const name=cls[1],parentClasses=stack.filter(x=>x.type==='class').map(x=>x.name);
          const local=stack.some(x=>x.type==='def');
          const qualified=[...parentClasses,name].join('.');
          const entity={kind:'class',path:f.path,name,qualified,line:i+1,column:line.indexOf(name,line.indexOf('class')+5),local};
          bind(scope,name,entity);
          if(!local){const xs=f.classes.get(qualified)||[];xs.push(entity);f.classes.set(qualified,xs);}
          const child={id:f.scopes.length,parent:scope,type:'class',name,indent:level,bindings:new Map()};f.scopes.push(child);stack.push(child);continue;
        }
        if(def){
          bind(scope,def[1],{kind:'shadow',reason:'function binding'});
          const child={id:f.scopes.length,parent:scope,type:'def',name:def[1],indent:level,bindings:new Map()};f.scopes.push(child);stack.push(child);
          // Simple parameter shadow recognition; complex signatures remain conservative.
          const sig=line.slice(line.indexOf('(',line.indexOf(def[1]))+1).split(')')[0];
          for(const p of sig.split(',')){const m=p.trim().match(/^\*{0,2}([A-Za-z_]\w*)\b/);if(m)bind(child,m[1],{kind:'shadow',reason:'parameter binding'});}
          continue;
        }
        if(/^\s*(?:from\s+|import\s+)/.test(line)){
          let stmt=line.trim(),j=i,depth=(stmt.match(/\(/g)||[]).length-(stmt.match(/\)/g)||[]).length;
          while((depth>0||/\\\s*$/.test(stmt))&&j+1<f.safe.length&&j-i<32){
            const part=f.safe[++j].trim();stmt=stmt.replace(/\\\s*$/,'')+' '+part;
            depth+=(part.match(/\(/g)||[]).length-(part.match(/\)/g)||[]).length;
          }
          continuation=j+1;
          const fm=stmt.match(/^from\s+([.\w]+)\s+import\s+(.+)$/);
          if(fm){
            const mod=fm[1],names=fm[2].replace(/[()]/g,'').split(',');
            for(const part of names){const a=part.trim().match(/^([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?$/);if(a)bind(scope,a[2]||a[1],{kind:'from',module:mod,member:a[1]});}
          }else{
            const im=stmt.match(/^import\s+(.+)$/);
            if(im)for(const part of im[1].split(',')){const a=part.trim().match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?:\s+as\s+([A-Za-z_]\w*))?$/);if(a)bind(scope,a[2]||a[1].split('.')[0],{kind:'module',module:a[1],aliased:!!a[2]});}
          }
          continue;
        }
        const ass=line.match(/^\s*([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/);
        if(ass)bind(scope,ass[1],{kind:'shadow',reason:'ordinary assignment'});
      }
    }
    return {entry,files,modules};
  }
  function tokenAt(index,path,line,column){
    const f=index.files.get(path);if(!f||line<1||line>f.safe.length)return null;
    const s=f.safe[line-1];let m;
    const re=/[A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*/g;
    while((m=re.exec(s))){
      const IDRE=/[A-Za-z_]\w*/g;let x,parts=[];
      while((x=IDRE.exec(m[0]))){parts.push(x[0]);const left=m.index+x.index,right=left+x[0].length;
        if(column>=left&&column<right)return {parts:[...parts],name:x[0],column:left,line,path};
      }
    }
    return null;
  }
  function resolve(index,path,line,column){
    const f=index.files.get(path),t=tokenAt(index,path,line,column);
    const fail=(status,reason)=>({status,reason,token:t?t.parts.join('.'):null});
    if(!f||!t)return fail('unresolved','No code identifier at this location (comments/strings ignored).');
    const [base,...rest]=t.parts;
    let scope=f.scopeAt[line-1]||f.scopes[0],bindings;
    let crossedDef=false;
    // Lexical lookup; method scopes do not inherit class-body names.
    while(scope){
      if(!(crossedDef&&scope.type==='class')&&scope.bindings.has(base)){bindings=scope.bindings.get(base);break;}
      if(scope.type==='def')crossedDef=true;
      scope=scope.parent;
    }
    if(!bindings)return fail('unresolved','No definition or explicit import in the linked source scope.');
    let unresolved=false;const candidates=[];
    const classes=(file,qualified)=>{const found=file.classes.get(qualified)||[];candidates.push(...found);return found.length>0;};
    const modLookup=(mod,qualified)=>{
      const fs=index.modules.get(mod)||[];if(fs.length!==1){if(fs.length>1)unresolved=true;return false;}
      return classes(fs[0],qualified);
    };
    const relative=mod=>{
      if(!mod.startsWith('.'))return mod;
      const dots=mod.match(/^\.+/)[0].length,tail=mod.slice(dots),parts=f.package?f.package.split('.'):[];
      if(dots-1>parts.length)return null;
      return [...parts.slice(0,parts.length-(dots-1)),...(tail?[tail]:[])].join('.');
    };
    for(const b of bindings){
      if(b.kind==='shadow'){unresolved=true;continue;}
      if(b.kind==='class'){
        if(rest.length===0)candidates.push(b);
        else if(b.local||!classes(f,b.qualified+'.'+rest.join('.')))unresolved=true;
      }else if(b.kind==='from'){
        const mod=relative(b.module);if(mod===null){unresolved=true;continue;}
        const a=modLookup(mod,[b.member,...rest].join('.'));
        const sub=mod?mod+'.'+b.member:b.member;
        const other=rest.length>0&&modLookup(sub,rest.join('.'));
        if(!a&&!other)unresolved=true;
      }else if(b.kind==='module'){
        if(b.aliased){if(!rest.length||!modLookup(b.module,rest.join('.')))unresolved=true;}
        else{
          const prefix=b.module.split('.').slice(1);
          if(rest.length<=prefix.length||!prefix.every((x,i)=>rest[i]===x)||!modLookup(b.module,rest.slice(prefix.length).join('.')))unresolved=true;
        }
      }
    }
    const unique=[...new Map(candidates.map(x=>[x.path+':'+x.line+':'+x.column,x])).values()];
    if(unique.length>1||unique.length===1&&(bindings.length>1||unresolved))return fail('ambiguous','Multiple or shadowed static bindings; no guessed jump.');
    if(unresolved||unique.length!==1)return fail('unresolved','Class not resolvable from the explicitly linked files.');
    return {status:'resolved',token:t.parts.join('.'),target:unique[0]};
  }
  function install(doc){
    const pane=doc.getElementById('codePane'),bar=doc.getElementById('codeBar'),oldCode=doc.getElementById('code');
    if(!pane||!bar||!oldCode||doc.getElementById('taSourceNavPanel'))return false;
    const make=(tag,id,txt)=>{const e=doc.createElement(tag);if(id)e.id=id;if(txt!==undefined)e.textContent=txt;return e;};
    const css=make('style');css.textContent=`
#taSourceNavControls{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:4px 0}
#taSourceNavControls button{font-size:11px;white-space:nowrap}
#taSourceNavPanel{padding:0 8px 8px;min-height:0}
.source-nav-active>#code,.source-nav-active>#warns,.source-nav-active>#codeEdit{display:none!important}
#taSourceNavHeader{position:sticky;top:0;z-index:3;background:var(--panel);border-bottom:1px solid var(--line);padding:6px 2px;display:flex;gap:5px;flex-wrap:wrap;align-items:center}
#taSourceFile{max-width:100%;font-family:var(--mono);background:var(--panel);color:var(--ink);border:1px solid var(--line)}
#taSourceLocation{font-size:11px;color:var(--muted);overflow-wrap:anywhere}
#taSourceStatus{font-size:11px;max-width:100%;overflow-wrap:anywhere;color:var(--muted)}
#taSourceCode{margin:3px 0 0;white-space:pre;overflow:visible;font-family:var(--mono);font-size:12px;line-height:1.55;tab-size:4}
#taSourceCode .ta-src-line{display:block;min-height:1.55em;padding-left:4.5ch;position:relative;}
#taSourceCode .ta-src-line:before{content:attr(data-line);display:inline-block;position:absolute;left:0;width:3.6ch;text-align:right;color:var(--muted);opacity:.7;user-select:none}
.ta-src-id{color:inherit}.ta-src-class{color:var(--stream,#4a92dd);text-decoration:underline dotted;text-underline-offset:2px;cursor:text}
.ta-src-jump{background:color-mix(in srgb,var(--stream,#4a92dd) 23%,transparent);outline:1px solid var(--stream,#4a92dd);border-radius:3px}
#code .ta-src-jump{background:color-mix(in srgb,var(--stream,#4a92dd) 25%,transparent)}
.ta-src-key{color:var(--stream,#4a92dd)}
`;
    doc.head.append(css);
    const controls=make('div','taSourceNavControls'),open=make('button','taSourceToggle','Linked source'),load=make('button','taSourceLoad','Load .py files…'),folder=make('button','taSourceFolder','Load project folder…'),back=make('button','taSourceBack','← Back'),status=make('span','taSourceStatus','Ctrl + double-click a class name');
    for(const b of [open,load,folder,back]){b.type='button';b.className='btn';controls.append(b);}
    controls.append(status);bar.append(controls);
    const input=make('input','taSourceFileInput');input.type='file';input.accept='.py';input.multiple=true;input.hidden=true;
    const folderInput=make('input','taSourceFolderInput');folderInput.type='file';folderInput.multiple=true;folderInput.setAttribute('webkitdirectory','');folderInput.hidden=true;controls.append(input,folderInput);
    const panel=make('section','taSourceNavPanel');panel.hidden=true;panel.setAttribute('aria-label','Linked Python source, read-only');
    const hdr=make('div','taSourceNavHeader'),chooser=make('select','taSourceFile'),loc=make('span','taSourceLocation','No linked source selected');
    chooser.setAttribute('aria-label','Linked source file');hdr.append(make('strong',null,'Exact source · read-only'),chooser,loc);
    const pre=make('pre','taSourceCode');pre.setAttribute('aria-label','Python source code');panel.append(hdr,pre);pane.append(panel);
    let state={index:null,current:null,line:1,stack:[],active:false,oldJump:null,sourceJump:null};
    const updateStatus=(s)=>{status.textContent=s;};
    const refreshBack=()=>back.disabled=state.stack.length===0;
    const show=(on)=>{
      state.active=on;panel.hidden=!on;pane.classList.toggle('source-nav-active',on);
      open.textContent=on?'Generated / diagram code':'Linked source';
      if(on){if(!state.index)updateStatus('Load Python files or an explicit project folder.');}
      refreshBack();
    };
    const highlightLine=(container,line)=>{
      container.querySelectorAll('.ta-src-jump').forEach(el=>el.classList.remove('ta-src-jump'));
      if(line){const el=container.querySelector('[data-line="'+line+'"],[data-n="'+line+'"]');if(el){el.classList.add('ta-src-jump');el.scrollIntoView({block:'center',inline:'nearest',behavior:'auto'});return true;}}
      return false;
    };
    function render(path,line=1,jump=false){
      const f=state.index?.files.get(path);if(!f)return;
      state.current=path;state.line=line;chooser.value=path;
      loc.textContent=path+':'+line;
      pre.replaceChildren();
      for(let i=0;i<f.lines.length;i++){
        const ln=make('span');ln.className='ta-src-line';ln.dataset.line=String(i+1);
        const text=f.lines[i],safe=f.safe[i]||'';let last=0;const tokens=Array.from(safe.matchAll(LINE_ID));
        for(const t of tokens){
          const k=t.index;if(k>last)ln.append(doc.createTextNode(text.slice(last,k)));
          const span=make('span',null,text.slice(k,k+t[0].length));span.dataset.column=String(k);span.className='ta-src-id';
          const r=resolve(state.index,path,i+1,k);if(r.status==='resolved'){span.classList.add('ta-src-class');span.title='Ctrl + double-click → '+r.target.path+':'+r.target.line;}
          else if(/^[A-Z]/.test(t[0]))span.title='Ctrl + double-click: try definition';
          ln.append(span);last=k+t[0].length;
        }
        if(last<text.length)ln.append(doc.createTextNode(text.slice(last)));
        if(!text.length)ln.append(doc.createTextNode(' '));
        pre.append(ln);
      }
      if(jump)highlightLine(pre,line);else pane.scrollTop=0;
    }
    function loadBundle(bundle){
      const idx=indexBundle(bundle);state.index=idx;state.current=idx.entry;state.stack=[];chooser.replaceChildren();
      for(const p of idx.files.keys()){const opt=make('option',null,p);opt.value=p;chooser.append(opt);}
      show(true);render(idx.entry,1);refreshBack();updateStatus('Ctrl + double-click a class name; ← Back returns.');
      return {files:idx.files.size,entry:idx.entry};
    }
    function jump(result,prior){
      if(result.status!=='resolved'){updateStatus((result.status==='ambiguous'?'Ambiguous: ':'Unresolved: ')+result.reason);return false;}
      state.stack.push(prior);refreshBack();
      show(true);render(result.target.path,result.target.line,true);updateStatus('Definition: '+result.target.path+':'+result.target.line);return true;
    }
    pre.addEventListener('dblclick',e=>{
      if(!e.ctrlKey)return; e.preventDefault();e.stopImmediatePropagation();
      const tok=e.target.closest('[data-column]'),ln=e.target.closest('[data-line]');
      if(!tok||!ln||!state.index){updateStatus('No class identifier on this code token.');return;}
      const line=+ln.dataset.line,r=resolve(state.index,state.current,line,+tok.dataset.column);
      jump(r,{kind:'source',path:state.current,line,scrollTop:pane.scrollTop});
    },true);
    // Ctrl+double-click in existing diagram/generated code view, without taking ordinary events.
    oldCode.addEventListener('dblclick',e=>{
      if(!e.ctrlKey)return;e.preventDefault();e.stopImmediatePropagation();
      const ln=e.target.closest('.ln[data-n]');if(!ln){updateStatus('No class identifier on this code line.');return;}
      const all=[...oldCode.querySelectorAll('.ln[data-n]')],text=all.map(x=>x.textContent).join('\n');
      let col=null;
      try{
        const c=doc.caretRangeFromPoint(e.clientX,e.clientY);if(c&&ln.contains(c.startContainer)){const r=doc.createRange();r.setStart(ln,0);r.setEnd(c.startContainer,c.startOffset);col=r.toString().length;}
      }catch{}
      if(col===null){updateStatus('Cannot locate the selected code token.');return;}
      const idx=indexBundle({entry:'displayed.py',files:[{path:'displayed.py',text}]});
      const r=resolve(idx,'displayed.py',+ln.dataset.n,col);
      if(r.status!=='resolved'){updateStatus((r.status==='ambiguous'?'Ambiguous: ':'Unresolved: ')+r.reason+' Load actual linked sources for imports.');return;}
      state.stack.push({kind:'generated',line:+ln.dataset.n,scrollTop:pane.scrollTop});refreshBack();
      highlightLine(oldCode,r.target.line);updateStatus('Definition: displayed code:'+r.target.line);
    },true);
    back.addEventListener('click',()=>{
      const v=state.stack.pop();if(!v)return;
      if(v.kind==='generated'){show(false);highlightLine(oldCode,v.line);pane.scrollTop=v.scrollTop;updateStatus('Returned to displayed code:'+v.line);}
      else {show(true);render(v.path,v.line,true);pane.scrollTop=v.scrollTop;updateStatus('Returned to '+v.path+':'+v.line);}
      refreshBack();
    });
    chooser.addEventListener('change',()=>{if(state.current)state.stack.push({kind:'source',path:state.current,line:state.line,scrollTop:pane.scrollTop});render(chooser.value,1);refreshBack();});
    open.addEventListener('click',()=>{show(!state.active);if(state.active&&state.index)render(state.current||state.index.entry,state.line);});
    load.addEventListener('click',()=>input.click());folder.addEventListener('click',()=>folderInput.click());
    async function selected(list,withFolder){
      try{
        const chosen=[...list].filter(f=>f.name.endsWith('.py'));if(!chosen.length)throw Error('No Python files selected');
        if(chosen.length>MAX_FILES||chosen.reduce((s,f)=>s+f.size,0)>MAX_TOTAL)throw Error('Too many Python files or >8 MiB');
        const files=await Promise.all(chosen.map(async f=>({path:withFolder?(f.webkitRelativePath.split('/').slice(1).join('/')||f.name):f.name,text:await f.text()})));
        loadBundle({entry:files[0].path,files});
      }catch(e){updateStatus('Source load failed: '+e.message);}
    }
    input.addEventListener('change',()=>{selected(input.files,false);input.value='';});
    folderInput.addEventListener('change',()=>{selected(folderInput.files,true);folderInput.value='';});
    refreshBack();
    install.controller={loadBundle,open:()=>show(true),close:()=>show(false)};
    return true;
  }
  return {mask,indexBundle,tokenAt,resolve,install,load(bundle){if(!install.controller)throw Error('Source pane not ready');return install.controller.loadBundle(bundle);}};
});