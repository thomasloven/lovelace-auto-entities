import { HassObject } from "./types";

export interface UsageEvent {
  entity_id?: string;
  when?: string | number;
  context_user_id?: string | null;
}

const CACHE_TTL = 3 * 60 * 1000;
const eventCache = new Map<string, { expires: number; events: UsageEvent[] | null }>();

/** Fetch logbook events for only the entities currently being sorted. */
export async function getUsageEvents(
  hass: HassObject,
  entityIds: string[],
  days = 30,
  now = Date.now()
): Promise<UsageEvent[] | null> {
  const ids = [...new Set(entityIds)].sort();
  if (!ids.length) return [];

  const key = `${days}:${ids.join(",")}`;
  const cached = eventCache.get(key);
  if (cached && cached.expires > now) return cached.events;

  const request = {
    type: "logbook/get_events",
    start_time: new Date(now - days * 24 * 60 * 60 * 1000).toISOString(),
    end_time: new Date(now).toISOString(),
    entity_ids: ids,
  };

  try {
    const response = await hass.callWS(request);
    const events = Array.isArray(response)
      ? response
      : Array.isArray(response?.events)
        ? response.events
        : null;
    eventCache.set(key, { expires: now + CACHE_TTL, events });
    return events;
  } catch (_error) {
    // Recorder/history may be unavailable or the user may lack access.
    // Cache the failure briefly to avoid hammering the websocket on renders.
    eventCache.set(key, { expires: now + CACHE_TTL, events: null });
    return null;
  }
}

export function countUsage(
  events: UsageEvent[],
  entityIds: string[],
  manualOnly = true
): Map<string, number> {
  const allowed = new Set(entityIds);
  const counts = new Map<string, number>();
  for (const event of events) {
    if (!event.entity_id || !allowed.has(event.entity_id)) continue;
    if (manualOnly && !event.context_user_id) continue;
    counts.set(event.entity_id, (counts.get(event.entity_id) ?? 0) + 1);
  }
  return counts;
}

export function sortByUsage<T>(
  values: T[],
  counts: Map<string, number>,
  getEntityId: (value: T) => string,
  getName: (value: T) => string,
  reverse = false
): T[] {
  return values
    .map((value, index) => ({ value, index, id: getEntityId(value) }))
    .sort((a, b) => {
      const aCount = counts.get(a.id) ?? 0;
      const bCount = counts.get(b.id) ?? 0;
      if ((aCount === 0) !== (bCount === 0)) return aCount === 0 ? 1 : -1;
      if (aCount !== bCount) return (reverse ? 1 : -1) * (aCount - bCount);
      const byName = getName(a.value).localeCompare(getName(b.value));
      return byName || a.index - b.index;
    })
    .map(({ value }) => value);
}
