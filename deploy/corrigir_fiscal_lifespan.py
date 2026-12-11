"""Corrige a inicializacao do cache fiscal sem alterar SQL ou permissoes."""
from pathlib import Path
from datetime import datetime
import os
import shutil
import tempfile
import sys

OLD = '''    app.add_event_handler("startup", cache.start)
    app.add_event_handler("shutdown", cache.stop)'''
NEW = '''    # Preserva o ciclo de vida existente da API e dos outros modulos.
    from contextlib import asynccontextmanager
    lifespan_anterior = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan_fiscal(application):
        async with lifespan_anterior(application) as state:
            cache.start()
            try:
                yield state
            finally:
                cache.stop()

    app.router.lifespan_context = lifespan_fiscal'''

def main():
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r"C:\AUTOMACOES")
    target = root / "inventario_fiscal_cache.py"
    src = target.read_text(encoding="utf-8-sig")
    if NEW in src:
        print("Correcao ja aplicada. Reinicie a API.")
        return
    if src.count(OLD) != 1:
        raise RuntimeError("Trecho de inicializacao divergente; nada foi alterado.")
    patched = src.replace(OLD, NEW, 1)
    compile(patched, str(target), "exec")
    backup = root / "_backups" / ("fiscal_lifespan_" + datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    backup.mkdir(parents=True)
    shutil.copy2(target, backup / target.name)
    fd, temp = tempfile.mkstemp(prefix=".fiscal-lifespan-", dir=root)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(patched.encode("utf-8"))
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp, target)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)
    print("OK - Inicializacao corrigida via lifespan.")
    print("Backup:", backup)
    print("Reinicie a API pelo START_API.BAT.")
    print("SQL, permissoes e cache mantidos.")

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ERRO:", exc)
        sys.exit(1)
