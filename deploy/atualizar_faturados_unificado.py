"""Sintercan: faturamento por periodo e compras documentadas.
Instalador isolado. Somente leitura no PostgreSQL. Nao altera o cache do inventario.
"""
from pathlib import Path
from datetime import datetime
import os, sys, shutil, tempfile

# Consulta usa a base fiscal V4 instalada, trocando apenas as raizes do
# inventario por quantidades efetivamente faturadas.
PREFIX = r"""
vendas_base AS MATERIALIZED (
    SELECT n.cod_empresa,n.modelo,n.serie,n.sub_serie,n.numero,
           n.dt_emissao::date AS emissao,n.razao_social AS cliente,
           n.numero::text AS nf, 'PRODUTO'::text AS tipo,
           i.aut_ AS item,i.cod_os AS os_nf,i.cod_orcamento,
           NULLIF(BTRIM(i.guid_orcamento),'') AS guid_item,
           i.cod_produto,i.qtde::numeric AS qtde,
           (COALESCE(i.vl_total,0)+COALESCE(i.vl_ipi,0))::numeric AS venda,
           i.vl_icms::numeric AS icms,i.vl_ipi::numeric AS ipi,
           i.vpis_q09::numeric AS pis,i.vcofins_s11::numeric AS cofins,
           NULL::numeric AS iss_retido,NULL::numeric AS csll_retida,
           NULL::numeric AS ir_retido,NULL::numeric AS inss_retido,
           i.vcbs_ub67::numeric AS cbs,
           i.vibsuf_ub35::numeric AS ibs_uf,
           i.vibsmun_ub54::numeric AS ibs_mun,
           NULLIF(BTRIM(i.codigo),'') AS sc_nf, i.produto::text AS descricao_nf,
           0::numeric AS iss_item
    FROM tnota_fiscal n
    JOIN tnota_fiscal_item i ON i.cod_empresa=n.cod_empresa AND i.modelo=n.modelo
       AND i.serie=n.serie AND i.sub_serie=n.sub_serie AND i.numero_nf=n.numero
    WHERE n.cod_empresa=1 AND n.nfe_cod_status IN ('100','150')
      AND COALESCE(n.nfe_finalidade,'')<>'4'
      AND COALESCE(i.gerar_faturamento,0)=1
      AND (COALESCE(i.vl_total,0)+COALESCE(i.vl_ipi,0))>0
    UNION ALL
    SELECT n.cod_empresa,n.modelo,n.serie,n.sub_serie,n.numero,
           n.dt_emissao::date,n.razao_social,
           COALESCE(NULLIF(NULLIF(BTRIM(n.numero_nfse::text),''),'0'),n.numero::text),
           'SERVICO',s.aut_,s.cod_os,s.cod_orcamento,
           NULLIF(BTRIM(s.guid_orcamento),''),NULL::integer,s.qtde::numeric,
           s.vl_total::numeric,0::numeric,0::numeric,
           s.vpis_q09::numeric,s.vcofins_s11::numeric,
           s.vl_iss_retido::numeric,s.vl_csll::numeric,s.vl_ir::numeric,s.vl_inss::numeric,
           s.vcbs::numeric,s.vibsuf::numeric,s.vibsmun::numeric,
           NULLIF(BTRIM(s.cod_interno),''),s.produto::text,s.valor_iss_b1::numeric
    FROM tnota_fiscal n
    JOIN tnota_fiscal_servico s ON s.cod_empresa=n.cod_empresa AND s.modelo=n.modelo
       AND s.serie=n.serie AND s.sub_serie=n.sub_serie AND s.numero_nf=n.numero
    WHERE n.cod_empresa=1 AND n.nfe_cod_status IN ('100','150')
      AND COALESCE(n.nfe_finalidade,'')<>'4'
      AND COALESCE(s.gerar_faturamento,0)=1 AND s.vl_total>0
),
mapa_comercial_bruto AS (
    SELECT DISTINCT sn.cod_empresa,sn.cod_os,i.cod_orcamento,
           i.guid_linha AS guid_item,v.guid_linha AS guid_vinculo,
           i.qtde::numeric AS qtde_item,v.qtde::numeric AS qtde_vinculo,
           i.cod_produto,i.servico
    FROM tos_solicitacao_necessidade sn
    JOIN ops o ON o.cod_empresa=sn.cod_empresa AND o.codigo=sn.cod_os
    JOIN tsol_max_os v ON v.cod_empresa=sn.cod_empresa AND v.guid_pai=sn.guid_solicitacao
    JOIN torcamento_itens i ON i.cod_empresa=v.cod_empresa AND i.guid_linha=v.guid_lm
    WHERE sn.cod_empresa=1 AND i.nivel=0
      AND LOWER(COALESCE(v.cancelado::text,'')) NOT IN ('1','true','t')
),
mapa_comercial AS (
    SELECT cod_empresa,cod_os,cod_orcamento,guid_item,
           MAX(qtde_item) AS qtde_item,SUM(qtde_vinculo) AS qtde_vinculo,
           MAX(cod_produto) AS cod_produto,MAX(servico) AS servico
    FROM mapa_comercial_bruto
    GROUP BY 1,2,3,4
    HAVING MIN(qtde_vinculo)>0
),
mapa_item AS (
    SELECT cod_empresa,cod_orcamento,guid_item,COUNT(*) AS qtd_ops,
           MIN(cod_os) AS unica_op,SUM(qtde_vinculo) AS qtde_alocada
    FROM mapa_comercial GROUP BY 1,2,3
),
mapa_op AS (
    SELECT m.cod_empresa,m.cod_os,SUM(m.qtde_vinculo) AS qtde_alocada,
           BOOL_AND(ABS(i.qtde_alocada-m.qtde_item)<0.000001) AS itens_conciliados
    FROM mapa_comercial m JOIN mapa_item i USING(cod_empresa,cod_orcamento,guid_item)
    GROUP BY 1,2
),
vendas_mapa AS MATERIALIZED (
    SELECT v.*,
           CASE WHEN m.cod_os IS NOT NULL AND v.qtde>0
                     AND ABS(mi.qtde_alocada-m.qtde_item)<0.000001
                     AND (v.os_nf IS NULL OR v.os_nf=0 OR v.os_nf=m.cod_os)
                     AND ((v.tipo='PRODUTO' AND m.servico=0 AND v.cod_produto=m.cod_produto)
                       OR (v.tipo='SERVICO' AND m.servico=1))
                THEN m.cod_os END AS codigo_op
    FROM vendas_base v
    LEFT JOIN mapa_item mi ON mi.cod_empresa=v.cod_empresa AND mi.cod_orcamento=v.cod_orcamento
       AND mi.guid_item=v.guid_item
    LEFT JOIN mapa_comercial m ON m.cod_empresa=v.cod_empresa AND m.cod_orcamento=v.cod_orcamento
       AND m.guid_item=v.guid_item AND m.cod_os=CASE WHEN COALESCE(v.os_nf,0)>0 THEN v.os_nf
                                               WHEN mi.qtd_ops=1 THEN mi.unica_op END
),
vendas_sem_mapa AS (
    SELECT DISTINCT cod_empresa,cod_orcamento,guid_item FROM vendas_mapa
    WHERE codigo_op IS NULL AND guid_item IS NOT NULL
),
op_com_venda_ambigua AS (
    SELECT DISTINCT m.cod_empresa,m.cod_os FROM mapa_comercial m
    JOIN vendas_sem_mapa v USING(cod_empresa,cod_orcamento,guid_item)
),
venda_item_historico AS (
    SELECT cod_empresa,codigo_op,cod_orcamento,guid_item,SUM(qtde) AS qtde
    FROM vendas_mapa WHERE codigo_op IS NOT NULL GROUP BY 1,2,3,4
),
venda_op_historico AS (
    SELECT v.cod_empresa,v.codigo_op,SUM(v.qtde) AS qtde,
           BOOL_AND(v.qtde<=m.qtde_vinculo+0.000001) AS itens_ok
    FROM venda_item_historico v
    JOIN mapa_comercial m ON m.cod_empresa=v.cod_empresa AND m.cod_os=v.codigo_op
       AND m.cod_orcamento=v.cod_orcamento AND m.guid_item=v.guid_item
    GROUP BY 1,2
),
vendas_periodo AS MATERIALIZED (
    SELECT * FROM vendas_mapa
    WHERE emissao>=CAST(:inicio AS date) AND emissao<=CAST(:fim AS date)
),
venda_op_periodo AS (
    SELECT cod_empresa,codigo_op,SUM(qtde) AS qtde_faturada,
           SUM(venda) AS venda,MIN(emissao) AS primeira_nf,
           STRING_AGG(DISTINCT nf,' | ' ORDER BY nf) AS nfs
    FROM vendas_periodo WHERE codigo_op IS NOT NULL GROUP BY 1,2
),
vendas_nf AS (
    SELECT v.cod_empresa,v.modelo,v.serie,v.sub_serie,v.numero,v.nf,v.emissao,v.cliente,v.tipo,
           STRING_AGG(DISTINCT o.n_os::text,' | ') AS ops,
           COUNT(*) AS itens, SUM(v.venda) AS venda,
           SUM(v.icms) AS icms,SUM(v.ipi) AS ipi,SUM(v.pis) AS pis,SUM(v.cofins) AS cofins,
           CASE WHEN v.tipo='SERVICO' THEN MAX(n.vl_iss::numeric) ELSE 0::numeric END AS iss,
           SUM(v.cbs) AS cbs,SUM(v.ibs_uf) AS ibs_uf,SUM(v.ibs_mun) AS ibs_mun,
           SUM(v.iss_retido) AS iss_retido,SUM(v.csll_retida) AS csll_retida,
           SUM(v.ir_retido) AS ir_retido,SUM(v.inss_retido) AS inss_retido,
           COUNT(*) FILTER(WHERE v.pis IS NULL OR v.cofins IS NULL) AS itens_sem_pis_cofins,
           MAX(n.vl_total_faturamento::numeric) AS faturamento_cps
    FROM vendas_periodo v
    JOIN tnota_fiscal n ON n.cod_empresa=v.cod_empresa AND n.modelo=v.modelo AND n.serie=v.serie
       AND n.sub_serie=v.sub_serie AND n.numero=v.numero
    LEFT JOIN ops o ON o.cod_empresa=v.cod_empresa AND o.codigo=v.codigo_op
    GROUP BY 1,2,3,4,5,6,7,8,9
),
vendas_grupo AS (
    SELECT v.cod_empresa,v.modelo,v.serie,v.sub_serie,v.numero,v.nf,v.emissao,v.cliente,v.tipo,
           v.codigo_op,o.n_os::text AS op,
           COALESCE(NULLIF(BTRIM(o.cod_pecas),''),v.sc_nf) AS sc,
           COALESCE(o.titulo,v.descricao_nf) AS descricao,
           SUM(v.qtde) AS qtde_faturada,SUM(v.venda) AS venda,
           CASE WHEN COUNT(v.icms)=COUNT(*) THEN SUM(v.icms) END AS icms,
           CASE WHEN COUNT(v.ipi)=COUNT(*) THEN SUM(v.ipi) END AS ipi,
           CASE WHEN COUNT(v.pis)=COUNT(*) THEN SUM(v.pis) END AS pis,
           CASE WHEN COUNT(v.cofins)=COUNT(*) THEN SUM(v.cofins) END AS cofins,
           CASE WHEN COUNT(v.cbs)=COUNT(*) THEN SUM(v.cbs) END AS cbs,
           CASE WHEN COUNT(v.ibs_uf)=COUNT(*) THEN SUM(v.ibs_uf) END AS ibs_uf,
           CASE WHEN COUNT(v.ibs_mun)=COUNT(*) THEN SUM(v.ibs_mun) END AS ibs_mun,
           CASE WHEN COUNT(v.iss_retido)=COUNT(*) THEN SUM(v.iss_retido) END AS iss_retido,
           CASE WHEN COUNT(v.csll_retida)=COUNT(*) THEN SUM(v.csll_retida) END AS csll_retida,
           CASE WHEN COUNT(v.ir_retido)=COUNT(*) THEN SUM(v.ir_retido) END AS ir_retido,
           CASE WHEN COUNT(v.inss_retido)=COUNT(*) THEN SUM(v.inss_retido) END AS inss_retido,
           CASE WHEN COUNT(v.iss_item)=COUNT(*) THEN SUM(v.iss_item) END AS iss_item
    FROM vendas_periodo v
    LEFT JOIN ops o ON o.cod_empresa=v.cod_empresa AND o.codigo=v.codigo_op
    GROUP BY 1,2,3,4,5,6,7,8,9,10,11,12,13
),
vendas_grupo_iss AS (
    SELECT g.*,COUNT(*) OVER w AS qtd_grupos,
           COUNT(g.iss_item) OVER w AS qtd_iss,
           SUM(g.iss_item) OVER w AS soma_iss
    FROM vendas_grupo g
    WINDOW w AS (PARTITION BY cod_empresa,modelo,serie,sub_serie,numero,tipo)
),
vendas_unificadas AS (
    SELECT g.*,CASE WHEN g.tipo='PRODUTO' THEN 0::numeric
                    WHEN g.qtd_grupos=1 THEN n.iss
                    WHEN g.qtd_iss=g.qtd_grupos AND ABS(g.soma_iss-n.iss)<0.005 THEN g.iss_item
                    ELSE NULL END AS iss
    FROM vendas_grupo_iss g JOIN vendas_nf n ON n.cod_empresa=g.cod_empresa AND n.modelo=g.modelo
      AND n.serie=g.serie AND n.sub_serie=g.sub_serie AND n.numero=g.numero AND n.tipo=g.tipo
),
raizes AS (
    SELECT 'FAT:'||o.codigo::text AS id_raiz,o.cod_empresa,o.codigo AS codigo_op,
           NULL::integer AS cod_produto,'FATURADO'::text AS situacao,
           o.cod_pecas AS sc,o.titulo AS descricao,o.qtde::numeric AS qtde_op,
           NULL::numeric AS saldo,NULL::numeric AS reservado,NULL::numeric AS disponivel,
           v.qtde_faturada/NULLIF(o.qtde::numeric,0) AS fator_raiz,
           'FATURAMENTO VINCULADO A OP'::text AS situacao_origem,NULL::integer AS cod_deposito
    FROM venda_op_periodo v
    JOIN ops o ON o.cod_empresa=v.cod_empresa AND o.codigo=v.codigo_op
    JOIN mapa_op m ON m.cod_empresa=o.cod_empresa AND m.cod_os=o.codigo
    JOIN venda_op_historico h ON h.cod_empresa=o.cod_empresa AND h.codigo_op=o.codigo
    LEFT JOIN op_com_venda_ambigua a ON a.cod_empresa=o.cod_empresa AND a.cod_os=o.codigo
    WHERE o.qtde>0 AND o.qtde_produzida>=o.qtde-0.000001
      AND COALESCE(o.qtde_nao_produzida,0)=0
      AND ABS(m.qtde_alocada-o.qtde)<0.000001 AND m.itens_conciliados
      AND h.qtde<=o.qtde+0.000001 AND h.itens_ok AND a.cod_os IS NULL
      AND v.qtde_faturada>0 AND v.qtde_faturada<=o.qtde+0.000001
),
"""

