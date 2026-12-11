"""Inventario Fiscal V4: publica somente registros com rastreabilidade documental.
Preserva a base integral no cache local, sem alterar o PostgreSQL.
"""
from pathlib import Path
from datetime import datetime
import os, shutil, tempfile, sys

def once(s,a,b):
    if b in s: return s
    if s.count(a)!=1: raise RuntimeError("Trecho divergente: "+a[:160])
    return s.replace(a,b,1)

FILTER = '''
def _num(v):
    try:
        n = Decimal(str(v))
        return n if n.is_finite() else None
    except (ValueError, TypeError, ArithmeticError):
        return None

def _eq(a, b):
    a, b = _num(a), _num(b)
    return a is not None and b is not None and abs(a-b) <= Decimal("0.000001")

def _positive(v):
    n = _num(v)
    return n is not None and n > 0

def _nonnegative(v):
    n = _num(v)
    return n is not None and n >= 0

def _present(v):
    return v is not None and str(v).strip() not in ("", "0", "None")

def _documentado(r):
    # Aprovacao documental e quantitativa, NAO reconhecimento de credito fiscal.
    if r.get("situacao") not in ("EM ELABORACAO", "ESTOQUE ACABADO"):
        return False
    if not _present(r.get("codigo_op")) or r.get("conferencia") != "COMPRAS VINCULADAS - CONSUMO E CREDITO A VALIDAR":
        return False
    for key in ("origens_compartilhadas", "origens_sobrepostas", "origens_acima_100",
                "itens_pendentes", "itens_sem_pis_ou_cofins", "ciclos_hierarquia",
                "vinculos_hierarquia_indefinidos", "entregas_indefinidas",
                "ops_sem_compra_direta", "itens_mp_sem_cobertura",
                "itens_mp_compra_pendente", "itens_mp_consumo_indefinido",
                "eventos_candidato_unico", "eventos_multiplos_candidatos", "eventos_sem_candidato"):
        if not _eq(r.get(key), 0):
            return False
    if not _positive(r.get("percentual_op_considerado")) or _num(r["percentual_op_considerado"]) > 100:
        return False
    if not all(_nonnegative(r.get(k)) for k in ("mp_total_vinculada", "pis_vinculado", "cofins_vinculado")):
        return False
    if r["situacao"] == "EM ELABORACAO":
        if not _nonnegative(r.get("qtde_produzida")) or not _positive(r.get("qtde_em_elaboracao")):
            return False
    elif r.get("situacao_origem") != "ORIGEM UNICA INFERIDA PELO KARDEX" or not _positive(r.get("qtde_estoque")):
        return False
    if r.get("situacao_comercial") == "VALIDAR QUANTIDADES COMERCIAIS":
        return False

    compras = r["detalhes_compras"]
    consumo = r["detalhes_consumo"]
    hierarquia = r["detalhes_hierarquia"]
    if not compras or not consumo or not hierarquia or r["detalhes_candidatos_nf"]:
        return False
    for h in hierarquia:
        if not _positive(h.get("fator_vinculado")) or not _eq(h.get("fator_vinculado"), h.get("fator_entregue")):
            return False
        if not _nonnegative(h.get("fator_global")) or _num(h["fator_global"]) > Decimal("1.000001"):
            return False

    def chave(op, produto, guid):
        if not all(_present(x) for x in (op, produto, guid)):
            return None
        return (str(op), str(produto), str(guid).strip())

    por_lm, vistos = {}, set()
    for d in compras:
        if not all(_present(d.get(k)) for k in ("guid_vinculo","guid_item_nf","codigo_entrada",
                   "n_nf","fornecedor","dt_recebimento","numero_item","cfop","cst_q06","cst_s06")):
            return False
        if not all(_nonnegative(d.get(k)) for k in ("valor_item","pis","cofins","valor_mp_rateado","pis_rateado","cofins_rateado")):
            return False
        if not _positive(d.get("qtde_vinculada")) or not _positive(d.get("fator_final")) or _num(d["fator_final"]) > Decimal("1.000001"):
            return False
        if not _eq(d.get("fator_op"), d.get("fator_op_entregue")):
            return False
        v = str(d["guid_vinculo"])
        if v in vistos:
            return False
        vistos.add(v)
        k = chave(d.get("codigo_op_origem"), d.get("cod_produto"), d.get("guid_lm"))
        if k is None:
            return False
        por_lm[k] = por_lm.get(k, Decimal(0)) + _num(d["qtde_vinculada"])

    conciliadas = set()
    for c in consumo:
        k = chave(c.get("codigo_op"), c.get("cod_produto"), c.get("guid_lm"))
        if k is None or not _eq(c.get("linhas_lm"),1) or not _nonnegative(c.get("qtde_utilizada")):
            return False
        utilizada = _num(c["qtde_utilizada"])
        if c.get("familia") == "MATÉRIA PRIMA":
            comprada = por_lm.get(k, Decimal(0))
            if not _eq(utilizada, comprada):
                return False
            if not _eq(c.get("qtde_compra_validada") or 0, comprada):
                return False
            if k in por_lm:
                if k in conciliadas:
                    return False
                conciliadas.add(k)
        elif _num(c.get("cod_familia")) in (4,5):
            # Componente: a quantidade usada precisa estar respaldada por
            # vinculo de producao exato da lista de materiais e entrega da filha.
            if not _eq(c.get("vinculos_componente_pendentes"),0):
                return False
            if not _eq(utilizada,c.get("qtde_componente_vinculada")) or not _eq(utilizada,c.get("qtde_componente_entregue")):
                return False
        else:
            return False
    return conciliadas == set(por_lm)

'''

