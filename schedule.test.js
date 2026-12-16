const test = require('node:test');
const assert = require('node:assert/strict');
const schedule = require('./schedule.js');

const {
  summarise,
  hoursToMs,
  formatDurationFromMs,
  MS_HOUR,
  MS_DAY,
  DRIVING_GUIDE_MS
} = schedule;

function at(y, m, d, h, min) {
  return new Date(y, m - 1, d, h, min, 0, 0);
}

function leg(overrides) {
  return {
    drivingHours: 0,
    distanceKm: 0,
    startMode: 'auto',
    restMinutes: 0,
    customStart: null,
    placeStart: '',
    placeEnd: '',
    ...overrides
  };
}

test('a 30 minute gap between 09:30 and 10:00 is not driving time', () => {
  const summary = summarise({
    plannedDeparture: at(2026, 12, 16, 9, 0),
    plannedArrival: null,
    legs: [
      leg({ drivingHours: 0.5, distanceKm: 40, startMode: 'synced', placeStart: 'Dubbo', placeEnd: 'Narromine' }),
      leg({ drivingHours: 2, distanceKm: 150, startMode: 'auto', restMinutes: 30, placeStart: 'Narromine', placeEnd: 'Nyngan' })
    ]
  });

  assert.equal(summary.legs[0].end.getTime(), at(2026, 12, 16, 9, 30).getTime());
  assert.equal(summary.legs[1].start.getTime(), at(2026, 12, 16, 10, 0).getTime());
  assert.equal(summary.legs[1].gapMs, 30 * 60000);
  assert.equal(summary.totals.drivingMs, hoursToMs(2.5));
  assert.equal(summary.totals.breakMs, 30 * 60000);
  assert.equal(summary.totals.elapsedMs, hoursToMs(3));
  assert.ok(summary.totals.drivingMs < summary.totals.elapsedMs);
  assert.equal(summary.periods.length, 1);
  assert.equal(summary.periods[0].drivingMs, hoursToMs(2.5));
  assert.equal(summary.periods[0].breakMs, 30 * 60000);
  assert.equal(summary.periods[0].windowStart.getHours(), 9);
  assert.equal(summary.periods[0].windowStart.getMinutes(), 0);
});

test('a new leg is preset to the previous end and a custom start is kept', () => {
  const departure = at(2026, 12, 16, 9, 0);
  const custom = at(2026, 12, 16, 11, 0);

  const preset = summarise({
    plannedDeparture: departure,
    legs: [
      leg({ drivingHours: 1, distanceKm: 80, startMode: 'synced' }),
      leg({ drivingHours: 1, distanceKm: 70, startMode: 'auto', restMinutes: 0 })
    ]
  });
  assert.equal(preset.legs[1].start.getTime(), preset.legs[0].end.getTime());
  assert.equal(preset.legs[1].start.getTime(), at(2026, 12, 16, 10, 0).getTime());

  const withRest = summarise({
    plannedDeparture: departure,
    legs: [
      leg({ drivingHours: 2, distanceKm: 80, startMode: 'synced' }),
      leg({ drivingHours: 1, distanceKm: 70, startMode: 'auto', restMinutes: 45 })
    ]
  });
  assert.equal(withRest.legs[0].end.getTime(), at(2026, 12, 16, 11, 0).getTime());
  assert.equal(withRest.legs[1].start.getTime(), at(2026, 12, 16, 11, 45).getTime());

  const customBefore = summarise({
    plannedDeparture: departure,
    legs: [
      leg({ drivingHours: 1, distanceKm: 80, startMode: 'synced' }),
      leg({ drivingHours: 1, distanceKm: 70, startMode: 'custom', customStart: custom })
    ]
  });
  const customAfter = summarise({
    plannedDeparture: departure,
    legs: [
      leg({ drivingHours: 4, distanceKm: 200, startMode: 'synced' }),
      leg({ drivingHours: 1, distanceKm: 70, startMode: 'custom', customStart: custom })
    ]
  });
  assert.equal(customBefore.legs[1].start.getTime(), custom.getTime());
  assert.equal(customAfter.legs[1].start.getTime(), custom.getTime());
  assert.notEqual(customAfter.legs[0].end.getTime(), custom.getTime());
  assert.equal(customAfter.totals.breakMs, 0);
  assert.ok(customAfter.totals.overlapMs > 0);
});

