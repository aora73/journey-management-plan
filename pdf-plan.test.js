const test = require('node:test');
const assert = require('node:assert/strict');

let jsPDF = null;
try {
  ({ jsPDF } = require('jspdf'));
} catch (err) {
  jsPDF = null;
}

const { summarise } = require('./schedule.js');
const { buildJourneyPdf } = require('./pdf-plan.js');

function at(y, m, d, h, min) {
  return new Date(y, m - 1, d, h, min, 0, 0);
}

function recordText(doc) {
  const glyphs = [];
  const original = doc.text.bind(doc);
  doc.text = function (text, x, y, options) {
    const fontMm = doc.getFontSize() / doc.internal.scaleFactor;
    const lh = doc.getLineHeight() / doc.internal.scaleFactor;
    const lines = Array.isArray(text) ? text : String(text).split(/\n/);
    lines.forEach((line, index) => {
      const value = String(line);
      if (!value) return;
      const width = doc.getTextWidth(value);
      const baseline = y + index * lh;
      glyphs.push({
        page: doc.getNumberOfPages(),
        x,
        width,
        top: baseline - fontMm * 0.78,
        bottom: baseline + fontMm * 0.22,
        text: value
      });
    });
    return original(text, x, y, options);
  };
  return glyphs;
}

function overlaps(a, b) {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return x > 0.4 && y > 0.3;
}

function richSummary() {
  return summarise({
    plannedDeparture: at(2026, 12, 16, 14, 30),
    plannedArrival: at(2026, 12, 18, 18, 0),
    legs: [
      {
        drivingHours: 8,
        distanceKm: 640,
        startMode: 'synced',
        restMinutes: 0,
        placeStart: 'Alice Springs',
        placeEnd: 'Tennant Creek'
      },
      {
        drivingHours: 6,
        distanceKm: 420,
        startMode: 'auto',
        restMinutes: 30,
        placeStart: 'Tennant Creek',
        placeEnd: 'Three Ways'
      },
      {
        drivingHours: 9,
        distanceKm: 510,
        startMode: 'overnight',
        placeStart: 'Three Ways',
        placeEnd: 'Mount Isa'
      },
      {
        drivingHours: 4,
        distanceKm: 280,
        startMode: 'auto',
        restMinutes: 0,
        placeStart: 'Mount Isa',
        placeEnd: 'Cloncurry'
      }
    ]
  });
}

const longNotes = 'Sealed to the highway, then station tracks. '.repeat(18);

test('PDF text does not overlap and stays inside the page', { skip: !jsPDF && 'jspdf is not installed' }, () => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const glyphs = recordText(doc);
  const summary = richSummary();
  buildJourneyPdf(doc, {
    generatedAt: '16/12/2026, 9:00:00 am',
    driverName: 'Alex Driver',
    driverMobile: '0400 000 000',
    licence: '12345678 C',
    licenceExpiry: '2027-06-01',
    passengers: 'Sam Passenger 0400 111 111',
    fit: 'Yes',
    noAlcohol: 'Yes',
    rego: 'ABC123',
    vehicle: 'Toyota LandCruiser 2020',
    colour: 'White',
    odo: '184320',
    is4wd: 'Yes',
    equipment: longNotes,
    purpose: 'Academy field travel across three days',
    depart: '16 Dec 2026, 14:30',
    arrive: '18 Dec 2026, 18:00',
    route: longNotes,
    altRoute: 'Stuart Highway if the station track is closed.',
    roadType: 'Mix',
    night: 'Yes',
    breaks: 'Short break at Tennant Creek. Overnight before Mount Isa.',
    overnight: 'Campsite south of Three Ways',
    shared: 'No',
    monitor: 'Jordan Monitor - 0400 222 222',
    backup: 'Casey Backup - 0400 333 333',
    checkins: 'Departure, every two hours without IVMS, and arrival.',
    emergency: 'PLB in the glovebox. Sat phone in the centre console.',
    signatureDataUrl: null,
    summary,
    tracking: {
      status: 'Enabled. 15-minute track log.',
      viewers: 'Jordan Monitor, Casey Backup',
      shareUrl: 'https://convoy-tracker.apps.grok.bot/journey/share-secret-token-value-that-is-quite-long-and-has-no-spaces'
    }
  });

  assert.ok(doc.getNumberOfPages() >= 2, 'expected the long plan to flow onto another page');
  assert.ok(glyphs.length > 40);

  glyphs.forEach((glyph) => {
    assert.ok(glyph.x >= 12, `left overflow "${glyph.text}" at ${glyph.x}`);
    assert.ok(glyph.x + glyph.width <= 198, `right overflow "${glyph.text}" width ${glyph.width} at ${glyph.x}`);
    assert.ok(glyph.top >= 2, `top overflow "${glyph.text}"`);
    assert.ok(glyph.bottom <= 292, `bottom overflow "${glyph.text}"`);
  });

  const byPage = new Map();
  glyphs.forEach((glyph) => {
    if (!byPage.has(glyph.page)) byPage.set(glyph.page, []);
    byPage.get(glyph.page).push(glyph);
  });

  const collisions = [];
  byPage.forEach((items) => {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (overlaps(items[i], items[j])) {
          collisions.push(`"${items[i].text}" overlaps "${items[j].text}"`);
        }
      }
    }
  });
  assert.deepEqual(collisions, []);

  const text = glyphs.map((glyph) => glyph.text).join(' ').replace(/\s+/g, ' ');
  assert.match(text, /Driving time \(legs only\)/);
  assert.match(text, /Breaks between legs/);
  assert.match(text, /30 min/);
  assert.match(text, /14:30/);
  assert.match(text, /Period 1/);
  assert.match(text, /Crosses a 24-hour boundary/);
  assert.match(text, /not driving time/);
  assert.match(text, /kilometres/);
  assert.match(text, /Vehicle Tracking/);
  assert.match(text, /15-minute track log/);
  assert.match(text, /Jordan Monitor, Casey Backup/);
  assert.match(text.replace(/\s+/g, ''), /convoy-tracker\.apps\.grok\.bot\/journey\/share-secret-token-value-that-is-quite-long-and-has-no-spaces/);
});
