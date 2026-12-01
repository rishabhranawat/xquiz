# XQuiz

Browser extension for Chrome and Safari that quizzes you on what you read on X/Twitter. Runs entirely on-device using Chrome's built-in AI (Gemini Nano) or Apple Intelligence, with no API keys and no network requests.

|                          Quiz                           |                             Settings                             |
| :-----------------------------------------------------: | :--------------------------------------------------------------: |
| <img src="assets/quiz.png" width="280" alt="Quiz card"> | <img src="assets/settings.png" width="280" alt="Settings modal"> |

|                                 Generating                                 |                             Shareable Scorecard                              |
| :------------------------------------------------------------------------: | :--------------------------------------------------------------------------: |
| <img src="assets/loading.png" width="280" alt="On-device quiz generation"> | <img src="assets/scorecard.png" width="280" alt="Shareable stats scorecard"> |

## Features

- **On-device quizzes**: Generates multiple-choice, true/false, and fill-in-the-blank questions locally from tweets you actually stop to read.
- **Distraction mode**: Optionally hides video posts and image-only posts from your feed.
- **Quiz mode toggle**: Pause quizzes anytime in Settings while keeping Distraction mode active.
- **Stats and scorecards**: Tracks score, accuracy, and streaks, with exportable PNG scorecards (wide or square, dark or light).
- **Configurable tracking**: Set how many tweets trigger a quiz, the read-time threshold, and whether to track the Home timeline and/or user profiles.
- **Chrome and Safari**: Side panel on Chrome; touch-friendly toolbar popup and native `FoundationModels` bridge on Safari (iOS, iPadOS, macOS).

## Install

### Chrome

Requires Chrome 116+ with Built-in AI (`LanguageModel` / Gemini Nano) and Node.js 20+.

```bash
npm install
npm run build
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `dist/`.
3. Open `https://x.com` and click the XQuiz icon. If prompted, click **Download on-device model** once.

### Safari (iPhone, iPad, Mac)

Requires a Mac with Xcode and an Apple Intelligence-capable device (iOS 26 / macOS 26 for on-device quizzes).

```bash
scripts/safari-convert.sh com.yourname.xquiz
```

See [safari/README.md](safari/README.md) for signing and device setup.

## Privacy

- **Zero outbound requests**: Extension pages enforce `connect-src 'none'` via CSP.
- **Minimal permissions**: `sidePanel` and `storage` on Chrome (`storage` and `nativeMessaging` on Safari), scoped to `https://x.com/*` and `https://twitter.com/*`.
- **No raw tweets saved**: Source tweet text is discarded immediately after quiz generation.

Details: [PRIVACY.md](PRIVACY.md) · Store checklist: [docs/store-listing.md](docs/store-listing.md)

## Development

| Command                | Description                                           |
| ---------------------- | ----------------------------------------------------- |
| `npm run build`        | Build Chrome extension into `dist/`                   |
| `npm run build:safari` | Build Safari extension into `dist-safari/`            |
| `npm run watch`        | Rebuild on file changes (debug logging enabled)       |
| `npm test`             | Run unit and integration tests                        |
| `npm run lint`         | Run ESLint                                            |
| `npm run format:check` | Check Prettier formatting                             |
| `npm run verify:store` | Run Chrome Web Store security and packaging checks    |
| `npm run package`      | Build, verify, and zip `dist/` into `xquiz-<ver>.zip` |

## License

[MIT](LICENSE) © Rishabh Ranawat
