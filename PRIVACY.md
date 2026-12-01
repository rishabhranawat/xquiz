# XQuiz Privacy Policy

_Last updated: 2026-11-30_

XQuiz is a browser extension (Chrome, Safari) that quizzes you on posts you read on x.com / twitter.com. It runs **100% on your device** — it has no servers, no accounts, no API keys, and never sends your reading data off your device.

## What XQuiz processes

- **Post text you read on https://x.com and https://twitter.com.** The extension reads the text of posts that are on your screen to count what you read and to generate quiz questions on device. Raw post text is discarded immediately after quiz generation and is never persisted.
- **Your quiz results and settings.** Score, streak, a daily answer log (aggregate counts only), recent quiz questions (without raw source tweets), a capped list of content hashes of already-quizzed posts (for deduplication), and your preferences (Quiz mode, Distraction mode, tweets per quiz, attention timer, and tracked pages).

## Where it is stored

All of the above is stored **on your device** in the browser's extension storage (`storage.local` / `storage.sync`). In Chrome, your preference settings may sync through your Google account's Chrome sync; in Safari they stay on the device. You can reset stats, clear past questions, clear tweet hashes, or remove everything by uninstalling the extension.

## What is sent off your device

**Nothing.** Quiz questions are generated locally using your browser or operating system's built-in on-device AI:

- **Chrome:** Chrome Built-in AI (`LanguageModel` / Gemini Nano) running locally on your machine.
- **Safari (iOS, iPadOS, macOS):** Apple Foundation Models (Apple Intelligence) running locally on your device through the extension's native app bridge.

Extension pages enforce `connect-src 'none'` via Content Security Policy, preventing any outbound network requests.

XQuiz does not use analytics, advertising, tracking, or crash-reporting services, does not sell or share data, and does not read your direct messages, passwords, or pages other than `https://x.com` and `https://twitter.com`.

## Permissions

- **`storage`**: Saves quiz stats, quiz history, deduplication hashes, and user preferences locally in the browser.
- **`sidePanel`** _(Chrome only)_: Displays the quiz, stats, scorecard, and settings in Chrome's side panel next to X.
- **`nativeMessaging`** _(Safari only)_: Bridges the Safari extension to Apple's on-device `FoundationModels` framework in the companion Swift app.
- **Host access (`https://x.com/*`, `https://twitter.com/*`)**: Reads visible posts to detect what you read and hides video/image-only posts when Distraction mode is enabled. No other site is accessed.

## Children

XQuiz is not directed at children under 13.

## Changes and contact

If this policy changes, the date above changes and the new text ships with the extension. Questions or deletion requests (there is nothing for the developer to delete, since no data is collected): open an issue at the project repository or email ranawat.rishabh@gmail.com.
