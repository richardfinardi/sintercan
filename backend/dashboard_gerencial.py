"""Acesso ao dashboard somente com sessão administrativa validada no backend."""
from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import Response
import httpx
router = APIRouter(prefix="/dashboard", tags=["Dashboard gerencial"])
FONTES = {"fat_pendentes":"/FAT_PENDENTES","fat_faturados":"/FAT_FATURADOS","pedido":"/pedido","rs":"/rs","carteira_nf":"/carteira_nf","producao":"/PRODUCAO","em_estoque":"/EM_ESTOQUE","contas_pagar":"/contas_pagar","rnc":"/rnc","qrs":"/qrs"}
async def validar(request, client):
    token=request.headers.get("authorization","")
    if not token.lower().startswith("bearer ") or not token[7:].strip():
        raise HTTPException(401,"Sessão administrativa obrigatória")
    result=await client.get("/permissoes/usuarios",headers={"Authorization":token})
    if result.status_code in (401,403):
        raise HTTPException(result.status_code,"Acesso exclusivo de gestores")
    if result.status_code!=200:
        raise HTTPException(503,"Não foi possível validar a permissão de gestor")
@router.get("/sessao")
async def sessao(request:Request):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=request.app),base_url="http://localhost") as client:
        await validar(request,client)
    return Response('{"ok":true}',media_type="application/json",headers={"Cache-Control":"no-store"})
@router.get("/fonte/{fonte}")
async def fonte(fonte:str,request:Request):
    if fonte not in FONTES:raise HTTPException(404,"Fonte desconhecida")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=request.app),base_url="http://localhost") as client:
        await validar(request,client)
        result=await client.get(FONTES[fonte])
    if result.status_code!=200 or "json" not in result.headers.get("content-type","").lower():
        raise HTTPException(502,"Fonte indisponível ou inválida: "+fonte)
    return Response(result.content,media_type="application/json",headers={"Cache-Control":"no-store"})
