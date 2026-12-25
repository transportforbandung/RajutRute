# Security plan

Status: proposed by Claude on 18 December 2026. Built and tested with a fake server: `src/core/upload-guard.js` and `src/osm/client.js`. Everything else here is still a plan.

## 1. What we protect

| Asset | Why it matters |
|---|---|
| The user's OSM access token | With `write_api`, whoever holds it can edit the map as that user. **OSM tokens do not expire by themselves**, so a stolen one works until it is revoked |
| OSM data | A bug or a stolen token can damage it publicly, under a real user's name |
| The user's draft | Losing it wastes their work |
| TfB's own data, if a database is added | Survey notes and roles may concern people |

We never see the user's OSM password. Login happens on openstreetmap.org.

## 2. The main principle: two separate trust zones

```
Browser (the app)  --- OSM token --->  OSM API          edits the map
Browser (the app)  --- TfB session -->  TfB server + DB  team data only (later, optional)
TfB server         --- X ----------->  OSM API          never writes, never holds an OSM token
```

**The OSM token never leaves the browser, except to OSM.** It is never sent to our server, database, logs, analytics or error reports. If our server is breached, nobody's OSM account is affected.

**Version 1 has no database and no server.** Do not add one until a feature truly needs it.

## 3. Login to OSM

- Authorization Code with PKCE (S256) and `state`, through `osm-api`. Register the app as **not confidential**. There is no client secret, so none can leak. The client id is public by design.
- Scopes: `read_prefs write_api` only.
- Register two apps: one on the dev server, one on the live server. Register exact redirect addresses. Never register preview deployment addresses on the live app.
- **Popup login**, with `public/land.html` as the registered redirect address. Start it directly from a tap, or phones may block it. Test this on iPhone and Android early. If the user closes the popup, the library never answers: show a Cancel button. Do not detect a closed popup with `popup.closed`: OSM's pages send `Cross-Origin-Opener-Policy: same-origin`, so the window reads as closed while the user is still logging in (found on the test server, 2026-12-25).
- Looking and drafting need no token. [Owner, 2026-12-25] The account button in the top bar logs in ("Masuk ke OSM") at any time; the review screen offers it too. The tap itself opens the popup.

### Token storage
`osm-api` keeps the token in `localStorage` (key `__osmAuth`). Any script running on the **same origin** can read it. This is the weakest point of a browser-only app, and is accepted only with all of these:

1. **Own subdomain**, for example `editor.transportforbandung.org`. Never a folder on the main TfB site, because scripts on that site could then read the token.
2. No third-party scripts on that subdomain: no analytics, chat widgets, or CDN scripts. Bundle everything.
3. The security headers in `public/_headers`.
4. **Short token life.** Log in when the user wants to upload, then revoke the token right after the upload. A "Stay logged in on this device" option may exist, off by default, with a limit of 7 days.
5. "Log out" must **revoke** the token at `https://www.openstreetmap.org/oauth2/revoke`, then delete it locally. The library's own `logout()` only deletes the local copy; `client.logout()` does both. Still to test on the dev server: that a browser may call this address. If not, link the user to https://www.openstreetmap.org/oauth2/authorized_applications.
6. Show which OSM account is logged in on the review screen. Phones get shared.

Alternative: a server that holds the tokens ("backend for frontend"). It protects better against script theft, but makes TfB responsible for everyone's tokens and needs a server. Not recommended for a volunteer team.

### Base map
The background map comes from OpenFreeMap (`tiles.openfreemap.org`, the only extra host in the CSP). Requests go without cookies and never carry the OSM token, but the provider sees each user's IP address, the area they look at, and our site's address. A style can only draw; it cannot run code (`script-src 'self'`). MapLibre would insert the provider's attribution as HTML, so `basemap.js` replaces it with our own fixed text. The route and stops come from OSM, never from the base map, so a wrong or missing base map cannot change an edit.

