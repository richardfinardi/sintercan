(()=>{
'use strict';
const C=window.DGCore,API='https://sintercan.consultoriarf.net',K='sintercan_fiscal_session',P='sintercan_dashboard_month',$=id=>document.getElementById(id);
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}),num=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
let session=null,busy=false,data={},errors={},stamps={},generation=0;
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
 const stamp=source==='stock'&&key==='producao'?stamps.producao:stamps[source];let note=errors[source]?'Falha na atualização':stamp?'Consulta '+new Date(stamp).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'Aguardando consulta';
 if(source==='stock'&&key==='producao'&&cur.stock?.omitidas)note+=' • '+cur.stock.omitidas+' registros não validados';
 a.title=label+' • '+note;if(errors[source]||source==='stock'&&key==='producao'&&cur.stock?.omitidas)a.append(node('small','warning',note));if(a.hasAttribute('href'))a.append(node('span','go','↗'));g.append(a)}s.append(g);$('sections').append(s)}
 const notes=Object.entries(errors).map(([k,v])=>k+': '+v);if(cur.fin?.unknown)notes.push(cur.fin.unknown+' contas com situação não identificada, excluídas do saldo em aberto.');$('notice').textContent=notes.join(' | ');
 const chart=$('fatChart');chart.replaceChildren();if(data.fat&&!errors.fat){let months=[],x=m;for(let i=0;i<6;i++){months.unshift(x);x=previous(x)}const vals=months.map(v=>[v,C.fat(data.fat,v)]),max=Math.max(1,...vals.map(([,v])=>Math.max(0,v.faturado)+Math.max(0,v.aberto)));for(const [period,v] of vals){const bar=node('div','bar'),label=node('a','',period.slice(5)+'/'+period.slice(0,4));label.href=href('faturamento','faturado',{mes:period});const track=node('div','track');for(const [key,cls] of [['faturado','fill'],['aberto','fill future']]){const a=node('a',cls);a.href=href('faturamento',key,{mes:period});a.style.width=Math.max(0,v[key])/max*100+'%';a.title=key+': '+money.format(v[key]);a.setAttribute('aria-label',a.title);track.append(a)}const value=node('a','',money.format(v.faturado+v.aberto));value.href=href('faturamento','todos',{mes:period});bar.append(label,track,value);chart.append(bar)}}else chart.textContent='Sem dados válidos de faturamento.';
 const fc=$('finChart');fc.replaceChildren();if(cur.fin){let start=new Date();start.setDate(start.getDate()-start.getDay());let weeks=[];for(let i=0;i<6;i++){const a=new Date(start),b=new Date(start);a.setDate(a.getDate()+i*7);b.setDate(b.getDate()+i*7+6);const de=C.day(a),ate=C.day(b);weeks.push({de,ate,v:cur.fin.rows.filter(r=>r.dateKey>=de&&r.dateKey<=ate).reduce((s,r)=>s+r.value,0)})}const max=Math.max(1,...weeks.map(w=>Math.max(0,w.v)));for(const w of weeks){const a=node('a','bar');a.href=href('financeiro','semana',{de:w.de,ate:w.ate});const t=node('div','track'),fill=node('div','fill');fill.style.width=Math.max(0,w.v)/max*100+'%';t.append(fill);a.append(node('span','',w.de.slice(8)+'/'+w.de.slice(5,7)),t,node('b','',money.format(w.v)));fc.append(a)}}else fc.textContent='Sem dados financeiros válidos.';
 const cc=$('clientChart');cc.replaceChildren();if(cur.pedidos){const clients=cur.pedidos.clientes.slice(0,8),max=Math.max(1,...clients.map(c=>c.value));for(const c of clients){const a=node('a','bar clientbar');a.href=href('rs','carteira',{cliente:c.name});const t=node('div','track'),fill=node('div','fill');fill.style.width=Math.max(0,c.value)/max*100+'%';t.append(fill);a.append(node('span','',c.name),t,node('b','',money.format(c.value)));cc.append(a)}if(!clients.length)cc.textContent='Nenhum cliente com saldo.';}else cc.textContent='Sem dados válidos de carteira.';
 const qc=$('qualityChart');qc.replaceChildren();if(data.qual&&!errors.qual){let months=[],x=m;for(let i=0;i<6;i++){months.unshift(x);x=previous(x)}const vals=months.map(v=>[v,C.qual(data.qual[0],data.qual[1],v).nc]),max=Math.max(1,...vals.map(x=>x[1]));for(const [period,v] of vals){const a=node('a','bar');a.href=href('qualidade','nc',{mes:period});const t=node('div','track'),fill=node('div','fill future');fill.style.width=v/max*100+'%';t.append(fill);a.append(node('span','',period.slice(5)+'/'+period.slice(0,4)),t,node('b','',num.format(v)));qc.append(a)}}else qc.textContent='Sem dados válidos de qualidade.';
}
function clear(msg){generation++;session=null;data={};errors={};stamps={};busy=false;$('dashboard').hidden=true;$('gate').hidden=false;$('gate').querySelector('h2').textContent='Dashboard Gerencial';$('error').textContent=msg||'';$('userName').hidden=true;$('stamp').hidden=true;$('refresh').hidden=true;$('sections').replaceChildren();$('fatChart').replaceChildren();$('finChart').replaceChildren();$('clientChart').replaceChildren();$('qualityChart').replaceChildren();$('refresh').disabled=false}
function loginPortal(){clear('');sessionStorage.removeItem(K);location.replace('../?dashboard=1')}
function handleSessionError(e){if(e.status===401){loginPortal();return}clear(e.message||'Falha na validação da sessão.')}
async function request(path,options={}){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),120000);try{const r=await fetch(API+path,{cache:'no-store',...options,signal:ctrl.signal,headers:{'Content-Type':'application/json',...(session?.token?{Authorization:'Bearer '+session.token}:{}),...options.headers}});if(r.status===401||r.status===403){const e=Error(r.status===403?'Acesso exclusivo de gestores.':'Sessão expirada.');e.auth=true;e.status=r.status;throw e}if(!r.ok)throw Error(r.status===404&&path.startsWith('/dashboard')?'API gerencial ainda não instalada.':'HTTP '+r.status);return await r.json()}finally{clearTimeout(timer)}}
async function check(){await request('/dashboard/sessao')}
async function open(){await check();$('gate').hidden=true;$('dashboard').hidden=false;$('userName').hidden=false;$('userName').textContent=session.user;$('stamp').hidden=false;$('refresh').hidden=false;render();await refresh()}
async function refresh(){if(!session||busy)return;busy=true;const id=++generation;$('refresh').disabled=true;$('stamp').textContent='Atualizando fontes…';errors={};try{await check();const queue=Object.entries({fat:['fat_pendentes','fat_faturados'],pedidos:['pedido'],rs:['rs'],material:['carteira_nf'],producao:['producao'],stock:['em_estoque'],fin:['contas_pagar'],qual:['rnc','qrs']});
 async function worker(){while(queue.length&&id===generation){const [key,sources]=queue.shift();try{const results=[];for(const source of sources)results.push(await request('/dashboard/fonte/'+source));if(id!==generation)return;data[key]=key==='fat'?results.flatMap(C.list):key==='qual'?results:results[0];stamps[key]=Date.now();render()}catch(e){if(e.auth){handleSessionError(e);return}if(id===generation){errors[key]=e.message;render()}}}}
 await Promise.all([worker(),worker(),worker()]);if(id===generation)$('stamp').textContent='Consulta '+new Date().toLocaleString('pt-BR')+(Object.keys(errors).length?' • com falhas':'');
 }catch(e){handleSessionError(e)}finally{if(id===generation){busy=false;$('refresh').disabled=false}}}
