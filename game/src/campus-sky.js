import {Body, Observer, Equator, Horizon, Rotation_HOR_EQJ} from '../vendor/astronomy/astronomy.js';

// Same Hailin reference point as the weather forecast. World +X is east and -Z is north.
const observer = new Observer(44.57149, 129.38539, 0);
const radians = Math.PI / 180;
const dayMs = 86400000, beijingOffset = 8 * 3600000;
export function campusSkyTime(mode, epoch, now) {
    if (mode === 'real') return now;
    const midnight = Math.floor((now + beijingOffset) / dayMs) * dayMs - beijingOffset;
    if (mode === 'cycle') {
        const phase = 16.5 / 24 + (now - epoch) / 720000;
        return midnight + (phase - Math.floor(phase)) * dayMs;
    }
    return midnight + (mode === 'night' ? 22 : 12) * 3600000;
}

function bodyDirection(body, date) {
    const position = Equator(body, date, observer, true, true);
    const horizon = Horizon(date, observer, position.ra, position.dec, 'normal');
    const az = horizon.azimuth * radians, alt = horizon.altitude * radians, horizontal = Math.cos(alt);
    return {x:horizontal * Math.sin(az), y:Math.sin(alt), z:-horizontal * Math.cos(az), distance:position.dist};
}

let previous;
export function campusSkyAt(epoch) {
    const bucket = Math.floor(epoch / 3000);
    if (previous?.bucket === bucket) return previous;
    const date = new Date(bucket * 3000);
    const moon = bodyDirection(Body.Moon, date);
    previous = {bucket, moon, sun:bodyDirection(Body.Sun, date),
        moonRadius:Math.asin(1737.4 / (moon.distance * 149597870.7)),
        horizonToEquator:Rotation_HOR_EQJ(date, observer).rot.flat()};
    return previous;
}