def patch_sql(s):
    if "RASTREABILIDADE DOCUMENTAL V4" in s: return s
    if "SALDO PRODUCAO V3" not in s or "REGRA INDUSTRIALIZACAO V2" not in s:
        raise RuntimeError("SQL ainda nao contem as correcoes V2 industrializacao e V3 saldo produzido.")
    s=once(s,"    SELECT DISTINCT v.cod_empresa, v.cod_os AS pai, v.guid_linha,",
           "    SELECT DISTINCT v.cod_empresa, v.cod_os AS pai, v.guid_linha,\n           v.cod_produto, COALESCE(NULLIF(BTRIM(v.guid_lm),''),'') AS guid_lm,")
    s=once(s,"origens AS (SELECT DISTINCT cod_empresa, origem FROM hierarquia_op),",
           """origens AS (SELECT DISTINCT cod_empresa, origem FROM hierarquia_op),
componentes_lm AS (
    SELECT a.cod_empresa,a.pai AS cod_os,a.cod_produto,a.guid_lm,
           SUM(a.qtde_vinculada) FILTER (WHERE a.fator IS NOT NULL AND a.filha<>a.pai) AS qtde_vinculada,
           SUM(a.qtde_entregue) FILTER (WHERE a.fator IS NOT NULL AND a.fator_entregue IS NOT NULL AND a.filha<>a.pai) AS qtde_entregue,
           COUNT(*) FILTER (WHERE a.fator IS NULL OR a.fator_entregue IS NULL
                            OR a.filha=a.pai OR a.guid_lm='') AS pendentes
    FROM arestas_base a
    JOIN origens o ON o.cod_empresa=a.cod_empresa AND o.origem=a.pai
    WHERE a.cod_familia IN (4,5)
    GROUP BY a.cod_empresa,a.pai,a.cod_produto,a.guid_lm
),""")
    s=once(s,"    SELECT cod_empresa,cod_os,cod_produto,guid_lm FROM compras_lm\n),\nconsumo AS (",
           "    SELECT cod_empresa,cod_os,cod_produto,guid_lm FROM compras_lm\n    UNION\n    SELECT cod_empresa,cod_os,cod_produto,guid_lm FROM componentes_lm\n),\nconsumo AS (")
    s=once(s,"       l.qtde_reservada,l.qtde_entregue,\n       s.linhas_saida",
           """       l.qtde_reservada,l.qtde_entregue,
       COALESCE(f.qtde_vinculada,0) AS qtde_componente_vinculada,
       COALESCE(f.qtde_entregue,0) AS qtde_componente_entregue,
       COALESCE(f.pendentes,0) AS vinculos_componente_pendentes,
       s.linhas_saida""")
    s=once(s,"LEFT JOIN compras_lm c ON c.cod_empresa=k.cod_empresa AND c.cod_os=k.cod_os AND c.cod_produto=k.cod_produto AND c.guid_lm=k.guid_lm",
           """LEFT JOIN compras_lm c ON c.cod_empresa=k.cod_empresa AND c.cod_os=k.cod_os AND c.cod_produto=k.cod_produto AND c.guid_lm=k.guid_lm
LEFT JOIN componentes_lm f ON f.cod_empresa=k.cod_empresa AND f.cod_os=k.cod_os AND f.cod_produto=k.cod_produto AND f.guid_lm=k.guid_lm""")
    return "/* RASTREABILIDADE DOCUMENTAL V4: evidencia de consumo dos componentes por GUID LM. */\n"+s

