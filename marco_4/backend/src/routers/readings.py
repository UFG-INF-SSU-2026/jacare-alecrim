from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status

from utils.auth import extract_websocket_token, verify_access_token

router: APIRouter = APIRouter(prefix="/api/v1/ws")


@router.websocket("/readings")
async def websocket(socket: WebSocket) -> None:
    token = extract_websocket_token(socket)
    if not token:
        await socket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    try:
        verify_access_token(token, socket.app.state.settings)
    except (ValueError, TypeError):
        await socket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    await socket.accept()
    socket.app.state.live.sockets.add(socket)
    try:
        while True:
            await socket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        socket.app.state.live.sockets.discard(socket)
