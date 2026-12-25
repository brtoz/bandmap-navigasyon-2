# BandMap Phase 0: technical feasibility report

Date: 2026-12-20. Target: Xiaomi Smart Band 11 + Android.

> This is the report as written before anything had run on a band. What was found later is in the
> addenda at the end; where they differ, the addenda are right.

## Verdict

**Text navigation on the Band 11 is feasible on paper and every software piece now builds, but it
has not run on a band.** The one thing that can still stop the project is outside the code:
whether *your* Band 11's firmware accepts a sideloaded app at all. That has only been shown on
firmware 4.100.139, and on other Xiaomi models the global firmware refuses third-party apps.

**Map mode is possible only as pictures drawn on the phone and sent to the band.** Xiaomi documents
no canvas component, so the band cannot draw a map itself. This path is unproven on the Band 11 and
is the riskiest feature in the document.

Nothing in this report was tested on hardware by me: this session has no phone or band attached.
Each claim below says where it comes from.

Source labels: **[Xiaomi]** Xiaomi's own documentation or SDK, read or unpacked in this session.
**[miband-dev]** the miband-dev repository, whose facts were measured on a real Band 11.
**[Community]** other open-source projects and issue threads. **[Built]** done in this session.

## 1. Verified capabilities

| # | Capability | Evidence |
|---|---|---|
| 1 | The Band 11 runs Xiaomi Vela and runs custom Vela JS quick apps (`.rpk`) | [miband-dev] calibration app installed and photographed on a Band 11, fw 4.100.139. [Community] band11-lab runs apps on `miwear.watch.q66cn`, same firmware |
| 2 | Screen: 212 × 520 px capsule, 1.72", 326 ppi, end radius about 103 px, `designWidth` 212 gives 1 design px per panel px | [miband-dev] measured from 27 photos |
| 3 | A Vela app builds from the command line with `aiot-toolkit` 2.0.5 and is signed with our own key | [Built] `poc/band` → 24 KB `.rpk` |
| 4 | Phone ⇄ band app messaging API exists: `@system.interconnect` (`instance`, `getReadyState`, `diagnosis`, `send`, `onmessage`, `onopen`, `onclose`, `onerror`) | [Xiaomi] interconnect page and Xiaomi's demo source |
| 5 | Android side: Xiaomi's `xms-wearable-lib` 1.4 (`NodeApi.getConnectedNodes`, `isWearAppInstalled`, `launchWearApp`; `AuthApi.requestPermission`; `MessageApi.sendMessage(nodeId, byte[])`, `addListener`) | [Xiaomi] SDK PDF v1.4 and the `.aar` unpacked and inspected with `javap`. [Built] `poc/android` compiles against it |
| 6 | The SDK talks to Mi Fitness, not to the band: it binds `com.xiaomi.wearable.XMS_WEARABLE_SERVICE` in `com.mi.health`, falling back to `com.xiaomi.wearable` | [Xiaomi] strings and manifest inside the `.aar` |
| 7 | Messages are relayed only when the phone app and band app have the same package name and the same signing certificate | [Xiaomi] interconnect page. [Built] PoC APK and `.rpk` both carry certificate SHA-256 `AF:B0:4A:84…1E:11` |
| 8 | This official route keeps the Mi Fitness pairing and needs no Xiaomi credentials | [Xiaomi] by design. [miband-dev] used this way on Band 10 Pro and Band 11 |
| 9 | Vibration: `vibrator.vibrate({mode: 'short' | 'long'})` | [Xiaomi] supported on Band 10; the table does not list Band 11. [Community] reported working on Band 11 |
| 10 | Images: `<image>` draws PNG and JPG; scaling, `object-fit` and alpha blending behave normally on a Band 11 | [Xiaomi] image page. [miband-dev] measured |
| 11 | The app can write files (`@system.file`: `writeText`, `writeArrayBuffer`, append) to `internal://files/…` | [Xiaomi] file and project-structure pages |
| 12 | Keep-screen-on API: `brightness.setKeepScreenOn` | [Xiaomi] documented, no per-device table |
| 13 | A sideloaded app is installed on a Band 11 with the third-party app AstroBox, which lists the Band 11 (`xmb11`, codenames `q66cn`, `q66nfc`) | [miband-dev] done on fw 4.100.139. [Community] AstroBox device list |
| 14 | The same messaging design already works on a sibling band: MiNavigateRing shows arrow, distance and road on a Band 9 through the official SDK, 0.1–0.5 s round trip | [Community] its author's test on one setup |

