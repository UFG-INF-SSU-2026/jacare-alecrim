from http import HTTPStatus

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from constants import (
    ACTUATOR_CHANNEL_ID,
    MAX_PROTOCOL_THRESHOLD_C,
    MIN_PROTOCOL_THRESHOLD_C,
)
from models.contracts import AcThresholdStatus
from utils.auth import require_operator, require_user
from utils.thingspeak_readings_client import ThingSpeakReadingsClient
from utils.thingspeak_talkback_client import ThingSpeakTalkBackClient

router: APIRouter = APIRouter(prefix="/api/v1/actuators")


class AcThresholdPayload(BaseModel):
    threshold_c: float = Field(
        allow_inf_nan=False,
        ge=MIN_PROTOCOL_THRESHOLD_C,
        le=MAX_PROTOCOL_THRESHOLD_C,
    )


@router.post(
    "/ac-threshold",
    status_code=HTTPStatus.ACCEPTED,
    dependencies=[Depends(require_operator)],
)
async def set_ac_threshold(
    request: Request, payload: AcThresholdPayload
) -> AcThresholdStatus:
    talkback = ThingSpeakTalkBackClient(
        request.app.state.http, request.app.state.settings
    )
    command_id, sent_at = await talkback.enqueue_ac_threshold(payload.threshold_c)
    return request.app.state.ac_config.mark_sent(
        command_id, payload.threshold_c, sent_at
    )


@router.get("/ac-threshold", dependencies=[Depends(require_user)])
async def get_ac_threshold(request: Request) -> AcThresholdStatus:
    readings = ThingSpeakReadingsClient(
        request.app.state.http, request.app.state.settings
    )
    try:
        latest = await readings.fetch_readings(ACTUATOR_CHANNEL_ID, latest=True)
    except HTTPException as exc:
        if exc.status_code == HTTPStatus.NOT_FOUND:
            return request.app.state.ac_config.snapshot()
        raise
    return request.app.state.ac_config.reconcile(latest)
