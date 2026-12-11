"""Atualiza o dashboard e reutiliza a sessão já emitida pelo login do portal."""
from pathlib import Path
from datetime import datetime
import ast, os, shutil, sys
main=Path("main.py")
auth=Path("inventario_fiscal_auth.py")
module=Path("dashboard_gerencial.py")
for p in (main,auth,module):
    if not p.is_file():sys.exit("Arquivo ausente: "+str(p))
try:import httpx
except ImportError:sys.exit("Instale httpx no Python da API: python -m pip install httpx")
source=main.read_text(encoding="utf-8-sig")
auth_source=auth.read_text(encoding="utf-8-sig")
if "emitir_sessao_fiscal" not in source or "app.state.emitir_sessao_fiscal" not in auth_source:
    sys.exit("Sessão compartilhada do portal ainda não instalada. Nenhuma alteração em main.py ou autenticação.")
marker="app.include_router(dashboard_gerencial_router)"
updated=source
if marker not in source:
    tree=ast.parse(source)
    if not any(isinstance(n,(ast.Assign,ast.AnnAssign)) and any(isinstance(t,ast.Name) and t.id=="app" for t in (n.targets if isinstance(n,ast.Assign) else [n.target])) for n in tree.body):
        sys.exit("Instância app não localizada; nenhuma alteração.")
    block="\n# Dashboard Gerencial Sintercan\nfrom dashboard_gerencial import router as dashboard_gerencial_router\napp.include_router(dashboard_gerencial_router)\n"
    lines=source.splitlines(keepends=True)
    guard=next((n for n in tree.body if isinstance(n,ast.If) and "__name__" in ast.unparse(n.test) and "__main__" in ast.unparse(n.test)),None)
    if guard:
        lines.insert(guard.lineno-1,block+"\n")
        updated="".join(lines)
    else:updated=source+"\n"+block
auth_marker="    app.state.validar_sessao_portal = autenticar"
auth_updated=auth_source
if auth_marker not in auth_source:
    tree=ast.parse(auth_source)
    outer=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="conectar_inventario_fiscal"]
    if len(outer)!=1:sys.exit("Autenticação fiscal divergente. Nenhuma alteração.")
    defs=[n for n in outer[0].body if isinstance(n,ast.FunctionDef) and n.name=="autenticar"]
    if len(defs)!=1:sys.exit("Validador compartilhado não localizado. Nenhuma alteração.")
    lines=auth_source.splitlines(keepends=True)
    lines.insert(defs[0].end_lineno,"\n"+auth_marker+"\n")
    auth_updated="".join(lines)
for p,s in ((main,updated),(auth,auth_updated),(module,module.read_text(encoding="utf-8-sig"))):
    compile(s,str(p),"exec")
backup=Path("_backups")/("dashboard_sessao_"+datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
backup.mkdir(parents=True)
for p in (main,auth):shutil.copy2(p,backup/p.name)
done=[]
try:
    for p,s,old in ((main,updated,source),(auth,auth_updated,auth_source)):
        if s==old:continue
        tmp=p.with_suffix(".dashboard.tmp")
        tmp.write_text(s,encoding="utf-8")
        os.replace(tmp,p)
        done.append(p)
except Exception:
    for p in reversed(done):shutil.copy2(backup/p.name,p)
    raise
print("Dashboard integrado à sessão única do portal. Backup:",backup)
print("Reinicie a API e entre no portal uma vez. Sem login adicional no dashboard.")
