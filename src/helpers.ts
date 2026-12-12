import { HassObject } from "./types";

export const loadHaForm = async () => {
  if (customElements.get("ha-form")) return;

  const helpers = await (window as any).loadCardHelpers?.();
  if (!helpers) return;
  const card = await helpers.createCardElement({ type: "entity" });
  if (!card) return;
  await card.getConfigElement();
};

export const compare_deep = (a: any, b: any) => {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (!(a instanceof Object && b instanceof Object)) return false;
  for (const x in a) {
    if (!a.hasOwnProperty(x)) continue;
    if (!b.hasOwnProperty(x)) return false;
    if (a[x] === b[x]) continue;
    if (typeof a[x] !== "object") return false;
    if (!compare_deep(a[x], b[x])) return false;
  }
  for (const x in b) {
    if (!b.hasOwnProperty(x)) continue;
    if (!a.hasOwnProperty(x)) return false;
  }
  return true;
};

(window as any).autoEntities_cache = (window as any).autoEntities_cache ?? {};
const cache = (window as any).autoEntities_cache;

// Each registry is fetched once per page and shared by every card. A fetch can
// fail, e.g. with "Connection lost" when the websocket drops while it is in
// flight. A failed fetch is kept only until a retry time (5 s, doubling up to
// 60 s while fetches keep failing), so the cards recover once the connection
// is back, without a page reload and without more than one fetch per registry
// at a time.
const RETRY_MIN_MS = 5000;
const RETRY_MAX_MS = 60000;
const watched = new WeakSet<Promise<any>>();
// The failed promise and when it may be retried, per registry. Only that promise is
// discarded, so a fetch another copy of this script already retried is left alone.
const failed: Record<string, { promise: Promise<any>; retryAt: number }> = {};
const retryDelay: Record<string, number> = {};
// Monotonic, so a clock being set back can't delay the retry.
const now = () => performance.now();

function watch(key: string, promise: Promise<any>) {
  if (watched.has(promise)) return;
  watched.add(promise);
  promise.then(
    () => {
      if (cache[key] === promise) retryDelay[key] = 0;
    },
    () => {
      if (cache[key] !== promise) return;
      const delay = retryDelay[key]
        ? Math.min(retryDelay[key] * 2, RETRY_MAX_MS)
        : RETRY_MIN_MS;
      retryDelay[key] = delay;
      failed[key] = { promise, retryAt: now() + delay };
    }
  );
}

function getRegistry(key: string, fetch: () => Promise<any>): Promise<any> {
  const f = failed[key];
  if (f && (cache[key] !== f.promise || now() >= f.retryAt)) {
    if (cache[key] === f.promise) cache[key] = undefined;
    delete failed[key];
  }
  cache[key] = cache[key] ?? fetch();
  watch(key, cache[key]);
  return cache[key];
}

export function getAreas(hass) {
  return getRegistry("areas", () => cacheByProperty(hass, "area", "area_id"));
}
export function getFloors(hass) {
  return getRegistry("floors", () =>
    cacheByProperty(hass, "floor", "floor_id")
  );
}
export function getDevices(hass) {
  return getRegistry("devices", () => cacheByProperty(hass, "device", "id"));
}
export function getEntities(hass) {
  return getRegistry("entities", () =>
    cacheByProperty(hass, "entity", "entity_id")
  );
}
export function getLabels(hass) {
  return getRegistry("labels", () =>
    cacheByProperty(hass, "label", "label_id")
  );
}

function cacheByProperty<T>(
  hass: HassObject,
  type: string,
  property: keyof T,
): Promise<Record<string, T>> {
  return hass.callWS({ type: `config/${type}_registry/list` }).then((items: T[]) => {
    return items.reduce((acc, item) => {
      const key = item[property];
      if (typeof key === "string" || typeof key === "number") {
        acc[String(key)] = item;
      }
      return acc;
    }, {} as Record<string, T>);
  });
}

// Debugging helper
// (window as any).AutoEntities = {
//   getAreas,
//   getDevices,
//   getEntities,
//   getLabels,
//   getFloors,
// };
