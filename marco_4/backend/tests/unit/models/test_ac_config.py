from constants import (
    ACTUATOR_CHANNEL_ID,
    COMMAND_APPLIED,
    COMMAND_REJECTED,
    DEVICE_MAX_AC_THRESHOLD_C,
    DEVICE_MIN_AC_THRESHOLD_C,
    SENSOR_CHANNEL_ID,
)
from models.ac_config import AcThresholdTracker


def test_tracker_lifecycle_sent_to_applied_and_rejected() -> None:
    tracker = AcThresholdTracker()
    assert tracker.snapshot() == {
        "status": "idle",
        "command_id": None,
        "requested_threshold_c": None,
        "applied_threshold_c": None,
        "device_min_c": DEVICE_MIN_AC_THRESHOLD_C,
        "device_max_c": DEVICE_MAX_AC_THRESHOLD_C,
        "sent_at": None,
        "confirmed_at": None,
        "device_entry_id": None,
    }

    # Ignores sensor channel readings.
    assert (
        tracker.reconcile(
            {
                "channel_id": SENSOR_CHANNEL_ID,
                "fields": {"field1": 29.0},
            }
        )["status"]
        == "idle"
    )

    sent = tracker.mark_sent(101, 24.556, "2026-12-09T00:00:00Z")
    assert sent["status"] == "sent"
    assert sent["requested_threshold_c"] == 24.56
    assert sent["applied_threshold_c"] is None

    # Stale ACK for an earlier command does not mark 101 as applied.
    still_sent = tracker.reconcile(
        {
            "channel_id": ACTUATOR_CHANNEL_ID,
            "fields": {"field4": 28.0, "field5": 100, "field6": COMMAND_APPLIED},
            "entry_id": 10,
            "created_at": "2026-12-09T00:00:05Z",
        }
    )
    assert still_sent["status"] == "sent"
    assert still_sent["applied_threshold_c"] == 28.0

    applied = tracker.reconcile(
        {
            "channel_id": ACTUATOR_CHANNEL_ID,
            "fields": {"field4": 24.56, "field5": 101, "field6": COMMAND_APPLIED},
            "entry_id": 11,
            "created_at": "2026-12-09T00:00:15Z",
        }
    )
    assert applied["status"] == "applied"
    assert applied["applied_threshold_c"] == 24.56
    assert applied["confirmed_at"] == "2026-12-09T00:00:15Z"
    assert applied["device_entry_id"] == 11

    # New command rejected by device keeps previous applied threshold intact.
    tracker.mark_sent(102, 50.0, "2026-12-09T00:01:00Z")
    rejected = tracker.reconcile(
        {
            "channel_id": ACTUATOR_CHANNEL_ID,
            "fields": {"field4": 24.56, "field5": 102, "field6": COMMAND_REJECTED},
            "entry_id": 12,
            "created_at": "2026-12-09T00:01:12Z",
        }
    )
    assert rejected["status"] == "rejected"
    assert rejected["requested_threshold_c"] == 50.0
    assert rejected["applied_threshold_c"] == 24.56
    assert rejected["device_entry_id"] == 12