$('month').value=/^\d{4}-\d{2}$/.test(sessionStorage.getItem(P)||'')?sessionStorage.getItem(P):C.nowMonth();$('month').addEventListener('change',()=>{if(!$('month').value)return;sessionStorage.setItem(P,$('month').value);render()});
$('theme').addEventListener('click',()=>localStorage.setItem('theme',document.documentElement.classList.toggle('dark')?'dark':'light'));
$('refresh').addEventListener('click',refresh);
let portalUser;try{portalUser=JSON.parse(localStorage.getItem('sintercan_user')||'null')}catch(_){}
const isGestor=u=>['1','true','t'].includes(String(u?.u_gestor??'').trim().toLowerCase());
window.addEventListener('storage',e=>{if(e.key==='sintercan_user'&&(!e.newValue||!isGestor(JSON.parse(e.newValue))))clear('Sessão do portal encerrada ou sem permissão.')});
window.addEventListener('pageshow',e=>{if(e.persisted&&session)check().catch(handleSessionError)});
try{const token=sessionStorage.getItem(K);
 if(!portalUser?.nome){loginPortal()}
 else if(!isGestor(portalUser)){clear('Acesso exclusivo de gestores.')}
 else if(!token){loginPortal()}
 else{session={user:String(portalUser.nome).trim().toUpperCase(),token};open().catch(handleSessionError)}
}catch(e){handleSessionError(e)}
})();