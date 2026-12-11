"""Dashboard: reutiliza sessão autenticada do portal e revalida U_GESTOR no banco."""
from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool
import httpx
router = APIRouter(prefix="/dashboard", tags=["Dashboard gerencial"])
FONTES = {"fat_pendentes":"/FAT_PENDENTES","fat_faturados":"/FAT_FATURADOS","pedido":"/pedido","rs":"/rs","carteira_nf":"/carteira_nf","producao":"/PRODUCAO","em_estoque":"/EM_ESTOQUE","contas_pagar":"/contas_pagar","rnc":"/rnc","qrs":"/qrs"}
async def validar(request):
    token=request.headers.get("authorization","")
    if not token.lower().startswith("bearer ") or not token[7:].strip():
        raise HTTPException(401,"Sessão do portal obrigatória")
    autenticar=getattr(request.app.state,"validar_sessao_portal",None)
    if not callable(autenticar):
        raise HTTPException(503,"Validação compartilhada ainda não integrada")
    user=await run_in_threadpool(autenticar,token)
    if not isinstance(user,dict) or str(user.get("u_gestor",0)).strip().lower() not in ("1","true","t"):
        raise HTTPException(403,"Acesso exclusivo de gestores")
@router.get("/sessao")
async def sessao(request:Request):
    await validar(request)
    return Response('{"ok":true}',media_type="application/json",headers={"Cache-Control":"no-store"})
@router.get("/fonte/{fonte}")
async def fonte(fonte:str,request:Request):
    await validar(request)
    if fonte not in FONTES:raise HTTPException(404,"Fonte desconhecida")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=request.app),base_url="http://localhost") as client:
        result=await client.get(FONTES[fonte])
    if result.status_code!=200 or "json" not in result.headers.get("content-type","").lower():
        raise HTTPException(502,"Fonte indisponível ou inválida: "+fonte)
    return Response(result.content,media_type="application/json",headers={"Cache-Control":"no-store"})