test('leg 1 follows planned departure until the driver sets a custom start', () => {
  const synced = summarise({
    plannedDeparture: at(2026, 12, 16, 8, 15),
    legs: [leg({ drivingHours: 1, startMode: 'synced', customStart: at(2026, 12, 16, 12, 0) })]
  });
  assert.equal(synced.legs[0].startMode, 'synced');
  assert.equal(synced.legs[0].start.getTime(), at(2026, 12, 16, 8, 15).getTime());

  const custom = summarise({
    plannedDeparture: at(2026, 12, 16, 8, 15),
    legs: [leg({ drivingHours: 1, startMode: 'custom', customStart: at(2026, 12, 16, 12, 0) })]
  });
  assert.equal(custom.legs[0].start.getTime(), at(2026, 12, 16, 12, 0).getTime());
  assert.equal(custom.anchor.getTime(), at(2026, 12, 16, 12, 0).getTime());
});

test('overnight preset is 07:00 after the previous leg, and tracks that end', () => {
  const afternoon = summarise({
    plannedDeparture: at(2026, 12, 16, 9, 0),
    legs: [
      leg({ drivingHours: 7.5, startMode: 'synced' }),
      leg({ drivingHours: 2, startMode: 'overnight' })
    ]
  });
  assert.equal(afternoon.legs[0].end.getTime(), at(2026, 12, 16, 16, 30).getTime());
  assert.equal(afternoon.legs[1].start.getTime(), at(2026, 12, 17, 7, 0).getTime());

  const moved = summarise({
    plannedDeparture: at(2026, 12, 16, 9, 0),
    legs: [
      leg({ drivingHours: 10, startMode: 'synced' }),
      leg({ drivingHours: 2, startMode: 'overnight' })
    ]
  });
  assert.equal(moved.legs[0].end.getTime(), at(2026, 12, 16, 19, 0).getTime());
  assert.equal(moved.legs[1].start.getTime(), at(2026, 12, 17, 7, 0).getTime());

  const early = summarise({
    plannedDeparture: at(2026, 12, 16, 4, 0),
    legs: [
      leg({ drivingHours: 1, startMode: 'synced' }),
      leg({ drivingHours: 1, startMode: 'overnight' })
    ]
  });
  assert.equal(early.legs[1].start.getTime(), at(2026, 12, 16, 7, 0).getTime());
});

test('24-hour periods are anchored to Drive 1 and split a crossing leg', () => {
  const anchor = at(2026, 12, 16, 14, 30);
  const summary = summarise({
    plannedDeparture: anchor,
    legs: [
      leg({ drivingHours: 25, distanceKm: 500, startMode: 'synced', placeStart: 'Alice Springs', placeEnd: 'Tennant Creek' })
    ]
  });

  assert.equal(summary.periods.length, 2);
  assert.equal(summary.periods[0].period, 1);
  assert.equal(summary.periods[0].windowStart.getTime(), anchor.getTime());
  assert.equal(summary.periods[0].windowEnd.getTime(), anchor.getTime() + MS_DAY);
  assert.equal(summary.periods[0].windowStart.getHours(), 14);
  assert.equal(summary.periods[0].windowStart.getMinutes(), 30);
  assert.notEqual(summary.periods[0].windowEnd.getHours(), 0);
  assert.equal(summary.periods[0].drivingMs, 24 * MS_HOUR);
  assert.equal(summary.periods[1].drivingMs, 1 * MS_HOUR);
  assert.ok(Math.abs(summary.periods[0].distanceKm - 480) < 1e-6);
  assert.ok(Math.abs(summary.periods[1].distanceKm - 20) < 1e-6);
  assert.equal(summary.periods[0].drivingMs + summary.periods[1].drivingMs, summary.totals.drivingMs);
  assert.ok(Math.abs(summary.periods[0].distanceKm + summary.periods[1].distanceKm - 500) < 1e-6);
  assert.equal(summary.legs[0].drivingParts.length, 2);
  assert.equal(summary.periods[0].overGuide, true);
  assert.equal(summary.periods[1].overGuide, false);
  assert.equal(schedule.periodGuide(summary.periods[0]), 'Over 10 h');
  assert.equal(schedule.periodGuide(summary.periods[1]), 'Within 10 h');
});

