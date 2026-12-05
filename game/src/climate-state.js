const seasons = new Set(['auto','spring','summer','autumn','winter']);
const weatherModes = new Set(['auto','clear','snow']);
const beijingOffset = 8 * 60 * 60 * 1000;
export const climateWeatherSlotMs = 45 * 60 * 1000;

export function climatePreferences(value) {
    return {
        season:seasons.has(value?.season)?value.season:'auto',
        weather:weatherModes.has(value?.weather)?value.weather:'auto',
    };
}

function bits(value) {
    value=Math.imul(value^value>>>16,0x7feb352d);
    value=Math.imul(value^value>>>15,0x846ca68b);
    return (value^value>>>16)>>>0;
}

// A preset calendar, deliberately independent of a device's timezone or a live
// weather service. Shared room timestamps resolve to the same season and snow.
export function resolveClimate(value,now=Date.now()) {
    const preference=climatePreferences(value);
    if(!Number.isFinite(now)||Math.abs(now+beijingOffset)>8.64e15)now=Date.now();
    const date=new Date(now+beijingOffset),month=date.getUTCMonth()+1;
    const natural=month>=3&&month<=5?'spring':month>=6&&month<=8?'summer':
        month>=9&&month<=10?'autumn':'winter';
    const resolvedSeason=preference.season==='auto'?natural:preference.season;
    const slot=Math.floor((now+beijingOffset)/climateWeatherSlotMs);
    const snow=preference.weather==='snow'||preference.weather==='auto'&&bits(slot)%3===0;
    const resolvedWeather=resolvedSeason==='winter'&&snow?'snow':'clear';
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
    if(resolvedSeason==='winter'&&preference.weather==='auto') {
        nextChangeAt=Math.min(nextChangeAt,(slot+1)*climateWeatherSlotMs-beijingOffset);
    }
    return {...preference,resolvedSeason,resolvedWeather,
        nextChangeAt:Number.isFinite(nextChangeAt)?nextChangeAt:0,
        nextChangeMs:Number.isFinite(nextChangeAt)?Math.max(1,nextChangeAt-now):0};
}
