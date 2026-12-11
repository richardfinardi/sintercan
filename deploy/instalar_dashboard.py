from pathlib import Path
from datetime import datetime
import ast,shutil,sys
main=Path("main.py")
module=Path("dashboard_gerencial.py")
if not main.is_file() or not module.is_file():sys.exit("Execute na pasta do main.py e dashboard_gerencial.py.")
try:import httpx
except ImportError:sys.exit("Instale httpx no Python da API: python -m pip install httpx")
source=main.read_text(encoding="utf-8-sig")
marker="app.include_router(dashboard_gerencial_router)"
if marker in source:sys.exit("Dashboard já integrado. Reinicie a API.")
tree=ast.parse(source)
if not any(isinstance(n,(ast.Assign,ast.AnnAssign)) and any(isinstance(t,ast.Name) and t.id=="app" for t in (n.targets if isinstance(n,ast.Assign) else [n.target])) for n in tree.body):sys.exit("Instância app não localizada; nenhuma alteração.")
block="\n# Dashboard Gerencial Sintercan\nfrom dashboard_gerencial import router as dashboard_gerencial_router\napp.include_router(dashboard_gerencial_router)\n"
lines=source.splitlines(keepends=True)
guard=next((n for n in tree.body if isinstance(n,ast.If) and "__name__" in ast.unparse(n.test) and "__main__" in ast.unparse(n.test)),None)
if guard:
    lines.insert(guard.lineno-1,block+"\n")
    updated="".join(lines)
else:updated=source+"\n"+block
compile(updated,str(main),"exec")
compile(module.read_text(encoding="utf-8-sig"),str(module),"exec")
backup=main.with_name("main.dashboard."+datetime.now().strftime("%Y%m%d_%H%M%S")+".bak")
shutil.copy2(main,backup)
tmp=main.with_suffix(".dashboard.tmp")
tmp.write_text(updated,encoding="utf-8")
tmp.replace(main)
print("Dashboard integrado. Backup:",backup)
print("Reinicie a API. GET /dashboard/sessao sem token deve retornar 401.")
