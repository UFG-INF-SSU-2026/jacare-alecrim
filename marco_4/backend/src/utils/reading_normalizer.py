import math

from config import CHANNELS
from models.contracts import FieldValue, Reading

MIN_ENTRY_ID: int = 1


class ReadingNormalizer:
    def __init__(self, channel_id: int) -> None:
        self.channel_id: int = channel_id

    def normalize(self, data: object) -> Reading:
        if not isinstance(data, dict):
            raise ValueError("Leitura inválida")  # noqa: TRY004 - Preserva contrato ValueError.
        fields = self._normalize_fields(data)
        result: Reading = {"channel_id": self.channel_id, "fields": fields}
        self._add_metadata(result, data)
        return result

    def _normalize_fields(self, data: dict[str, object]) -> dict[str, FieldValue]:
        if not any(k in data for k in CHANNELS[self.channel_id]["fields"]):
            raise ValueError("Leitura inválida")
        fields: dict[str, FieldValue] = {}
        for key in CHANNELS[self.channel_id]["fields"]:
            if key not in data:
                continue
            fields[key] = self._normalize_field_value(key, data[key])
        return fields

    def _normalize_field_value(self, key: str, value: object) -> FieldValue:
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, (str, int, float)):
            raise ValueError("Campo inválido")  # noqa: TRY004 - Preserva contrato ValueError.
        number = float(value)
        meta = CHANNELS[self.channel_id]["fields"][key]
        states = meta.get("states")
        if states is not None:
            if (
                not math.isfinite(number)
                or not number.is_integer()
                or int(number) not in states
            ):
                raise ValueError("Estado inválido")
            return int(number)
        if meta["type"] == "integer":
            if (
                not math.isfinite(number)
                or not number.is_integer()
                or int(number) < MIN_ENTRY_ID
            ):
                raise ValueError("Inteiro inválido")
            return int(number)
        if math.isfinite(number):
            return number
        if not isinstance(value, str):
            raise ValueError("Número JSON não finito")  # noqa: TRY004 - Preserva contrato ValueError.
        # O DHT pode publicar a string nan; preserve-a, sem inventar uma medição.
        return value

    @staticmethod
    def _add_metadata(result: Reading, data: dict[str, object]) -> None:
        entry_id = data.get("entry_id")
        if entry_id is not None:
            if type(entry_id) is not int or entry_id < MIN_ENTRY_ID:
                raise ValueError("entry_id inválido")
            result["entry_id"] = entry_id
        created_at = data.get("created_at")
        if created_at is not None:
            if not isinstance(created_at, str):
                raise ValueError("Timestamp inválido")
            result["created_at"] = created_at
