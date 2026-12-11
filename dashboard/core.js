window.DGCore=(()=>{
const monthOf=d=>d&&!isNaN(d)?d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0"):"";
const nowMonth=()=>monthOf(new Date()),day=d=>monthOf(d)+"-"+String(d.getDate()).padStart(2,"0");
function list(x){if(!Array.isArray(x)||x.some(r=>!r||typeof r!=="object"||Array.isArray(r)))throw Error("Resposta inválida");return x}
const fat=(()=>{
let qtdFaturadaPorItem=new Map();
        function parseValue(val) {
            if (val === null || val === undefined || val === '') return 0;
            if (typeof val === 'number') return isNaN(val) ? 0 : val;
            let str = val.toString().replace(/[^\d,-]/g, '').replace(',', '.');
            return parseFloat(str) || 0;
        }
        function empresaFaturamentoOS(item) {
            const numero = Number(item?.cod_empresa || item?.cod_empresa_os || 0);
            if (numero >= 1) return numero;
            return String(item?.empresa || '').trim().toUpperCase() === 'EMP2' ? 2 : 1;
        }
        function chaveFaturamentoItem(item) {
            const guid = String(item.guid_linha ?? item.GUID_LINHA ?? '').trim();
            const orcId = Number(item.cod_orcamento ?? item.COD_ORCAMENTO ?? 0);
            if (guid && orcId > 0) return JSON.stringify([empresaFaturamentoOS(item), orcId, guid]);
            const os = String(item.n_os ?? item.N_OS ?? '').trim();
            const codigo = String(item.cod_interno ?? item.COD_INTERNO ?? '').trim().toUpperCase();
            if (!os || !codigo) return null;
            const orc = String(item.n_orcamento ?? item.N_ORCAMENTO ?? '').trim();
            return JSON.stringify([empresaFaturamentoOS(item), os, orc, codigo]);
        }
        function atualizarIndiceFaturado(dados) {
            const porItem = new Map();
            dados.forEach(item => {
                const chave = chaveFaturamentoItem(item);
                const nf = String(item.numero_nf ?? item.NUMERO_NF ?? '').trim();
                const qtd = Math.max(0, parseValue(item.qtde_faturada ?? item.QTDE_FATURADA));
                if (!chave || !nf || nf === 'None' || parseValue(item.vl_faturado) <= 0 || qtd <= 0) return;
                if (!porItem.has(chave)) porItem.set(chave, new Map());
                const notas = porItem.get(chave);
                // Mesmo numero de NF pode aparecer em linhas duplicadas da API.
                notas.set(nf, Math.max(notas.get(nf) || 0, qtd));
            });
            qtdFaturadaPorItem = new Map();
            porItem.forEach((notas, chave) => {
                const id = JSON.parse(chave);
                // QTDE_FATURADA da linha com GUID ja e acumulada por item.
                qtdFaturadaPorItem.set(chave, typeof id[1] === 'number'
                    ? Math.max(0, ...notas.values())
                    : [...notas.values()].reduce((soma, qtd) => soma + qtd, 0));
            });
        }
        function getSaldoFaturamento(item) {
            const qtde = Math.max(0, parseValue(item.qtde ?? item.QTDE));
            const campoReserva = item.qtde_reservada ?? item.QTDE_RESERVADA;
            const temReserva = campoReserva !== null && campoReserva !== undefined && campoReserva !== '';
            const reservada = Math.max(0, parseValue(campoReserva));
            const informada = Math.max(0, parseValue(item.qtde_faturada ?? item.QTDE_FATURADA));
            const chave = chaveFaturamentoItem(item);
            const pelasNotas = chave ? (qtdFaturadaPorItem.get(chave) || 0) : 0;
            const campoPendente = item.qtde_a_faturar ?? item.QTDE_A_FATURAR;
            const temPendente = campoPendente !== null && campoPendente !== undefined && campoPendente !== '';
            // Saldo a faturar identifica o que foi faturado caso a API so informe
            // qtde_faturada no registro da nota, e nao no registro em aberto.
            const deduzida = temPendente && parseValue(item.vl_faturado) <= 0
                ? Math.max(0, qtde - Math.max(0, parseValue(campoPendente))) : 0;
            const faturada = Math.min(qtde, Math.max(informada, pelasNotas, deduzida));
            const aFaturar = temPendente && parseValue(item.vl_faturado) <= 0
                ? Math.max(0, parseValue(campoPendente)) : Math.max(0, qtde - faturada);
            const qtdApi = item.qtde_disponivel_fat ?? item.QTDE_DISPONIVEL_FAT;
            const disponivel = qtdApi === null || qtdApi === undefined
                ? Math.max(0, Math.min(aFaturar, reservada - faturada))
                : Math.max(0, Math.min(aFaturar, parseValue(qtdApi)));
            return { qtde, reservada, faturada, aFaturar, disponivel, temReserva };
        }
        function parseApiDate(value) {
            if (!value) return null;
            const txt = String(value).trim();
            // Datas de banco sem horário devem permanecer no dia original no fuso brasileiro.
            const localDay = txt.match(/^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
            const date = localDay
                ? new Date(Number(localDay[1]), Number(localDay[2]) - 1, Number(localDay[3]))
                : new Date(txt);
            return isNaN(date.getTime()) ? null : date;
        }
        function getCalendarReferenceDate(item) {
            const fat = parseValue(item.vl_faturado);
            const temNF = item.numero_nf && String(item.numero_nf).trim() !== '' && String(item.numero_nf) !== 'None';
            const isFaturado = fat > 0;

            const dtRefStr = isFaturado ? item.dt_emissao : item.entrega_normalizada;
            if (!dtRefStr) return null;

            return parseApiDate(dtRefStr);
        }
return (data,month)=>{
 atualizarIndiceFaturado(data);const out={faturado:0,aberto:0,liberado:0,disponivel:0,pendente:0};
 for(const item of data){const fat=parseValue(item.vl_faturado),aFat=parseValue(item.vl_a_faturar),temNF=item.numero_nf&&String(item.numero_nf).trim()!==''&&String(item.numero_nf)!=='None';
 if(temNF&&fat<=0||fat<=0&&(month<nowMonth()||parseValue(item.qtde_a_faturar)<=0)||monthOf(getCalendarReferenceDate(item))!==month)continue;
 out.faturado+=fat;if(fat>0)continue;out.aberto+=aFat;
 const qtd=Math.max(0,parseValue(item.qtde_a_faturar)),cents=Math.round(aFat*100),disp=Math.round(cents*(qtd>0?Math.max(0,Math.min(1,getSaldoFaturamento(item).disponivel/qtd)):0));
 out.pendente+=(cents-disp)/100;if(Number(item.liberado_faturamento??item.LIBERADO_FATURAMENTO??0)===1)out.liberado+=disp/100;else out.disponivel+=disp/100;
 }return out;};
})();
const fin=(()=>{
const countFmt=new Intl.NumberFormat("pt-BR");
  function clean(v) { return String(v === null || v === undefined ? '' : v).trim(); }
  function key(v) { return clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function esc(v) { return clean(v).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function brl(v) { return Number.isFinite(v) ? moneyFmt.format(v) : '—'; }
  function pc(v) { return Number.isFinite(v) ? amountFmt.format(v) + '%' : '—'; }
  function nfmt(v) { return countFmt.format(v); }
  function field(obj, names) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (const name of names) if (Object.prototype.hasOwnProperty.call(obj, name) && obj[name] !== null && obj[name] !== '') return obj[name];
    const dict = Object.create(null);
    for (const prop of Object.keys(obj)) dict[key(prop)] = obj[prop];
    for (const name of names) {
      const found = dict[key(name)];
      if (found !== undefined && found !== null && found !== '') return found;
    }
    return undefined;
  }

  function numberStrict(input) {
    if (typeof input === 'number') return Number.isFinite(input) ? input : null;
    if (input === null || input === undefined || clean(input) === '') return null;
    let s = clean(input).replace(/R\$/ig, '').replace(/\s/g, '').replace(/\u00a0/g, '');
    if (/^\(.*\)$/.test(s)) s = '-' + s.slice(1, -1);
    if (s.includes(',') && s.includes('.')) {
      s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (s.includes(',')) {
      s = s.replace(',', '.');
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, '');
    }
    if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function pad(v) { return String(v).padStart(2, '0'); }
  function ymd(y, m, d) {
    const z = new Date(y, m - 1, d);
    return z.getFullYear() === y && z.getMonth() === m - 1 && z.getDate() === d
      ? String(y) + '-' + pad(m) + '-' + pad(d) : null;
  }
  function toDateKey(value) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value === 'number') {
      if (value >= 10000101 && value <= 99991231 && Number.isInteger(value)) return toDateKey(String(value));
      if (value > 20000 && value < 100000) {
        const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
        return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      }
      if (value > 946684800000 && value < 4102444800000) return localDateKey(new Date(value));
      return null;
    }
    const v = clean(value);
    let x = /^(\d{4})-(\d\d?)-(\d\d?)(?:[T\s].*)?$/.exec(v);
    if (x) return ymd(+x[1], +x[2], +x[3]);
    x = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s.*)?$/.exec(v);
    if (x) return ymd(+x[3] < 100 ? 2000 + (+x[3]) : +x[3], +x[2], +x[1]);
    x = /^(\d{4})(\d\d)(\d\d)$/.exec(v);
    if (x) return ymd(+x[1], +x[2], +x[3]);
    return null; // Data desconhecida não vira "hoje" nem 01/01/1970.
  }
  function localDateKey(d) { return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
  function dateDisplay(value) {
    if (!value) return 'Sem vencimento';
    const parts = value.split('-');
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }
  function statusOf(v) {
    if (typeof v === 'boolean') return v ? 'PAGO' : 'ABERTO';
    if (v === 1 || v === 0) return v === 1 ? 'PAGO' : 'ABERTO';
    const x = key(v);
    if (['1', 's', 'sim', 'true', 'pago', 'paga', 'pagos', 'pagas', 'quitado', 'quitada', 'liquidado', 'liquidada', 'baixado', 'baixada', 'efetivado', 'efetivada'].includes(x)) return 'PAGO';
    if (['0', 'n', 'nao', 'false', 'aberto', 'aberta', 'apagar', 'pendente', 'naopago', 'naopaga', 'naopagos', 'naopagas', 'naoquitado', 'naoquitada', 'vencido', 'vencida', 'emaberto'].includes(x)) return 'ABERTO';
    return 'DESCONHECIDO'; // Não presumir "não pago" quando a situação for ambígua.
  }
  function normalizedRow(raw) {
    const supplier = field(raw, ['Fornecedor', 'fornecedor', 'nome_fornecedor', 'razao_social', 'nome_fantasia']);
    const plan = field(raw, ['Plano de contas', 'plano_contas', 'plano de contas', 'descricao_plano_contas', 'nome_plano_contas', 'conta_contabil']);
    const due = field(raw, ['Vencimento', 'dt_vencimento', 'data_vencimento', 'vencimento_parcela']);
    const val = field(raw, ['Valor', 'valor', 'vl_valor', 'valor_parcela', 'vl_parcela', 'valor_plano_contas', 'vl_total', 'valor_total']);
    const paid = field(raw, ['Pago', 'pago', 'status_pagamento', 'situacao_pagamento', 'liquidado', 'quitado']);
    const account = field(raw, ['Conta', 'conta', 'numero_conta', 'n_conta', 'conta_bancaria', 'cod_plano_contas_contabil']);
    const type = field(raw, ['tp', 'tipo', 'tp_doc', 'tipo_documento', 'tipo_conta']);
    const dateKey = toDateKey(due);
    return {
      supplier: clean(supplier) || 'Não informado',
      plan: clean(plan) || 'Não informado',
      dateKey: dateKey === null ? '' : dateKey,
      badDate: dateKey === null,
      missingDate: due === undefined || due === null || due === '',
      value: numberStrict(val),
      status: statusOf(paid),
      account: clean(account) || 'Não informado',
      type: clean(type) || 'Não informado',
      document: clean(field(raw, ['Documento', 'documento', 'n_documento', 'n_nf', 'num_doc', 'nf'])),
      paidOriginal: clean(paid),
      search: '',
    };
  }

  function unpack(payload) {
    let p = payload;
    for (let depth = 0; depth < 6; depth++) {
      if (Array.isArray(p)) return {list: p, envelope: payload};
      if (!p || typeof p !== 'object') break;
      if (p.status === 'error' || p.status === 'erro' || p.success === false) throw new Error(clean(p.message || p.error || p.detail) || 'A API retornou erro.');
      let nextObject = null;
      for (const name of ['contas_pagar', 'dados', 'data', 'rows', 'results', 'result', 'registros', 'items', 'itens']) {
        const arr = field(p, [name]);
        if (Array.isArray(arr)) {
          if (arr.length && Array.isArray(arr[0])) {
            const names = field(p, ['columns', 'colunas', 'fields', 'campos']);
            if (!Array.isArray(names)) throw new Error('Linhas da API não têm nomes das colunas.');
            const mapped = arr.map(function (row) {
              const obj = {};
              names.forEach(function (col, i) { obj[typeof col === 'string' ? col : col.name || col.field || String(i)] = row[i]; });
              return obj;
            });
            return {list: mapped, envelope: payload};
          }
          return {list: arr, envelope: payload};
        }
        if (arr && typeof arr === 'object') { nextObject = arr; break; }
      }
      if (nextObject) { p = nextObject; continue; }
      const nested = Object.values(p).filter(Array.isArray);
      if (nested.length === 1) return {list: nested[0], envelope: payload};
      break;
    }
    throw new Error('O endpoint não retornou uma lista de contas reconhecível. Nenhum total foi substituído.');
  }
  function completeness(envelope, rowsCount) {
    if (!envelope || Array.isArray(envelope)) return;
    const more = field(envelope, ['tem_mais', 'has_more', 'hasNext', 'has_next', 'more']);
    if (more === true || more === 'true' || more === 1) throw new Error('A API retornou apenas parte das contas. É necessário paginação antes de calcular os totais.');
    const expected = numberStrict(field(envelope, ['total_registros', 'total_linhas', 'total_rows', 'total_count']));
    if (expected !== null && expected > rowsCount) throw new Error('Resposta incompleta: ' + nfmt(rowsCount) + ' linhas de ' + nfmt(expected) + ' registros.');
  }
  function normalizePayload(payload) {
    const extracted = unpack(payload);
    const original = extracted.list;
    completeness(extracted.envelope, original.length);
    if (original.some(function (x) { return !x || typeof x !== 'object' || Array.isArray(x); })) throw new Error('A API retornou registros que não são objetos.');
    const valid = original.map(normalizedRow);
    const missingAmounts = valid.reduce(function (s, r) { return s + (r.value === null ? 1 : 0); }, 0);
    if (missingAmounts) throw new Error(nfmt(missingAmounts) + ' registro(s) sem valor monetário reconhecível. Para evitar totais incorretos, a atualização foi bloqueada. Campos disponíveis: ' + (original.length ? Object.keys(original[0]).join(', ') : '(nenhum)') + '.');
    const badDates = valid.filter(function (r) { return r.badDate && !r.missingDate; }).length;
    if (badDates) throw new Error(nfmt(badDates) + ' registro(s) com data de vencimento inválida. A atualização foi bloqueada.');
    const sourceFields = original.length ? Object.keys(original[0]) : [];
    // Um lançamento corresponde a UMA linha recebida. Nunca desduplicar por fornecedor/data/valor.
    valid.forEach(function (r) {
      r.search = key([r.supplier, r.plan, r.account, r.type, r.document, r.paidOriginal].join(' '));
    });
    return {rows: valid, sourceFields: sourceFields};
  }

return payload=>{const rows=normalizePayload(payload).rows,today=day(new Date()),d=new Date();d.setDate(d.getDate()+30);const end=day(d),open=rows.filter(r=>r.status==="ABERTO"),sum=a=>a.reduce((s,r)=>s+r.value,0);return {aberto:sum(open),vencido:sum(open.filter(r=>r.dateKey&&r.dateKey<today)),proximos:sum(open.filter(r=>r.dateKey>=today&&r.dateKey<=end)),rows:open,today,end,unknown:rows.filter(r=>r.status==="DESCONHECIDO").length}};
})();
const qual=(()=>{
const MONTHS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  function norm(v) { return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''); }
  function field(obj,...names) {
    if(!obj||typeof obj!=='object') return undefined;
    for(const name of names) if(obj[name]!==undefined && obj[name]!==null && obj[name]!=='') return obj[name];
    const dict={};
    for(const key of Object.keys(obj)) dict[norm(key)]=obj[key];
    for(const name of names) {
      const value=dict[norm(name)];
      if(value!==undefined && value!==null && value!=='') return value;
    }
    return undefined;
  }
  function number(v) {
    if(typeof v==='number') return Number.isFinite(v)?v:0;
    if(v===undefined || v===null || String(v).trim()==='') return 0;
    let s=String(v).trim().replace(/R\$\s*/gi,'').replace(/\s/g,'');
    if(s.includes(',')&&s.includes('.')) s=s.lastIndexOf(',')>s.lastIndexOf('.')?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');
    else if(s.includes(',')) s=s.replace(',','.');
    const n=Number(s); return Number.isFinite(n)?n:0;
  }
  function optionalNumber(v) {return v===undefined || v===null || String(v).trim()===''?null:number(v);}
  function esc(s) { return String(s===null||s===undefined?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function fmt(n,dec=0) {return Number(n||0).toLocaleString('pt-BR',{minimumFractionDigits:dec,maximumFractionDigits:dec});}
  function brl(n) {return n===null?'—':Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
  function pct(n) {return n===null?'—':fmt(n,2)+'%';}
  function parseDate(v) {
    if(v===null||v===undefined||v==='')return null;
    if(typeof v==='number'&&v>30000&&v<100000) {const d=new Date(Date.UTC(1899,11,30)+v*86400000);return new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());}
    if(v instanceof Date) return isNaN(v)?null:v;
    const s=String(v).trim();
    let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if(m) {const d=new Date(+m[1],+m[2]-1,+m[3]);return isNaN(d)?null:d;}
    m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if(m) {let y=+m[3];if(y<100)y+=y>70?1900:2000;const d=new Date(y,+m[2]-1,+m[1]);return isNaN(d)?null:d;}
    const d=new Date(s);return isNaN(d)?null:d;
  }
  function monthValue(v,date) {
    if(v===undefined||v===null||v==='')return date?String(date.getMonth()+1).padStart(2,'0'):'';
    const str=String(v).trim(),n=Number(str);
    if(Number.isFinite(n)&&n>=1&&n<=12)return String(n).padStart(2,'0');
    const i=MONTHS.findIndex(x=>norm(x)===norm(str)||norm(x).slice(0,3)===norm(str).slice(0,3));
    return i<0?(date?String(date.getMonth()+1).padStart(2,'0'):''):String(i+1).padStart(2,'0');
  }
  function readDate(row) {return parseDate(field(row,'data','dt_ocorrencia','dt_rnc','data_rnc','dt_registro','dt_emissao','data_registro','dia'));}
  function readDim(row,key) {
    const aliases={
      tipo:['tipo_origem','tipo','origem','tipo_rnc'],
      operacao:['operacao','operação','processo','etapa'],
      motivo:['motivo','motivo_rnc','descricao_motivo','causa'],
      funcionario:['funcionario','funcionário','operador','nome_funcionario'],
      maquina:['maquina','máquina','equipamento','nome_maquina']
    };
    const v=field(row,...(aliases[key]||[key]));return v===undefined?'Não informado':String(v).trim()||'Não informado';
  }
  function makeRNC(row) {
    const d=readDate(row), year=field(row,'ano','ano_rnc'),month=field(row,'mes','mês','mes_rnc');
    // Um mesmo registro pode trazer a destinação da RNC em campos diferentes.
    // Checamos todos os campos classificadores para não ignorar Refugo / AC.
    const classifications=[
      'destino','disposicao','disposição','tratativa','classificacao','classificação',
      'acao','ação','resultado','status_nok','tipo_ocorrencia','tipo_disposicao',
      'disposicao_final','destinacao','destinação','tipo_destino','situacao','status','status_rnc',
      'tipo_resultado','tipo_acao','resultado_analise','acao_imediata','tipo_origem','tipo',
      'tipo_nok','destino_peca','classificacao_nok','tipo_tratamento','resultado_inspecao'
    ].map(name=>field(row,name)).filter(v=>v!==undefined && v!==null && String(v).trim()!=='').map(String);
    const treatment=classifications.join(' | ');
    const normalizedTreatment=norm(treatment);
    const qty=Math.max(0,number(field(row,'qtde','quantidade','qtd','qtde_nok','quantidade_nok')??1));
    const cm=optionalNumber(field(row,'custo_mo','custo_de_mo','custo de mo','valor_mo','vl_mo','custo_mao_obra','custo_maodeobra'));
    const cp=optionalNumber(field(row,'custo_mp','custo_de_mp','custo de mp','valor_mp','vl_mp','custo_material'));
    const cs=optionalNumber(field(row,'custo_st','custo_de_st','custo de st','valor_st','vl_st','custo_terceiros','custo_servico_terceiro'));
    let cr=optionalNumber(field(row,'custo_retrabalho','custo_do_retrabalho','vl_retrabalho','valor_retrabalho','vl_custo_retrabalho'));
    let cf=optionalNumber(field(row,'custo_refugo','vl_refugo','valor_refugo','vl_custo_refugo'));
    const ct=optionalNumber(field(row,'custo_total','custo_total_nok','valor_total_custo','vl_custo_total'));
    const isRefugo=/refug|sucata|descart|perda/.test(normalizedTreatment);
    const isRetrab=/retrabalh|reprocess|repar/.test(normalizedTreatment);
    const isAC=/condicional|aceitocondicional|aceitacondicional|aceitocond/.test(normalizedTreatment)||
      classifications.some(item=>norm(item)==='ac');
    const qRef=optionalNumber(field(row,
      'qtde_refugo','qtd_refugo','qtde_refugada','qtd_refugada',
      'quantidade_refugada','quantidade_refugo','quantidade_refugadas','pecas_refugadas','refugo_qtde',
      'qtde_refugados','qtd_refugados','quantidade_itens_refugados','qtde_ref'));
    const qRet=optionalNumber(field(row,
      'qtde_retrabalho','qtd_retrabalho','qtde_retrabalhada','qtd_retrabalhada',
      'quantidade_retrabalho','quantidade_retrabalhada','pecas_retrabalho','qtde_retrabalhos',
      'qtde_retrabalhados','qtd_retrabalhados','qtde_retrab'));
    const qAC=optionalNumber(field(row,
      'qtde_ac','qtd_ac','quantidade_ac','qtde_aceito_condicional','qtd_aceito_condicional',
      'qtde_aceita_condicional','quantidade_aceito_condicional','quantidade_aceita_condicional',
      'qtde_condicional','qtd_condicional','qtde_aceitos_condicionalmente','qtd_aceitos_condicionalmente',
      'quantidade_itens_ac','qtde_aceitos','qtde_aceito','qtd_aceitos','qtd_aceito','itens_ac'));
    // No modelo Power BI, custo de retrabalho é composto de MO + MP + ST.
    // Antes, o cálculo ignorava esses custos quando não havia um campo já totalizado.
    if(cr===null&&(cm!==null||cp!==null||cs!==null))cr=(cm||0)+(cp||0)+(cs||0);
    // Refugo não é o mesmo que custo de retrabalho; não reutilizar MO/MP/ST
    // para criar um valor de refugo inexistente.
    return {
      data:d, year:year!==undefined?String(year):d?String(d.getFullYear()):'',
      month:monthValue(month,d),tipo:readDim(row,'tipo'),operacao:readDim(row,'operacao'),
      motivo:readDim(row,'motivo'),funcionario:readDim(row,'funcionario'),maquina:readDim(row,'maquina'),
      osorigem:field(row,'osorigem','os_origem','os origem','n_os_origem'),
      os_utilizada:field(row,'os_utilizada','osutilizada','os utilizada','n_os_utilizada'),
      cliente:field(row,'cliente','nome_cliente','razao_social'),
      titulo_servico:field(row,'titulo_servico','titulo serviço','titulo','descricao','descrição','peca'),
      qtde:qty,responsavel:field(row,'responsavel','responsável','nome_responsavel'),
      custo_mo:cm,custo_mp:cp,custo_st:cs,custo_retrabalho:cr,custo_refugo:cf,custo_total:ct,
      qtd_refugo:qRef!==null?qRef:(isRefugo?qty:null),qtd_retrabalho:qRet!==null?qRet:(isRetrab?qty:null),
      qtd_ac:qAC!==null?qAC:(isAC?qty:null),tratamento:treatment,
      hasRefugo:qRef!==null||isRefugo,hasRetrabalho:qRet!==null||isRetrab,hasAC:qAC!==null||isAC,
      raw:row
    };
  }
  function makeQRS(row) {
    const d=readDate(row), year=field(row,'ano','ano_rs'),month=field(row,'mes','mês','mes_rs');
    return {year:year!==undefined?String(year):d?String(d.getFullYear()):'',
      month:monthValue(month,d),data:d,qtde:number(field(row,'qtde','quantidade','qtd','qtde_rs','quantidade_rs','total_pecas','qrs','total')??0)};
  }
  function unpack(payload,label) {
    if(Array.isArray(payload)) return payload;
    if(!payload||typeof payload!=='object')throw Error('Resposta inválida de /'+label);
    const candidates=[label,label.toUpperCase(),'dados','data','rows','results','result','registros','records','items','itens','lista','produtos'];
    for(const k of candidates) {
      const v=field(payload,k);
      if(Array.isArray(v)) {
        if(v.length&&Array.isArray(v[0])) {
          const cols=field(payload,'columns','colunas','fields','campos');
          if(Array.isArray(cols))return v.map(a=>Object.fromEntries(cols.map((c,i)=>[typeof c==='string'?c:c.name||c.field||i,a[i]])));
        }
        return v;
      }
      if(v&&typeof v==='object')try{return unpack(v,label);}catch(e){}
    }
    const arr=Object.values(payload).filter(Array.isArray);
    if(arr.length===1)return arr[0];
    throw Error('Não foi encontrada uma lista de registros em /'+label);
  }
  async function verifySession() {
    let user;
    try {user=JSON.parse(localStorage.getItem('sintercan_user')||'null');} catch(e) {}
    if(!user||!user.nome||Number(user.u_qualidade)!==1){location.replace('../');return false;}
    document.getElementById('userName').textContent=user.nome;
    try{
      const ctrl=new AbortController(),to=setTimeout(()=>ctrl.abort(),12000);
      const r=await fetch(API+'/me',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({usuario:user.nome}),signal:ctrl.signal});
      clearTimeout(to);
      if(!r.ok)throw Error(r.status===401||r.status===403?'Acesso recusado':'Validação não disponível');
      const fresh=await r.json();
      if(Number(fresh.u_qualidade)!==1){location.replace('../');return false;}
      localStorage.setItem('sintercan_user',JSON.stringify(fresh));
      document.getElementById('userName').textContent=fresh.nome||user.nome;
      return true;
    }catch(e) {
      // Não libera dados de qualidade se a validação de acesso falhar.
      showError('Não foi possível validar a sessão com a API. Verifique a conexão e recarregue a página.');
      document.getElementById('app').classList.remove('hidden');
      return false;
    }
  }
  function showError(msg){const e=document.getElementById('errorBanner');e.textContent=msg;e.classList.remove('hidden');}
  function clearError(){document.getElementById('errorBanner').classList.add('hidden');}

return (rnc,qrs,m)=>{const select=r=>r.year+"-"+r.month===m,rows=list(unpack(rnc,"rnc")).map(makeRNC).filter(select),prod=list(unpack(qrs,"qrs")).map(makeQRS).filter(select),sum=(a,k)=>a.reduce((s,r)=>s+number(r[k]),0),nullable=k=>rows.some(r=>r[k]!==null)?sum(rows.filter(r=>r[k]!==null),k):null,qty=sum(rows,"qtde"),pecas=sum(prod,"qtde"),ref=nullable("custo_refugo"),ret=nullable("custo_retrabalho");return {nc:rows.length,nok:pecas>0?qty/pecas*100:null,custo:ref!==null||ret!==null?(ref||0)+(ret||0):nullable("custo_total")}};
})();
const estoque=(()=>{
    const numeroProducaoEstoque = value => {
      if (value === null || value === undefined || typeof value === 'boolean' || String(value).trim() === '') return null;
      const n = Number(String(value).trim().replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };
    function extrairProducaoEstoque(rows) {
      if (!Array.isArray(rows)) throw new Error('Resposta inválida de PRODUCAO.');
      const candidatas = new Map(), conflitos = new Set();
      let omitidas = 0;
      for (const row of rows) {
        if (!row || typeof row !== 'object') { omitidas++; continue; }
        const concluido = String(row.concluido ?? '').trim().toLowerCase();
        if (['1','true','t','sim'].includes(concluido)) continue;
        const versao = numeroProducaoEstoque(row.versao_destinacao);
        const solicitada = numeroProducaoEstoque(row.qtde_solicitada_estoque ?? row.qtde_destinada_estoque ?? row.qtde_restante_estoque);
        const entregue = numeroProducaoEstoque(row.qtde_entregue_estoque ?? row.qtde_produzida_estoque);
        if (!(versao >= 2) || solicitada === null || solicitada < 0) { omitidas++; continue; }
        if (!(solicitada > 0)) continue;
        if (!['0','false','f','nao','não'].includes(concluido) ||
            entregue === null || entregue < 0) { omitidas++; continue; }
        const saldo = Number((solicitada - entregue).toPrecision(15));
        if (!(saldo > 0.000001)) continue;
        const empresa = String(row.cod_empresa ?? '').trim();
        const id = String(row.codigo_os ?? '').trim();
        if (!empresa || !id) { omitidas++; continue; }
        // A quantidade é por OS e destino estoque, não o total planejado da OS.
        const item = {
          situacao_estoque:'PRODUZINDO',
          local:'',
          codigo:[row.sc, row.codigo_interno, row.codigo_produto].map(v => String(v ?? '').trim()).find(Boolean) || '',
          item:row.nome_produto ?? row.descricao_produto ?? row.titulo ?? '',
          os_producao:row.n_os ?? id,
          qtde_total:null, qtde_reservada:null, qtde_disponivel:null,
          qtde_produzindo:saldo, reservado_para:''
        };
        const key = JSON.stringify([empresa,id]);
        if (conflitos.has(key)) continue;
        if (candidatas.has(key) && JSON.stringify(candidatas.get(key)) !== JSON.stringify(item)) {
          candidatas.delete(key); conflitos.add(key); omitidas++;
        } else candidatas.set(key,item);
      }
      return {dados:[...candidatas.values()],omitidas};
    }

return {disponivel:d=>list(d).filter(r=>Number.isFinite(Number(r.qtde_disponivel))&&Number(r.qtde_disponivel)>0).length,producao:d=>extrairProducaoEstoque(list(d))};
})();
const producao=(()=>{
        function parseValue(val) {
            if (val === null || val === undefined || val === '') return 0;
            if (typeof val === 'number') return isNaN(val) ? 0 : val;
            
            if (typeof val === 'string' && /[a-zA-Z]/.test(val) && !val.includes('R$')) return 0;

            let str = val.toString().replace(/[^\d,-]/g, '').replace(',', '.');
            return parseFloat(str) || 0;
        }
        function isOSCompleted(item) {
            return ['1', 'true', 't', 'sim'].includes(String(item.concluido ?? '').trim().toLowerCase());
        }
        function isOSZeroed(item) {
            return ['1', 'true', 't', 'sim'].includes(String(item?.u_zerar ?? 0).trim().toLowerCase());
        }
        function computeAllocationProgress(rows) {
            const number = value => {
                if (value === null || value === undefined || String(value).trim() === '') return null;
                const n = Number(String(value).trim().replace(',', '.'));
                return Number.isFinite(n) ? n : null;
            };
            const completed = row => ['1', 'true', 't', 'sim'].includes(String(row.concluido ?? '').toLowerCase());
            const keyOf = (company, code) => company == null || code == null ? null : JSON.stringify([String(company), String(code)]);
            const rounded = n => Math.round((n + Number.EPSILON) * 100) / 100;
            const nodes = new Map(), memo = new Map(), visiting = new Set();
            const parseErrors = new Map();
            const fail = (key, message) => {
                if (!parseErrors.has(key)) parseErrors.set(key, new Set());
                parseErrors.get(key).add(message);
            };
            for (const row of rows) {
                if (!(number(row.versao_calculo_producao) >= 3)) continue;
                const key = keyOf(row.cod_empresa, row.codigo_os);
                if (key === null) continue;
                if (nodes.has(key)) {
                    const previous = nodes.get(key).row;
                    if (JSON.stringify([previous.qtde_planejada_os,previous.horas_previstas_proprias,previous.horas_finalizadas_proprias,previous.concluido,previous.dependencias_os]) !==
                        JSON.stringify([row.qtde_planejada_os,row.horas_previstas_proprias,row.horas_finalizadas_proprias,row.concluido,row.dependencias_os])) {
                        fail(key, 'A API enviou dados diferentes para a mesma OS.');
                    }
                    continue;
                }
                let dependencies = row.dependencias_os;
                if (typeof dependencies === 'string') {
                    try { dependencies = JSON.parse(dependencies); } catch (_) { dependencies = null; }
                }
                if (!Array.isArray(dependencies)) {
                    fail(key, 'A API não enviou a lista de dependências em um formato válido.');
                    dependencies = [];
                }
                nodes.set(key, { row, dependencies, groups: new Map(), missing: new Map() });
            }
            const allocatedByChild = new Map();
            for (const [key, node] of nodes) {
                const seen = new Map();
                node.dependencies.forEach((edge, index) => {
                    if (!edge || typeof edge !== 'object') { fail(key, 'Vínculo de OS inválido.'); return; }
                    const linkKey = JSON.stringify([key, edge.guid_vinculo ?? ('linha-' + index)]);
                    const signature = JSON.stringify([edge.codigo_os_filha, edge.qtde, edge.qtde_entregue, edge.qtd_produtoras]);
                    if (seen.has(linkKey)) {
                        if (seen.get(linkKey) !== signature) fail(key, 'O mesmo vínculo possui quantidades conflitantes.');
                        return;
                    }
                    seen.set(linkKey, signature);
                    const requested = number(edge.qtde), delivered = number(edge.qtde_entregue) ?? 0;
                    if (requested === null || requested < 0 || delivered < 0) {
                        fail(key, 'Há vínculo sem quantidade válida.'); return;
                    }
                    if (requested === 0) return;
                    const childKey = keyOf(node.row.cod_empresa, edge.codigo_os_filha);
                    if (number(edge.qtd_produtoras) !== 1 || !nodes.has(childKey)) {
                        node.missing.set(linkKey, {requested, delivered: Math.min(requested, delivered)});
                        return;
                    }
                    if (!node.groups.has(childKey)) node.groups.set(childKey, {requested: 0, delivered: 0});
                    const group = node.groups.get(childKey);
                    group.requested += requested;
                    // An overdelivery in one record cannot fulfill another record.
                    group.delivered += Math.min(requested, delivered);
                    allocatedByChild.set(childKey, (allocatedByChild.get(childKey) || 0) + requested);
                });
            }
            const emptyResult = () => ({hours:0, earned:0, stageEarned:0, ratio:null,
                members:new Set(), missing:new Map(), noHours:new Set(), errors:new Set(), details:[]});
            const mergeDiagnostics = (result, child) => {
                for (const x of child.members) result.members.add(x);
                for (const [k,v] of child.missing) result.missing.set(k,v);
                for (const x of child.noHours) result.noHours.add(x);
                for (const x of child.errors) result.errors.add(x);
            };
            function calculate(key, depth = 0) {
                if (memo.has(key)) return memo.get(key);
                if (visiting.has(key) || depth > 512) {
                    const result=emptyResult(); result.members.add(key);
                    result.errors.add(visiting.has(key) ? 'Há uma ligação circular entre OS.' : 'A hierarquia excedeu o limite de processamento.');
                    return result;
                }
                visiting.add(key);
                const node=nodes.get(key), result=emptyResult();
                result.members.add(key);
                for (const message of parseErrors.get(key) || []) result.errors.add(message);
                let ownHours=number(node.row.horas_previstas_proprias);
                let ownEarned=number(node.row.horas_finalizadas_proprias);
                if (ownHours === null || ownHours < 0 || ownEarned === null || ownEarned < 0) {
                    result.errors.add('Há OS sem informação válida de horas previstas.');
                    ownHours=0; ownEarned=0;
                }
                if (ownHours === 0) result.noHours.add(key);
                result.hours=ownHours;
                result.earned=completed(node.row) ? ownHours : Math.min(ownHours,ownEarned);
                result.stageEarned=result.earned;
                let allSatisfied=completed(node.row);
                for (const [linkKey, link] of node.missing) {
                    result.missing.set(linkKey,link);
                    if (link.delivered < link.requested) allSatisfied=false;
                }
                for (const [childKey, edge] of node.groups) {
                    const child=calculate(childKey,depth+1), childRow=nodes.get(childKey).row;
                    mergeDiagnostics(result,child);
                    const childQty=number(childRow.qtde_planejada_os);
                    if (!(childQty > 0) || (allocatedByChild.get(childKey) || 0) > childQty + 1e-8) {
                        result.errors.add('Há OS filha sem quantidade planejada válida ou com vínculos acima da quantidade planejada.');
                        allSatisfied=false;
                        continue;
                    }
                    const fraction=edge.requested/childQty;
                    const deliveryFraction=Math.min(1,edge.delivered/edge.requested);
                    const progress=Math.max(deliveryFraction,child.ratio ?? 0);
                    const weight=child.hours*fraction;
                    result.hours += weight;
                    result.earned += weight*progress;
                    result.stageEarned += child.stageEarned*fraction;
                    if (progress < 1) allSatisfied=false;
                    result.details.push({
                        os: String(childRow.n_os ?? childRow.codigo_os), requested:edge.requested,
                        delivered:edge.delivered, share:fraction, weight,
                        deliveryPercent:deliveryFraction*100, productionPercent:child.ratio === null ? null : child.ratio*100,
                        appliedPercent:progress*100, earned:weight*progress
                    });
                }
                result.ratio = result.errors.size ? null : result.hours > 0
                    ? Math.max(0,Math.min(1,result.earned/result.hours)) : allSatisfied ? 1 : null;
                visiting.delete(key);
                memo.set(key,result);
                return result;
            }
            return rows.map(row => {
                if (!(number(row.versao_calculo_producao) >= 3)) return row;
                const key=keyOf(row.cod_empresa,row.codigo_os);
                if (!nodes.has(key)) return {...row, percentual_producao_acumulado:null,
                    erro_calculo_destino:'A API não enviou a identificação da OS.'};
                const result=calculate(key);
                const descendants=[...result.members].filter(k=>k!==key);
                const missingOpen=[...result.missing.values()].filter(x=>x.delivered<x.requested).length;
                return {...row,
                    status_producao:result.ratio === null ? (result.errors.size ? 'Não calculável' : 'Sem horas previstas') : rounded(result.ratio*100) + '%',
                    percentual_producao_acumulado:result.ratio === null ? null : rounded(result.ratio*100),
                    horas_previstas_arvore:rounded(result.hours),
                    horas_concluidas_arvore:result.errors.size ? null : rounded(result.earned),
                    horas_creditadas_por_entrega:result.errors.size ? null : rounded(Math.max(0,result.earned-result.stageEarned)),
                    qtd_os_descendentes:descendants.length,
                    os_descendentes:descendants.map(k=>String(nodes.get(k)?.row.n_os ?? '')).filter(Boolean).sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true})).join(', '),
                    qtd_os_sem_horas_arvore:result.noHours.size,
                    qtd_vinculos_sem_os_produtora:result.missing.size,
                    qtd_vinculos_sem_os_produtora_pendentes:missingOpen,
                    erro_calculo_destino:[...result.errors].join(' '),
                    detalhes_avanco_destino:result.details
                };
            });
        }
function expand(data){const baseList=computeAllocationProgress(list(data));
            const expandedData = [];
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            baseList.forEach(item => {
                const regex = /(ORÇ:[^,]+?(\d{2}\/\d{2}\/\d{2,4})\s*\(([\d\.]+)\))/gi;
                const matches = [...(item.orcamento || '').matchAll(regex)];

                if (matches.length > 1) {
                    const totalQtdOrcamento = matches.reduce((acc, m) => acc + parseValue(m[3]), 0) || parseValue(item.qtde_restante_orcamento) || 1;
                    const totalPrecoOS = parseValue(item.preco_geral_a_vista);
                    const groupedByDate = {};

                    matches.forEach(match => {
                        const subOrcTexto = match[1].trim();
                        const dataStr = match[2];
                        const qtd = parseValue(match[3]);

                        const parts = dataStr.split('/');
                        let year = parts[2];
                        if (year.length === 2) year = '20' + year;
                        const dtOrc = new Date(year, parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
                        const isoDate = `${year}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}T00:00:00`;

                        let dataFinalExibicao = isoDate;
                        if (dtOrc < today) {
                            dataFinalExibicao = item.entrega_normalizada || today.toISOString();
                        }

                        const key = String(dataFinalExibicao);
                        if (!groupedByDate[key]) {
                            groupedByDate[key] = {
                                subOrcTexts: [],
                                isoDate,
                                dataFinalExibicao,
                                totalQtd: 0
                            };
                        }

                        groupedByDate[key].subOrcTexts.push(subOrcTexto);
                        groupedByDate[key].totalQtd += qtd;
                    });

                    Object.values(groupedByDate).forEach(group => {
                        const precoProporcional = totalPrecoOS * (group.totalQtd / totalQtdOrcamento);
                        expandedData.push({
                            ...item,
                            orcamento: group.subOrcTexts.join(', '),
                            prev_entrega_orcamento: group.isoDate,
                            entrega_normalizada: group.dataFinalExibicao,
                            qtde_restante_orcamento: group.totalQtd,
                            preco_geral_a_vista: precoProporcional
                        });
                    });
                } else {
                    let dataFinalExibicao = item.entrega_normalizada;
                    if (item.prev_entrega_orcamento) {
                        const dtOrc = new Date(item.prev_entrega_orcamento);
                        if (dtOrc < today) {
                            dataFinalExibicao = item.entrega_normalizada || today.toISOString();
                        }
                    }

                    expandedData.push({
                        ...item,
                        entrega_normalizada: dataFinalExibicao
                    });
                }
            });


return expandedData;}
return data=>{if(!data.length)throw Error("Produção sem retorno válido");const rows=expand(data).filter(r=>!isOSZeroed(r)&&r.entrega_normalizada&&!isNaN(new Date(r.entrega_normalizada))),open=rows.filter(r=>!isOSCompleted(r));return {aberto:open.length,atrasado:open.filter(r=>r.atrasada==="sim").length,concluido:rows.filter(isOSCompleted).length}};
})();
const rs=(()=>{
        function parseDate(dateStr) {
            if (!dateStr) return null;
            if (dateStr instanceof Date) return isNaN(dateStr) ? null : dateStr;
            const raw = String(dateStr).trim();
            if (!raw) return null;

            const br = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
            if (br) {
                let year = Number(br[3]);
                if (year < 100) year += 2000;
                const d = new Date(year, Number(br[2]) - 1, Number(br[1]), Number(br[4] || 0), Number(br[5] || 0), Number(br[6] || 0));
                return isNaN(d) ? null : d;
            }

            const d = new Date(raw);
            return isNaN(d) ? null : d;
        }
        function normalizeSearchText(value) {
            return String(value ?? '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/\s+/g, ' ')
                .trim();
        }
function materialClienteDateKey(value) {
    const d = parseDate(value);
    if (!d) return '';
    const pad = n => String(n).padStart(2, '0');
    return String(d.getFullYear()) + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function materialClienteIsOverdue(item) {
    const due = materialClienteDateKey(item.previsao_entrega);
    return !!due && due < materialClienteDateKey(new Date());
}
return {pedidos:data=>{const rows=list(data).filter(r=>parseFloat(r.qtde_a_faturar||0)>0);const clients=new Map();for(const r of rows){const name=String(r.cliente||'').trim();if(!name)continue;const key=normalizeSearchText(name),old=clients.get(key)||{name,value:0};old.value+=parseFloat(r.vl_a_faturar||0);clients.set(key,old)}return {carteira:rows.reduce((s,r)=>s+parseFloat(r.vl_a_faturar||0),0),atrasado:rows.filter(r=>normalizeSearchText(r.prazo_status).includes("atras")).length,clientes:[...clients.values()].sort((a,b)=>b.value-a.value)}},vendas:(data,m)=>list(data).filter(r=>monthOf(parseDate(r.dt_aprovacao||r.dt_previsao_entrega))===m).reduce((s,r)=>s+parseFloat(r.vl_total||0),0),material:data=>list(data).filter(materialClienteIsOverdue).length};
})();
return {list,monthOf,nowMonth,day,fat,fin,qual,estoque,producao,rs};
})();