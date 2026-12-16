# Light Vehicle Journey Management Plan

Web app for generating a formatted PDF Journey Management Plan, suitable for Australian light vehicle travel (including remote and 4WD use).

## Features
- Form covering driver, vehicle, trip, fatigue controls, and communication/emergency details
- Journey legs with start and end times. Later legs preset from the previous leg's end, and a driver can add a break or keep a custom start
- Driving time counts the legs only. Breaks between legs are excluded
- 24-hour periods anchored to the start of Drive 1, not to midnight, including a leg that crosses a boundary
- Client-side PDF generation (jsPDF), including the leg schedule and the 24-hour breakdown
- Branded for Australian Offroad Academy
- No backend required

## Tests

```
node --test schedule.test.js
```

## Usage
1. Open the app (GitHub Pages or locally)
2. Fill in the form
3. Click **Generate & Download PDF**
4. Upload the downloaded PDF to the Google Drive folder **Journey Management**

Folder: https://drive.google.com/drive/folders/10I40oedcy5igPmN2YfOqhruTCB94o8Ee

## Deployment
This repository is set up for GitHub Pages. Enable Pages in Settings → Pages → Source: Deploy from branch `main` / root.

Live URL (once enabled): https://aora73.github.io/journey-management-plan/
