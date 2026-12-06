import {normalizeLiveWeather,liveWeatherStatus,liveWeatherFreshMs,liveWeatherMaxAgeMs} from './weather-data.js';

const seasons = new Set(['auto','spring','summer','autumn','winter']);
const weatherModes = new Set(['auto','clear','snow','live']);
const beijingOffset = 8 * 60 * 60 * 1000;
export const climateWeatherSlotMs = 45 * 60 * 1000;

export function climatePreferences(value,now=Date.now()) {
    const preference={
        season:seasons.has(value?.season)?value.season:'auto',
        weather:weatherModes.has(value?.weather)?value.weather:'auto',
    };
    if(preference.weather==='live')preference.live=normalizeLiveWeather(value?.live,now);
    return preference;
}

function bits(value) {
    value=Math.imul(value^value>>>16,0x7feb352d);
    value=Math.imul(value^value>>>15,0x846ca68b);
    return (value^value>>>16)>>>0;
}

// The preset calendar is independent of a device's timezone. Shared room
// timestamps also resolve live snapshot freshness and fallback consistently.
export function resolveClimate(value,now=Date.now()) {
    if(!Number.isFinite(now)||Math.abs(now+beijingOffset)>8.64e15)now=Date.now();
    const preference=climatePreferences(value,now);
    const date=new Date(now+beijingOffset),month=date.getUTCMonth()+1;
    const natural=month>=3&&month<=5?'spring':month>=6&&month<=8?'summer':
        month>=9&&month<=10?'autumn':'winter';
    const resolvedSeason=preference.season==='auto'?natural:preference.season;
    const slot=Math.floor((now+beijingOffset)/climateWeatherSlotMs);
    const liveStatus=preference.weather==='live'?liveWeatherStatus(preference.live,now):'unavailable';
    const usingLive=preference.weather==='live'&&liveStatus!=='unavailable';
    const automatic=preference.weather==='auto'||preference.weather==='live'&&!usingLive;
    const snow=preference.weather==='snow'||automatic&&bits(slot)%3===0;
    // A live snow report remains snow even when a user has selected summer.
    // Ground cover and snowball collection continue to use the chosen season.
    const resolvedWeather=usingLive?preference.live.condition:resolvedSeason==='winter'&&snow?'snow':'clear';
    let nextChangeAt=Infinity;
    if(preference.season==='auto') {
        let year=date.getUTCFullYear(),boundary;
        if(month<3)boundary=3;
        else if(month<6)boundary=6;
        else if(month<9)boundary=9;
        else if(month<11)boundary=11;
        else {boundary=3;year++;}
        nextChangeAt=Date.UTC(year,boundary-1,1)-beijingOffset;
    }
    if(resolvedSeason==='winter'&&automatic) {
        nextChangeAt=Math.min(nextChangeAt,(slot+1)*climateWeatherSlotMs-beijingOffset);
    }
    if(usingLive) {
        const live=preference.live;
        if(liveStatus==='fresh')nextChangeAt=Math.min(nextChangeAt,live.fetchedAt+liveWeatherFreshMs+1);
        nextChangeAt=Math.min(nextChangeAt,live.fetchedAt+liveWeatherMaxAgeMs+1,live.observedAt+liveWeatherMaxAgeMs+1);
    }
    return {...preference,resolvedSeason,resolvedWeather,
        ...(preference.weather==='live'?{liveStatus,usingLive,liveFallback:!usingLive}:{}),
        nextChangeAt:Number.isFinite(nextChangeAt)?nextChangeAt:0,
        nextChangeMs:Number.isFinite(nextChangeAt)?Math.max(1,nextChangeAt-now):0};
}