### Overpass
[Owner, 2026-12-26] Only "Muat semua halte di sepanjang rute", only on the live server, asks `overpass-api.de` (a host in the CSP) which stops lie near the route. The request is a POST without cookies, referrer or the OSM token (`src/osm/overpass.js`). Overpass sees the user's IP address and the ids of the route's roads. Only element types and ids are read from its answer (`readIds`); its text is never shown, and the elements themselves are loaded from the OSM API, so versions and tags come from OSM.

## 4. Treat OSM data as untrusted

Anyone can write any tag. A stop's name can contain HTML, and a website tag can contain a script address.

- Never use `v-html`, `innerHTML`, or MapLibre's `setHTML()` with OSM data. Use normal Vue text and `setText()` or `setDOMContent()`.
- Links from tags: accept only `http:` and `https:`. Open with `rel="noopener noreferrer"`.
- Relation ids from the address or input: digits only.
- A link may open a route. It must never change, upload or log in by itself.

## 5. Safe uploads

- Development builds point to the dev server. The live address is used only in the production build, with a clear "DEV" banner otherwise.
- **The AI agent never writes to the live API** (owner, 2026-12-25): no test data and no edits, with nobody's credentials, and never around a guard. It may upload to the test server only. The client refuses a live login or upload when the page runs on a local address, a `*.pages.dev` preview, or outside a production build (`writeAllowed`), so a development session cannot reach the live API by mistake.
- Upload only from the review screen, after a tap. One upload at a time; disable the button while running.
- Send the originally loaded version numbers. On 409, stop.
- **Unknown result** (connection lost during upload): do not retry. Use `findUpload()`, or everything may be created twice. `already-saved` means exactly that.
- Warn above a size limit, such as 100 changed elements. Refuse to delete points used by other roads or relations.
- Set `created_by` with the app version, so a bad release can be traced and reverted.

## 6. If our tool is hacked while someone uploads

**Honest limit:** if an attacker replaces the code our site serves, no check inside that code can be trusted, because they can remove the check. The plan is therefore to make this hard, small in effect, and quickly noticed.

What an attacker cannot do through an upload: OSM accepts only map data (points, lines, relations and text tags). It does not run uploaded content, so an upload cannot carry working malware. The realistic harm is bad edits under the user's name, harmful links in tags, or a fake page shown to our user.

| Attack | Defence |
|---|---|
| Code hidden in a stop name or link | Plain text only, `safeLink()`, security headers |
| Draft changed behind the user's back | `seal()` at review, `open()` before sending: any difference blocks the upload |
| Extra XML smuggled in through text | The library escapes everything (tested with an attack); `problems()` refuses control and text direction characters |
| Connection intercepted or redirected | HTTPS only, HSTS, redirects refused, the browser talks to OSM directly with no server of ours in between |
| Token stolen | Short life, sent only to OSM, revoked after the upload |
| Outside script or library turned bad | No outside scripts, lockfile, few dependencies |
| Our hosting account taken over | Two-factor on GitHub and Cloudflare, reviewed releases, the monitor below |

**After every upload**, `client.upload()` downloads the changeset and compares it. Use its `different` list: empty = correct, `null` = could not check. Show "OSM stored exactly what you reviewed", or a red warning with the changeset link.

**Live site monitor.** A scheduled job, run from a *separate* GitHub account, downloads the live site and compares the hash of each file and the security headers with the last approved release. On a difference, alert two people. This is what notices a replaced site.

**A path that does not need our site.** The `.osc` export lets a careful user review the change in JOSM and upload from there.

## 7. If a database is added later

Possible uses: shared task lists, survey status, "not an issue" marks for the team, issue lists.

### Separate login
Do not send the editing token to our server to prove who someone is. Instead use a **second OSM app, for identity only**:

