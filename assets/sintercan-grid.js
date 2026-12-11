/* Sintercan | Grade padrao reutilizavel. Filtros, ordenacao e layout sobre dados locais. */
(function(){
'use strict';
const empty=v=>v===null||v===undefined||v==='';
const el=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e};
const cmp=(a,b)=>String(a).localeCompare(String(b),'pt-BR',{numeric:true,sensitivity:'base'});
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const paths={filter:'<path d="M4 7h16M7 12h10M10 17h4"/>',hide:'<path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9 5.3A11 11 0 0 1 12 5c5.5 0 9 7 9 7a18 18 0 0 1-2.5 3.3M6.2 6.2C4 8 3 12 3 12s3.5 7 9 7a9 9 0 0 0 3.8-.8"/>',drag:'<circle cx="9" cy="5" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="19" r="1"/>'};
const icon=k=>'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[k]+'</svg>';
let active=null;
function close(){if(active){active.remove();active=null}}
document.addEventListener('pointerdown',e=>{if(active&&!active.contains(e.target)&&!e.target.closest('.scg-filter,.scg-layout'))close()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&active){e.stopPropagation();close()}},true);
window.addEventListener('resize',close);
function popup(anchor,title,host){
 close();let p=el('div',undefined,'scg-popup');let head=el('div',undefined,'scg-popup-head'),x=el('button','×','scg-close');x.type='button';x.setAttribute('aria-label','Fechar');x.onclick=close;head.append(el('strong',title),x);p.append(head);
 (host||document.body).append(p);active=p;
 let rect=anchor.getBoundingClientRect(),w=Math.min(380,innerWidth-16);
 p.style.width=w+'px';p.style.left=Math.max(8,Math.min(rect.left,innerWidth-w-8))+'px';
 const h=Math.min(540,innerHeight-16);p.style.maxHeight=h+'px';p.style.top=Math.max(8,Math.min(rect.bottom+5,innerHeight-h-8))+'px';
 return p;
}
class Grid{
 constructor({id,columns,format,onChange,host,pinned=[]}){
  this.id=id;this.columns=columns;this.format=format;this.onChange=onChange;this.host=host;this.pinned=pinned;this.filters=new Map();this.sortKey=null;this.asc=true;this.base=[];this.hidden=new Set();this.order=columns.map(c=>c[0]);this.drag=null;
  try{let p=JSON.parse(localStorage.getItem('scgrid:'+id)||'null');if(p){this.order=[...new Set([...(p.order||[]).filter(k=>this.order.includes(k)),...this.order])];this.hidden=new Set((p.hidden||[]).filter(k=>this.order.includes(k)));if(this.hidden.size>=this.order.length)this.hidden.clear()}}catch(_){}
 }
 save(){try{localStorage.setItem('scgrid:'+this.id,JSON.stringify({order:this.order,hidden:[...this.hidden]}))}catch(_){}}
 cols(){return this.order.filter(k=>!this.hidden.has(k)).map(k=>this.columns.find(c=>c[0]===k))}
 all(){return this.order.map(k=>this.columns.find(c=>c[0]===k))}
 key(r,c){return this.format(r[c[0]],c[2])}
 matches(r,except){for(let [k,set] of this.filters){if(k===except)continue;let c=this.columns.find(c=>c[0]===k);if(c&&!set.has(this.key(r,c)))return false}return true}
 apply(rows){this.base=rows;let a=rows.filter(r=>this.matches(r));let c=this.columns.find(c=>c[0]===this.sortKey);if(c){let [k,,t]=c;a.sort((x,y)=>{let a=x[k],b=y[k];if(empty(a))return empty(b)?0:1;if(empty(b))return -1;let n=['qty','money','tax','percent'].includes(t)?Number(a)-Number(b):cmp(a,b);return (Number.isNaN(n)?cmp(a,b):n)*(this.asc?1:-1)})}return a}
 change(){this.save();close();this.onChange()}
 clear(){this.filters.clear();this.sortKey=null;this.asc=true;this.change()}
 restore(){this.order=this.columns.map(c=>c[0]);this.hidden.clear();this.change()}
 move(from,to){if(from===to)return;let a=this.order.indexOf(from),b=this.order.indexOf(to);if(a<0||b<0)return;this.order.splice(a,1);this.order.splice(b,0,from);this.change()}
 toggle(k){if(this.hidden.has(k))this.hidden.delete(k);else if(this.cols().length>1){this.hidden.add(k);this.filters.delete(k);if(this.sortKey===k)this.sortKey=null}this.change()}
 filter(anchor,c){
  let k=c[0],p=popup(anchor,c[1],this.host),input=el('input',undefined,'scg-search');input.placeholder='Buscar opções...';input.type='search';
  let opts=[...new Set(this.base.filter(r=>this.matches(r,k)).map(r=>this.key(r,c)))].sort(cmp),old=this.filters.get(k);if(old)opts=[...new Set([...opts,...old])].sort(cmp);
  let selected=old?new Set(old):new Set(opts),bar=el('div',undefined,'scg-select-bar'),toggle=el('button','Desmarcar tudo','scg-small'),count=el('span'),list=el('div',undefined,'scg-options'),foot=el('div',undefined,'scg-foot'),clear=el('button','Limpar filtro'),apply=el('button','Aplicar','scg-primary');
  [toggle,clear,apply].forEach(b=>b.type='button');
  const shown=()=>opts.filter(v=>norm(v).includes(norm(input.value)));
  const status=()=>{let v=shown();toggle.textContent=v.length&&v.every(x=>selected.has(x))?'Desmarcar tudo':'Selecionar tudo';count.textContent=opts.filter(x=>selected.has(x)).length+' de '+opts.length+' selecionados'};
  function render(){let f=document.createDocumentFragment();for(let v of shown()){let lab=el('label'),box=el('input');box.type='checkbox';box.checked=selected.has(v);box.onchange=()=>{box.checked?selected.add(v):selected.delete(v);status()};lab.append(box,el('span',v));f.append(lab)}if(!f.childNodes.length)f.append(el('small','Nenhuma opção'));list.replaceChildren(f);status()}
  toggle.onclick=()=>{let v=shown(),all=v.length&&v.every(x=>selected.has(x));v.forEach(x=>all?selected.delete(x):selected.add(x));render()};
  input.oninput=render;clear.onclick=()=>{this.filters.delete(k);this.change()};
  apply.onclick=()=>{if(opts.every(x=>selected.has(x)))this.filters.delete(k);else this.filters.set(k,new Set(selected));this.change()};
  bar.append(toggle,count);foot.append(clear,apply);p.append(input,bar,list,foot);render();input.focus({preventScroll:true});
 }
 layout(anchor){let p=popup(anchor,'Organizar colunas',this.host),list=el('div',undefined,'scg-options');for(let c of this.all()){let k=c[0],row=el('div',undefined,'scg-layout-row'),box=el('input');box.type='checkbox';box.checked=!this.hidden.has(k);box.disabled=box.checked&&this.cols().length===1;box.onchange=()=>this.toggle(k);let up=el('button','↑'),down=el('button','↓');up.type=down.type='button';up.title='Mover para esquerda';down.title='Mover para direita';up.onclick=()=>this.move(k,this.order[this.order.indexOf(k)-1]);down.onclick=()=>this.move(k,this.order[this.order.indexOf(k)+1]);row.append(box,el('span',c[1]),up,down);list.append(row)}let reset=el('button','Restaurar todas as colunas','scg-primary');reset.type='button';reset.onclick=()=>this.restore();p.append(list,reset)}
 controls(parent){let b=el('button','Colunas'+(this.hidden.size?' ('+this.hidden.size+' ocultas)':''),'scg-layout');b.type='button';b.onclick=()=>this.layout(b);parent.append(b);return b}
 header(c,cls=''){let [k,label]=c,th=el('th',undefined,cls),wrap=el('div',undefined,'scg-th'),drag=el('button',undefined,'scg-drag'),sort=el('button',label+(this.sortKey===k?(this.asc?' ↑':' ↓'):''),'scg-sort'),filter=el('button',undefined,'scg-filter'+(this.filters.has(k)?' active':'')),hide=el('button',undefined,'scg-hide');
  for(let b of [drag,sort,filter,hide])b.type='button';
  drag.innerHTML=icon('drag');drag.title='Arrastar para reorganizar';drag.draggable=true;drag.ondragstart=e=>{this.drag=k;e.dataTransfer.setData('text/plain',k);e.dataTransfer.effectAllowed='move'};drag.ondragend=()=>this.drag=null;
  drag.onclick=()=>this.layout(drag);sort.title='Ordenar '+label;sort.onclick=()=>{this.asc=this.sortKey===k?!this.asc:true;this.sortKey=k;this.change()};filter.innerHTML=icon('filter');filter.title='Filtrar '+label;filter.onclick=()=>this.filter(filter,c);hide.innerHTML=icon('hide');hide.title='Ocultar '+label;hide.onclick=()=>this.toggle(k);hide.disabled=this.cols().length===1;
  th.ondragover=e=>{if(this.drag){e.preventDefault();e.dataTransfer.dropEffect='move'}};th.ondrop=e=>{if(this.drag){e.preventDefault();let from=this.drag;this.drag=null;this.move(from,k)}};
  wrap.append(drag,sort,filter,hide);th.append(wrap);return th
 }
}
window.SintercanGrid=Grid;
})();