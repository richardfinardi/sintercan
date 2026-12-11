(()=>{
'use strict';
const C=window.DGCore,API='https://sintercan.consultoriarf.net',K='sintercan_fiscal_session',P='sintercan_dashboard_month',$=id=>document.getElementById(id);
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}),num=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
const AUTO_REFRESH_MS=5*60*1000, CACHE_VERSION=1, CACHE_MAX_AGE=8*60*60*1000;
const SOURCES={fat:['fat_pendentes','fat_faturados'],pedidos:['pedido'],rs:['rs'],material:['carteira_nf'],producao:['producao'],stock:['em_estoque'],fin:['contas_pagar'],qual:['rnc','qrs']};
let session=null,busy=false,data={},errors={},stamps={},generation=0;
let cacheScope='',cachePromise=null,cachedSources=new Set(),lastAttempt=0,verified=false;

function openCache(){
 if(!window.indexedDB)return Promise.reject(Error('IndexedDB indisponível'));
 if(!cachePromise)cachePromise=new Promise((resolve,reject)=>{
  const req=indexedDB.open('SINTERCAN_DASHBOARD_CACHE',1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('sources'))req.result.createObjectStore('sources',{keyPath:'key'})};
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();cachePromise=null};resolve(db)};
  req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Cache bloqueado'));
 }).catch(e=>{cachePromise=null;throw e});
 return cachePromise;
}
async function cacheKey(token){
 // Vincula os dados à sessão autenticada, sem guardar o token no IndexedDB.
 if(!window.crypto?.subtle)return '';
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
async function readCache(scope){
 if(!scope)return [];
 const db=await openCache();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('sources','readonly'),req=tx.objectStore('sources').getAll();
  req.onsuccess=()=>resolve(req.result.filter(r=>r.scope===scope&&r.version===CACHE_VERSION&&Object.hasOwn(SOURCES,r.source)&&Number.isFinite(r.savedAt)&&r.savedAt<=Date.now()&&Date.now()-r.savedAt<CACHE_MAX_AGE));
  req.onerror=()=>reject(req.error);tx.onabort=()=>reject(tx.error);
 });
}
async function writeCache(scope,source,payload,savedAt){
 if(!scope)return;
 const db=await openCache();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('sources','readwrite');
  tx.objectStore('sources').put({key:scope+':'+source,scope,source,version:CACHE_VERSION,savedAt,payload});
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
async function pruneCache(scope,removeCurrent=false){
 if(!scope)return;
 const db=await openCache();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('sources','readwrite'),req=tx.objectStore('sources').openCursor();
  req.onsuccess=()=>{const c=req.result;if(!c)return;const r=c.value;if((removeCurrent&&r.scope===scope)||r.version!==CACHE_VERSION||!Number.isFinite(r.savedAt)||Date.now()-r.savedAt>=CACHE_MAX_AGE)c.delete();c.continue()};
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
function validateSource(key,payload){
 const month=$('month').value||C.nowMonth();
 switch(key){
  case 'fat':C.fat(C.list(payload),month);break;
  case 'pedidos':C.rs.pedidos(payload);break;
  case 'rs':C.rs.vendas(payload,month);break;
  case 'material':C.rs.material(payload);break;
  case 'producao':C.producao(payload);C.estoque.producao(payload);break;
  case 'stock':C.estoque.disponivel(payload);break;
  case 'fin':C.fin(payload);break;
  case 'qual':if(!Array.isArray(payload)||payload.length!==2)throw Error('Resposta de qualidade incompleta');C.qual(payload[0],payload[1],month);break;
  default:throw Error('Fonte desconhecida');
 }
}
function updateStamp(updating=false){
 const keys=Object.keys(SOURCES),times=keys.map(k=>stamps[k]).filter(Number.isFinite),stamp=$('stamp');
 const fmt=t=>new Date(t).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 const latest=times.length?Math.max(...times):0,oldest=times.length?Math.min(...times):0;
 let label=latest?'Dados '+fmt(latest):'Sem dados';
 if(oldest&&oldest!==latest)label='Dados '+fmt(oldest)+' a '+fmt(latest);
 if(cachedSources.size)label='Cache • '+label;
 if(updating)label+=' • Atualizando…';
 else if(Object.keys(errors).length||times.length<keys.length&&times.length)label+=' • Parcial';
 stamp.textContent=label;
 stamp.title=keys.map(k=>k+': '+(stamps[k]?fmt(stamps[k])+(cachedSources.has(k)?' (cache)':''):'sem dados')+(errors[k]?' • '+errors[k]:'')).join('\n');
}
function dueSources(force){return Object.keys(SOURCES).filter(k=>force||!Number.isFinite(stamps[k])||Date.now()-stamps[k]>=AUTO_REFRESH_MS)}

const groups=[
['Faturamento','Competência selecionada',[['fat','faturado','Faturado','money','good','faturamento','faturado'],['fat','aberto','A faturar','money','blue','faturamento','aberto'],['fat','liberado','Liberado para faturar','money','good','faturamento','liberado'],['fat','disponivel','Disponível não liberado','money','','faturamento','disponivel'],['fat','pendente','Saldo pendente','money','danger','faturamento','pendente']]],
['Carteira e RS','Carteira atual • RS por competência',[['pedidos','carteira','Carteira em aberto','money','blue','rs','carteira'],['pedidos','atrasado','Pedidos atrasados','num','danger','rs','pedidos_atrasados'],['rs','vendas','RS no mês','money','good','rs','vendas'],['material','vencido','Material cliente vencido','num','danger','rs','material_vencido']]],
['Produção e estoque','Posição atual • programações conforme calendário',[['producao','aberto','Programações de OS abertas','num','blue','producao','open'],['producao','atrasado','Programações de OS atrasadas','num','danger','producao','overdue'],['producao','concluido','Programações concluídas','num','good','producao','completed'],['stock','disponivel','Itens em estoque disponível','num','good','sc','disponivel'],['stock','producao','OS produzindo para estoque','num','blue','sc','produzindo']]],
['Financeiro','Posição atual • contas a pagar',[['fin','aberto','Contas em aberto','money','blue','financeiro','aberto'],['fin','vencido','Contas vencidas','money','danger','financeiro','vencido'],['fin','proximos','Vencem nos próximos 30 dias','money','','financeiro','proximos']]],
['Qualidade','Competência selecionada',[['qual','nc','Não conformidades','num','danger','qualidade','nc'],['qual','nok','Índice de itens NOK','pct','danger','qualidade','nok'],['qual','custo','Custo de refugo e retrabalho','money','danger','qualidade','custo']]]];
const format=(v,k)=>v==null||!Number.isFinite(v)?'—':k==='money'?money.format(v):num.format(v)+(k==='pct'?'%':'');
const href=(module,key,extra={})=>'../'+module+'/?'+new URLSearchParams({dg:key,mes:$('month').value,...extra});
function previous(m){const [y,n]=m.split('-').map(Number);return C.monthOf(new Date(y,n-2,1))}
function node(tag,cls,t){let el=document.createElement(tag);if(cls)el.className=cls;if(t!==undefined)el.textContent=t;return el}
function compute(m){
 const out={},run=(k,fn)=>{try{out[k]=fn()}catch(e){out[k]=null;if(m===$('month').value)errors[k]=e.message}};
 if(data.fat)run('fat',()=>C.fat(data.fat,m));
 if(data.pedidos)run('pedidos',()=>C.rs.pedidos(data.pedidos));
 if(data.rs)run('rs',()=>({vendas:C.rs.vendas(data.rs,m)}));
 if(data.material)run('material',()=>({vencido:C.rs.material(data.material)}));
 if(data.producao)run('producao',()=>C.producao(data.producao));
 if(data.stock||data.producao)run('stock',()=>{const p=data.producao?C.estoque.producao(data.producao):null;return {disponivel:data.stock?C.estoque.disponivel(data.stock):null,producao:p?.dados.length,omitidas:p?.omitidas}});
 if(data.fin)run('fin',()=>C.fin(data.fin));
 if(data.qual)run('qual',()=>C.qual(data.qual[0],data.qual[1],m));return out;
}
function render(){
 if(!session)return;const m=$('month').value,cur=compute(m),prev=compute(previous(m));$('sections').replaceChildren();
 for(const [title,scope,cards] of groups){const s=node('section','section'),h=node('h2','',title);h.append(node('span','',scope));s.append(h);const g=node('div','cards');g.style.setProperty('--n',String(cards.length));
 for(const [source,key,label,kind,color,module,mode] of cards){const v=cur[source]?.[key],a=node('a','card '+color),extra={};if(source==='fin'&&key==='proximos'&&cur.fin){extra.de=cur.fin.today;extra.ate=cur.fin.end}
 if(v!=null&&Number.isFinite(v)){a.href=href(module,mode,extra);a.setAttribute('aria-label',label+': '+format(v,kind)+'. Ver detalhamento');}else a.setAttribute('aria-disabled','true');
 a.append(node('div','label',label),node('div','value',format(v,kind)));const p=prev[source]?.[key];
 if((source==='fat'&&key==='faturado'||source==='rs'||source==='qual'&&key!=='nok')&&Number.isFinite(p)&&p!==0&&Number.isFinite(v)){const diff=(v-p)/Math.abs(p)*100;a.append(node('div','compare '+(diff>0?'up':diff<0?'down':''),(diff>0?'↑ ':diff<0?'↓ ':'')+num.format(Math.abs(diff))+'% mês anterior'))}
 const actualSource=source==='stock'&&key==='producao'?'producao':source;const stamp=stamps[actualSource];let note=(stamp?(cachedSources.has(actualSource)?'Cache ':'Consulta ')+new Date(stamp).toLocaleString('pt-BR'):'Aguardando consulta')+(errors[actualSource]?' • Falha na atualização':'');
 if(source==='stock'&&key==='producao'&&cur.stock?.omitidas)note+=' • '+cur.stock.omitidas+' registros não validados';
 a.title=label+' • '+note;if(errors[actualSource]||source==='stock'&&key==='producao'&&cur.stock?.omitidas)a.append(node('small','warning',note));if(a.hasAttribute('href'))a.append(node('span','go','↗'));g.append(a)}s.append(g);$('sections').append(s)}
 const notes=Object.entries(errors).map(([k,v])=>k+': '+v);if(cur.fin?.unknown)notes.push(cur.fin.unknown+' contas com situação não identificada, excluídas do saldo em aberto.');$('notice').textContent=notes.join(' | ');
 const chart=$('fatChart');chart.replaceChildren();if(cur.fat){let months=[],x=m;for(let i=0;i<6;i++){months.unshift(x);x=previous(x)}const vals=months.map(v=>[v,C.fat(data.fat,v)]),max=Math.max(1,...vals.map(([,v])=>Math.max(0,v.faturado)+Math.max(0,v.aberto)));for(const [period,v] of vals){const bar=node('div','bar'),label=node('a','',period.slice(5)+'/'+period.slice(0,4));label.href=href('faturamento','faturado',{mes:period});const track=node('div','track');for(const [key,cls] of [['faturado','fill'],['aberto','fill future']]){const a=node('a',cls);a.href=href('faturamento',key,{mes:period});a.style.width=Math.max(0,v[key])/max*100+'%';a.title=key+': '+money.format(v[key]);a.setAttribute('aria-label',a.title);track.append(a)}const value=node('a','',money.format(v.faturado+v.aberto));value.href=href('faturamento','todos',{mes:period});bar.append(label,track,value);chart.append(bar)}}else chart.textContent='Sem dados válidos de faturamento.';
 const fc=$('finChart');fc.replaceChildren();if(cur.fin){let start=new Date();start.setDate(start.getDate()-start.getDay());let weeks=[];for(let i=0;i<6;i++){const a=new Date(start),b=new Date(start);a.setDate(a.getDate()+i*7);b.setDate(b.getDate()+i*7+6);const de=C.day(a),ate=C.day(b);weeks.push({de,ate,v:cur.fin.rows.filter(r=>r.dateKey>=de&&r.dateKey<=ate).reduce((s,r)=>s+r.value,0)})}const max=Math.max(1,...weeks.map(w=>Math.max(0,w.v)));for(const w of weeks){const a=node('a','bar');a.href=href('financeiro','semana',{de:w.de,ate:w.ate});const t=node('div','track'),fill=node('div','fill');fill.style.width=Math.max(0,w.v)/max*100+'%';t.append(fill);a.append(node('span','',w.de.slice(8)+'/'+w.de.slice(5,7)),t,node('b','',money.format(w.v)));fc.append(a)}}else fc.textContent='Sem dados financeiros válidos.';
 const cc=$('clientChart');cc.replaceChildren();if(cur.pedidos){const clients=cur.pedidos.clientes.slice(0,8),max=Math.max(1,...clients.map(c=>c.value));for(const c of clients){const a=node('a','bar clientbar');a.href=href('rs','carteira',{cliente:c.name});const t=node('div','track'),fill=node('div','fill');fill.style.width=Math.max(0,c.value)/max*100+'%';t.append(fill);a.append(node('span','',c.name),t,node('b','',money.format(c.value)));cc.append(a)}if(!clients.length)cc.textContent='Nenhum cliente com saldo.';}else cc.textContent='Sem dados válidos de carteira.';
 const qc=$('qualityChart');qc.replaceChildren();if(cur.qual){let months=[],x=m;for(let i=0;i<6;i++){months.unshift(x);x=previous(x)}const vals=months.map(v=>[v,C.qual(data.qual[0],data.qual[1],v).nc]),max=Math.max(1,...vals.map(x=>x[1]));for(const [period,v] of vals){const a=node('a','bar');a.href=href('qualidade','nc',{mes:period});const t=node('div','track'),fill=node('div','fill future');fill.style.width=v/max*100+'%';t.append(fill);a.append(node('span','',period.slice(5)+'/'+period.slice(0,4)),t,node('b','',num.format(v)));qc.append(a)}}else qc.textContent='Sem dados válidos de qualidade.';
}
function clear(msg,purge=false){const oldScope=cacheScope;generation++;session=null;verified=false;cacheScope='';data={};errors={};stamps={};cachedSources.clear();busy=false;if(purge&&oldScope)pruneCache(oldScope,true).catch(()=>{});$('dashboard').hidden=true;$('gate').hidden=false;$('gate').querySelector('h2').textContent='Dashboard Gerencial';$('error').textContent=msg||'';$('userName').hidden=true;$('stamp').hidden=true;$('refresh').hidden=true;$('sections').replaceChildren();$('fatChart').replaceChildren();$('finChart').replaceChildren();$('clientChart').replaceChildren();$('qualityChart').replaceChildren();$('refresh').disabled=false}
function loginPortal(){clear('',true);sessionStorage.removeItem(K);location.replace('../?dashboard=1')}
function handleSessionError(e){if(e.status===401){loginPortal();return}clear(e.message||'Falha na validação da sessão.',e.status===403)}
async function request(path,options={}){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),120000);try{const r=await fetch(API+path,{cache:'no-store',...options,signal:ctrl.signal,headers:{'Content-Type':'application/json',...(session?.token?{Authorization:'Bearer '+session.token}:{}),...options.headers}});if(r.status===401||r.status===403){const e=Error(r.status===403?'Acesso exclusivo de gestores.':'Sessão expirada.');e.auth=true;e.status=r.status;throw e}if(!r.ok)throw Error(r.status===404&&path.startsWith('/dashboard')?'API gerencial ainda não instalada.':'HTTP '+r.status);return await r.json()}finally{clearTimeout(timer)}}
async function check(){await request('/dashboard/sessao')}
async function open(){
 // Nenhum dado local é lido/exibido antes da validação real no backend.
 const opening=session;await check();if(session!==opening)return;
 verified=true;
 try{
  cacheScope=await cacheKey(opening.token);if(session!==opening)return;
  const records=await readCache(cacheScope);if(session!==opening)return;
  for(const r of records){try{validateSource(r.source,r.payload);data[r.source]=r.payload;stamps[r.source]=r.savedAt;cachedSources.add(r.source)}catch(e){console.warn('Cache inválido:',r.source,e)}}
  void pruneCache(cacheScope).catch(()=>{});
 }catch(e){console.warn('Cache do dashboard indisponível:',e)}
 if(session!==opening)return;
 $('gate').hidden=true;$('dashboard').hidden=false;$('userName').hidden=false;$('userName').textContent=session.user;$('stamp').hidden=false;$('refresh').hidden=false;
 render();updateStamp();
 // Dados recentes não disparam nova consulta ao retornar de um módulo.
 if(dueSources(false).length)void refresh(false,true);
}
async function refresh(force=false,alreadyVerified=false){
 if(!session||!verified||busy)return;
 const keys=dueSources(force);if(!keys.length){updateStamp();return}
 busy=true;lastAttempt=Date.now();const id=++generation,scope=cacheScope;$('refresh').disabled=true;
 for(const k of keys)delete errors[k];updateStamp(true);
 try{
  if(!alreadyVerified)await check();
  if(id!==generation)return;
  const queue=keys.map(k=>[k,SOURCES[k]]);
  async function worker(){while(queue.length&&id===generation){
   const [key,sources]=queue.shift();
   try{
    const results=[];for(const source of sources)results.push(await request('/dashboard/fonte/'+source));
    if(id!==generation)return;
    const next=key==='fat'?results.flatMap(C.list):key==='qual'?results:results[0];
    // Só substitui a última versão válida depois de validar a resposta.
    validateSource(key,next);data[key]=next;stamps[key]=Date.now();cachedSources.delete(key);delete errors[key];
    const savedAt=stamps[key];if(scope)try{await writeCache(scope,key,next,savedAt)}catch(e){console.warn('Não foi possível salvar cache:',key,e)}
    if(id!==generation)return;render();updateStamp(true);
   }catch(e){if(id!==generation)return;if(e.auth){handleSessionError(e);return}errors[key]=e.message;if(data[key])cachedSources.add(key);render();updateStamp(true)}
  }}
  await Promise.all([worker(),worker(),worker()]);
 }catch(e){
  if(id!==generation)return;
  if(e.auth||e.status===401||e.status===403){handleSessionError(e);return}
  // Sessão já validada nesta visita: indisponibilidade temporária mantém os últimos dados.
  for(const k of keys){errors[k]=e.message;if(data[k])cachedSources.add(k)}render();
 }finally{if(id===generation){busy=false;$('refresh').disabled=false;updateStamp()}}
}
function refreshWhenDue(){
 if(!session||!verified||busy||document.visibilityState==='hidden')return;
 if(dueSources(false).length&&Date.now()-lastAttempt>=AUTO_REFRESH_MS)void refresh(false);
}
setInterval(refreshWhenDue,30000);
document.addEventListener('visibilitychange',refreshWhenDue);
$('month').value=/^\d{4}-\d{2}$/.test(sessionStorage.getItem(P)||'')?sessionStorage.getItem(P):C.nowMonth();$('month').addEventListener('change',()=>{if(!$('month').value)return;sessionStorage.setItem(P,$('month').value);render()});
$('theme').addEventListener('click',()=>localStorage.setItem('theme',document.documentElement.classList.toggle('dark')?'dark':'light'));
$('refresh').addEventListener('click',()=>refresh(true));
let portalUser;try{portalUser=JSON.parse(localStorage.getItem('sintercan_user')||'null')}catch(_){}
const isGestor=u=>['1','true','t'].includes(String(u?.u_gestor??'').trim().toLowerCase());
window.addEventListener('storage',e=>{if(e.key==='sintercan_user'&&(!e.newValue||!isGestor(JSON.parse(e.newValue))))clear('Sessão do portal encerrada ou sem permissão.',true)});
window.addEventListener('pageshow',async e=>{if(e.persisted&&session){$('dashboard').hidden=true;try{await check();if(!session)return;$('dashboard').hidden=false;refreshWhenDue()}catch(err){handleSessionError(err)}}});
try{const token=sessionStorage.getItem(K);
 if(!portalUser?.nome){loginPortal()}
 else if(!isGestor(portalUser)){clear('Acesso exclusivo de gestores.')}
 else if(!token){loginPortal()}
 else{session={user:String(portalUser.nome).trim().toUpperCase(),token};open().catch(handleSessionError)}
}catch(e){handleSessionError(e)}
})();