[繁體中文](README.md) · [English](README.en.md)

![sip-web-phone animated cover: a browser phone window on warm paper; the cursor dials 1, 2, 3 and the call goes live, with WSS-encrypted signalling to a SIP server](assets/cover.svg)

# sip-web-phone

`sip-web-phone` is a static browser SIP phone: the browser connects directly to a SIP server over WSS to register and place calls to a SIP URI or number, with call audio carried over WebRTC/getUserMedia. The frontend uses vendored JsSIP 3.13.9 (no CDN); there is no backend and no build step. `web_voice/static/` is the complete artifact — point the web root at that directory and any static file server can serve it.

The page has two modes. Mode A reads the required fields (SIP URI, WSS URL, destination) plus credentials (`password`, or the recommended `ha1` + `realm` — either one, not both) from a local `config.js`, leaving only the primary and mute buttons to operate (answer and reject buttons appear during incoming calls); mode B ships with no preloaded values, so users enter their SIP URI, password, WSS URL and destination on the page, with credentials held only in memory, plus a Register button that connects and waits without dialing. Both modes share the same call state, timer and mute control, and the same incoming-call handling: the UA stays registered after the page loads (mode A) or the user presses Register/Call (mode B), survives hangup, and can receive, answer, and reject incoming calls while idle.

Placing calls requires your own SIP account and WSS server, and opening the page over HTTPS or localhost; plain `http://` LAN addresses are non-secure contexts and allow viewing only. This project contains only frontend static files — no server-side component and no SIP account.

## Tech Stack

