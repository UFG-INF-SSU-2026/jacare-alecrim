import json
from datetime import UTC, datetime
from http import HTTPStatus

import httpx
from fastapi import HTTPException

from config import Settings


class ThingSpeakTalkBackClient:
    def __init__(self, client: httpx.AsyncClient, settings: Settings) -> None:
        self.client: httpx.AsyncClient = client
        self.settings: Settings = settings

    async def enqueue_ac_threshold(self, threshold_c: float) -> tuple[int, str]:
        if self.settings.talkback_id is None or not self.settings.talkback_api_key:
            raise HTTPException(
                HTTPStatus.SERVICE_UNAVAILABLE,
                "TalkBack não configurado no backend",
            )
        command_string = json.dumps(
            {"type": "SET_AC_THRESHOLD", "threshold_c": round(threshold_c, 2)},
            separators=(",", ":"),
        )
        try:
            response = await self.client.post(
                f"{self.settings.thingspeak_base_url}/talkbacks/{self.settings.talkback_id}/commands.json",
                data={
                    "api_key": self.settings.talkback_api_key,
                    "command_string": command_string,
                },
            )
            response.raise_for_status()
            data: object = response.json()
        except httpx.TimeoutException:
            raise HTTPException(
                HTTPStatus.GATEWAY_TIMEOUT, "Timeout do ThingSpeak TalkBack"
            ) from None
        except httpx.RequestError:
            raise HTTPException(
                HTTPStatus.SERVICE_UNAVAILABLE, "ThingSpeak TalkBack indisponível"
            ) from None
        except (httpx.HTTPStatusError, ValueError, TypeError):
            raise HTTPException(
                HTTPStatus.BAD_GATEWAY,
                "Resposta inválida ou acesso negado pelo ThingSpeak TalkBack",
            ) from None

        if not isinstance(data, dict):
            raise HTTPException(
                HTTPStatus.BAD_GATEWAY,
                "Resposta inválida ou acesso negado pelo ThingSpeak TalkBack",
            )
        command_id = data.get("id")
        if type(command_id) is not int or command_id < 1:
            raise HTTPException(
                HTTPStatus.BAD_GATEWAY,
                "Resposta inválida ou acesso negado pelo ThingSpeak TalkBack",
            )
        created_at_raw = data.get("created_at")
        created_at = (
            created_at_raw
            if isinstance(created_at_raw, str) and created_at_raw
            else datetime.now(UTC).isoformat().replace("+00:00", "Z")
        )
        return command_id, created_at
