# Deployment

Musica Mathematica builds to static files that you can serve over HTTPS. Choose
the Pages build for a seeded demo or the root build for an empty learner
notebook. Neither needs a server process, database, or runtime credentials.

## GitHub Pages demo

The [Pages workflow](../.github/workflows/pages.yml) builds an interactive
example under `/musica-mathematica/`. It runs only when dispatched manually
on the default branch. CI runs for every pull request and for pushes to `main`;
it deploys nothing and does not run that build.

Before deployment, run `pnpm verify` and `pnpm build:pages` for the intended
revision, as described in [Contributing](../CONTRIBUTING.md#tests-and-verification).
The Pages workflow itself runs `pnpm lint`, `pnpm typecheck` and `pnpm test:unit` before building.

### Publish to Pages

1. Include the workflow and its source changes on the repository's default
   branch. GitHub requires the workflow there for manual dispatch.
2. In **Settings → Pages → Build and deployment**, select **GitHub Actions**
   as the source.
3. In **Actions → Deploy GitHub Pages**, choose **Run workflow** and select
   the default branch. Other refs are rejected by the job guards. Repository
   write access is required; environment
   rules may require a separate approval.
4. Wait for both build and deploy jobs, then open the URL shown by the
   deployment. Check the demo comparison, lesson navigation, and browser
   console at that HTTPS address.

These steps follow GitHub's documentation for
[Pages publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
and [manual workflow runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).

For this repository, the project-site address is
<https://sebastianspicker.github.io/musica-mathematica/>. Use the successful
deployment's URL to check the live site; the workflow file alone does not mean
the site has been published.

### Preview locally

Build and serve the demo as described in
[Contributing](../CONTRIBUTING.md#preview-the-pages-demo). The demo starts with a
prediction and a controlled 90-to-120 BPM comparison. All lessons remain
interactive. In **My learning**, choose **Reset demo data** and confirm to
restore the example.

The example contains no real learner data. Demo changes are saved under
`musicaMathematica.demo.learning.v2`. The demo adapter cannot read, migrate,
overwrite, or clear the ordinary `musicaMathematica.learning.v2` or legacy
`ensembleCouplingLab.learning.v1` records.

On GitHub Pages, the demo shares browser storage with every other project site
of the same account. See [Learning records](../SECURITY.md#learning-records)
before entering anything personal.

### Forks and custom paths

A fork with the same repository name can keep the existing Pages base path.
If you rename it, change `pagesBase` in [vite.config.ts](../vite.config.ts)
to `/<repository-name>/`. The build test reads that value. Update these places
by hand, then rerun the build:

- the demo link in the [README](../README.md);
- the preview URL in `scripts/capture-screenshots.mjs`;
- the preview URL in [Contributing](../CONTRIBUTING.md#preview-the-pages-demo);
- `homepage`, `repository` and `bugs` in [package.json](../package.json); and
- the font path in [third-party notices](../THIRD_PARTY_NOTICES.md).

For a Pages site served at an origin root, use `/` as the Pages base and update
the preview URLs accordingly. Using Pages mode preserves the demo
seed and its separate storage namespace.

## Other static hosts

Run `pnpm build` and serve `dist/` at the origin root over HTTPS. This build
opens an empty learner notebook and uses the ordinary portfolio namespace.
Hash-based lesson routes do not require a server-side route fallback.

Built pages carry the Content Security Policy defined as `productionPolicy` in
[vite.config.ts](../vite.config.ts), in a `meta` element. It allows same-origin
scripts, styles, images, fonts and workers, and `blob:` media. It allows no
network connections from the page. The Vite development server uses the looser
policy in [index.html](../index.html), with inline styles and loopback
WebSocket connections.

A `meta` policy cannot set everything. Browsers ignore `frame-ancestors`,
`sandbox` and `report-uri` there, and a worker loaded over the network takes its
policy from its own response headers. Set these headers on your host:

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; media-src blob:; worker-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Permissions-Policy` | `microphone=(self), camera=(), geolocation=()` |
| `Cache-Control` | `no-cache` for `index.html`; `public, max-age=31536000, immutable` for `/assets/` |

GitHub Pages cannot set these headers.

## Rollback

To roll back, rebuild and redeploy a known working source
revision through the same workflow or host. This replaces application files;
it does not restore learner data. Check portfolio compatibility before
deploying an older version.
