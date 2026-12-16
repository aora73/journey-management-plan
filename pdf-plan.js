(function (root) {
  const AoraSchedule = root.AoraSchedule || require('./schedule.js');
  const LEFT = 15;
  const RIGHT = 195;
  const BOTTOM = 282;
  const CONTENT_WIDTH = RIGHT - LEFT;

  function pdfSafe(value) {
    return String(value == null || value === '' ? '-' : value)
      .replace(/\u202f/g, ' ')
      .replace(/\u00a0/g, ' ')
      .replace(/[–—]/g, '-')
      .replace(/[’‘]/g, "'")
      .replace(/[“”]/g, '"');
  }

  function lineMm(doc) {
    return doc.getLineHeight() / doc.internal.scaleFactor;
  }

  function buildJourneyPdf(doc, ctx) {
    const summary = ctx.summary;
    let y = 15;

    function newPage() {
      doc.addPage();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(90, 90, 90);
      doc.text('Australian Offroad Academy - Journey Management Plan (continued)', LEFT, 10);
      doc.setDrawColor(230, 193, 90);
      doc.setLineWidth(0.4);
      doc.line(LEFT, 13, RIGHT, 13);
      doc.setLineWidth(0.2);
      doc.setTextColor(0, 0, 0);
      y = 18;
    }

    function ensure(height) {
      if (y + height > BOTTOM) newPage();
    }

    function addSection(text) {
      ensure(16);
      y += 3;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(44, 51, 48);
      doc.text(pdfSafe(text), LEFT, y);
      doc.setDrawColor(142, 174, 98);
      doc.setLineWidth(0.4);
      doc.line(LEFT, y + 1.6, RIGHT, y + 1.6);
      doc.setLineWidth(0.2);
      y += 7;
      doc.setTextColor(0, 0, 0);
    }

    function addParagraph(text, size) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(size || 8.5);
      doc.setTextColor(40, 44, 40);
      const lh = lineMm(doc);
      const lines = doc.splitTextToSize(pdfSafe(text), CONTENT_WIDTH);
      let index = 0;
      while (index < lines.length) {
        if (y + lh > BOTTOM) newPage();
        const room = Math.max(1, Math.floor((BOTTOM - y) / lh));
        const take = Math.min(room, lines.length - index);
        doc.text(lines.slice(index, index + take), LEFT, y);
        y += take * lh;
        index += take;
      }
      y += 2.5;
    }

    function wrapFieldValue(value, maxWidth) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const rough = doc.splitTextToSize(pdfSafe(value), maxWidth);
      const lines = [];
      rough.forEach((line) => {
        if (doc.getTextWidth(line) <= maxWidth + 0.2) {
          lines.push(line);
          return;
        }
        let chunk = '';
        for (const character of line) {
          const next = chunk + character;
          if (chunk && doc.getTextWidth(next) > maxWidth) {
            lines.push(chunk);
            chunk = character;
          } else {
            chunk = next;
          }
        }
        if (chunk) lines.push(chunk);
      });
      return lines.length ? lines : ['-'];
    }

    function addField(label, value) {
      doc.setFontSize(9);
      doc.setTextColor(0, 0, 0);
      const lh = lineMm(doc);
      const lines = wrapFieldValue(value, RIGHT - 66);
      let index = 0;
      let labelled = false;
      while (index < lines.length) {
        if (y + lh > BOTTOM) newPage();
        const room = Math.max(1, Math.floor((BOTTOM - y) / lh));
        const take = Math.min(room, lines.length - index);
        if (!labelled) {
          doc.setFont('helvetica', 'bold');
          doc.text(pdfSafe(label) + ':', LEFT, y);
          labelled = true;
        }
        doc.setFont('helvetica', 'normal');
        doc.text(lines.slice(index, index + take), 66, y);
        y += take * lh + 0.6;
        index += take;
      }
      y += 0.8;
    }

    function drawStats(items) {
      const boxW = 87;
      const boxH = 18;
      const gapX = 6;
      const gapY = 4;
      ensure(boxH * 2 + gapY + 6);
      const origin = y;
      items.forEach((item, index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const x = LEFT + col * (boxW + gapX);
        const top = origin + row * (boxH + gapY);
        doc.setDrawColor(142, 174, 98);
        doc.setFillColor(240, 245, 232);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, top, boxW, boxH, 1.5, 1.5, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(44, 51, 48);
        doc.text(pdfSafe(item.label), x + 3, top + 6);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(18, 22, 14);
        doc.text(pdfSafe(item.value), x + 3, top + 13);
      });
      doc.setLineWidth(0.2);
      y = origin + boxH * 2 + gapY + 6;
    }

    function drawTable(columns, rows) {
      const totalW = columns.reduce((sum, column) => sum + column.width, 0);
      doc.setFontSize(8);
      const lh = lineMm(doc);

      function headerMeta() {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        const lines = columns.map((column) => doc.splitTextToSize(column.title, column.width - 3));
        const count = Math.max(1, ...lines.map((line) => line.length));
        return { lines, height: count * lh + 2.4 };
      }

      function paintHeader() {
        const meta = headerMeta();
        if (y + meta.height > BOTTOM) newPage();
        doc.setFillColor(240, 245, 232);
        doc.setDrawColor(142, 174, 98);
        doc.setLineWidth(0.2);
        doc.rect(LEFT, y, totalW, meta.height, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(44, 51, 48);
        let x = LEFT;
        columns.forEach((column, index) => {
          doc.text(meta.lines[index], x + 1.5, y + lh * 0.95);
          x += column.width;
          if (index < columns.length - 1) {
            doc.setDrawColor(190, 200, 180);
            doc.line(x, y, x, y + meta.height);
          }
        });
        y += meta.height;
      }

      if (!rows.length) return;
      paintHeader();

      rows.forEach((row) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        const cells = columns.map((column) => {
          const value = column.value(row);
          const lines = doc.splitTextToSize(pdfSafe(value), column.width - 3);
          return lines.length ? lines : ['-'];
        });
        const count = Math.max(1, ...cells.map((cell) => cell.length));
        const height = count * lh + 2.4;
        if (y + height > BOTTOM) {
          newPage();
          paintHeader();
        }
        const top = y;
        if (row.overGuide) {
          doc.setFillColor(255, 246, 223);
          doc.rect(LEFT, top, totalW, height, 'F');
        }
        doc.setDrawColor(210, 210, 210);
        doc.rect(LEFT, top, totalW, height, 'S');
        let x = LEFT;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(18, 22, 14);
        columns.forEach((column, index) => {
          if (index) {
            doc.setDrawColor(220, 220, 220);
            doc.line(x, top, x, top + height);
          }
          doc.text(cells[index], x + 1.5, top + lh * 0.95);
          x += column.width;
        });
        y += height;
      });
      y += 4;
    }

    doc.setFillColor(18, 22, 14);
    doc.rect(0, 0, 210, 24, 'F');
    doc.setTextColor(243, 234, 215);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('AUSTRALIAN OFFROAD ACADEMY', LEFT, 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text('Light Vehicle Journey Management Plan', LEFT, 17);
    doc.setTextColor(0, 0, 0);
    y = 32;

    addField('Date generated', ctx.generatedAt);

    addSection('1. Traveller / Driver Details');
    addField('Driver name', ctx.driverName);
    addField('Mobile', ctx.driverMobile);
    addField('Licence', ctx.licence);
    addField('Licence expiry', ctx.licenceExpiry);
    addField('Passengers', ctx.passengers);
    addField('Fit and rested', ctx.fit);
    addField('No alcohol/drugs', ctx.noAlcohol);

    addSection('2. Vehicle Details');
    addField('Registration', ctx.rego);
    addField('Make / Model / Year', ctx.vehicle);
    addField('Colour', ctx.colour);
    addField('Odometer', ctx.odo);
    addField('4WD capable', ctx.is4wd);
    addField('Equipment', ctx.equipment);

    addSection('3. Trip Details');
    addField('Purpose', ctx.purpose);
    addField('Departure', ctx.depart);
    addField('Arrival', ctx.arrive);
    addField('Primary route notes', ctx.route);
    addField('Alternative route', ctx.altRoute);
    addField('Road type', ctx.roadType);
    addField('Night driving', ctx.night);

    addSection('Journey totals');
    const anchorText = summary.anchor
      ? `Drive 1 starts ${AoraSchedule.formatDateTime(summary.anchor)}.`
      : 'Drive 1 has no start time yet.';
    addParagraph(
      `Driving time counts only the hours at the wheel on each leg. If a leg ends at 09:30 and the next leg starts at 10:00, that 30-minute break is not driving time. Elapsed time runs from the start of Drive 1 to the end of the last leg and does include breaks. ${anchorText}`
    );
    drawStats([
      { label: 'Distance', value: AoraSchedule.formatKm(summary.totals.distanceKm) },
      { label: 'Driving time (legs only)', value: AoraSchedule.formatDurationFromMs(summary.totals.drivingMs) },
      { label: 'Breaks between legs', value: AoraSchedule.formatDurationFromMs(summary.totals.breakMs) },
      {
        label: 'Elapsed journey',
        value: summary.totals.elapsedMs == null ? '-' : AoraSchedule.formatDurationFromMs(summary.totals.elapsedMs)
      }
    ]);

    if (summary.totals.elapsedMs > 0) {
      const share = Math.round((summary.totals.drivingMs / summary.totals.elapsedMs) * 100);
      addParagraph(`Driving time is ${share}% of the elapsed journey. Breaks are the rest of that elapsed time.`);
    }
    if (summary.plannedWindowMs) {
      addParagraph(
        `Planned window (departure to planned arrival): ${AoraSchedule.formatDurationFromMs(summary.plannedWindowMs)}. This is separate from driving time.`
      );
    }
    if (summary.totals.overlapMs > 0) {
      addParagraph(
        `Some legs overlap by ${AoraSchedule.formatDurationFromMs(summary.totals.overlapMs)}. Overlap is not subtracted from driving time.`
      );
    }

    addSection('Leg schedule');
    addParagraph('Start and end times, driving time, and any break before the leg. Breaks are not part of driving time.');
    const legColumns = [
      { title: 'Leg', width: 12, value: (row) => row.leg },
      { title: 'Route', width: 38, value: (row) => row.route },
      { title: 'Start', width: 32, value: (row) => row.start },
      { title: 'End', width: 32, value: (row) => row.end },
      { title: 'Driving', width: 22, value: (row) => row.driving },
      { title: 'Distance', width: 20, value: (row) => row.distance },
      { title: 'Break', width: 24, value: (row) => row.breakBefore }
    ];
    const legRows = summary.legs.map((leg, index) => {
      let route = `${leg.placeStart || '?'} to ${leg.placeEnd || '?'}`;
      if (leg.drivingParts && leg.drivingParts.length > 1) {
        const split = leg.drivingParts.map((part) =>
          `${AoraSchedule.formatDurationFromMs(part.ms)} (${AoraSchedule.formatKm(part.km)}) in ${AoraSchedule.periodLabel(part.period)}`
        ).join('; ');
        route += `. Crosses a 24-hour boundary: ${split}.`;
      }
      let breakBefore = '-';
      if (index > 0 && leg.gapMs != null) {
        breakBefore = leg.gapMs < 0
          ? `Overlap ${AoraSchedule.formatDurationFromMs(-leg.gapMs)}`
          : AoraSchedule.formatDurationFromMs(leg.gapMs);
      }
      return {
        leg: String(leg.number),
        route,
        start: leg.start ? AoraSchedule.formatDateTime(leg.start) : '-',
        end: leg.end ? AoraSchedule.formatDateTime(leg.end) : '-',
        driving: AoraSchedule.formatDurationFromMs(leg.drivingMs),
        distance: AoraSchedule.formatKm(leg.distanceKm),
        breakBefore
      };
    });
    if (!legRows.length) {
      legRows.push({
        leg: '-',
        route: 'No legs entered',
        start: '-',
        end: '-',
        driving: '-',
        distance: '-',
        breakBefore: '-'
      });
    }
    drawTable(legColumns, legRows);

    addSection('24-hour periods from Drive 1');
    addParagraph(
      'Periods run for 24 hours from the start of Drive 1. They do not reset at midnight. A leg that crosses a boundary has its driving time split, and its kilometres in the same proportion. Breaks are split the same way and are not added to driving time. The Academy light-vehicle guide is no more than 10 hours of driving in any one period.'
    );
    if (!summary.anchor) {
      addParagraph('Enter a planned departure, or a start time on Leg 1, to calculate the periods.');
    } else if (!summary.periods.length) {
      addParagraph('No driving or breaks fall into a 24-hour period yet.');
    } else {
      const periodColumns = [
        { title: 'Period', width: 22, value: (row) => row.period },
        { title: 'From', width: 32, value: (row) => row.from },
        { title: 'To', width: 32, value: (row) => row.to },
        { title: 'Driving', width: 24, value: (row) => row.driving },
        { title: 'Distance', width: 24, value: (row) => row.distance },
        { title: 'Breaks', width: 24, value: (row) => row.breaks },
        { title: 'Guide', width: 22, value: (row) => row.guide }
      ];
      const periodRows = summary.periods.map((period) => ({
        overGuide: period.overGuide,
        period: AoraSchedule.periodLabel(period.period),
        from: AoraSchedule.formatDateTime(period.windowStart),
        to: AoraSchedule.formatDateTime(period.windowEnd),
        driving: AoraSchedule.formatDurationFromMs(period.drivingMs),
        distance: AoraSchedule.formatKm(period.distanceKm),
        breaks: AoraSchedule.formatDurationFromMs(period.breakMs),
        guide: AoraSchedule.periodGuide(period)
      }));
      const scheduledDriving = summary.periods.reduce((sum, period) => sum + period.drivingMs, 0);
      const scheduledDistance = summary.periods.reduce((sum, period) => sum + period.distanceKm, 0);
      const scheduledBreaks = summary.periods.reduce((sum, period) => sum + period.breakMs, 0);
      periodRows.push({
        period: 'Total',
        from: 'All periods',
        to: '',
        driving: AoraSchedule.formatDurationFromMs(scheduledDriving),
        distance: AoraSchedule.formatKm(scheduledDistance),
        breaks: AoraSchedule.formatDurationFromMs(scheduledBreaks),
        guide: ''
      });
      drawTable(periodColumns, periodRows);
      if (summary.totals.unscheduledDrivingMs > 0 || summary.totals.unscheduledDistanceKm > 0) {
        addParagraph(
          `${AoraSchedule.formatDurationFromMs(summary.totals.unscheduledDrivingMs)} of driving and ${AoraSchedule.formatKm(summary.totals.unscheduledDistanceKm)} have no start time. They are in the trip total, not in a 24-hour period.`
        );
      }
    }

    addSection('4. Fatigue Management');
    addField('Planned rest breaks', ctx.breaks);
    addField('Overnight stop(s)', ctx.overnight);
    addField('Shared driving', ctx.shared);

    addSection('5. Communication and Emergency');
    addField('Primary monitor', ctx.monitor);
    addField('Backup contact', ctx.backup);
    addField('Check-in schedule', ctx.checkins);
    addField('Emergency details', ctx.emergency);

    if (ctx.tracking) {
      addSection('Vehicle Tracking');
      addField('Status', ctx.tracking.status);
      addField('AORA staff', ctx.tracking.viewers);
      addField('Private share link', ctx.tracking.shareUrl || 'No private share link');
      addParagraph('The private link opens the live map and the 15-minute track log. No login is required.');
    }

    addSection('6. Signature');
    if (ctx.signatureDataUrl) {
      ensure(30);
      try {
        doc.addImage(ctx.signatureDataUrl, 'PNG', LEFT, y, 60, 22);
        y += 26;
      } catch (err) {
        addParagraph('Signature could not be embedded.');
      }
    } else {
      addParagraph('No signature provided.');
    }

    addParagraph('This Journey Management Plan supports fatigue and remote travel risk management under Australian WHS principles.');
    return doc;
  }

  root.buildJourneyPdf = buildJourneyPdf;
  if (typeof module === 'object' && module.exports) {
    module.exports = { buildJourneyPdf };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
