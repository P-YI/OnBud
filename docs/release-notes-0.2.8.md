# OnBud 0.2.8

A minor update to 0.2.7 (2026-12-18): images. Apple silicon, macOS 26 or later, Apple Intelligence on; image
understanding needs macOS 27.

## Changes
- **Questions about photos and screenshots.** Attach 1–4 images and ask about them: the on-device model sees each
  image (scaled to at most 1024 px; the originals are untouched) together with its Vision OCR text, and answers
  in your language. Text-heavy images are answered from the OCR text alone; if the image call fails, the answer
  falls back to OCR and says so; numbers of three or more digits that OCR did not read are flagged. On 27
  questions: OCR only (before) 13, the image alone 21, the finished skill 27, about 1.3 s each. Requests to
  convert, resize, compress or merge images still go to the convert skill.
- **Stop also stops the model:** with apfel 1.17.1 or later, Stop ends apfel's generation too.
- **apfel version advice:** setup and doctor recommend `brew upgrade apfel` when apfel is older than 1.17.1.
- **Pasted text wins:** text you attach or paste is answered from first, before project files, memory and earlier
  turns (with apfel 1.20 an earlier answer about a project file could win).
- Short Spanish answers are recognized as Spanish (they were taken for Italian); folder summaries give paths from
  the project root.

## Requirements for images
macOS 27 and apfel 1.15 or later (`brew upgrade apfel`); 1.20 is recommended.

Measured: npm test 246/246, skill eval 63/63.

## Upgrade
If you allowed update checks (0.2.7), OnBud offers this update itself. Otherwise: Homebrew `brew upgrade --cask
onbud`, or the DMG below, then Settings > Backend > **Update…**. Upgrading from 0.1.0 (then called OpenAFM):
see the 0.2.0 release notes.

## License
MIT. Third-party notices: THIRD_PARTY_NOTICES.md.
