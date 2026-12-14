from fastapi import HTTPException

RETRY_AFTER_SECONDS = 30


class BodyBudget:
    def __init__(self, app, limit: int):
        self.app = app
        self.limit = limit
        self.used = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        held = 0

        async def counted():
            nonlocal held
            message = await receive()
            size = len(message.get("body", b"")) if message["type"] == "http.request" else 0
            if size:
                if self.used + size > self.limit:
                    raise HTTPException(status_code=503, detail="SERVER_BUSY", headers={"Retry-After": str(RETRY_AFTER_SECONDS)})
                self.used += size
                held += size
            return message

        try:
            await self.app(scope, counted, send)
        finally:
            self.used -= held