- [JsSIP 3.13.9](https://jssip.net/) (MIT, vendored, no CDN): SIP signaling and registration.
- [SIP over WSS](https://www.rfc-editor.org/rfc/rfc7118): encrypted WebSocket transport between the browser and the SIP server.
- [WebRTC / getUserMedia](https://www.w3.org/TR/webrtc/): call audio.

## Quick Start

```bash
git clone https://github.com/a-lang/sip-web-phone.git
cd sip-web-phone/web_voice/static
python3 -m http.server 8765 --bind 127.0.0.1
```

Open `http://127.0.0.1:8765/`.

`index.html` loads resources via root-relative URL paths in this order (`/style.prefs.css`, `/style.css`, `/style.industrial.css`, `/style.glass.css`, `/config.js`, `/vendor/jssip.min.js`, `/core.js`, `/app.js`), so the web root must be `web_voice/static/`; mounting under a subpath such as `/phone/` returns 404. `--bind 127.0.0.1` limits listening to the local machine, while the default `0.0.0.0` lets anyone on the same network read `config.js`.

Mode B requires your own SIP account and WSS server; without them the page is view-only and cannot place calls.

## Two Modes

The mode is decided when `app.js` reads `window.WEB_PHONE_CONFIG` and calls `core.js`'s `isModeAConfig`: mode A (two-button) is used when `sipUri`, `wssUrl`, and `destination` are all non-empty strings, credentials are either `password` or (`ha1` + `realm`) — either one, not both — and `stunUrl` is null or a string. If any condition fails — including a missing `config.js`, a missing field, or a blank value — mode B (full dial pad) is used. One exception: when `ha1` is set but `realm` is missing, `ha1` is not 32 hex characters, or `ha1` coexists with `password`, the page stays in mode A and shows the matching error without building a UA. The Screen column below shows DOM element counts as `count + element type`, for accessibility (a11y) and acceptance reference.

| Scenario | Mode | Screen |
|---|---|---|
| Preloaded complete settings | A: two-button | `0 input`／`4 buttons` (call, mute, answer, reject)／`1 audio`; one card and one dock, destination shown only as the label "Destination set" |
| No preload or incomplete settings | B: full dial pad | `5 input`／`19 buttons` (16 keys plus register, answer, reject)／`5 label`／`1 details`／`1 audio`; dial pad, backspace, clear, and connection settings |

A preference bar sits above the app with two controls: theme (Paper / Industrial / Glass) and language (繁體中文 / English). It lives outside `#app`, uses two `<select>` elements, and is **not counted in the DOM contract above**. Preferences are stored only in the browser `localStorage` keys `swp.theme` / `swp.lang` — **never credentials**. The three stylesheets (`style.css`, `style.industrial.css`, and `style.glass.css`) are each complete; keep them in sync when changing shared styles. Preference-bar styling lives in `style.prefs.css` and follows the active theme through CSS variables, so the theme files do not need to change.

In mode B the destination accepts a full SIP URI (used as-is) or a bare number of 0–9 digits with an optional leading `+`, expanded with the SIP account URI host (including port) as `sip:<number>@<host>`; the WSS host is never guessed; any other format shows an inline error on the destination field and focuses it (error key `invalidDestination`; see `docs/web-phone.md` §8 for how to resolve it). Both modes share state, timer, and mute controls; the timer starts at answer, and mute is expressed with `aria-pressed`.

<details>
<summary>Screen examples</summary>

![Mode B connection settings expanded, showing SIP URI, masked password, WSS and STUN fields](assets/mode-b-settings.en.png) ![Mode A in-call dock showing status, timer, hangup and mute](assets/mode-a-incall.en.png)

The mode A screenshot is produced from temporary, uncommitted fake values and injected in-memory state; it shows layout only and is not audio evidence from a real call; voice evidence comes from six separate live retests.

</details>

## Configuration and Credential Boundary

Copy the sample and fill it in manually: `cp web_voice/static/config.js.example web_voice/static/config.js`. Copying without filling it in still results in mode B. This applies only to localhost and trusted internal networks; opening over `http://` on a LAN IP is still a non-secure context, so the page is view-only and cannot place calls (see `docs/web-phone.md` §5). A public web root must not contain `config.js`, so public users enter credentials on the page.

| Field | Required | Description |
|---|---|---|
| `sipUri` | Yes | SIP account URI, e.g. `sip:user@example.invalid`; the ha1 is computed with its user part |
| `password` | Either one | Plaintext SIP password, the compatibility option, not recommended; must not coexist with `ha1` |
| `ha1` | Either one | `MD5(user:realm:password)`, 32 hex characters; the recommended shape — see `docs/web-phone.md` §4 for how to compute it |
| `realm` | With ha1 | Matches the PBX 401 challenge character for character, no leading/trailing spaces; required only on the ha1 path |
| `wssUrl` | Yes | WSS URL, e.g. `wss://sip.example.invalid:8081` |
| `destination` | Yes | Destination URI, e.g. `sip:echo@example.invalid` |
| `stunUrl` | No | Used as `iceServers` when present |

`config.js` is not committed, not placed in a public web root, and not copied into documents or logs. In mode B credentials live only in memory and disappear on reload; they are never written to localStorage, URLs, console, or logs. Call `JsSIP.debug.disable()` before creating any JsSIP object so debug output cannot print settings.

## Architecture

Browser uses vendored JsSIP to reach the WSS endpoint provided by the SIP server; there is no server-side settings API.

```mermaid
flowchart LR
    Browser -- WSS --> SIP["SIP server (WSS endpoint)"]
```

## Known Limitations

**When calling a PBX that plays a greeting, Chrome and Edge may miss the first few seconds.** Some SIP PBXs play a short greeting of about three seconds right after answering. Chrome and Edge take about 2.7–3.0 seconds longer to connect the audio, so the greeting finishes before sound starts; Firefox is unaffected. This is browser behavior, not a configuration error.

Calls still work normally: audio after the greeting is fine, and hearing the greeting is not a sign of whether the call succeeded. This limitation is not fixed; use Firefox if you need to hear the greeting. Technical details and measurements are in the [Chrome/Edge greeting-audio delay debugging record](docs/web-phone-welcome-debugging.md).

## Files

Key files (artifact, images, docs and tests) are listed below; see `git ls-files` for the complete list.

```text
web_voice/static/
├── index.html                   # shell
├── app.js                       # state, DOM, SIP (consumes core.js)
├── core.js                      # validation, error classification, i18n text
├── style.css                    # Paper theme styling
├── style.industrial.css         # Industrial theme styling
├── style.glass.css              # Glass theme styling
├── style.prefs.css              # preference bar styling
├── config.js.example            # settings sample
├── vendor/jssip.min.js          # vendored JsSIP
└── images/voice-background.svg  # local background
assets/
├── cover.svg                    # cover (animated, used by README)
├── cover.png                    # cover key frame (fallback)
├── cover-old.png                # previous cover (infographic, kept for reference)
├── mode-b-settings.png          # mode B screenshot (Chinese)
├── mode-a-incall.png            # mode A screenshot (Chinese)
├── mode-b-settings.en.png       # mode B screenshot (English)
└── mode-a-incall.en.png         # mode A screenshot (English)
docs/
├── web-phone.md                 # behavior and deployment notes
└── web-phone-welcome-debugging.md # Chrome/Edge greeting-audio delay debugging record
test/
├── core.test.cjs                # core logic tests
└── i18n.test.cjs                # i18n text tests
LICENSE                          # AGPL-3.0 license text
```

Run tests with `node --test test/*.cjs` (Node only, no dependencies to install).

## Further Reading

- [`docs/web-phone.md`](docs/web-phone.md): current behavior, deployment invariants, security model, and error contract.
- [`docs/web-phone-welcome-debugging.md`](docs/web-phone-welcome-debugging.md): the debugging record for the Chrome/Edge greeting-audio delay, with five rounds of `welcome.wav` measurements and conclusions; raw tools and timelines are local working files, not published with the repo.

## License

This project is licensed under AGPL-3.0; see [`LICENSE`](LICENSE). Vendored JsSIP 3.13.9 is MIT, with its license header retained.