## 2. Unverified assumptions

These must be answered by the proof of concept on your band.

| # | Assumption | Why it is uncertain |
|---|---|---|
| A1 | **Your Band 11's firmware accepts a sideloaded `.rpk`** | All Band 11 evidence is fw 4.100.139, apparently Chinese units. On the Band 10 Pro and REDMI Watch 5 the global firmware does not answer the install service. No evidence either way for a global Band 11 |
| A2 | Interconnect messaging works end to end on a Band 11 | Proven on Band 9, 9 Pro and 10 Pro; miband-dev describes it for the Band 11 but I found no Band 11 test record |
| A3 | Mi Fitness (your version, your region) relays for a self-signed, unlisted app pair | Works in several community projects; Xiaomi's docs describe a review process for store release only |
| A4 | Vibration works on the Band 11 | Not in Xiaomi's support table |
| A5 | The band font draws Turkish and Vietnamese letters (ş, ğ, İ, ê, ô) | Never measured; street names depend on it |
| A6 | `setKeepScreenOn` keeps the navigation screen lit, and at what battery cost | Undocumented per device |
| A7 | Messages keep flowing with the phone locked and the companion in the background | HyperOS is reported to freeze both the companion and Mi Fitness unless autostart and unrestricted battery are set |
| A8 | Achievable update rate and maximum message size | Xiaomi states no limits. Community code sends 20 KB chunks; that is a code constant, not a measured limit |
| A9 | An image written at runtime to `internal://files/` can be shown by `<image>` | Implied by Xiaomi's URI page, not confirmed on a Band 11 |
| A10 | The band has enough memory to decode a full-screen picture repeatedly | No official figure. Two navigation apps have reports of the band restarting in map mode |
| A11 | Whether the system back swipe closes a single-page app on the Band 11 | Listed as unknown in the miband-dev profile; the PoC implements its own exit |

## 3. Technical limitations

**Hardware**
- No GPS in the band. Position, speed and routing come from the phone.
- 212 × 520 px. A usable map view is roughly 212 × 300 px.
- Small battery; a lit screen during a whole trip will drain it noticeably (amount unmeasured).

**Vela JS platform** [Xiaomi]
- No canvas component. Components are div, list, scroll, stack, swiper, text, span, a, image,
  image-animator, progress, marquee, chart, qrcode, barcode, input, picker, switch, slider.
- No MapLibre, no WebView, no vector drawing. MapLibre can only run on the phone.
- No direct network on bands (`fetch` is listed as unsupported on the Band 10), no geolocation use.
- Only `vibrate` short/long. Patterns and intensity (`vibrator.start`) are Watch S5 only, so
  "vibration intensity" in the specification is reduced to short, long, or repeated pulses.
- Background running is allowed only for audio, download and geolocation. The band app receives
  messages only while it is open.
- Interconnect carries JSON text. There is no binary or file transfer; a picture has to be sent as
  base64 text in chunks and reassembled on the band.
- CSS quirks measured on the Band 11: `z-index` ignored, per-side borders ignored, a text box
  shorter than its line gets clipped, animations restart on re-render.
- One observed size ceiling: a 425 KB script failed to install on a Band 11, 162 KB worked
  [Community]. Map tiles cannot be bundled in bulk.

**Protocol and ecosystem**
- Mi Fitness must be installed, paired and running. It is the only relay.
- One connected band at a time.
- Mi Fitness cannot install a local `.rpk`. Installing needs a third-party tool.
- Known reliability traps [miband-dev]: a Mi Fitness restart silently drops the phone's message
  listener (sends still work), and a reinstalled band app keeps running old code until closed.
- A band app with no working exit can only be removed through AstroBox.
- Xiaomi publishes apps only by direct arrangement (an email contact). There is no open store
  submission, so distribution to other people means they sideload too.

**Data**
- OpenStreetMap speed limits are incomplete and speed-camera data is sparse and legally restricted
  in some countries. Both must be optional.
- The public OSRM and Nominatim servers are for light use only (Nominatim: 1 request per second,
  identifying User-Agent, no bulk). Fine for development, not for a released app.

## 4. Required dependencies

