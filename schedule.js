(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AoraSchedule = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MS_HOUR = 60 * 60 * 1000;
  const MS_DAY = 24 * MS_HOUR;
  const DRIVING_GUIDE_MS = 10 * MS_HOUR;

  function hoursToMs(hours) {
    const h = Number(hours);
    if (!Number.isFinite(h) || h <= 0) return 0;
    return Math.round(h * MS_HOUR);
  }

  function parseDateTime(value) {
    if (!value) return null;
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function toDateTimeLocalValue(date) {
    if (!date) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatDateTime(date) {
    if (!date) return '';
    return new Intl.DateTimeFormat('en-AU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(date);
  }

  function formatDate(date) {
    if (!date) return '';
    return new Intl.DateTimeFormat('en-AU', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    }).format(date);
  }

  function formatDurationFromMs(ms) {
    if (!Number.isFinite(ms)) return '';
    const sign = ms < 0 ? '-' : '';
    const totalMin = Math.round(Math.abs(ms) / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0) return `${sign}${m} min`;
    if (m === 0) return `${sign}${h} h`;
    return `${sign}${h} h ${m} min`;
  }

  function formatKm(km) {
    const n = Number(km) || 0;
    return n.toLocaleString('en-AU', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    }) + ' km';
  }

  function nextMorning0700(fromDate) {
    const morning = new Date(fromDate.getTime());
    morning.setHours(7, 0, 0, 0);
    if (fromDate.getTime() >= morning.getTime()) {
      morning.setDate(morning.getDate() + 1);
    }
    return morning;
  }

  function periodLabel(period) {
    if (period < 1) return 'Before Drive 1';
    return `Period ${period}`;
  }

  function periodGuide(period) {
    if (!period || period.drivingMs <= 0) return 'No driving';
    if (period.drivingMs > DRIVING_GUIDE_MS) return 'Over 10 h';
    return 'Within 10 h';
  }

  // Leg 1 follows the planned departure unless the driver has chosen a custom
  // start. Later legs follow the previous end, plus any break, unless custom.
  function resolveLegSchedule(legs, plannedDeparture) {
    const departure = parseDateTime(plannedDeparture);
    const resolved = [];

    for (let i = 0; i < (legs || []).length; i++) {
      const leg = legs[i] || {};
      const drivingHours = Math.max(0, Number(leg.drivingHours) || 0);
      const distanceKm = Math.max(0, Number(leg.distanceKm) || 0);
      const restMinutes = Number(leg.restMinutes);
      const rest = Number.isFinite(restMinutes) ? restMinutes : 0;
      let startMode = leg.startMode || (i === 0 ? 'synced' : 'auto');
      const customStart = parseDateTime(leg.customStart);
      const prev = resolved[i - 1];
      const prevEnd = prev && prev.end ? prev.end : null;
      let start = null;

      if (i === 0) {
        if (startMode === 'custom') {
          start = customStart;
        } else {
          startMode = 'synced';
          start = departure || customStart;
        }
      } else if (startMode === 'custom') {
        start = customStart;
      } else if (startMode === 'overnight') {
        start = prevEnd ? nextMorning0700(prevEnd) : null;
      } else {
        startMode = 'auto';
        start = prevEnd ? new Date(prevEnd.getTime() + Math.round(rest) * 60000) : null;
      }

      const drivingMs = hoursToMs(drivingHours);
      const end = start ? new Date(start.getTime() + drivingMs) : null;
      const gapMs = prevEnd && start ? start.getTime() - prevEnd.getTime() : null;

      resolved.push({
        number: i + 1,
        placeStart: leg.placeStart || '',
        placeEnd: leg.placeEnd || '',
        drivingHours,
        drivingMs,
        distanceKm,
        restMinutes: rest,
        startMode,
        start,
        end,
        gapMs,
        drivingParts: [],
        breakParts: []
      });
    }

    return resolved;
  }

  // Split an interval on exact 24-hour boundaries from anchorMs.
  // The instant of the boundary belongs to the later period.
  function allocateInterval(startMs, durationMs, anchorMs) {
    const parts = [];
    if (!(durationMs > 0)) return parts;
    let cursor = startMs;
    let left = durationMs;
    let guard = 0;
    while (left > 0 && guard++ < 10000) {
      const periodIndex = Math.floor((cursor - anchorMs) / MS_DAY);
      const periodEnd = anchorMs + (periodIndex + 1) * MS_DAY;
      const slice = Math.min(left, periodEnd - cursor);
      if (slice <= 0) break;
      parts.push({ period: periodIndex + 1, ms: slice });
      cursor += slice;
      left -= slice;
    }
    return parts;
  }

  function buildPeriods(resolved) {
    const anchor = resolved[0] && resolved[0].start ? resolved[0].start : null;
    const legs = resolved.map((leg) => ({
      ...leg,
      drivingParts: [],
      breakParts: []
    }));
    const periodMap = new Map();

    function bucket(period) {
      if (!periodMap.has(period)) {
        periodMap.set(period, {
          period,
          drivingMs: 0,
          distanceKm: 0,
          breakMs: 0
        });
      }
      return periodMap.get(period);
    }

    if (anchor) {
      const anchorMs = anchor.getTime();
      legs.forEach((leg) => {
        if (leg.start && leg.drivingMs > 0) {
          const parts = allocateInterval(leg.start.getTime(), leg.drivingMs, anchorMs);
          parts.forEach((part) => {
            part.km = leg.distanceKm * (part.ms / leg.drivingMs);
            const slot = bucket(part.period);
            slot.drivingMs += part.ms;
            slot.distanceKm += part.km;
          });
          leg.drivingParts = parts;
        } else if (leg.start && leg.distanceKm > 0) {
          const periodIndex = Math.floor((leg.start.getTime() - anchorMs) / MS_DAY);
          bucket(periodIndex + 1).distanceKm += leg.distanceKm;
        }

        if (leg.gapMs > 0 && leg.start) {
          const parts = allocateInterval(leg.start.getTime() - leg.gapMs, leg.gapMs, anchorMs);
          parts.forEach((part) => {
            bucket(part.period).breakMs += part.ms;
          });
          leg.breakParts = parts;
        }
      });
    }

    const periods = [...periodMap.values()].sort((a, b) => a.period - b.period);
    if (anchor) {
      const anchorMs = anchor.getTime();
      periods.forEach((period) => {
        period.windowStart = new Date(anchorMs + (period.period - 1) * MS_DAY);
        period.windowEnd = new Date(anchorMs + period.period * MS_DAY);
        period.overGuide = period.drivingMs > DRIVING_GUIDE_MS;
      });
    }

    const drivingMs = legs.reduce((sum, leg) => sum + leg.drivingMs, 0);
    const distanceKm = legs.reduce((sum, leg) => sum + leg.distanceKm, 0);
    const breakMs = legs.reduce((sum, leg) => sum + (leg.gapMs > 0 ? leg.gapMs : 0), 0);
    const overlapMs = legs.reduce((sum, leg) => sum + (leg.gapMs < 0 ? -leg.gapMs : 0), 0);
    const unscheduledDrivingMs = legs.reduce((sum, leg) => sum + (leg.start ? 0 : leg.drivingMs), 0);
    const unscheduledDistanceKm = legs.reduce((sum, leg) => sum + (leg.start ? 0 : leg.distanceKm), 0);

    let elapsedMs = null;
    if (anchor) {
      const latest = legs.reduce((max, leg) => {
        if (!leg.end) return max;
        if (!max || leg.end > max) return leg.end;
        return max;
      }, null);
      if (latest && latest.getTime() >= anchor.getTime()) {
        elapsedMs = latest.getTime() - anchor.getTime();
      }
    }

    return {
      anchor,
      legs,
      periods,
      totals: {
        drivingMs,
        distanceKm,
        breakMs,
        overlapMs,
        elapsedMs,
        unscheduledDrivingMs,
        unscheduledDistanceKm
      }
    };
  }

  function summarise({ plannedDeparture, plannedArrival, legs }) {
    const departure = parseDateTime(plannedDeparture);
    const arrival = parseDateTime(plannedArrival);
    const built = buildPeriods(resolveLegSchedule(legs || [], departure));
    let plannedWindowMs = null;
    if (departure && arrival && arrival.getTime() > departure.getTime()) {
      plannedWindowMs = arrival.getTime() - departure.getTime();
    }
    return {
      ...built,
      plannedDeparture: departure,
      plannedArrival: arrival,
      plannedWindowMs,
      drivingGuideMs: DRIVING_GUIDE_MS
    };
  }

  return {
    MS_HOUR,
    MS_DAY,
    DRIVING_GUIDE_MS,
    hoursToMs,
    parseDateTime,
    toDateTimeLocalValue,
    formatDateTime,
    formatDate,
    formatDurationFromMs,
    formatKm,
    nextMorning0700,
    periodLabel,
    periodGuide,
    resolveLegSchedule,
    summarise
  };
});
