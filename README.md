# XQuiz

A Chrome and Safari (iPhone, iPad, Mac) extension that tests your attention and retention while scrolling Twitter/X — powered by **100% on-device AI**.

**Built entirely with AI agents. 100% vibe coded.**

## Screenshots

<p align="center">
  <img src="assets/quiz.png" width="320" alt="Quiz Interface">
  <img src="assets/loading.png" width="320" alt="On-Device Quiz Generation">
</p>
<p align="center">
  <img src="assets/settings.png" width="320" alt="Settings">
  <img src="assets/scorecard.png" width="320" alt="Shareable Scorecard">
</p>

## What it does

XQuiz monitors the tweets you actually spend time reading on X (Twitter) and periodically generates quiz questions to test how much you're absorbing. All inference runs **100% locally on your device** using your browser or OS's built-in AI (Chrome Built-in AI / Gemini Nano on Chrome, Apple Foundation Models on Safari) — no API keys, no accounts, and zero external network requests.

## Features

- **100% on-device AI** - Generates quizzes locally with Chrome Built-in AI (`LanguageModel`) or Apple Intelligence (`FoundationModels`) — zero API keys or cloud calls
- **Three quiz formats** - Multiple choice, true/false, and fill-in-the-blank questions with explanations
- **Live generation indicator** - Shows a loading spinner in both the side panel (_"Crafting your quiz…"_) and feed badge (_"GENERATING QUIZ…"_) while on-device inference runs
- **Progress tracking** - Tracks your score, accuracy percentage, current streak, and best streak
- **Shareable scorecards** - Generate a PNG scorecard of your stats (wide or square, dark or light); download, copy, post on X, or use the native share sheet
- **Quiz mode toggle** - Pause quizzes anytime from Settings while keeping Distraction mode active
- **Distraction mode** - Optional feed filter that hides video posts and image-only posts (pictures, GIFs, or link cards with no text); hidden posts are never quizzed
- **Quiz history** - Review recent quiz questions and clear history whenever you like
- **Configurable attention tracking** - Set how many tweets trigger a quiz, how long a post must be read to count, and which pages (Home timeline / User profiles) are tracked
- **Safari / iPhone support** - Same codebase, touch-friendly popup UI, tap-free viewport-dwell detection, and a native Swift `FoundationModels` bridge (see [Safari](#safari-iphone-ipad-mac))

## Safari (iPhone, iPad, Mac)

`npm run build:safari` builds a Safari Web Extension into `dist-safari/` from the same sources (`--target=safari` in `scripts/build.mjs`; the manifest is derived from `src/manifest.json` by `scripts/manifest.mjs`). On Safari:

- The UI opens as the toolbar popup (iPhone: **aA** menu > XQuiz) using a responsive touch layout (`popup.css`).
- On-device quiz generation bridges via `nativeMessaging` to `safari/SafariWebExtensionHandler.swift`, which runs Apple's on-device `FoundationModels` framework (`@Generable` guided generation on iOS 26 / macOS 26 with Apple Intelligence).
- Without hover on touch devices, a tweet counts as read once at least 60% of it (or 60% of the viewport for tall posts) stays visible for your configured dwell time.
- The Xcode project must be generated on a Mac with `scripts/safari-convert.sh com.yourname.xquiz` (see [safari/README.md](safari/README.md)).

## Security & Privacy

- **Zero network calls**: Extension pages enforce `connect-src 'none'`, `object-src 'none'`, `script-src 'self'`, and `frame-ancestors 'none'` via Content Security Policy.
- **Minimal permissions**: Chrome uses only `sidePanel` and `storage` (Safari uses `storage` and `nativeMessaging`), with HTTPS-only host access to `https://x.com/*` and `https://twitter.com/*`.
- **Privilege separation**: Background message handlers fail closed on sender identity and enforce strict separation between content-script messages (`TWEETS_COLLECTED`, `OPEN_SIDE_PANEL` from top-frame HTTPS X tabs) and extension-page-only settings/stats/history handlers.
- **Prompt-injection & data minimization**: Untrusted tweet text is validated, stripped of control/bidi characters, length-bounded, and wrapped in isolated `<untrusted_tweets_json>` delimiters; raw tweet text is never persisted to storage.
- Full policy: [PRIVACY.md](PRIVACY.md). Chrome Web Store listing & hardening checklist: [docs/store-listing.md](docs/store-listing.md).

## Installation

XQuiz is built with [esbuild](https://esbuild.github.io/), so load the generated `dist/` folder rather than the repository root:

1. Clone this repository and run `npm install`
2. Run `npm run build`
3. Open Chrome and navigate to `chrome://extensions`
4. Enable **Developer mode** (top right)
5. Click **Load unpacked** and select the `dist/` folder

After code changes, run `npm run build` again (or `npm run watch`) and click the reload icon on the extension card.

## Setup & Usage

1. Navigate to `https://x.com` or `https://twitter.com`
2. Click the XQuiz icon to open the side panel
3. If Chrome prompts for a one-time local model download, click **Download on-device model** (no API key needed)
4. Scroll through your feed as normal — when enough tweets are collected, XQuiz generates a quiz on device
5. Open Settings (gear icon) anytime to toggle **Quiz mode**, enable **Distraction mode**, or tune tracking preferences

## Project Structure

```
xquiz/
├── PRIVACY.md                      # Privacy policy (store listings)
├── docs/store-listing.md           # Chrome Web Store listing & hardening checklist
├── safari/                         # Safari/Xcode guide + Swift Foundation Models handler
│   ├── README.md
│   └── SafariWebExtensionHandler.swift
├── icons/                          # Extension icons (16, 48, 128 px PNG)
├── assets/                         # Screenshots (quiz, loading, settings, scorecard)
├── scripts/
│   ├── build.mjs                   # esbuild bundler -> dist/ or dist-safari/ (--target=safari)
│   ├── manifest.mjs                # Pure Chrome -> Safari manifest transform
│   ├── verify-store-package.mjs    # Automated Chrome Web Store hardening verifier
│   ├── safari-convert.sh           # macOS: build + xcrun safari-web-extension-converter
│   └── package.mjs                 # Production build + store verification + ZIP packaging
├── src/
│   ├── manifest.json               # Chrome MV3 manifest (strict CSP, minimal permissions)
│   ├── shared/                     # Shared pure modules & platform shims
│   │   ├── constants.js            # Message types, defaults, storage keys, limits
│   │   ├── browser.js              # Browser namespace shim & feature detection
│   │   ├── on-device-ai.js         # Chrome Built-in AI + Safari native Foundation Models client
│   │   ├── messaging.js            # Privilege-separated message router & sender verification
│   │   ├── settings.js             # Pure settings normalization & legacy migration
│   │   ├── storage.js              # Promise-based storage + legacy key cleanup
│   │   ├── stats.js                # Pure stats updates
│   │   ├── daily-log.js            # 30-day aggregate answer log (for scorecards)
│   │   ├── scorecard-model.js      # Pure scorecard view model
│   │   ├── tweet-hash.js           # Pure tweet content hashing
│   │   ├── visibility.js           # Pure viewport visibility rule (touch devices)
│   │   └── logger.js               # Debug-gated logger
│   ├── background/                 # Service worker
│   │   ├── service-worker.js       # Entry point: listeners + privilege-separated router
│   │   ├── store.js                # Persisted write-through state (survives worker sleep)
│   │   ├── quiz-generator.js       # On-device prompt/schema, sanitization, TWEETS_COLLECTED
│   │   ├── quiz-parser.js          # Pure JSON parsing/repair/validation
│   │   ├── quiz-queue.js           # Persisted quiz queue + generation-in-flight state
│   │   ├── quiz-history.js         # Past questions log
│   │   ├── tweet-history.js        # Deduplication hashes of quizzed tweets
│   │   ├── stats.js                # Persisted score/streak/daily log
│   │   ├── settings-handlers.js    # GET/UPDATE_SETTINGS + startup migration
│   │   └── side-panel.js           # Side panel enable/open lifecycle
│   ├── content/                    # Content script (runs on https://x.com / https://twitter.com)
│   │   ├── content.js              # Entry point wiring modules together
│   │   ├── page-tracker.js         # Tracked-page rules + SPA navigation watcher
│   │   ├── tweet-extractor.js      # DOM selectors -> sanitized tweet data
│   │   ├── post-classifier.js      # Video / image-only / text classification
│   │   ├── tweet-collector.js      # Buffer + deduplication of read tweets
│   │   ├── attention-tracker.js    # Hover (desktop) or viewport-dwell (touch) read detection
│   │   ├── attention-visibility.js # Viewport-dwell attention tracker for touch devices
│   │   ├── status-indicator.js     # Floating READING / GENERATING QUIZ / QUIZ OFF badge
│   │   ├── auto-open.js            # Opens side panel on user pointer gesture
│   │   └── distraction.js          # Distraction mode: hide video / image-only posts
│   └── sidepanel/                  # Side panel / Safari popup UI
│       ├── index.html, styles.css, popup.css
│       ├── sidepanel.js            # Entry point wiring views and message handlers
│       ├── quiz-view.js            # Quiz card, loading card, counter, empty/off state
│       ├── settings-view.js        # Settings modal + on-device AI status/download
│       ├── history-view.js         # Past questions list
│       ├── share-view.js           # Share modal (download / copy / native share / post)
│       ├── scorecard.js            # Canvas scorecard renderer
│       ├── scorecard-layout.js     # Pure canvas layout math
│       ├── stats-view.js           # Score / streak / accuracy bar
│       ├── answer-check.js         # Pure answer checking
│       └── dom.js                  # Safe DOM helpers (textContent only)
└── tests/                          # Unit & integration tests (node --test)
```

## Development

Requires Node.js 20+.

| Command                | What it does                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `npm run build`        | Bundle into `dist/` and verify every path in the manifest exists                   |
| `npm run build:safari` | Bundle the Safari Web Extension into `dist-safari/` (then see `safari/README.md`)  |
| `npm run watch`        | Rebuild on change, with debug logging enabled                                      |
| `npm run lint`         | ESLint (flat config)                                                               |
| `npm run format`       | Prettier (`npm run format:check` verifies without writing)                         |
| `npm test`             | Unit and integration tests with Node's built-in test runner                        |
| `npm run verify:store` | Run automated Chrome Web Store security & packaging checks against `dist/`         |
| `npm run package`      | Production build (`XQUIZ_DEBUG=0`), run store verification, and create release ZIP |

## Requirements

- Chrome 116+ with Built-in AI (`LanguageModel` / Gemini Nano), or Safari on an Apple Intelligence–capable iPhone/iPad/Mac (iOS 26 / macOS 26; needs a Mac with Xcode to build the Safari app)

## License

[MIT](LICENSE) © Rishabh Ranawat