| Piece | Dependency | Notes |
|---|---|---|
| Band build | Node.js, `aiot-toolkit` 2.0.5 | Works headless; AIoT-IDE not needed |
| Signing | One RSA key, exported as PKCS#12 (APK) and PEM (`.rpk`) | `poc/make-keys.sh`. Without a `sign/` folder aiot signs with a bundled default key and messaging fails with status −6 |
| Phone ⇄ band | `xms-wearable-lib_1.4_release.aar` from Xiaomi's demo bundle | No Maven artifact, no licence file: fetched by script, not committed. An MIT clean-room reimplementation exists as a fallback |
| Phone | Mi Fitness, paired with the band | Android 8+ |
| Install | AstroBox on the phone (or another installer, section 6) | Asks for a Xiaomi account login to obtain the band key, and re-pairs Bluetooth on every connect |
| Android build | JDK 17+, Android SDK 35, Gradle 8.14 | The PoC is plain Kotlin |
| Full app | React Native with a development build (not Expo Go), a native Kotlin module wrapping the SDK, a foreground service, MapLibre Native on the phone | The SDK is a native Android library; there is no JavaScript binding |
| Map data | OpenStreetMap tiles from a provider that permits app use, a routing engine (OSRM, Valhalla or GraphHopper), a geocoder | Self-hosted or a paid/free-tier provider for release |

## 5. Proposed architecture

```
Android phone                                         Smart Band 11
┌───────────────────────────────────────────┐         ┌──────────────────────────┐
│ React Native UI (search, preview, settings)│         │ Vela JS app (.rpk)       │
│ Navigation engine (pure TypeScript)        │         │  text page  /  map page  │
│ Routing, geocoding, location adapters      │         │  vibrator, keep-screen-on│
│ BandConnectionManager (TypeScript)         │         │  @system.interconnect    │
│        │                                   │         └────────────▲─────────────┘
│ Native module (Kotlin) + foreground service│                      │ Bluetooth
│        │  xms-wearable SDK                 │                      │ (owned by Mi Fitness)
└────────┼───────────────────────────────────┘                      │
         └── bound service ──►  Mi Fitness  ────────────────────────┘
```

- **The phone does all the thinking.** The band is a display with a vibration motor.
- **Messages are small JSON objects with short keys** (`t`, `seq`, `m`, `d`, `s`, `v`, `eta`,
  `vib`). The PoC's instruction is about 90 bytes.
- **Send on change, not on a timer:** when the displayed distance bucket, maneuver or street
  changes, plus a slow heartbeat so the band can show "phone lost". The band acknowledges each
  sequence number.
- **Vibration is decided by the phone** and carried in the message; the band never vibrates twice
  for one sequence number.
- **The band app holds no route state.** After a disconnect the next message redraws everything.
- **Map mode (later):** the phone renders a 212-wide dark map snapshot with MapLibre, compresses
  it to a small JPG or PNG, sends it in base64 chunks, the band writes it to `internal://files/`
  and swaps the `<image>` source. Expect one frame every few seconds at best, not a moving map.
  The arrow, distance and street stay as native text on top.
- **Package name and key are fixed once** and shared by both apps for the life of the project.

## 6. Risks and alternatives

| Risk | Likelihood | Impact | Alternative |
|---|---|---|---|
| R1 Your firmware refuses sideloaded apps (A1) | Unknown | Blocks everything | Try the other installers; otherwise fall back to notification-based directions (no custom screen) or a Gadgetbridge route |
| R2 Installing requires AstroBox and a Xiaomi login, against the "never request credentials" rule | Certain for AstroBox | Trust and friction for every user | BandMap itself never sees the credentials. Options without a login: enter the band key manually in AstroBox; the hidden Mi Fitness debug page launched over adb (no key, untested on Band 10/11); asking Xiaomi for the developer build of Mi Fitness |
| R3 Background delivery is throttled by HyperOS | Likely | Stale directions | Foreground service, battery-exemption onboarding, heartbeat with a visible "phone lost" state |
| R4 Map pictures are too slow or crash the band | Plausible | No map mode | Smaller or 1-bit pictures, a simplified route sketch made from pre-rendered pieces, or ship text mode only (the specification already allows this) |
| R5 Xiaomi changes Mi Fitness or firmware and closes the route | Possible | Breaks the app | Keep the transport behind `BandConnectionManager` so a second transport can be added |
| R6 The band font lacks needed letters | Unknown | Wrong street names | Transliterate on the phone, or send the street name as a small picture |
| R7 Screen-on drains the battery | Likely | Short trips only | Light the screen only near maneuvers; rely on vibration in between |