1. Registered as confidential, scope `openid` only. Its secret is stored in Cloudflare secrets.
2. A Cloudflare Worker runs the login and checks the ID token: signature (OSM's published keys), `iss`, `aud`, `exp` and `nonce`.
3. The Worker creates its own session: a random id in a cookie with `HttpOnly; Secure; SameSite=Lax`, valid for 7 days.

A leak on our side then gives nobody the power to edit OSM.

### Access
- Every request is checked on the server. Hiding a button is not protection.
- Roles: viewer, surveyor, admin. Identify people by **numeric OSM user id**; names can change.
- Prepared statements only. Validate every input. Check the `Origin` header on writes. Limit request rates.
- The browser never talks to the database directly.

### What to store

| Store | Do not store |
|---|---|
| OSM user id, role | OSM tokens, passwords |
| OSM element type, id and **version** | Copies of OSM tags as a second truth |
| Task status, team notes | Email, phone, precise location history |
| Changeset id after upload | Anything not needed |

Delete a person's data when they ask. Indonesia's personal data protection law (UU PDP) may apply once accounts exist; check this before launch.

### Connecting the database and OSM
OSM is always the source of truth.

1. Upload to OSM first, then record the changeset id. If recording fails, nothing in OSM is lost, and it can be recorded again.
2. A stored version older than OSM's means "check again", not "overwrite".
3. The database never causes an OSM edit by itself. A person must review and upload.
4. Keep private notes out of OSM, and out of changeset comments, which are public.

## 8. Code and release

A bad release is the worst case: our own site would serve code that steals tokens.

- Two-factor login on **GitHub and Cloudflare**, because whoever controls them controls the code our users run. Not required for OSM accounts (owner's decision). At least two TfB people able to recover access.
- Protect the main branch. Deploy only from it, through a reviewed pull request.
- Commit the lockfile, install with `npm ci`, and review dependency updates. Few dependencies is a feature.
- Run `npm audit` in CI. Secrets never go in the repository or in `VITE_` variables, which become public.
- **`osm-api` 4.0.1 is used** (owner's decision), for login, loading and uploading. It replaces `osm-auth` too. `npm audit` reports a moderate problem in its XML parser (`fast-xml-parser`), with no fix on 26 December 2026 (checked again): hostile XML could slow the page. It does not expose tokens, and our XML comes from OSM. Accepted; check for an update monthly. The version is pinned exactly.

### What `src/osm/client.js` guards against
Each point was seen in version 4.0.1, by test or in its source. Check them again when updating the library.

| The library | Our layer |
|---|---|
| Starts on the **live** server | `createClient` refuses to start without a chosen server |
| Returns "nothing" instead of an error when OSM refuses with a JSON message | Treated as an error |
| Its redirect login sends the code to the live server, even for the dev server | Popup login only |
| `logout()` only deletes the local token | Also revokes it at OSM |
| Sends the token with every request | Sent only for identity and uploads |
| Skips deletions that OSM refuses, without saying so (`if-unused`) | Found by the check after upload |
| Reports failure when only *closing* the changeset failed, after saving everything | Looks the upload up by `upload_id` and reports `already-saved` |
| Leaves a failed changeset open | Harmless: OSM closes idle changesets by itself |

## 9. If something goes wrong

1. Take the site offline in Cloudflare.
2. Block or delete the OSM app, so its tokens stop working. Confirm this effect on the dev server beforehand.
3. Find affected changesets by `created_by` and ask the Data Working Group for help with reverting.
4. Tell users plainly, and ask them to remove the app in their OSM settings.

## 10. Checklist before the live server

- [ ] Own subdomain, no third-party scripts
- [ ] Headers active, app works, no policy errors in the console
- [ ] Stop named `<img src=x onerror=alert(1)>` shows as plain text in the list, map and review screen
- [ ] `website=javascript:alert(1)` is not a link
- [ ] Log out revokes: the old token gets 401
- [ ] Conflict (409) stops the upload
- [ ] Lost connection during upload does not create duplicates
- [ ] Token appears nowhere except requests to OSM
- [ ] Changing the draft in browser storage during review blocks the upload
- [ ] The check after upload detects a change made on purpose in a test
- [ ] The live site monitor raises an alert when one file differs
- [ ] Preview builds cannot reach the live API
- [ ] Two people can take the site offline
