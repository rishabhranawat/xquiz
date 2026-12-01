# Chrome Web Store Listing & Hardening Guide

## Name

XQuiz

## Short description (max 132 characters)

Quiz yourself on what you read on X (Twitter) with 100% on-device AI: streaks, shareable scorecards, and distraction mode.

(122 characters)

## Category

Education (or Productivity)

## Long description

XQuiz tests whether you actually remember what you scroll past on X (Twitter) — completely privately, with 100% on-device AI.

As you read your feed, XQuiz notices the posts you actually spend time on. After a few posts, it uses Chrome's built-in on-device AI (Gemini Nano) to generate a short quiz: multiple choice, true or false, or fill in the blank. Open the side panel, answer, and track how much stuck.

Features

- 100% on-device AI quizzes from the posts you read — no API keys, no accounts, no cloud requests
- Live on-device generation indicator in both the side panel and feed badge
- Score, accuracy, and answer streaks with a Past Questions log
- Shareable PNG scorecards (wide or square, dark or light theme)
- Distraction mode (optional): hide video posts and image-only posts from your feed
- Quiz mode toggle in Settings: pause quizzes anytime while keeping Distraction mode active
- Customize tweets per quiz, read-time threshold, and which pages (Home timeline / User profiles) count

Privacy & Security

- Zero external network requests (`connect-src 'none'` enforced in Content Security Policy)
- No accounts, no analytics, no developer servers, no third-party AI APIs
- Raw tweet text is never persisted to disk — only compact deduplication hashes and generated questions stay in your browser
- Full policy: PRIVACY.md in the project repository

XQuiz is an independent project and is not affiliated with or endorsed by X Corp. or Google.

## Single purpose

Help users remember what they read on X (Twitter) by generating on-device retention quizzes from posts they read, with optional feed distraction filtering.

## Permission justifications

- **`storage`**: Saves quiz stats, past questions, deduplication hashes, and user preferences locally in the browser. Nothing is transmitted off-device.
- **`sidePanel`**: Displays the quiz interface, stats, shareable scorecard, and settings in Chrome's side panel next to X.
- **Host permissions (`https://x.com/*` and `https://twitter.com/*`)**: The content script runs only on HTTPS X/Twitter pages to read visible post text (for on-device quiz generation) and to hide video/image-only posts when Distraction mode is enabled. No other site is accessed.
- **Remote code**: None. All code is bundled in the package (`script-src 'self'`), and AI inference runs locally via Chrome's built-in `LanguageModel` API.

## Data usage disclosures (Developer Dashboard > Privacy)

- **Data collected:** None. Select "Does not collect or use user data" (all processing is local on-device with zero transmission).
- Certify all three limited-use statements (not sold, not used for unrelated purposes, not used for creditworthiness/lending).
- **Privacy policy URL:** Host `PRIVACY.md` (e.g., GitHub Pages or raw repo link) and paste the URL.

## Pre-Submission Hardening Checklist

Run `npm run package` before uploading to the Chrome Web Store Developer Dashboard. It automatically forces `XQUIZ_DEBUG=0`, runs `scripts/verify-store-package.mjs`, and builds `xquiz-<version>.zip`:

- [x] **Manifest V3 & Chrome version floor**: `manifest_version: 3`, `minimum_chrome_version: "116"`.
- [x] **Minimal permissions**: Only `sidePanel` and `storage` (no `tabs`, `activeTab`, `alarms`, `notifications`, `scripting`, or `cookies`).
- [x] **HTTPS-only host scope**: `https://x.com/*` and `https://twitter.com/*` only (no `*://`, no `<all_urls>`).
- [x] **Strict CSP**: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
- [x] **No exposed surfaces**: No `web_accessible_resources`, no `externally_connectable`.
- [x] **Privilege separation**: Background router restricts content scripts to `TWEETS_COLLECTED` and `OPEN_SIDE_PANEL` (top-frame HTTPS X tabs only); all settings/stats/history handlers require an extension page (`!sender.tab`).
- [x] **Prompt injection & data minimization**: Untrusted tweet fields are validated, stripped of control/bidi characters, length-bounded, JSON-isolated inside `<untrusted_tweets_json>`, and never persisted to storage.
- [x] **Clean production package**: Zero dotfiles (`.DS_Store`), zero sourcemaps, zero debug flags, zero `eval`/`innerHTML`, verified PNG icon dimensions (`16x16`, `48x48`, `128x128`).

## Store Assets

- Icon 128×128: `icons/icon128.png`
- Screenshots: `assets/quiz.png`, `assets/loading.png`, `assets/settings.png`, `assets/scorecard.png`
- Small promo tile 440×280 (optional)
