"""Rastreamento do ciclo enviado -> aplicado/rejeitado para o limite do AC."""

from constants import (
    ACTUATOR_CHANNEL_ID,
    COMMAND_REJECTED,
    DEVICE_MAX_AC_THRESHOLD_C,
    DEVICE_MIN_AC_THRESHOLD_C,
)
from models.contracts import AcConfigStatus, AcThresholdStatus, Reading


class AcThresholdTracker:
    def __init__(self) -> None:
        self.status: AcConfigStatus = "idle"
        self.command_id: int | None = None
        self.requested_threshold_c: float | None = None
        self.applied_threshold_c: float | None = None
        self.sent_at: str | None = None
        self.confirmed_at: str | None = None
        self.device_entry_id: int | None = None

    def mark_sent(
        self, command_id: int, threshold_c: float, sent_at: str
    ) -> AcThresholdStatus:
        self.status = "sent"
        self.command_id = command_id
        self.requested_threshold_c = round(threshold_c, 2)
        self.sent_at = sent_at
        self.confirmed_at = None
        self.device_entry_id = None
        return self.snapshot()

    def reconcile(self, reading: Reading) -> AcThresholdStatus:
        if reading["channel_id"] != ACTUATOR_CHANNEL_ID:
            return self.snapshot()
        fields = reading["fields"]
        field4 = fields.get("field4")
        if type(field4) in (int, float):
            self.applied_threshold_c = float(field4)

        field5 = fields.get("field5")
        if type(field5) is int and (
            self.command_id is None or self.command_id == field5
        ):
            field6 = fields.get("field6")
            self.command_id = field5
            self.status = "rejected" if field6 == COMMAND_REJECTED else "applied"
            self.confirmed_at = reading.get("created_at")
            self.device_entry_id = reading.get("entry_id")
        return self.snapshot()

    def snapshot(self) -> AcThresholdStatus:
        return {
            "status": self.status,
            "command_id": self.command_id,
            "requested_threshold_c": self.requested_threshold_c,
            "applied_threshold_c": self.applied_threshold_c,
            "device_min_c": DEVICE_MIN_AC_THRESHOLD_C,
            "device_max_c": DEVICE_MAX_AC_THRESHOLD_C,
            "sent_at": self.sent_at,
            "confirmed_at": self.confirmed_at,
            "device_entry_id": self.device_entry_id,
        }