test('a drive of exactly 24 hours stays in period 1, and the next instant starts period 2', () => {
  const anchor = at(2026, 12, 16, 14, 30);
  const exact = summarise({
    plannedDeparture: anchor,
    legs: [leg({ drivingHours: 24, distanceKm: 240, startMode: 'synced' })]
  });
  assert.equal(exact.periods.length, 1);
  assert.equal(exact.periods[0].drivingMs, 24 * MS_HOUR);

  const next = summarise({
    plannedDeparture: anchor,
    legs: [
      leg({ drivingHours: 0, startMode: 'synced' }),
      leg({
        drivingHours: 1,
        distanceKm: 80,
        startMode: 'custom',
        customStart: new Date(anchor.getTime() + MS_DAY)
      })
    ]
  });
  const drivingPeriod = next.periods.find((period) => period.drivingMs > 0);
  assert.equal(drivingPeriod.period, 2);
  assert.equal(drivingPeriod.drivingMs, MS_HOUR);
  assert.equal(drivingPeriod.windowStart.getTime(), anchor.getTime() + MS_DAY);
  assert.equal(next.periods.find((period) => period.period === 1).drivingMs, 0);
});

test('multi-day legs and a break that crosses the Drive 1 boundary stay on the 24-hour clock', () => {
  const anchor = at(2026, 12, 16, 8, 0);
  const summary = summarise({
    plannedDeparture: anchor,
    plannedArrival: at(2026, 12, 18, 18, 0),
    legs: [
      leg({ drivingHours: 8, distanceKm: 400, startMode: 'synced', placeStart: 'Port Augusta', placeEnd: 'Coober Pedy' }),
      leg({ drivingHours: 8, distanceKm: 400, startMode: 'overnight', placeStart: 'Coober Pedy', placeEnd: 'Marla' }),
      leg({ drivingHours: 2, distanceKm: 100, startMode: 'auto', restMinutes: 0, placeStart: 'Marla', placeEnd: 'Kulgera' })
    ]
  });

  assert.equal(summary.legs[1].start.getTime(), at(2026, 12, 17, 7, 0).getTime());
  assert.equal(summary.legs[1].end.getTime(), at(2026, 12, 17, 15, 0).getTime());
  assert.equal(summary.legs[2].start.getTime(), at(2026, 12, 17, 15, 0).getTime());
  assert.equal(summary.legs[2].gapMs, 0);

  assert.equal(summary.periods.length, 2);
  assert.equal(summary.periods[0].windowStart.getTime(), anchor.getTime());
  assert.equal(summary.periods[0].windowEnd.getTime(), at(2026, 12, 17, 8, 0).getTime());
  assert.equal(summary.periods[0].drivingMs, hoursToMs(9));
  assert.equal(summary.periods[0].breakMs, hoursToMs(15));
  assert.ok(Math.abs(summary.periods[0].distanceKm - 450) < 1e-6);
  assert.equal(summary.periods[1].drivingMs, hoursToMs(9));
  assert.equal(summary.periods[1].breakMs, 0);
  assert.ok(Math.abs(summary.periods[1].distanceKm - 450) < 1e-6);

  assert.equal(summary.totals.drivingMs, hoursToMs(18));
  assert.equal(summary.totals.breakMs, hoursToMs(15));
  assert.equal(summary.totals.elapsedMs, hoursToMs(33));
  assert.equal(summary.totals.drivingMs + summary.totals.breakMs, summary.totals.elapsedMs);
  assert.equal(summary.plannedWindowMs, hoursToMs(58));
  assert.notEqual(summary.totals.drivingMs, summary.plannedWindowMs);

  const periodDriving = summary.periods.reduce((sum, period) => sum + period.drivingMs, 0);
  assert.equal(periodDriving, summary.totals.drivingMs);
});

