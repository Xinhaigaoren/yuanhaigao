export const liveWeatherRefreshMs = 15 * 60 * 1000;
export const liveWeatherFreshMs = liveWeatherRefreshMs;
export const liveWeatherMaxAgeMs = 2 * 60 * 60 * 1000;
export const liveWeatherFutureToleranceMs = 60 * 60 * 1000;
const earliestWeatherTime = Date.UTC(2020, 0, 1);
const rainCodes = new Set([51,53,55,56,57,61,63,65,66,67,80,81,82]);
const snowCodes = new Set([71,73,75,77,85,86]);
const thunderCodes = new Set([95,96,99]);

export function weatherConditionForCode(code) {
    if (!Number.isInteger(code)) return null;
    if (code === 0 || code === 1) return 'clear';
    if (code === 2 || code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if (rainCodes.has(code)) return 'rain';
    if (snowCodes.has(code)) return 'snow';
    if (thunderCodes.has(code)) return 'thunderstorm';
    return null;
}

function between(value, min, max) { return Number.isFinite(value) && value >= min && value <= max; }

// Preserve a structurally valid old snapshot so the settings can still show its
// actual update time. Freshness is a separate decision, never rewritten on join.
export function normalizeLiveWeather(value, now = Date.now()) {
    if (!value || !Number.isFinite(now) || value.provider !== 'open-meteo' || value.location !== 'hailin') return null;
    const condition = weatherConditionForCode(value.code);
    if (!condition || value.condition !== condition || !between(value.tempC,-100,80) ||
        !between(value.cloudCover,0,100) || !between(value.precipitation,0,500) ||
        !between(value.windSpeed,0,120) || !between(value.windDirection,0,360)) return null;
    const {observedAt, fetchedAt} = value;
    if (![observedAt,fetchedAt].every(Number.isSafeInteger) || observedAt < earliestWeatherTime ||
        fetchedAt < earliestWeatherTime || observedAt > now + liveWeatherFutureToleranceMs ||
        fetchedAt > now + liveWeatherFutureToleranceMs || fetchedAt < observedAt - liveWeatherFutureToleranceMs) return null;
    return {provider:'open-meteo',location:'hailin',code:value.code,condition,tempC:value.tempC,
        cloudCover:value.cloudCover,precipitation:value.precipitation,windSpeed:value.windSpeed,
        windDirection:value.windDirection,observedAt,fetchedAt};
}

export function liveWeatherStatus(value, now = Date.now()) {
    const snapshot = normalizeLiveWeather(value, now);
    if (!snapshot || now - snapshot.fetchedAt > liveWeatherMaxAgeMs ||
        now - snapshot.observedAt > liveWeatherMaxAgeMs) return 'unavailable';
    return now - snapshot.fetchedAt <= liveWeatherFreshMs ? 'fresh' : 'stale';
}
