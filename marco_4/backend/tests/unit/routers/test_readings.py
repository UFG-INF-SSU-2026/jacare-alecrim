import json
from unittest.mock import Mock

import pytest
from conftest import ClientFactory, make_test_settings
from starlette import status
from starlette.websockets import WebSocketDisconnect

from constants import ACTUATOR_CHANNEL_ID, SENSOR_CHANNEL_ID
from models.contracts import Reading
from utils.auth import create_access_token


def test_mqtt_callback_to_two_websockets_and_shutdown(
    client_for: ClientFactory,
    sensor_payload: dict[str, object],
    expected_sensor: Reading,
) -> None:
    settings = make_test_settings()
    token = create_access_token("viewer", "viewer", settings)
    with client_for(settings=settings) as client:
        live = client.app.state.live
        with client.websocket_connect(f"/api/v1/ws/readings?token={token}") as first:
            with client.websocket_connect(
                "/api/v1/ws/readings",
                headers={"Authorization": f"Bearer {token}"},
            ) as second:
                live.on_message(
                    None,
                    None,
                    Mock(
                        topic=f"channels/{SENSOR_CHANNEL_ID}/subscribe",
                        payload=json.dumps(sensor_payload).encode(),
                    ),
                )
                assert first.receive_json() == second.receive_json() == expected_sensor
            live.on_message(
                None,
                None,
                Mock(
                    topic=f"channels/{ACTUATOR_CHANNEL_ID}/subscribe",
                    payload=b'{"field1":"1"}',
                ),
            )
            assert first.receive_json() == {
                "channel_id": ACTUATOR_CHANNEL_ID,
                "fields": {"field1": 1},
            }
        assert not live.sockets
    assert not live.tasks and not live.sockets and live.stopping
    assert client.app.state.http.is_closed


@pytest.mark.parametrize(
    "query",
    ["", "?token=invalid.token.here"],
    ids=["missing-token", "invalid-token"],
)
def test_websocket_rejects_unauthenticated_client(
    client_for: ClientFactory, query: str
) -> None:
    with client_for() as client:
        with (
            pytest.raises(WebSocketDisconnect) as exc,
            client.websocket_connect(f"/api/v1/ws/readings{query}"),
        ):
            pass
        assert exc.value.code == status.WS_1008_POLICY_VIOLATION
        assert not client.app.state.live.sockets