test('a break that crosses a 24-hour boundary is split and still excluded from driving', () => {
  const anchor = at(2026, 12, 16, 14, 30);
  const summary = summarise({
    plannedDeparture: anchor,
    legs: [
      leg({ drivingHours: 2, distanceKm: 100, startMode: 'synced' }),
      leg({
        drivingHours: 1,
        distanceKm: 40,
        startMode: 'custom',
        customStart: new Date(anchor.getTime() + 26 * MS_HOUR)
      })
    ]
  });

  assert.equal(summary.legs[1].gapMs, 24 * MS_HOUR);
  assert.equal(summary.totals.drivingMs, hoursToMs(3));
  assert.equal(summary.totals.breakMs, 24 * MS_HOUR);
  assert.equal(summary.periods[0].breakMs, 22 * MS_HOUR);
  assert.equal(summary.periods[1].breakMs, 2 * MS_HOUR);
  assert.equal(summary.periods[0].drivingMs, hoursToMs(2));
  assert.equal(summary.periods[1].drivingMs, hoursToMs(1));
  assert.equal(
    summary.periods[0].breakMs + summary.periods[1].breakMs,
    summary.totals.breakMs
  );
});

test('a 50 hour leg is split across three 24-hour periods with proportional kilometres', () => {
  const anchor = at(2026, 12, 16, 6, 15);
  const summary = summarise({
    plannedDeparture: anchor,
    legs: [
      leg({ drivingHours: 1, distanceKm: 0, startMode: 'synced' }),
      leg({
        drivingHours: 50,
        distanceKm: 1000,
        startMode: 'auto',
        restMinutes: 0
      })
    ]
  });

  assert.equal(summary.periods.length, 3);
  assert.equal(summary.periods[0].drivingMs, 24 * MS_HOUR);
  assert.equal(summary.periods[1].drivingMs, 24 * MS_HOUR);
  assert.equal(summary.periods[2].drivingMs, 3 * MS_HOUR);
  assert.ok(Math.abs(summary.periods[0].distanceKm - 460) < 1e-6);
  assert.ok(Math.abs(summary.periods[1].distanceKm - 480) < 1e-6);
  assert.ok(Math.abs(summary.periods[2].distanceKm - 60) < 1e-6);
  assert.equal(summary.periods[0].windowStart.getHours(), 6);
  assert.equal(summary.periods[0].windowStart.getMinutes(), 15);
  assert.equal(summary.totals.breakMs, 0);
  assert.equal(summary.totals.drivingMs, hoursToMs(51));
});

test('driving without a start time stays in the trip total and out of the periods', () => {
  const summary = summarise({
    plannedDeparture: at(2026, 12, 16, 9, 0),
    legs: [
      leg({ drivingHours: 1, distanceKm: 50, startMode: 'synced' }),
      leg({ drivingHours: 2, distanceKm: 80, startMode: 'custom', customStart: null })
    ]
  });
  assert.equal(summary.totals.drivingMs, hoursToMs(3));
  assert.equal(summary.totals.unscheduledDrivingMs, hoursToMs(2));
  assert.equal(summary.periods[0].drivingMs, hoursToMs(1));
  assert.ok(Math.abs(summary.totals.distanceKm - 130) < 1e-6);
  assert.ok(Math.abs(summary.totals.unscheduledDistanceKm - 80) < 1e-6);
});

test('exactly 10 hours is within the Academy guide', () => {
  const summary = summarise({
    plannedDeparture: at(2026, 12, 16, 7, 45),
    legs: [leg({ drivingHours: 10, distanceKm: 800, startMode: 'synced' })]
  });
  assert.equal(summary.periods[0].drivingMs, DRIVING_GUIDE_MS);
  assert.equal(summary.periods[0].overGuide, false);
  assert.equal(schedule.periodGuide(summary.periods[0]), 'Within 10 h');
});

test('duration formatting uses hours and minutes', () => {
  assert.equal(formatDurationFromMs(0), '0 min');
  assert.equal(formatDurationFromMs(30 * 60000), '30 min');
  assert.equal(formatDurationFromMs(hoursToMs(2.5)), '2 h 30 min');
  assert.equal(formatDurationFromMs(hoursToMs(3)), '3 h');
});
