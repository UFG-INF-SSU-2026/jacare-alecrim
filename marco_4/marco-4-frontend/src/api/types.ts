export const SENSOR_CHANNEL_ID = 3499366;
export const ACTUATOR_CHANNEL_ID = 3540202;

export type FieldValue = number | string | null;

export interface FieldMetadata {
  name: string;
  type: 'float' | 'integer';
  unit?: string;
  states?: Record<string, string>;
}

export interface Channel {
  channel_id: number;
  name: string;
  fields: Record<string, FieldMetadata>;
}

export interface Reading {
  channel_id: number;
  fields: Record<string, FieldValue>;
  entry_id?: number;
  created_at?: string;
}

export interface HealthStatusResponse {
  status: string;
}

export type HealthResponse = HealthStatusResponse;

export interface ReadingsQueryParams {
  limit?: number;
  start?: string | null;
  end?: string | null;
  field?: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses a backend field value to a finite number, or null if absent / "nan" / non-finite.
 * Preserves backend DHT "nan" semantics without inventing synthetic measurements.
 */
export function parseFiniteFieldNumber(value: FieldValue | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const trimmed = value.trim().toLowerCase();
  if (trimmed === '' || trimmed === 'nan') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isNanFieldValue(value: FieldValue | undefined): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'nan';
}

export function normalizeHealthResponse(raw: unknown): HealthResponse {
  if (isRecord(raw) && typeof raw.status === 'string') {
    return { status: raw.status };
  }
  throw new Error('Resposta inválida do endpoint /health');
}

export function normalizeChannelsResponse(raw: unknown): Channel[] {
  if (!Array.isArray(raw)) {
    throw new Error('Resposta inválida do endpoint /api/v1/channels');
  }
  return raw
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item) => {
      const channelId = Number(item.channel_id);
      if (!Number.isInteger(channelId)) {
        throw new Error('channel_id inválido na lista de canais');
      }
      const fields: Record<string, FieldMetadata> = {};
      if (isRecord(item.fields)) {
        for (const [key, meta] of Object.entries(item.fields)) {
          if (!isRecord(meta)) continue;
          const states: Record<string, string> | undefined = isRecord(meta.states)
            ? Object.fromEntries(
                Object.entries(meta.states).map(([k, v]) => [String(k), String(v)])
              )
            : undefined;
          fields[key] = {
            name: typeof meta.name === 'string' ? meta.name : key,
            type: meta.type === 'integer' ? 'integer' : 'float',
            ...(typeof meta.unit === 'string' ? { unit: meta.unit } : {}),
            ...(states ? { states } : {}),
          };
        }
      }
      return {
        channel_id: channelId,
        name: typeof item.name === 'string' ? item.name : `Canal ${channelId}`,
        fields,
      };
    });
}

export function normalizeReading(raw: unknown): Reading {
  if (!isRecord(raw)) {
    throw new Error('Leitura inválida recebida da API');
  }
  const channelId = Number(raw.channel_id);
  if (!Number.isInteger(channelId)) {
    throw new Error('channel_id inválido na leitura');
  }
  const fields: Record<string, FieldValue> = {};
  if (isRecord(raw.fields)) {
    for (const [key, val] of Object.entries(raw.fields)) {
      if (
        val === null ||
        typeof val === 'number' ||
        typeof val === 'string'
      ) {
        fields[key] = val;
      }
    }
  }
  const result: Reading = {
    channel_id: channelId,
    fields,
  };
  if (typeof raw.entry_id === 'number' && Number.isInteger(raw.entry_id)) {
    result.entry_id = raw.entry_id;
  }
  if (typeof raw.created_at === 'string') {
    result.created_at = raw.created_at;
  }
  return result;
}

export function normalizeReadingsResponse(raw: unknown): Reading[] {
  if (!Array.isArray(raw)) {
    throw new Error('Lista de leituras inválida recebida da API');
  }
  return raw.map(normalizeReading);
}
