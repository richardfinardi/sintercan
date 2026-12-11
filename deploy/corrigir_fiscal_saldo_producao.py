"""Corrige o saldo de producao em elaboracao, preservando regras fiscais anteriores."""
from pathlib import Path
from datetime import datetime
import os, shutil, tempfile, sys

def once(s,a,b):
    if b in s: return s
    if s.count(a)!=1: raise RuntimeError("Trecho divergente: "+a[:160])
    return s.replace(a,b,1)

def main():
    root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(r"C:\AUTOMACOES")
    sqlpath=root/"fiscal"/"INVENTARIO_FISCAL.sql"
    cachepath=root/"inventario_fiscal_cache.py"
    paths=[sqlpath,cachepath]
    src={p:p.read_text(encoding="utf-8-sig") for p in paths}
    s=src[sqlpath]
    if "SALDO PRODUCAO V3" not in s:
        s=once(s,"           aprovado, concluido, cancelado\n    FROM tos","""           aprovado, concluido, cancelado,
           qtde_prod_total::numeric AS qtde_produzida,
           qtde_nao_produzida::numeric AS qtde_nao_produzida,
           qtde_produzida_estoque::numeric AS qtde_produzida_estoque,
           qtde_entrada_pa::numeric AS qtde_entrada_pa,
           CASE WHEN qtde > 0 THEN GREATEST(
               qtde::numeric
               - GREATEST(COALESCE(qtde_prod_total::numeric,0),0)
               - GREATEST(COALESCE(qtde_nao_produzida::numeric,0),0),
               0
           ) END AS qtde_em_elaboracao
    FROM tos""")
        s=once(s,"           1::numeric AS fator_raiz,\n           'OP ABERTA - CONSUMO A VALIDAR'::text AS situacao_origem, NULL::integer AS cod_deposito\n    FROM ops o WHERE o.concluido = 0","""           o.qtde_em_elaboracao / NULLIF(o.qtde::numeric,0) AS fator_raiz,
           CASE WHEN o.qtde_prod_total IS NULL THEN 'OP ABERTA - PRODUCAO NAO INFORMADA - CONFERIR'
                ELSE 'SALDO DE PRODUCAO - CONSUMO A VALIDAR' END::text AS situacao_origem,
           NULL::integer AS cod_deposito
    FROM ops o WHERE o.concluido = 0 AND (o.qtde_em_elaboracao > 0.000001 OR o.qtde_em_elaboracao IS NULL)""".replace("o.qtde_prod_total","o.qtde_produzida"))
        s=once(s,"    o.concluido AS op_concluida, r.qtde_op, r.saldo AS qtde_estoque,","""    o.concluido AS op_concluida, r.qtde_op,
    o.qtde_produzida, o.qtde_nao_produzida, o.qtde_produzida_estoque, o.qtde_entrada_pa,
    CASE WHEN r.situacao='EM ELABORACAO' THEN o.qtde_em_elaboracao END AS qtde_em_elaboracao,
    r.saldo AS qtde_estoque,""")
        s=once(s,"         WHEN r.situacao = 'ESTOQUE ACABADO' AND o.concluido = 0 THEN 'OP ABERTA - POSSIVEL SOBREPOSICAO'","""         WHEN r.situacao = 'EM ELABORACAO' AND (o.qtde_produzida IS NULL OR r.fator_raiz IS NULL)
              THEN 'QUANTIDADE DE PRODUCAO A CONFERIR'
         WHEN r.situacao = 'ESTOQUE ACABADO' AND o.concluido = 0
              AND (o.qtde_produzida IS NULL OR r.saldo > o.qtde_produzida + 0.000001)
              THEN 'OP ABERTA - PRODUCAO OU SALDO A CONFERIR'""")
        s="/* SALDO PRODUCAO V3: somente quantidade ainda a produzir como raiz em elaboracao. */\n"+s
    src[sqlpath]=s
    c=src[cachepath]
    if 'if raw.get("version") != 3:' not in c:
        versions=[v for v in (1,2) if ('if raw.get("version") != '+str(v)+':') in c]
        if len(versions)!=1: raise RuntimeError("Versao anterior do cache nao reconhecida")
        v=versions[0]
        c=once(c,'if raw.get("version") != '+str(v)+':','if raw.get("version") != 3:')
        c=once(c,'{"version": '+str(v)+', "timestamp": timestamp, "rows": rows}','{"version": 3, "timestamp": timestamp, "rows": rows}')
    src[cachepath]=c
    compile(c,str(cachepath),"exec")
    backup=root/"_backups"/("fiscal_saldo_"+datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    backup.mkdir(parents=True)
    for p in paths:
        b=backup/p.relative_to(root); b.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(p,b)
    done=[]
    try:
        for p,content in src.items():
            fd,tmp=tempfile.mkstemp(prefix=".fiscal-saldo-",dir=p.parent)
            try:
                with os.fdopen(fd,"wb") as f:
                    f.write(content.encode("utf-8")); f.flush(); os.fsync(f.fileno())
                os.replace(tmp,p); done.append(p)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)
    except Exception:
        for p in reversed(done): shutil.copy2(backup/p.relative_to(root),p)
        raise
    print("OK - Saldo de producao corrigido. Backup:",backup)
    print("OP aberta com producao completa nao entra em elaboracao.")
    print("OP parcial: materiais e tributos rateados pelo saldo a produzir.")
    print("Cache anterior preservado em disco, mas nao sera servido pela V3.")
    print("Reinicie a API pelo START_API.BAT habitual.")
    print("Nenhuma alteracao no banco.")
if __name__=="__main__":
    try: main()
    except Exception as exc:
        print("ERRO:",exc);sys.exit(1)