**The direct-Bluetooth route** used by apps such as Gnavi and BandNav (take the band's key out of a
Mi Fitness log, then connect to the band without Mi Fitness) is real, and it is what your
screenshots show. I do not recommend it for BandMap: it handles the band's secret key, Mi Fitness
has to be stopped while it runs, it depends on a reverse-engineered protocol, and it conflicts with
development rules 13 and 14. It remains a documented fallback if R1 or R5 materialise.

Your screenshots show Gnavi offering text and map modes for a "Xiaomi Smart Band 11". That is a
useful sign that both are achievable on this band, but I could not confirm how Gnavi draws its map
or on which firmware.

## 7. Proof of concept

Built in `poc/` (see `poc/README.md`): a Vela app and a Kotlin app, same package
(`com.bandmap.poc`), same certificate. The phone sends a scripted route; the band shows an arrow,
distance, street, speed and ETA, vibrates, and acknowledges each message.

| Check | Result |
|---|---|
| Band app compiles and packages | Passed: `com.bandmap.poc.debug.0.1.0.rpk`, 24 KB |
| Android app compiles against Xiaomi's SDK | Passed: `app-debug.apk`, 0.9 MB |
| Both signed with the same certificate | Passed: fingerprints identical |
| Installs on a Band 11 | **Not run: needs your phone and band** |
| Message reaches the band and is displayed | **Not run** |
| Vibration, accents, background, reconnect, exit | **Not run** |

The Phase 0 deliverable in the specification is a *working* proof of concept. Until the ten-step
checklist in `poc/README.md` passes on your band, Phase 0 is not complete.

## 8. Implementation plan (for approval)

**Step 0, before anything else (you, about 30 minutes).** Tell me the band's exact model, firmware
version and region, the Mi Fitness version and the phone model. Then install the two PoC files and
run the checklist. A failure at step 1 or 2 changes the whole plan, so nothing else should be built
first.

| Phase | Scope | Exit condition |
|---|---|---|
| 0b | Fix whatever the checklist exposes; measure update rate, message size limit, background behaviour, screen-on battery cost | All ten checks pass; limits written down |
| 1 Android foundation | React Native development build, TypeScript, dark UI shell, location permission, MapLibre map, Nominatim search behind `GeocodingProvider` | Search a place and see it on the map |
| 2 Navigation engine | `RoutingProvider` (OSRM first), step tracking, distance to maneuver, off-route detection, rerouting, arrival; pure TypeScript with unit tests on recorded GPS traces | Phone-only turn-by-turn works |
| 3 Band integration | Native module and foreground service around the SDK, `BandConnectionManager`, final text screen, arrows for all ten maneuvers, vibration rules, reconnect | The MVP acceptance list, on your band |
| 4 Map mode | Experiment first: one static picture end to end, then measure frame time and memory. Build the feature only if the experiment holds | A go/no-go result, then the feature or a documented no |
| 5 Customization | Text/Map tabs, per-element switches, live preview, settings sync to the band | Settings survive restart and reach the band |
| 6 Hardening | Android versions, disconnects, background, battery, route types | Stable MVP |

Changes I recommend to the specification:

1. Write the Android transport as a Kotlin native module from the start; React Native cannot call
   Xiaomi's SDK directly.
2. Treat map mode as "phone-rendered snapshots at a low frame rate", not a live map.
3. Reduce "vibration intensity" to short, long and repeat count.
4. Make speed limit and camera warnings optional extras, off when data is missing.
5. Choose the final package name and signing key before Phase 3 and never change them.

## Sources

- Xiaomi Vela JS documentation: https://iot.mi.com/vela/quickapp/en/guide/ (interconnect, vibrator,
  brightness, file, image, device, multi-screens, project-structure, background-running, publish)
- Xiaomi interconnect demo bundle with SDK 1.4 and its API document:
  https://cdn.cnbj3-fusion.fds.api.mi-img.com/quickapp-vela/interconnect_dev_test_demo.zip
- miband-dev: https://github.com/sohamashodiya/miband-dev (agent rules, `build-band-app` and
  `sideload` skills, Band 11 profile and calibration notes)
