/* Glass Archive — solar position (NOAA Solar Calculator algorithm). Pure Math + Date, UTC-based. */
(function () {
  'use strict';

  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;
  const DAY_MS = 86400000;

  // --- NOAA core (all inputs/outputs in the same units the NOAA spreadsheet uses) ---

  // Julian day from a JS Date (uses UTC so device timezone is irrelevant to the maths).
  function julianDay(date) {
    return date.getTime() / DAY_MS + 2440587.5;
  }

  function julianCentury(jd) {
    return (jd - 2451545) / 36525;
  }

  function geomMeanLongSun(t) {
    return ((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360 + 360) % 360; // deg
  }

  function geomMeanAnomalySun(t) {
    return 357.52911 + t * (35999.05029 - 0.0001537 * t); // deg
  }

  function eccentEarthOrbit(t) {
    return 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  }

  function sunEqOfCenter(t) {
    const m = geomMeanAnomalySun(t) * RAD;
    return Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
      Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
      Math.sin(3 * m) * 0.000289; // deg
  }

  function sunTrueLong(t) {
    return geomMeanLongSun(t) + sunEqOfCenter(t); // deg
  }

  function sunApparentLong(t) {
    return sunTrueLong(t) - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * RAD); // deg
  }

  function meanObliquityEcliptic(t) {
    return 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60; // deg
  }

  function obliquityCorrection(t) {
    return meanObliquityEcliptic(t) + 0.00256 * Math.cos((125.04 - 1934.136 * t) * RAD); // deg
  }

  function sunDeclination(t) {
    const e = obliquityCorrection(t) * RAD;
    const lambda = sunApparentLong(t) * RAD;
    return Math.asin(Math.sin(e) * Math.sin(lambda)) * DEG; // deg
  }

  // Equation of time in minutes.
  function equationOfTime(t) {
    const eps = obliquityCorrection(t) * RAD;
    const l0 = geomMeanLongSun(t) * RAD;
    const m = geomMeanAnomalySun(t) * RAD;
    const e = eccentEarthOrbit(t);
    const y = Math.tan(eps / 2) * Math.tan(eps / 2);
    const eTime = y * Math.sin(2 * l0) -
      2 * e * Math.sin(m) +
      4 * e * y * Math.sin(m) * Math.cos(2 * l0) -
      0.5 * y * y * Math.sin(4 * l0) -
      1.25 * e * e * Math.sin(2 * m);
    return 4 * eTime * DEG; // minutes
  }

  // Atmospheric refraction correction (deg) given true solar elevation (deg).
  function refraction(elev) {
    if (elev > 85) return 0;
    const te = Math.tan(elev * RAD);
    let r;
    if (elev > 5) {
      r = 58.1 / te - 0.07 / (te * te * te) + 0.000086 / (te * te * te * te * te);
    } else if (elev > -0.575) {
      r = 1735 + elev * (-518.2 + elev * (103.4 + elev * (-12.79 + elev * 0.711)));
    } else {
      r = -20.772 / te;
    }
    return r / 3600; // arc-seconds -> degrees
  }

  // Position for an instant. Returns {azimuth, altitude} in degrees.
  function sunPosition(date, lat, lng) {
    const t = julianCentury(julianDay(date));
    const decl = sunDeclination(t);
    const eqTime = equationOfTime(t);

    // True solar time in minutes of the day (UTC-based; longitude carries the offset).
    const utMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() +
      date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
    let trueSolarTime = (utMinutes + eqTime + 4 * lng) % 1440;
    if (trueSolarTime < 0) trueSolarTime += 1440;

    // Hour angle (deg): 0 at solar noon, negative in the morning.
    let hourAngle = trueSolarTime / 4 - 180;
    if (hourAngle < -180) hourAngle += 360;

    const latR = lat * RAD;
    const declR = decl * RAD;
    const haR = hourAngle * RAD;

    const cosZenith = Math.sin(latR) * Math.sin(declR) +
      Math.cos(latR) * Math.cos(declR) * Math.cos(haR);
    const zenith = Math.acos(Math.max(-1, Math.min(1, cosZenith))) * DEG;

    // Azimuth measured clockwise from north.
    let azimuth;
    const denom = Math.cos(latR) * Math.sin(zenith * RAD);
    if (Math.abs(denom) > 1e-9) {
      let cosAz = (Math.sin(latR) * Math.cos(zenith * RAD) - Math.sin(declR)) / denom;
      cosAz = Math.max(-1, Math.min(1, cosAz));
      azimuth = Math.acos(cosAz) * DEG;
      if (hourAngle > 0) azimuth = (azimuth + 180) % 360;
      else azimuth = (540 - azimuth) % 360;
    } else {
      azimuth = lat > 0 ? 180 : 0; // sun at zenith/pole edge case
    }

    const altitude = 90 - zenith + refraction(90 - zenith);
    return { azimuth, altitude };
  }

  // --- Sunrise / sunset / solar noon ---

  // Local calendar-day midnight (device-local) as a Date.
  function localMidnight(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  }

  // UTC hour angle (deg) at which the sun's centre reaches the given zenith, for a date.
  // Returns null when the sun never crosses that zenith (polar day/night).
  function hourAngleAtZenith(t, lat, zenithDeg) {
    const decl = sunDeclination(t) * RAD;
    const latR = lat * RAD;
    const cosH = (Math.cos(zenithDeg * RAD) - Math.sin(latR) * Math.sin(decl)) /
      (Math.cos(latR) * Math.cos(decl));
    if (cosH > 1 || cosH < -1) return null;
    return Math.acos(cosH) * DEG;
  }

  function sunTimes(date, lat, lng) {
    const noon = localMidnight(date);
    // Iterate solar-noon estimate to converge equation of time.
    // Approx UTC of local solar noon: 720 - 4*lng - eqTime (minutes past UTC midnight).
    const dayStartUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    let tNoon = julianCentury(julianDay(new Date(dayStartUtc + 720 * 60000)));
    let eqTime = equationOfTime(tNoon);
    let solarNoonMin = 720 - 4 * lng - eqTime; // minutes past UTC midnight of this local calendar day's UTC anchor
    // Re-evaluate eqTime at the noon estimate for accuracy.
    tNoon = julianCentury(julianDay(new Date(dayStartUtc + solarNoonMin * 60000)));
    eqTime = equationOfTime(tNoon);
    solarNoonMin = 720 - 4 * lng - eqTime;

    const decl = sunDeclination(tNoon);
    const ha = hourAngleAtZenith(tNoon, lat, 90.833);

    const solarNoon = new Date(dayStartUtc + solarNoonMin * 60000);
    if (ha === null) {
      // Polar day or night — decide which by noon altitude.
      const noonAlt = 90 - Math.abs(lat - decl);
      return { sunrise: null, sunset: null, solarNoon, _polar: noonAlt > 0 ? 'day' : 'night' };
    }

    // Refine each event: at high latitude the declination / equation of time drift
    // between noon and the event matters, so iterate at the event's own instant.
    function refineEvent(sign) {
      let minutes = solarNoonMin + sign * ha * 4;
      for (let i = 0; i < 2; i++) {
        const tE = julianCentury(julianDay(new Date(dayStartUtc + minutes * 60000)));
        const haE = hourAngleAtZenith(tE, lat, 90.833);
        if (haE === null) break;
        const eqE = equationOfTime(tE);
        minutes = 720 - 4 * lng - eqE + sign * haE * 4;
      }
      return new Date(dayStartUtc + minutes * 60000);
    }
    const sunrise = refineEvent(-1);
    const sunset = refineEvent(1);
    return { sunrise, sunset, solarNoon };
  }

  // --- Day path sampling ---

  function dayPath(date, lat, lng, stepMin) {
    const step = stepMin || 10;
    const start = localMidnight(date).getTime();
    const end = start + DAY_MS;
    const out = [];
    for (let ms = start; ms <= end + 1; ms += step * 60000) {
      const t = new Date(Math.min(ms, end));
      const p = sunPosition(t, lat, lng);
      out.push({ t, azimuth: p.azimuth, altitude: p.altitude });
      if (ms >= end) break;
    }
    return out;
  }

  // --- Lit / golden periods ---

  // Smallest absolute angular difference between two bearings (deg), 0-180.
  function angleDiff(a, b) {
    let d = Math.abs(((a - b) % 360 + 360) % 360);
    if (d > 180) d = 360 - d;
    return d;
  }

  // Scan the day and collect [start, end] windows where predicate holds.
  function scanPeriods(date, lat, lng, predicate) {
    const start = localMidnight(date).getTime();
    const end = start + DAY_MS;
    const stepMs = 60000; // 1-minute resolution
    const periods = [];
    let open = null;
    let prevOk = false;
    for (let ms = start; ms <= end; ms += stepMs) {
      const t = new Date(ms);
      const p = sunPosition(t, lat, lng);
      const ok = predicate(p);
      if (ok && !prevOk) {
        open = t;
      } else if (!ok && prevOk) {
        periods.push({ start: open, end: new Date(ms - stepMs) });
        open = null;
      }
      prevOk = ok;
    }
    if (open) periods.push({ start: open, end: new Date(end) });
    return periods;
  }

  function litPeriods(date, lat, lng, facingDeg) {
    return scanPeriods(date, lat, lng, (p) =>
      p.altitude > 0.5 && angleDiff(p.azimuth, facingDeg) < 85);
  }

  function goldenPeriods(date, lat, lng, facingDeg) {
    return scanPeriods(date, lat, lng, (p) =>
      p.altitude > 0.5 && p.altitude <= 12 && angleDiff(p.azimuth, facingDeg) < 85);
  }

  window.GSolar = {
    sunPosition,
    sunTimes,
    dayPath,
    litPeriods,
    goldenPeriods,
  };
})();
