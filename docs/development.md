# Development

## Build

Use Node.js 22.13 or newer.

```sh
npm ci
npm run lint
npm run build
npm test
```

`npm run dev` watches the source files. Copy `main.js`, `manifest.json` and `styles.css` into `.obsidian/plugins/drift/` of a disposable test vault and reload Drift. Git does not include `main.js`. The export tests need Git and GNU patch.

The end-to-end tests start a separate Obsidian profile. See [test environment notes](../e2e/LEARNINGS.md) and the [manual checklist](lifecycle-testing.md).

The names in the interface follow [these rules](interface-language.md). The command IDs do not change, so the keys of the users continue to work.

Measurements: [rename matching](rename-performance.md) and [saving](persistence-performance.md).

## Record the demo

`e2e/demo/demo.e2e.ts` makes the video and the screenshots in `media/` from an invented vault. It needs Linux, `xvfb-run`, `xdotool` and `ffmpeg`. Run it from `e2e/` after `npm run build`:

```sh
# Video: demo-out/raw.mkv
xvfb-run -a -s "-screen 0 1200x800x24" npx wdio run ./wdio.conf.ts --spec demo/demo.e2e.ts

# Screenshots. DRIFT_DEMO_THEME is optional: a folder with the name of the theme.
DRIFT_DEMO_SHOTS_ONLY=1 DRIFT_DEMO_THEME=/path/to/Retroma \
  xvfb-run -a -s "-screen 0 1200x800x24" npx wdio run ./wdio.conf.ts --spec demo/demo.e2e.ts
```

## Release

1. Write `release-notes/<version>.md`.
2. Run `npm version <version> --no-git-tag-version`. It also updates `manifest.json` and `versions.json`.
3. Commit, and add a tag with exactly the same version, without `v`.
4. Push the branch, and then the tag. GitHub Actions runs the checks, builds the files, signs them, and creates the release with these notes.
