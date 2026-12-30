# CivicLens

CivicLens is a local web app for reporting infrastructure problems, planning municipal visits and verifying repairs. The demo covers a single municipality, with 24 fictional reports in Kochi, Kerala. It does not submit complaints to a government service.

## Open the project

On Windows, double-click **Start-CivicLens.cmd**, leave its window open and visit [CivicLens](http://127.0.0.1:5173). If the app is already running, open the link directly. Press Ctrl+C in the server window to stop it.

This workspace already has the dependencies and photo model. To set up a fresh copy, install Node.js 24 or later and run these commands in the project folder. The photo model is optional and downloads about 156 MB.

```powershell
npm.cmd ci
npm.cmd run setup:vision
npm.cmd run build
npm.cmd start
```

For development, use `npm.cmd run dev` in place of the build and start commands. Run the tests with `npm.cmd test`. The photo test is skipped if the model is absent.

For the local demo, select **Sign in → Admin** and use `admin@gmail.com` with password `admin123`. This is a CivicLens account only. Use this shared default only for local demos. To choose a different admin password for a fresh database, set `CIVICLENS_ADMIN_PASSWORD` before first launch. Restarting the app preserves existing accounts.

Open **.data/local-accounts.txt** locally to find the initial sign-in details. The other sample accounts receive random passwords. The database stores password hashes. Keep the database and setup file private and out of shared copies of the code.

| Sign-in tab | Sample email | Purpose |
| --- | --- | --- |
| Resident | resident@civiclens.test | Create reports, upvote and follow repairs |
| Municipality | municipality@civiclens.test | Try a crew account already approved by the sample administrator |
| Municipality | pending@civiclens.test | Test the approval gate |
| Admin | admin@gmail.com | Review access, check repairs, inspect hotspots and edit rates |

Other residents can sign up directly. Municipality applicants provide their organisation and wait for a decision. Admin accounts cannot be created on the public sign-up screen.

## Demonstration walkthrough

1. **Try the gate.** Sign up as a municipality employee or use the pending account. Verify the waiting screen. Open your profile menu and choose **Open another account in a new tab**. In the new tab, sign in as Admin and open **Access requests**. Check the applicant and approve or reject the request. The applicant’s screen refreshes within 15 seconds. Revocation invalidates the user's active sessions. All approved staff share one work queue.
2. **Report an issue.** As a resident, tap an empty map point, or choose **Report an issue** to use your current location. Allow location access only when you want to use it. If unavailable, select the location manually. Add a photo or video, check the pin and select **Submit report**. No typing is required. You can correct the category or add a note under **Note and category**. The pin represents a public problem location, so avoid entering a home address or private details.
3. **Check the evidence.** Photos are public. Tap a photo to cover faces and plates before submission. Video clips are only visible to the reporter and approved staff. To share only a masked still, select **Send just this frame instead**. CivicLens automatically checks the category and highlights nearby schools and healthcare facilities. Review nearby reports and upvote a match. When two distinct issues share a location, use **This is a different issue**.
4. **Plan a crew visit.** In Municipality, open **Route planner**. Choose the sample depot, your location or a point on the map as the origin. Select pins or use the checkboxes. **Within 1 km** adds nearby jobs around the first selected report, or around the origin if none is selected. Choose an optional return trip and press **Optimise route**. Open a numbered stop to see its ticket, or the navigation arrow for external directions. The selection is retained while switching between staff screens in the same dashboard.
5. **Record work.** Open a reported ticket and set the quantity. Select **Start work**. Add a new after photo and use **Submit for verification**. The estimate is the quantity multiplied by the configured category rate. Default rates are examples, not official PWD prices.
6. **Verify.** Admin can compare the evidence under **Verify repairs**, close the ticket or return it to the crew with a reason. Check the resident’s bell and **My reports** for status changes. The public report history shows the process. Use a new ticket for the complete photo workflow, as some sample histories have no real repair evidence.
7. **Inspect trends.** In the admin overview, choose filters, search for terms like “high priority roads”, or click to inspect a 750 m radius. Toggle hotspots or export the filtered results as GeoJSON.

## Report several issues from one video

1. Sign in as a resident. Choose **Report an issue → Try a GPS sample → Three issues · video** or select your own video. Selecting a file starts a scan on the local server. A scan alone creates no tickets.
2. Check the suggested thumbnails. The included 12-second montage shows a damaged road, dumped waste and a drain. With the local model installed, look for suggestions at approximately 0:02, 0:06 and 0:10. Each thumbnail seeks the player to the corresponding moment.
3. Select an issue and tap the map to change its public pin. One GPS tag supplies a starting point for the whole video. There is no automatic tracking of movement. If the problems are at the same location, use **Use pin for all**.
4. Remove unwanted suggestions. Pause or scrub the video and select **Add issue here** for anything missed, including two problems visible at the same time. Set the category. **Set time** moves an existing marker to the current frame. Notes are optional. The review supports up to 12 issues.
5. Check nearby duplicates and submit together. Every issue gets its own ID, priority, department and repair history. A failed validation leaves the entire batch unsubmitted. The reporter and approved staff can jump between linked tickets and play the saved video from each issue’s timestamp. The public sees the selected pins and notes.
6. In **Municipality → Route planner**, select one of the new jobs first. Choose **Add from the same video** to include the other active jobs, then optimise and open Google Maps.

The scan samples one frame per second for up to 30 seconds, suggests a single category per sampled frame and groups similar views. Short appearances, simultaneous problems and similar-looking defects can be missed or grouped together. Without the local model, mark issues manually. The server keeps up to eight session-bound previews in memory for up to 15 minutes. It stores one processed clip for all approved issues at submission.

## Try GPS reporting and multi-stop directions

1. Keep one resident and one approved municipality account open in separate tabs on the same local address. Choose **Report an issue → Try a GPS sample** on the resident dashboard. Choose Pothole, Waste or Drain video. Check the pin before submitting each sample. The samples are labelled as demos and create ordinary local tickets when submitted.
2. GPS is read in the browser from supported photo EXIF and MP4 or MOV location fields, including QuickTime ISO 6709 coordinates and 3GPP location boxes. Videos with GPS burned into the picture or only in a telemetry stream require a manual pin. If there is no readable location, use your device location or the map. If you chose a map point first, the GPS button lets you switch to the attachment location. A location tag can be inaccurate or edited. The selected pin is public even on a private clip.
3. The three Kochi locations are simulated. They test a hospital, a school and a street outside the priority radius. The [sample folder](public/gps-samples/) also contains an original UK photo for testing west longitude. Preview it separately. See [media credits, licences and expected pins](public/gps-samples/credits.txt).
4. **Municipality → Work queue** shows all stages. Click a numbered group to expand nearby pins. **Show latest** resets the filters, sorts by newest and highlights the most recent ticket. The crosshair on each row finds a specific report. Use **Active jobs** to limit the screen to the two statuses eligible for route planning.
5. In **Route planner**, select the three active reports. Use **Google Maps · selection order** to follow the order you clicked, or select **Optimise route → Open in Google Maps**. Savings compare the selected order and the calculated order using the same driving-time matrix or, if offline, straight-line distances. Google Maps may use a different road network or traffic estimate. The small arrow next to a stop opens only that leg.
6. When a trip exceeds [Google Maps waypoint limits](https://developers.google.com/maps/documentation/urls/get-started#directions-action), open the numbered parts in order. Each part begins at the previous destination. Mobile browsers get up to three intermediate stops and other platforms get up to nine. A return to the starting location counts as the final destination.

## Product and engineering plan

| Phase | What is included |
| --- | --- |
| Intake | Role-based accounts, GPS or manual reporting, photo or video upload, privacy masks, automatic category suggestions and geographic priority checks, nearby duplicate checks and votes |
| Field work | Department assignment by category, priority breakdown, configurable unit prices, crew work queue and multi-stop routes |
| Accountability | Admin approval and revocation log, public progress history, photo review, return for rework, resident activity feed, map filters and GeoJSON export |
| Future pilot | Validate a trained defect detector against labelled local images, test automatic face and plate redaction, link authorised GPS video feeds, establish official rates and service boundaries, and evaluate weather-based risk forecasts |

### How it works

- **Client** uses React, Vite and Leaflet. The homepage, resident explorer, admin map and planner share map and report components. The homepage uses an original Kochi illustration and synthetic example photographs. A BroadcastChannel signals changes to other tabs without sharing login information. Each visible tab refreshes its own data, with polling every seven seconds and another check on tab focus. The bell tracks unseen updates on the current browser.
- **Server** uses Express and Node SQLite. Authentication uses salted scrypt hashes and seven-day HTTP-only session cookies. Each browser tab uses its own cookie selected by a random ID in session storage. Refreshing preserves the tab login. Signing out invalidates only that session. The server checks role and approval on protected operations. An admin decision can invalidate sessions immediately. Reports, votes, images and history persist in `.data/civic.sqlite`.
- **Priority** uses impact (35 for new uploads), location, community votes (2 each up to 10) and days open (up to 10). Reports inside or within 200 m of a mapped school, kindergarten, college, university, hospital or clinic get at least 65 points and **High** priority. The report shows the closest facility and approximate distance. The server checks mapped boundaries where possible, and points otherwise. Unmapped facilities cannot be detected.
- **Facility data** comes from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The included Kerala index is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). For areas with no local entries, the server requests a coarse map cell from Overpass without the exact report coordinates. If the service fails, submission still works and staff see a warning. See [the index notes](server/data/README.md) for regeneration instructions.
- **Photos and video** use local processing. Photos are flattened in the browser and re-encoded by Sharp without original metadata. Photo masking is manual. Videos up to 40 MB are converted locally by FFmpeg to a silent MP4 of at most 30 seconds. The public feed does not expose video frames. The optional [quantised CLIP model](https://huggingface.co/Xenova/clip-vit-base-patch32) runs locally through ONNX Runtime. It compares a photo or sampled video frame with text descriptions to suggest a category. A separate geographic check flags open reports of the same category within 100 m, including earlier issues from the current video. For photos, the AI check compares the submitted image embedding with up to four recent nearby candidates and flags a similarity above 0.91. This is a heuristic. Image checks do not prove that a defect or repair is real.
- **Routing** uses the OSRM driving-time matrix. Held–Karp dynamic programming evaluates the optimal stop order for that matrix, including directional costs and an optional return, for 1–12 stops. OSRM then provides the road shape, distances and estimated times. The estimate excludes live traffic, service time and crew constraints. If routing is unavailable, dashed lines and a clear notice show a straight-line distance solution. Those lines are not driving directions.
- **Maps** use OpenStreetMap tiles and require internet access. Loading tiles reveals the viewed area to the map provider. Route optimisation sends coordinates to the public OSRM demo service by default. Opening a directions link passes the coordinates and travel mode to Google Maps. No photo is sent to an external AI service.

### Configuration

| Variable | Default | Use |
| --- | --- | --- |
| PORT | 5173 | Local HTTP port |
| DATA_DIR | .data | Private directory for the database and first-run accounts. Keep it outside dist and public. |
| SAMPLE_DATA | 1 | Set to 0 before first launch with an empty data directory for only a generated administrator |
| OVERPASS_URL | https://overpass-api.de/api/interpreter | Facility service for areas outside local coverage |
| OSRM_URL | https://router.project-osrm.org | Base URL of a compatible driving router |

For a separate empty instance, stop the running server first, then use a new directory. This preserves the original demo.

```powershell
$env:DATA_DIR = Join-Path $env:LOCALAPPDATA 'CivicLens-Clean'
$env:SAMPLE_DATA = '0'
npm.cmd start
```

The server listens only on the local computer. For public deployment, add verified staff identity, jurisdiction-specific access, a private credentials process, HTTPS, moderation and retention controls, backups, and dedicated routing and tile infrastructure. The demo uses SQLite and local clip processing. It does not include continuous YOLO monitoring, automatic anonymisation, a GIS language model or predictive maintenance.
