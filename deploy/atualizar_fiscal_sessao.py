"""Sessao unica do Inventario Fiscal e classificacao de industrializacao."""
from pathlib import Path
from datetime import datetime
import os, shutil, tempfile, sys

def once(s,a,b):
    if b in s: return s
    if s.count(a)!=1: raise RuntimeError("Trecho divergente: "+a[:100])
    return s.replace(a,b,1)

def main():
    root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(r"C:\AUTOMACOES")
    mainpath=root/"main.py"
    authpath=root/"inventario_fiscal_auth.py"
    sqlpath=root/"fiscal"/"INVENTARIO_FISCAL.sql"
    cachepath=root/"inventario_fiscal_cache.py"
    paths=[mainpath,authpath,sqlpath,cachepath]
    src={p:p.read_text(encoding="utf-8-sig") for p in paths}
    m=src[mainpath]
    if "u_elaboracao" not in m: raise RuntimeError("U_ELABORACAO ainda nao integrado")
    m=once(m,'                return dict_row','''                emitir = getattr(app.state, "emitir_sessao_fiscal", None)
                if emitir is not None:
                    token_fiscal = emitir(usuario_upper, dict_row)
                    if token_fiscal:
                        dict_row["fiscal_access_token"] = token_fiscal
                return dict_row''')
    src[mainpath]=m
    a=src[authpath]
    if "u_elaboracao" not in a: raise RuntimeError("Autenticacao fiscal anterior")
    a=once(a,'    def autenticar(authorization: str = Header(default="")):', '''    def emitir_sessao(usuario, dados):
        if not any(_flag(dados.get(k)) for k in ("u_gestor", "u_elaboracao")):
            return None
        token = secrets.token_urlsafe(48)
        now = time.monotonic()
        with lock:
            for key, (_, expiry) in list(sessions.items()):
                if expiry <= now:
                    sessions.pop(key, None)
            sessions[token] = (usuario, now + ttl)
        return token

    app.state.emitir_sessao_fiscal = emitir_sessao

    def autenticar(authorization: str = Header(default="")):''')
    a=once(a,'''        validar_login(payload)
        permissoes(usuario)
        token = secrets.token_urlsafe(48)
        now = time.monotonic()
        with lock:
            for key, (_, expiry) in list(sessions.items()):
                if expiry <= now:
                    sessions.pop(key, None)
            sessions[token] = (usuario, now + ttl)''','''        dados = validar_login(payload)
        permissoes(usuario)
        token = dados.get("fiscal_access_token") or emitir_sessao(usuario, dados)
        if not token:
            raise HTTPException(403, "Sem permissao para Inventario Fiscal")''')
    src[authpath]=a
    s=src[sqlpath]
    if "REGRA INDUSTRIALIZACAO V2" not in s:
        # Nao conta remessas a terceiros como estoque fiscal independente ou consumo.
        s=once(s,"      AND NOT (d.cod_deposito=1 AND p.cod_familia=5)","      AND NOT (d.cod_deposito=1 AND p.cod_familia=5)\n      AND NOT (p.cod_familia IS NOT DISTINCT FROM 4 AND p.cod_grupo IS NOT DISTINCT FROM 4)")
        s=once(s,"           pr.cod_familia, pr.metodo_reposicao,","           pr.cod_familia, pr.cod_grupo, pr.metodo_reposicao,")
        s=once(s,"(COALESCE(a.qtd_produtoras,0) > 0 OR a.cod_familia IN (4,5)))","(COALESCE(a.qtd_produtoras,0) > 0 OR (a.cod_familia IN (4,5) AND NOT (a.cod_familia IS NOT DISTINCT FROM 4 AND a.cod_grupo IS NOT DISTINCT FROM 5))))")
        s=once(s,"    WHERE v.modulo_origem = 'M14'\n      AND LOWER(COALESCE(v.cancelado::text, '')) NOT IN ('1','true','t')","    WHERE v.modulo_origem = 'M14'\n      AND LOWER(COALESCE(v.cancelado::text, '')) NOT IN ('1','true','t')\n      AND NOT (pr.cod_familia IS NOT DISTINCT FROM 4 AND pr.cod_grupo IS NOT DISTINCT FROM 4)")
        s=once(s,"    WHERE COALESCE(v.cancelado,0) = 0 AND p.familia = 'MATÉRIA PRIMA'","    WHERE COALESCE(v.cancelado,0) = 0 AND p.familia = 'MATÉRIA PRIMA'\n      AND NOT (p.cod_familia IS NOT DISTINCT FROM 4 AND p.cod_grupo IN (4,5))")
        old="    WHERE p.familia='MATÉRIA PRIMA' OR p.cod_familia IN (4,5)"
        new="    WHERE (p.familia='MATÉRIA PRIMA' OR p.cod_familia IN (4,5))\n      AND NOT (p.cod_familia IS NOT DISTINCT FROM 4 AND p.cod_grupo IS NOT DISTINCT FROM 4)"
        if s.count(old)!=2: raise RuntimeError("Filtros de consumo divergentes")
        s=s.replace(old,new)
        s=once(s,"       p.cod_familia,p.familia,p.unidade,p.unidade_compra,p.fator_unid_conversao,","       p.cod_familia,p.cod_grupo,p.familia,p.unidade,p.unidade_compra,p.fator_unid_conversao,")
        s=once(s,"            WHEN p.cod_familia IN (4,5) THEN 'COMPONENTE FABRICADO - VALIDAR ORIGEM'","            WHEN p.cod_familia=4 AND p.cod_grupo=5 THEN 'INDUSTRIALIZACAO EXTERNA - SEPARADA DA MP'\n            WHEN p.cod_familia IN (4,5) THEN 'COMPONENTE FABRICADO - VALIDAR ORIGEM'")
        s=once(s,"           'SALDO FAMILIA 4/5 - DESTINACAO FISICA A CONFERIR', d.cod_deposito","           CASE WHEN p.cod_familia=4 AND p.cod_grupo=5 THEN 'INDUSTRIALIZACAO EXTERNA - SALDO A CLASSIFICAR'\n                ELSE 'SALDO FAMILIA 4/5 - DESTINACAO FISICA A CONFERIR' END, d.cod_deposito")
        s="/* REGRA INDUSTRIALIZACAO V2: familia 4 grupo 4 excluido; grupo 5 separado da MP. */\n"+s
    src[sqlpath]=s
    c=src[cachepath]
    c=once(c,'if raw.get("version") != 1:','if raw.get("version") != 2:')
    c=once(c,'{"version": 1, "timestamp": timestamp, "rows": rows}','{"version": 2, "timestamp": timestamp, "rows": rows}')
    src[cachepath]=c
    for p,s in src.items():
        if p.suffix==".py": compile(s,str(p),"exec")
    backup=root/"_backups"/("fiscal_sessao_"+datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    backup.mkdir(parents=True)
    for p in paths:
        b=backup/p.relative_to(root)
        b.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(p,b)
    done=[]
    try:
        for p,s in src.items():
            fd,tmp=tempfile.mkstemp(prefix=".fiscal-",dir=p.parent)
            try:
                with os.fdopen(fd,"wb") as f:
                    f.write(s.encode("utf-8")); f.flush(); os.fsync(f.fileno())
                os.replace(tmp,p); done.append(p)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)
    except Exception:
        for p in reversed(done): shutil.copy2(backup/p.relative_to(root),p)
        raise
    print("OK - Sessao unica e classificacao de industrializacao.")
    print("Backup:",backup)
    print("Reinicie a API. Cache V2 sera reconstruido.")
    print("Entre no portal uma vez. Nao precisa confirmar senha no modulo.")
    print("Nenhuma alteracao no banco.")
if __name__=="__main__":
    try: main()
    except Exception as e:
        print("ERRO:",e);sys.exit(1)
