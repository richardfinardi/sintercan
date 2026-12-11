"""Atualiza o modulo fiscal instalado para CSENHA.U_ELABORACAO.
Nao altera o banco, nem as regras do inventario ou o cache.
"""
from pathlib import Path
from datetime import datetime
import os, shutil, tempfile, sys

OLD="u_inventario_fiscal"
NEW="u_elaboracao"

def replace_once(s, old, new, label):
    if new in s:
        return s
    if s.count(old) != 1:
        raise RuntimeError("Trecho divergente: " + label)
    return s.replace(old,new,1)

def main():
    root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(r"C:\AUTOMACOES")
    paths=[root/"main.py",root/"inventario_fiscal_auth.py",root/"inventario_fiscal_cache.py"]
    originals={p:p.read_bytes() for p in paths}
    sources={p:b.decode("utf-8-sig") for p,b in originals.items()}
    for p in paths:
        if OLD not in sources[p] and NEW not in sources[p]:
            raise RuntimeError("Instalacao fiscal nao reconhecida: "+p.name)
        sources[p]=sources[p].replace(OLD,NEW)
    mainpath=paths[0]
    s=sources[mainpath]
    if "inventario_fiscal_cache = conectar_inventario_fiscal(" not in s:
        raise RuntimeError("Modulo fiscal nao instalado")
    s=replace_once(s,"'u_producao_valor', 'u_gestor',","'u_producao_valor', 'u_elaboracao', 'u_gestor',","lista de permissoes")
    s=replace_once(s,"    u_gestor: int = Field(ge=0, le=1)","    u_elaboracao: int | None = Field(default=None, ge=0, le=1)\n    u_gestor: int = Field(ge=0, le=1)","modelo de permissoes")
    # Clientes antigos podem omitir o novo campo sem apagar a permissao.
    s=replace_once(s,"    valores = payload.model_dump() if hasattr(payload, 'model_dump') else payload.dict()","    valores = payload.model_dump(exclude_none=True) if hasattr(payload, 'model_dump') else payload.dict(exclude_none=True)","payload")
    s=replace_once(s,"    set_sql = ', '.join(f'{campo} = :{campo}'\n                        for campo in _CAMPOS_PERMISSOES_SINTERCAN)","    set_sql = ', '.join(f'{campo} = :{campo}'\n                        for campo in _CAMPOS_PERMISSOES_SINTERCAN if campo in valores)","atualizacao de permissoes")
    if s.count("COALESCE(to_jsonb(csenha)->>'u_elaboracao', '0') as u_elaboracao") != 2:
        raise RuntimeError("Campos do login/me divergentes")
    sources[mainpath]=s
    for p,s in sources.items():
        compile(s,str(p),"exec")
    backup=root/"_backups"/("elaboracao_"+datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    backup.mkdir(parents=True)
    for p in paths: shutil.copy2(p,backup/p.name)
    installed=[]
    try:
        for p,s in sources.items():
            fd,tmp=tempfile.mkstemp(prefix=".elaboracao-",dir=root)
            try:
                with os.fdopen(fd,"wb") as f:
                    f.write(s.encode("utf-8"))
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp,p)
                installed.append(p)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)
    except Exception:
        for p in reversed(installed): shutil.copy2(backup/p.name,p)
        raise
    print("OK - U_ELABORACAO integrado ao login, me, gerenciador e API fiscal.")
    print("Backup:",backup)
    print("Reinicie a API pelo START_API.BAT habitual.")
    print("Nenhuma alteracao no banco, no SQL fiscal ou no cache.")
if __name__=="__main__":
    try: main()
    except Exception as e:
        print("ERRO:",e)
        sys.exit(1)