MODULE = r'''
from datetime import date, datetime, timezone
from pathlib import Path
from threading import Lock, Thread
from collections import OrderedDict
from decimal import Decimal, ROUND_HALF_UP
import time
import logging
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from inventario_fiscal_cache import _documentado, _num

LOG=logging.getLogger("faturados_fiscal")
CAMPOS=("venda","icms","ipi","pis","cofins","iss","cbs","ibs_uf","ibs_mun",
        "iss_retido","csll_retida","ir_retido","inss_retido")
CAMPOS_COMPRA=("mp","industrializacao","compras","icms","ipi","pis","cofins","cbs","ibs_uf","ibs_mun")
def num(v):
    return _num(v)
def soma(rows,k):
    valores=[num(r.get(k)) for r in rows]
    validos=[v for v in valores if v is not None]
    return str(sum(validos,Decimal(0))) if validos else None
def unificar(vendas,compras):
    # Uma linha por NF/OP; sem OP comprovada, permanece a venda por SC.
    # Distribui somente compras ja conciliadas, por quantidade faturada.
    # O ultimo grupo recebe o ajuste de centavos, sem duplicar compras.
    por_op={}
    linhas=[]
    for v in vendas:
        r={k:v.get(k) for k in ("op","sc","descricao","nf","emissao","cliente","tipo","qtde_faturada","venda")}
        for k in CAMPOS:
            if k!="venda":
                r["v_"+k]=v.get(k)
        for k in CAMPOS_COMPRA:
            r["c_"+k]=None
        r["nfs_compra"]=None
        r["compra_rastreada"]=False
        linhas.append(r)
        if v.get("codigo_op") is not None:
            por_op.setdefault(str(v["codigo_op"]),[]).append(r)
    cent=Decimal("0.01")
    for c in compras:
        grupo=por_op.get(str(c.get("codigo_op")),[])
        qtde=num(c.get("qtde_faturada"))
        quantidades=[num(r.get("qtde_faturada")) for r in grupo]
        if not grupo or qtde is None or qtde<=0 or any(q is None or q<=0 for q in quantidades):
            continue
        if abs(sum(quantidades,Decimal(0))-qtde)>Decimal("0.000001"):
            continue
        # Usa totais exatos ate a etapa de arredondamento.
        totais={k:num(c.get(k)) for k in CAMPOS_COMPRA}
        alocado={k:Decimal(0) for k in CAMPOS_COMPRA}
        acumulado=Decimal(0)
        for r,q in zip(grupo,quantidades):
            acumulado+=q
            for k,total in totais.items():
                if total is None:
                    continue
                # Diferenca de arredondamentos acumulados, sem residuo negativo.
                alvo=(total*acumulado/qtde).quantize(cent,rounding=ROUND_HALF_UP)
                if acumulado==sum(quantidades,Decimal(0)):
                    alvo=total.quantize(cent,rounding=ROUND_HALF_UP)
                valor=alvo-alocado[k]
                alocado[k]=alvo
                r["c_"+k]=str(valor)
            # Compras totais = materia-prima + industrializacao na linha.
            if r["c_mp"] is not None and r["c_industrializacao"] is not None:
                r["c_compras"]=str(num(r["c_mp"])+num(r["c_industrializacao"]))
            r["nfs_compra"]=c.get("nfs_compra")
            r["compra_rastreada"]=True
    return linhas

def formatar(payload):
    vendas=payload.get("vendas") or []
    compras=[]
    for raw in payload.get("compras") or []:
        r=dict(raw)
        # Reutiliza os criterios documentais da V4: aqui o saldo e a
        # quantidade faturada de uma OP produzida integralmente.
        r["situacao"]="EM ELABORACAO"
        r["qtde_em_elaboracao"]=r.get("qtde_faturada_periodo")
        if r.get("uso_historico_excedido"):
            continue
        # Grupo 4/5 e beneficiamento comprado, nao outra materia-prima.
        # Para validar a conciliacao quantitativa, tratar como item comprado.
        r["detalhes_consumo"]=[dict(c) for c in r.get("detalhes_consumo",[])]
        industrializados=set()
        valido=True
        for c in r["detalhes_consumo"]:
            if num(c.get("cod_familia"))==4 and num(c.get("cod_grupo"))==5:
                industrializados.add(str(c.get("cod_produto")))
                vinc=num(c.get("qtde_componente_vinculada")) or Decimal(0)
                ent=num(c.get("qtde_componente_entregue")) or Decimal(0)
                if vinc>0 and (abs(vinc-ent)>Decimal("0.000001") or
                               abs(ent-(num(c.get("qtde_utilizada")) or Decimal(0)))>Decimal("0.000001")):
                    valido=False
                    break
                c["familia"]="MATÉRIA PRIMA"
        if not valido or not _documentado(r):
            continue
        primeira=str(r.get("primeira_nf") or "")[:10]
        if not primeira:
            continue
        detalhes=r.get("detalhes_compras") or []
        if any(not d.get("dt_recebimento") or str(d["dt_recebimento"])[:10]>primeira for d in detalhes):
            continue
        saida={k:Decimal(0) for k in ("mp","industrializacao","compras")}
        impostos={k:[] for k in ("icms","ipi","pis","cofins","cbs","ibs_uf","ibs_mun")}
        for d in detalhes:
            f=num(d.get("fator_final"))
            val=num(d.get("valor_item"))
            if f is None or val is None:
                valido=False
                break
            cat="industrializacao" if str(d.get("cod_produto")) in industrializados else "mp"
            saida[cat]+=val*f
            saida["compras"]+=val*f
            for k in impostos:
                base=num(d.get(k))
                impostos[k].append(base*f if base is not None else None)
        if not valido:
            continue
        for k,vs in impostos.items():
            saida[k]=sum(vs,Decimal(0)) if vs and all(v is not None for v in vs) else None
        compras.append({"codigo_op":r.get("codigo_op"),"op":r.get("op"),"sc":r.get("sc"),"descricao":r.get("descricao"),
                        "nfs_venda":r.get("nfs_venda"),"nfs_compra":r.get("notas_fiscais"),
                        "qtde_faturada":r.get("qtde_faturada_periodo"),"venda_coberta":r.get("venda_coberta"),
                        **{k:str(v) if v is not None else None for k,v in saida.items()}})
    totais_v={k:soma(vendas,k) for k in CAMPOS}
    totais_c={k:soma(compras,k) if all(num(r.get(k)) is not None for r in compras) else None for k in CAMPOS_COMPRA}
    return {"versao_grade":2,"linhas":unificar(payload.get("vendas_unificadas") or [],compras),"vendas":vendas,"compras":compras,"totais_venda":totais_v,
            "totais_compra":totais_c,"venda_coberta":soma(compras,"venda_coberta"),
            "itens_sem_pis_cofins":sum(int(r.get("itens_sem_pis_cofins") or 0) for r in vendas),
            "nf_total":len(vendas),"ops_com_compras":len(compras),
            "gerado_em":datetime.now(timezone.utc).isoformat()}

def instalar_faturados_fiscal(app,engine,autenticar,shared_refresh_lock):
    router=APIRouter(prefix="/inventario_fiscal",dependencies=[Depends(autenticar)])
    path=Path(__file__).resolve().parent/"fiscal"/"FATURADOS_PERIODO.sql"
    cache=OrderedDict()
    guard=Lock()
    ativo=None
    ttl=1800
    def gerar(key):
        nonlocal ativo
        adquirido=False
        try:
            if shared_refresh_lock is not None:
                adquirido=shared_refresh_lock.acquire(timeout=240)
                if not adquirido:
                    raise RuntimeError("Servidor ocupado com outra atualizacao")
            sql=path.read_text(encoding="utf-8-sig")
            with engine.connect() as conn:
                with conn.begin():
                    conn.exec_driver_sql("SET TRANSACTION READ ONLY")
                    conn.exec_driver_sql("SET LOCAL statement_timeout = 240000")
                    conn.exec_driver_sql("SET LOCAL lock_timeout = 5000")
                    data=conn.execute(text(sql),{"inicio":key[0],"fim":key[1]}).scalar_one()
            if isinstance(data,str):
                import json
                data=json.loads(data)
            out=formatar(data)
            with guard:
                cache[key]={"status":"pronto","data":out,"hora":time.monotonic()}
                cache.move_to_end(key)
                while len(cache)>12:
                    cache.popitem(last=False)
        except Exception:
            LOG.exception("Falha consulta faturados por periodo")
            with guard:
                cache[key]={"status":"erro","hora":time.monotonic()}
                cache.move_to_end(key)
                while len(cache)>12:
                    cache.popitem(last=False)
        finally:
            if adquirido:
                shared_refresh_lock.release()
            with guard:
                ativo=None
    @router.get("/faturados")
    def faturados(inicio:date=Query(...),fim:date=Query(...),atualizar:bool=False):
        nonlocal ativo
        if fim<inicio or (fim-inicio).days>366 or fim>date.today():
            raise HTTPException(400,"Informe um periodo valido de ate 367 dias, sem datas futuras.")
        key=(inicio,fim)
        with guard:
            item=cache.get(key)
            if ativo==key:
                return {"status":"processando"}
            if item and item["status"]=="pronto" and not atualizar and time.monotonic()-item["hora"]<ttl:
                return {"status":"pronto",**item["data"]}
            if item and item["status"]=="erro" and not atualizar and time.monotonic()-item["hora"]<60:
                return {"status":"erro","mensagem":"Falha na consulta. Verifique o log da API e tente novamente."}
            if ativo is not None:
                return {"status":"ocupado"}
            ativo=key
            Thread(target=gerar,args=(key,),daemon=True,name="faturados-fiscal").start()
            return {"status":"processando"}
    app.include_router(router)
'''

