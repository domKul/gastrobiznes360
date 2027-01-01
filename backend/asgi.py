import os

from django.conf import settings
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "backend.settings")
django_app = get_asgi_application()

if settings.GASTRO_MCP_ORIGIN:
    from .chatgpt_mcp import build_mcp

    mcp_app = build_mcp(settings.GASTRO_MCP_ORIGIN)
else:
    mcp_app = None


async def application(scope, receive, send):
    if mcp_app is not None and (
        scope["type"] == "lifespan"
        or scope.get("path") in {"/mcp", "/.well-known/oauth-protected-resource/mcp"}
    ):
        await mcp_app(scope, receive, send)
    elif scope["type"] == "lifespan":
        while True:
            message = await receive()
            if message["type"] == "lifespan.startup":
                await send({"type": "lifespan.startup.complete"})
            elif message["type"] == "lifespan.shutdown":
                await send({"type": "lifespan.shutdown.complete"})
                return
    else:
        await django_app(scope, receive, send)
