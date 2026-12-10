"""Shared types for channel metadata, readings, auth, and actuator config."""

from typing import Literal, NotRequired, TypedDict

type FieldValue = int | float | str | None
type Role = Literal["viewer", "operator"]
type AcConfigStatus = Literal["idle", "sent", "applied", "rejected"]


class Reading(TypedDict):
    channel_id: int
    fields: dict[str, FieldValue]
    entry_id: NotRequired[int]
    created_at: NotRequired[str]


class FieldMetadata(TypedDict):
    name: str
    type: Literal["float", "integer"]
    unit: NotRequired[str]
    states: NotRequired[dict[int, str]]


class ChannelMetadata(TypedDict):
    name: str
    fields: dict[str, FieldMetadata]


class Channel(ChannelMetadata):
    channel_id: int


class AuthenticatedUser(TypedDict):
    username: str
    role: Role
    exp: int


class TokenResponse(TypedDict):
    access_token: str
    token_type: Literal["bearer"]
    expires_in: int
    role: Role
    username: str


class AcThresholdStatus(TypedDict):
    status: AcConfigStatus
    command_id: int | None
    requested_threshold_c: float | None
    applied_threshold_c: float | None
    device_min_c: float
    device_max_c: float
    sent_at: str | None
    confirmed_at: str | None
    device_entry_id: int | None