def once(s,a,b):
    if s.count(a)!=1: raise RuntimeError("Trecho divergente: "+a[:100])
    return s.replace(a,b,1)

def sql_faturados(base):
    if "RASTREABILIDADE DOCUMENTAL V4" not in base or "SALDO PRODUCAO V3" not in base:
        raise RuntimeError("Instale antes a V4 do Inventario Fiscal.")
    a=base.index("/* 1. Estoque fisico")
    b=base.index("/* 3. Vendas:")
    s=base[:a]+PREFIX+"\n"+base[b:]
    # Inclui somente a industrializacao efetivamente cobrada (CFOP informado pelo cliente).
    old="    WHERE COALESCE(v.cancelado,0) = 0 AND p.familia = 'MATÉRIA PRIMA'\n      AND NOT (p.cod_familia IS NOT DISTINCT FROM 4 AND p.cod_grupo IN (4,5))"
    new="""    WHERE COALESCE(v.cancelado,0)=0 AND (
          (p.familia='MATÉRIA PRIMA' AND NOT (p.cod_familia IS NOT DISTINCT FROM 4 AND COALESCE(p.cod_grupo,0) IN (4,5)))
       OR (p.cod_familia=4 AND p.cod_grupo=5 AND regexp_replace(COALESCE(i.cfop::text,''),'[^0-9]','','g') IN ('1124','2124','5124','6124'))
    )"""
    s=once(s,old,new)
    s=once(s,"           i.total::numeric AS valor_item,","           i.total::numeric AS valor_item,\n           i.vl_icms::numeric AS icms, i.vl_ipi::numeric AS ipi,")
    # O historico nao depende do Kardex de saldo atual. O pipeline documental
    # rejeita vinculos ambiguos e compras sem consumo conciliado.
    # Controle adicional: producao destinada a outras OPs e a faturamentos
    # nao pode superar a quantidade de origem em toda a historia.
    s=once(s,"/* 8. Controle global de sobreposicao entre raizes. Nao ratear automaticamente o excedente. */",
           """uso_historico AS (
    SELECT o.cod_empresa,o.codigo AS origem,
           COALESCE(v.qtde,0)+COALESCE(a.entregue,0)>o.qtde+0.000001 AS excedido
    FROM ops o
    LEFT JOIN venda_op_historico v ON v.cod_empresa=o.cod_empresa AND v.codigo_op=o.codigo
    LEFT JOIN (
        SELECT cod_empresa,filha,SUM(qtde_entregue) AS entregue
        FROM arestas_base WHERE filha IS NOT NULL AND fator_entregue IS NOT NULL GROUP BY 1,2
    ) a ON a.cod_empresa=o.cod_empresa AND a.filha=o.codigo
),
uso_historico_raiz AS (
    SELECT h.cod_empresa,h.id_raiz,BOOL_OR(COALESCE(u.excedido,TRUE) OR x.cod_os IS NOT NULL) AS excedido
    FROM hierarquia_op h LEFT JOIN uso_historico u ON u.cod_empresa=h.cod_empresa AND u.origem=h.origem
    LEFT JOIN op_com_venda_ambigua x ON x.cod_empresa=h.cod_empresa AND x.cod_os=h.origem
    GROUP BY 1,2
),
/* 8. Controle global de sobreposicao entre raizes. Nao ratear automaticamente o excedente. */""")
    s=once(s,"SELECT\n    r.cod_empresa, r.id_raiz, r.situacao,","resultado_faturados AS (\nSELECT\n    v.qtde_faturada AS qtde_faturada_periodo,v.venda AS venda_coberta,v.primeira_nf,v.nfs AS nfs_venda,\n    COALESCE(uh.excedido,TRUE) AS uso_historico_excedido,\n    r.cod_empresa, r.id_raiz, r.situacao,")
    # A ultima CTE original termina em ')', sem virgula.
    s=once(s,")\n\nresultado_faturados AS (","),\n\nresultado_faturados AS (")
    s=once(s,"FROM raizes r\nLEFT JOIN ops o","FROM raizes r\nJOIN venda_op_periodo v ON v.cod_empresa=r.cod_empresa AND v.codigo_op=r.codigo_op\nLEFT JOIN uso_historico_raiz uh ON uh.cod_empresa=r.cod_empresa AND uh.id_raiz=r.id_raiz\nLEFT JOIN ops o")
    s=once(s,"ORDER BY r.situacao, r.sc, o.n_os, r.cod_deposito;",
           """ORDER BY r.sc,o.n_os
)
SELECT jsonb_build_object(
    'vendas',COALESCE((SELECT jsonb_agg(to_jsonb(n) ORDER BY emissao,nf,tipo) FROM vendas_nf n),'[]'::jsonb),
    'vendas_unificadas',COALESCE((SELECT jsonb_agg(to_jsonb(g) ORDER BY emissao,nf,tipo,op,sc,descricao) FROM vendas_unificadas g),'[]'::jsonb),
    'compras',COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY op) FROM resultado_faturados r),'[]'::jsonb)
);""")
    return s

