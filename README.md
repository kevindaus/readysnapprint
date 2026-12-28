# ReadySnapPrint

Fill pre-printed paper forms. Scan a blank form, mark where the text goes, and print only the text onto the real paper, at exact millimeter positions.

Built with Tauri v2 (Rust), React 19, TypeScript, Tailwind CSS, react-konva, pdf.js and pdf-lib.

## Run it

You need Node.js 22 or later, [Rust](https://rustup.rs), and the [Tauri system packages](https://v2.tauri.app/start/prerequisites/) for your system.

```sh
npm install
npm run tauri dev      # run with live reload
npm run tauri build    # make installers for this computer
npm test               # geometry, PDF, database, CSV and AI request tests
cd src-tauri && cargo test --lib
```

The project was scaffolded with:

```sh
npm create tauri-app@latest readysnapprint -- --template react-ts --manager npm --identifier com.readysnapprint.desktop
```

## How positions stay exact

- Fields are stored in millimeters from the paper's top-left corner, and font sizes in points. Pixels are never stored.
- `src/core/transform.ts` converts to PDF points (`pt = mm × 72 / 25.4`) and flips the y axis, because a PDF measures up from the bottom-left.
- A printer profile becomes one PDF transformation matrix, anchored at the top-left corner of the paper: `sent = position × scale + offset`. It is used for text-only output and never for the complete form.
- `src/core/text-layout.ts` places the text for both the editor and the PDF, using the same font files, so the screen matches the print.
- The PDF page is the paper's exact size with no margins, and is marked "no scaling". Direct printing also turns scaling off: `lp -o fit-to-page=false -o print-scaling=none` on macOS and Linux, and native-resolution drawing measured from the paper's edge on Windows.

| Folder | What is in it |
| --- | --- |
| `src/core` | Units, transforms, text layout, PDF engine, calibration, perspective warp, CSV. No UI and no Tauri. |
| `src/ai` | Prompts, answer checking, and the Gemini and OpenAI clients |
| `src/platform` | SQLite, files, fonts, printing, keychain, updates |
| `src/ui` | Screens and the canvas editor |
| `src-tauri` | Rust: printing, keychain, SQL migrations, configuration |

To change the database, add a new file to `src-tauri/migrations` and list it in `src-tauri/src/lib.rs`. Never edit a migration that has shipped.

## AI

Choose Gemini or OpenAI in Settings and paste your own API key. The key is kept in the system keychain (macOS Keychain, Windows Credential Manager or Linux Secret Service). "Find fields with AI" sends the form image. "Fill with AI" sends the form's field names and the text, file or saved details you chose. Nothing else leaves the computer.

## Releases and updates

Installed copies read `latest.json` from your newest GitHub release and install it only if its signature matches your public key.

The repository, or at least the releases, must be **public**. Installed apps download updates without signing in to GitHub, which a private repository refuses.

Set this up once:

1. Make a signing key. Keep the private key and its password safe: without them, installed copies can never be updated again.

   ```sh
   npm run tauri signer generate -- -w ~/.tauri/readysnapprint.key
   ```

2. Put your repository and public key into `tauri.conf.json`, then commit the change.

   ```sh
   npm run configure-updater -- kevindaus/readysnapprint ~/.tauri/readysnapprint.key.pub
   ```

3. In the GitHub repository, under Settings, Secrets and variables, Actions, add `TAURI_SIGNING_PRIVATE_KEY` (the contents of `readysnapprint.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

For each release:

```sh
npm version minor      # changes package.json, commits, and tags, such as v0.2.0
git push --follow-tags
```

The workflow tests, builds for macOS, Windows and Linux, and publishes the release only when every build has succeeded.

To try the installers before a release, start the "Test build" workflow from the repository's Actions tab. It signs them and attaches them to the run, and publishes nothing.

The update key is not an operating system certificate. Without an Apple Developer ID and a Windows code signing certificate, people see a warning the first time they install the app. See Tauri's guides for [macOS](https://v2.tauri.app/distribute/sign/macos/) and [Windows](https://v2.tauri.app/distribute/sign/windows/).

## Fonts

The bundled Liberation fonts have the same character widths as Arial, Times New Roman and Courier New. Their license is in `public/fonts/LICENSE-Liberation.txt`.