- Gadgetbridge Xiaomi interconnect work: https://codeberg.org/Freeyourgadget/Gadgetbridge/issues/7218
  and https://codeberg.org/Freeyourgadget/Gadgetbridge/pulls/7204
- AstroBox: https://github.com/AstralSightStudios/AstroBox-NG and
  https://github.com/AstralSightStudios/AstroBox-Repo
- Global-firmware reports: https://github.com/AstralSightStudios/AstroBox-NG/issues/26,
  https://github.com/AstralSightStudios/AstroBox-NG/issues/35,
  https://github.com/atc1441/MiBand10-BES2700iMP-BEST1503-Hacking/issues/3
- Related projects: https://github.com/laizhixingxingdeli/MiNavigateRing,
  https://github.com/minhngoc2512/bandnav, https://github.com/xaiojie/band11-lab,
  https://github.com/OrPudding/XMS_Wearable_SDK_CleanRoom
- Band 11 specifications: https://the5krunner.com/specs/xiaomi/smart-band-11/

## Addendum, 2026-12-21: results from the owner's Band 11

Observed on the owner's phone and band (a Band 11 paired with Mi Fitness `com.xiaomi.wearable`):

- **A1 answered: the firmware accepts a sideloaded `.rpk`.** The BandMap band app was installed
  with AstroBox (auth key entered by hand, band put into "connect new phone" mode first, as
  AstroBox's own guide requires) and runs; it shows `READY`.
- **The phone app does not see the band.** `NodeApi.getConnectedNodes()` returns an empty list.

Why, read from Mi Fitness itself (version 9.8.348i, the wearable service's `getConnectedNodes`):
the list contains the current device only when all three hold: a current device exists, it is
connected, and its product definition has the feature `thirdparty_app` or
`third_party_no_market`. Product definitions come from Xiaomi's server per model and region. On the owner's
band it is the third: Mi Fitness's own log (3.60.0i) shows the product `miwear.watch.q66gl`
("Xiaomi Smart Band 11", global) with no features at all, and prints
`XmsDataHandler handlePacket 2 2 false`, where the last value is that feature check.

Other things the same code shows:

- Xiaomi's SDK binds to `com.mi.health` whenever that package offers the service and only
  otherwise to `com.xiaomi.wearable`. The app now picks the package itself.
- `sendMessage`, `requestPermission` and `isWearAppInstalled` take a device id and do not check
  the feature. They need the band app to be in Mi Fitness's installed-app table (filled when the
  band connects) with a signature equal to the phone app's. A band that is not listed may
  therefore still be reachable phone → band when its device id is known. The same log shows
  another navigation app doing exactly this on this band: `query`, `fingerPrintVerify success`,
  `registerMessageListener`, `sendMessage`, `sendPhoneMessage onResult`, all with the device id
  and without the band ever being listed. **Confirmed with BandMap 0.2.4 on 2026-12-21:** with the device id entered,
  the phone connected and the band showed the instruction.
- Packets from the band app (acknowledgements) are dropped by Mi Fitness when the feature is
  missing, so such a band would be display-only, with no answers back to the phone.
- R8 must not shrink the SDK: a release build had kept only 30 of its 57 classes.

## Addendum, 2026-12-24: what changed since

- **A2 answered:** messages from the phone reach the band on a Band 11 (phone → band only on a global one).
- **A5 answered for Turkish:** the band's font draws the Turkish letters. Vietnamese was not looked at.
- **A11 answered:** a sideways swipe leaves the app; the system does it, as long as the page has no
  swipe handler of its own.
- **Map mode did not need pictures.** The band draws the route itself from plain elements (rows of
  dots and boxes) placed by numbers in the message. Sections 5 and 6 describe the picture route, which
  was not built.
- **Installing without AstroBox (section 4, R2).** Since version 1.6.0 BandMap can install its band app
  itself, over a direct Bluetooth connection. This is the direct route that section 6 advised against,
  now limited to installing: navigation still goes through Mi Fitness. The objections were answered
  this way: the user exports the log and picks it, the key stays in the phone's memory and is not
  stored, no Xiaomi sign-in is needed, and the connection lasts only as long as the install. The
  dependence on an unpublished protocol remains. **It has not been tried on a real band yet**;
  AstroBox stays the documented fallback.
- Pairing does not have to be removed for it, and should not be: pairing again can give the band a new key.
- Still open: A4 (vibration), A6 (keep-screen-on), A7 (background).