def patch_cache(c):
    if "def _documentado(r):" in c: return c
    c=once(c,"def _prepare(rows, timestamp):",FILTER+"\ndef _prepare(rows, timestamp):")
    c=once(c,"    summary, index = [], {}","    summary, index, seen = [], {}, set()")
    c=once(c,'        if key in index:\n            raise ValueError(f"Raiz duplicada: {key}")',
           '        if key in seen:\n            raise ValueError(f"Raiz duplicada: {key}")\n        seen.add(key)')
    c=once(c,"        summary.append({k: v for k, v in row.items() if k not in DETAILS})",
           """        if not _documentado(row):
            continue
        row = dict(row)
        row["rastreabilidade_documental"] = True
        row["conferencia"] = "DOCUMENTACAO E QUANTIDADES CONCILIADAS"
        row["aviso"] = "Valores documentados e rateados. Nao representam credito fiscal apurado."
        summary.append({k: v for k, v in row.items() if k not in DETAILS})""")
    c=once(c,'if raw.get("version") != 3:','if raw.get("version") != 4:')
    c=once(c,'{"version": 3, "timestamp": timestamp, "rows": rows}','{"version": 4, "timestamp": timestamp, "rows": rows}')
    c=once(c,'            return {"disponivel": snap is not None, "atualizando": self._updating,',
           '            return {"criterio_documental": 4, "disponivel": snap is not None, "atualizando": self._updating,')
    return c

def main():
    root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(r"C:\AUTOMACOES")
    sqlpath=root/"fiscal"/"INVENTARIO_FISCAL.sql"
    cachepath=root/"inventario_fiscal_cache.py"
    paths=[sqlpath,cachepath]
    src={p:p.read_text(encoding="utf-8-sig") for p in paths}
    src[sqlpath]=patch_sql(src[sqlpath])
    src[cachepath]=patch_cache(src[cachepath])
    compile(src[cachepath],str(cachepath),"exec")
    backup=root/"_backups"/("fiscal_documental_"+datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    backup.mkdir(parents=True)
    for p in paths:
        b=backup/p.relative_to(root); b.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(p,b)
    done=[]
    try:
        for p,content in src.items():
            fd,tmp=tempfile.mkstemp(prefix=".fiscal-doc-",dir=p.parent)
            try:
                with os.fdopen(fd,"wb") as f:
                    f.write(content.encode("utf-8")); f.flush(); os.fsync(f.fileno())
                os.replace(tmp,p); done.append(p)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)
    except Exception:
        for p in reversed(done): shutil.copy2(backup/p.relative_to(root),p)
        raise
    print("OK - Inventario Fiscal: somente registros conciliados.")
    print("Backup:",backup)
    print("Reinicie a API pelo START_API.BAT. O cache V4 sera reconstruido.")
    print("Base integral preservada no servidor; registros excluidos nao sao publicados.")
    print("Nenhuma alteracao no banco.")
if __name__=="__main__":
    try: main()
    except Exception as exc:
        print("ERRO:",exc);sys.exit(1)