def main():
    root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(r"C:\AUTOMACOES")
    auth=root/"inventario_fiscal_auth.py"
    cache=root/"inventario_fiscal_cache.py"
    if "def _documentado(r):" not in cache.read_text(encoding="utf-8-sig"):
        raise RuntimeError("V4 documental nao encontrada")
    a=auth.read_text(encoding="utf-8-sig")
    hook="    from faturados_fiscal_api import instalar_faturados_fiscal\n    instalar_faturados_fiscal(app, engine, autenticar, shared_refresh_lock)"
    if hook not in a:
        a=once(a,"    app.include_router(router)\n    base = Path(__file__).resolve().parent","    app.include_router(router)\n"+hook+"\n    base = Path(__file__).resolve().parent")
    sql=sql_faturados((root/"fiscal"/"INVENTARIO_FISCAL.sql").read_text(encoding="utf-8-sig"))
    plan={auth:a,root/"faturados_fiscal_api.py":MODULE,root/"fiscal"/"FATURADOS_PERIODO.sql":sql}
    for p,s in plan.items():
        if p.suffix==".py": compile(s,str(p),"exec")
    backup=root/"_backups"/("faturados_fiscal_"+datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    backup.mkdir(parents=True)
    existing=set()
    for p in plan:
        if p.exists():
            existing.add(p)
            b=backup/p.relative_to(root);b.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,b)
    done=[]
    try:
        for p,s in plan.items():
            p.parent.mkdir(parents=True,exist_ok=True)
            fd,tmp=tempfile.mkstemp(prefix=".fat-fiscal-",dir=p.parent)
            try:
                with os.fdopen(fd,"wb") as f:
                    f.write(s.encode("utf-8"));f.flush();os.fsync(f.fileno())
                os.replace(tmp,p);done.append(p)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)
    except Exception:
        for p in reversed(done):
            if p in existing: shutil.copy2(backup/p.relative_to(root),p)
            else: p.unlink(missing_ok=True)
        raise
    print("OK - Faturados: grade unica por NF e OP, com compras e tributos. Backup:",backup)
    print("Reinicie a API pelo START_API.BAT.")
    print("Consulta somente leitura, cache de 30 minutos por periodo, sessao U_ELABORACAO.")
if __name__=="__main__":
    try: main()
    except Exception as exc:
        print("ERRO:",exc);sys.exit(1)
