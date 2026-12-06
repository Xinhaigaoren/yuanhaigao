import {normalizeLiveWeather,weatherConditionForCode,liveWeatherStatus,
    liveWeatherRefreshMs,liveWeatherMaxAgeMs} from './weather-data.js';

// A fixed city-level model location, not device GPS or a campus sensor. This URL
// is also the exact external GET allowlist in the Android WebView client.
export const liveWeatherUrl = 'https://api.open-meteo.com/v1/forecast?latitude=44.57149&longitude=129.38539&current=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timeformat=unixtime&timezone=UTC&forecast_days=1';
export const liveWeatherCacheKey = 'yhg.liveWeather.hailin.v1';
export const liveWeatherTimeoutMs = 10000;
export const liveWeatherRetryMs = 5 * 60 * 1000;
export const liveWeatherForceIntervalMs = 60 * 1000;

export function parseOpenMeteoWeather(value, fetchedAt = Date.now()) {
    const current = value?.current, units = value?.current_units;
    if (!current || !units || units.time !== 'unixtime' || units.temperature_2m !== '°C' ||
        units.cloud_cover !== '%' || units.precipitation !== 'mm' || units.wind_speed_10m !== 'm/s' ||
        units.wind_direction_10m !== '°' || !Number.isSafeInteger(current.time) ||
        !Number.isFinite(value.latitude) || !Number.isFinite(value.longitude) ||
        Math.abs(value.latitude-44.57149) > .5 || Math.abs(value.longitude-129.38539) > .5) return null;
    const snapshot = normalizeLiveWeather({provider:'open-meteo',location:'hailin',
        code:current.weather_code,condition:weatherConditionForCode(current.weather_code),
        tempC:current.temperature_2m,cloudCover:current.cloud_cover,precipitation:current.precipitation,
        windSpeed:current.wind_speed_10m,windDirection:current.wind_direction_10m,
        observedAt:current.time*1000,fetchedAt}, fetchedAt);
    return snapshot && liveWeatherStatus(snapshot,fetchedAt) !== 'unavailable' ? snapshot : null;
}

function browserStorage() { try { return globalThis.localStorage; } catch { return null; } }

export function createLiveWeather({onUpdate = () => {}, fetch:fetchWeather = globalThis.fetch?.bind(globalThis),
    storage = browserStorage(), target = globalThis.document, now = Date.now,
    setTimer = globalThis.setTimeout.bind(globalThis), clearTimer = globalThis.clearTimeout.bind(globalThis),
    AbortController:Abort = globalThis.AbortController} = {}) {
    let snapshot = null, enabled = false, disposed = false, loading = false, error = '';
    let timer = null, timeout = null, controller = null, pending = null, generation = 0;
    let nextRefreshAt = 0, lastAttemptAt = -Infinity;
    try {
        const cached = JSON.parse(storage?.getItem(liveWeatherCacheKey) || 'null');
        if (cached?.version === 1) snapshot = normalizeLiveWeather(cached.snapshot, now());
    } catch { /* A malformed or unavailable cache never prevents play. */ }
    const visible = () => target?.hidden !== true;
    function getState() {
        return {snapshot:snapshot ? {...snapshot} : null,status:liveWeatherStatus(snapshot,now()),
            loading,error,nextRefreshAt};
    }
    function emit() { if (!disposed) onUpdate(getState()); }
    function cancelTimer() { if (timer !== null) clearTimer(timer); timer = null; }
    function schedule() {
        cancelTimer();
        if (!enabled || disposed || !visible() || pending) return;
        timer = setTimer(() => { timer = null; refresh(); }, Math.min(3600000,Math.max(1,nextRefreshAt-now())));
    }
    function cancelRequest() {
        generation++;
        if (timeout !== null) clearTimer(timeout);
        timeout = null;
        controller?.abort(); controller = null; pending = null; loading = false;
    }
    function refresh({force = false} = {}) {
        if (!enabled || disposed || !visible()) return Promise.resolve(getState());
        if (pending || loading) return pending || Promise.resolve(getState());
        const at = now(), minimum = lastAttemptAt + liveWeatherForceIntervalMs;
        if (at < minimum || !force && at < nextRefreshAt) { schedule(); return Promise.resolve(getState()); }
        const version = generation;
        lastAttemptAt = at;
        nextRefreshAt = at + liveWeatherRetryMs;
        loading = true; error = ''; emit(); cancelTimer();
        if (disposed || version !== generation || !enabled || !visible()) return Promise.resolve(getState());
        controller = typeof Abort === 'function' ? new Abort() : null;
        const requestController = controller;
        const signal = controller?.signal;
        let rejectTimeout;
        const timedOut = new Promise((_, reject) => { rejectTimeout = reject; });
        timeout = setTimer(() => {
            if (disposed || version !== generation) return;
            timeout = null;
            requestController?.abort(); rejectTimeout(new Error('timeout'));
        }, liveWeatherTimeoutMs);
        const request = async () => {
            if (typeof fetchWeather !== 'function') throw new Error('network');
            const response = await fetchWeather(liveWeatherUrl, {method:'GET',mode:'cors',credentials:'omit',
                cache:'no-store',redirect:'error',headers:{Accept:'application/json'},signal});
            if (!response?.ok) throw new Error('network');
            const body = await response.json();
            const value = parseOpenMeteoWeather(body,now());
            if (!value) throw new Error('data');
            return value;
        };
        const work = Promise.race([request(),timedOut]).then(value => {
            if (disposed || version !== generation || !enabled || !visible()) return;
            snapshot = value;
            nextRefreshAt = Math.min(value.fetchedAt + liveWeatherRefreshMs,
                value.observedAt + liveWeatherMaxAgeMs);
            error = '';
            try { storage?.setItem(liveWeatherCacheKey,JSON.stringify({version:1,snapshot:value})); } catch { /* Session cache. */ }
        }).catch(reason => {
            if (disposed || version !== generation || !enabled || !visible()) return;
            error = reason?.message === 'timeout' ? '天气服务连接超时，稍后自动重试。' :
                reason?.message === 'data' ? '天气数据暂不可用，稍后自动重试。' : '暂时无法连接天气服务，稍后自动重试。';
            nextRefreshAt = now() + liveWeatherRetryMs;
        }).finally(() => {
            if (version !== generation || disposed) return;
            if (timeout !== null) clearTimer(timeout);
            timeout = null; controller = null; pending = null; loading = false;
            emit(); schedule();
        }).then(getState);
        pending = work;
        return work;
    }
    function setEnabled(value) {
        const next = Boolean(value);
        if (disposed || next === enabled) return getState();
        enabled = next;
        if (!enabled) { cancelTimer(); cancelRequest(); emit(); return getState(); }
        if (!nextRefreshAt && snapshot) nextRefreshAt = Math.min(snapshot.fetchedAt + liveWeatherRefreshMs,
            snapshot.observedAt + liveWeatherMaxAgeMs);
        emit();
        if (visible()) refresh();
        return getState();
    }
    function visibilityChanged() {
        if (disposed || !enabled) return;
        if (!visible()) { cancelTimer(); cancelRequest(); emit(); }
        else refresh();
    }
    target?.addEventListener?.('visibilitychange',visibilityChanged);
    return {setEnabled,refresh,getState,
        dispose() {
            if (disposed) return;
            enabled = false; cancelTimer(); cancelRequest(); disposed = true;
            target?.removeEventListener?.('visibilitychange',visibilityChanged);
        }};
}
