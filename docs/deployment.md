# Deploying Caldence

Caldence is a static site. The release ZIP contains the files of `dist/` at its root, including `.htaccess`, `web.config` and `README.txt`. All paths are relative, so the app works in any folder of a server, for example `/apps/caldence/`, with or without the trailing slash.

## Requirements

- Any static web server. No server-side code, database or credentials are needed.
- HTTPS to install the app and use the offline mode. `http://localhost` works without it.

## Plain webspace, step by step

1. Download the latest `caldence-<version>.zip` from the [releases page](https://github.com/gallandp/caldence/releases).
2. Unzip it on your computer.
3. Upload all files to the folder of your webspace, by SFTP or the provider's file manager. Make sure the hidden file `.htaccess` is uploaded too (enable "show hidden files" in your client).
4. Open the folder's address in your browser.

## Checking the download

Every release has a `caldence-<version>.zip.sha256` next to the ZIP and a build provenance attestation, which proves the ZIP was built by this repository's release workflow from the tagged commit.

```sh
sha256sum -c caldence-<version>.zip.sha256
gh attestation verify caldence-<version>.zip --repo gallandp/caldence
```

## Updating

Overwrite all files with those of the new ZIP. Users see the "new version" prompt and can reload: on the next start, or in a tab that stays open within about an hour (and whenever the tab becomes visible again while online). Their workspace is saved before the reload.

## Apache

The included `.htaccess` sets the MIME types and cache headers. The folder needs `AllowOverride FileInfo` (the CI smoke test runs with exactly that) and `mod_mime`. `mod_headers` is optional: without it the cache headers are missing, but the app still works; updates may then be delayed by browser caches. With `mod_deflate` and `mod_filter`, text files (HTML, JavaScript, CSS, SVG, JSON) are sent gzip-compressed, which makes the first start noticeably faster; without them they go out uncompressed. Alternatively, copy the directives from `.htaccess` into the vhost.

## nginx

Include [`deploy/nginx.conf`](../deploy/nginx.conf) in your configuration and adjust `root` and the `/apps/caldence/` path. It sets the MIME type of `.webmanifest`, gzip compression, the cache headers, and `absolute_redirect off` so the redirect to the trailing slash keeps the host and port.

## IIS

`web.config` is included in the ZIP and sets the same MIME types and cache headers, and turns on static compression (needs the IIS feature "Static Content Compression"). The only difference: IIS cannot match the hashed `workbox-*.js` file name, so that file is served with `no-cache` instead of `immutable`.

## Security headers

`.htaccess`, `web.config` and `deploy/nginx.conf` send these headers with every response (the values are kept in [`security-headers.ts`](../security-headers.ts), and a unit test checks that the three files match it):

- `Content-Security-Policy`: the app loads only its own files and no inline scripts or styles (except the styles of `404.html`, allowed by their hash), and it may not be shown in a frame of another site (`frame-ancestors 'none'`).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and a `Permissions-Policy` that switches off camera, microphone, location and similar features.

The build also puts the same policy (without `frame-ancestors`, which browsers ignore there) into a `<meta>` tag of `index.html`, so a host without `mod_headers` still gets most of the protection. `README.txt` and `web.config` answer 404 on Apache (with `mod_alias`), nginx and IIS.

### HTTPS, HSTS and one host name (set by the host)

These depend on the domain, not on the app, so they are not in the ZIP. Set them in the hosting control panel:

1. **Redirect HTTP to HTTPS** for the domain.
2. **Turn on HSTS** (`Strict-Transport-Security`), for example `max-age=31536000`. Add `includeSubDomains` only when every subdomain is served over HTTPS.
3. **Use one host name.** Redirect `www.` to the bare domain (or the other way round). Each host name is a separate origin in the browser, with its own autosave data and service worker, so users would otherwise see different workspaces depending on the address they typed.

Check the result with `curl -sI http://example.com/` (expect a redirect to `https://`) and `curl -sI https://example.com/` (expect `strict-transport-security`).

## Imprint and privacy page

Caldence never ships an imprint or a privacy page, because they belong to whoever runs the server. Put them next to the app yourself:

- `imprint.html` (in Germany required for most public websites as "Impressum")
- `privacy.html` (optional)

When a file is there, the sidebar shows the link "Impressum" / "Imprint" or "Datenschutz" / "Privacy". The app checks at every start and shows no link offline. Updating the app never overwrites or deletes the two files, whether you upload by hand (just do not delete them) or with the automatic deployment below.

A minimal template (replace every value in square brackets; check with a lawyer what your case needs):

```html
<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Impressum</title>
  </head>
  <body>
    <h1>Impressum</h1>
    <p>Angaben gemäß § 5 DDG</p>
    <p>[Name]<br />[Straße Hausnummer]<br />[PLZ Ort]</p>
    <h2>Kontakt</h2>
    <p>E-Mail: [adresse@example.com]</p>
    <h2>Verantwortlich für den Inhalt</h2>
    <p>[Name, Anschrift wie oben]</p>
    <p><a href="./">Zurück zu Caldence</a></p>
  </body>
</html>
```

The security headers of `.htaccess` also apply to these pages: no inline styles or scripts. Use a separate `.css` file next to them if you want styling.

## Page for unknown addresses (404)

The ZIP contains `404.html`, a page in the Caldence look that tells visitors in German and English that an address does not exist and links to the app. It loads nothing by relative path, so it works for missing addresses at any depth. The server needs to know where it is, and that depends on your folder:

- **Apache:** add `ErrorDocument 404 /apps/caldence/404.html` (your path from the host root) to `.htaccess`. `scripts/site-meta.mjs` (next section) does this for you.
- **nginx:** `deploy/nginx.conf` already has `error_page 404 /apps/caldence/404.html;`; adjust the path.
- **IIS:** add an `<httpErrors>` entry for 404 that points at the file.

The button links to `/`. For a site in a folder, `scripts/site-meta.mjs` changes it to the folder; otherwise edit the `href` with the `data-home` attribute yourself.

## Search engines and link previews

The release's `index.html` has a title, a description and Open Graph tags, but names no address, so a copy on your server never points at caldence.de. To add the tags that need your address (canonical link, `og:url`, the absolute preview image `social-preview.png` and JSON-LD structured data), run [`scripts/site-meta.mjs`](../scripts/site-meta.mjs) from this repository on the unpacked release before uploading it (plain Node, no install):

```sh
node scripts/site-meta.mjs caldence-x.y.z/ https://example.org/apps/caldence/
```

It also turns on the 404 page (see above), writes `sitemap.xml` and, when the app sits at the root of its host, a `robots.txt` that points to it. The release itself ships `llms.txt`, a short plain-text description for AI assistants, and `favicon.ico`.

The automatic deployment below does this for caldence.de.

## Automatic deployment by SFTP (maintainers)

The workflow `.github/workflows/deploy.yml` uploads a published release to a webspace by SFTP, without a manual approval. `release.yml` starts it after every release; it can also be started by hand under Actions → Deploy → Run workflow with any published version (tick `rollback` to skip `next/` for a quick manual rollback).

For `stable` it runs in steps (`deploy-upload.yml` does each upload and smoke test):

1. Upload into the subfolder `next/` and run the smoke test against `https://caldence.de/next/`. Its page metadata names the root, so search engines do not list it. If this fails, the root is not touched.
2. Upload into the web folder itself and run the smoke test against `https://caldence.de/`.
3. If step 2 fails or is cancelled, the same run uploads the previous stable release that has no "Deploy of X.Y.Z (stable) failed" issue. Every failure opens such an issue.

The one manual gate left is the major release: its release PR is not merged automatically, so it ships when the maintainer merges it.

How the credentials stay private:

- The private key is a secret of the GitHub environment `production`. Only the branch `main` may use it; `main` only changes through PRs with green required checks (ruleset). Pull requests and forks never get it. Note: anyone with write access can start Deploy by hand with any published version, which then goes live without approval.
- The deploy job runs no npm and no third-party action. It downloads the published ZIP, checks its checksum and that its build attestation comes from `release.yml` on `main`, and uploads it with OpenSSH `sftp`.
- The server's host key is pinned, so the connection fails if another server answers.

What it does: it uploads all files, then `index.html`, `sw.js` and `manifest.webmanifest`, then the list of uploaded files (`.caldence-deploy-files`, not served from this version on). Files of the previous release that the new one no longer has stay for one more deployment, so browsers still running the previous version keep working; the deployment after that deletes them. Other files in the folder, including `imprint.html` and `privacy.html`, are never touched. A smoke test with the tests of the deployed version then checks the live site.

### Two channels: 1.x and the Caldence 2 preview

`deploy.yml` has the input `channel` (#344):

- `stable` (default): a 1.x release from `main`, uploaded into the web folder itself, as described above.
- `v2`: a pre-release `2.x.y-alpha.N` of Caldence 2, built and attested by `release-v2.yml` on the branch `release/v2`, uploaded into the subfolder `v2/` (created on the first deployment) and served at `https://caldence.de/v2/`. `release-v2.yml` starts it after every push to `release/v2`.

All channels (`stable`, `next`, `v2`) run the same job from `main`. Each keeps its own `.caldence-deploy-files`, so no deployment deletes another channel's files. 1.x and v2 queue separately, so a v2 run never replaces a waiting 1.x run. Caldence 2 finds `imprint.html` and `privacy.html` one folder up.

### Setting it up

1. Create a key pair just for deploying, without passphrase:
   ```sh
   ssh-keygen -t ed25519 -C "caldence-deploy" -f caldence-deploy -N ""
   ```
2. Add `caldence-deploy.pub` to the SFTP user of the webspace. At Hetzner: konsoleH → Settings → Login data → Public SFTP keys (keys work only for the main FTP user; if ed25519 is refused, create the key with `-t rsa -b 4096`).
3. Test it: `sftp -i caldence-deploy <user>@<host>`, compare the fingerprint with the one the host shows, and run `ls`.
4. Pin the host key: `ssh-keyscan -t ed25519 <host>` and check that its fingerprint (`ssh-keyscan -t ed25519 <host> | ssh-keygen -lf -`) matches step 3.
5. In GitHub: Settings → Environments → `production` (GitHub creates it without protection at the first deploy run; otherwise New environment). Set the protection first, then the secret:
   - Required reviewers: none (deployments are automatic; major releases wait at their release PR instead).
   - Deployment branches and tags: Selected branches, `main`.
   - Environment secret `SFTP_PRIVATE_KEY`: the whole content of `caldence-deploy`.
   - Environment secrets `SFTP_HOST`, `SFTP_USER` and `SFTP_KNOWN_HOSTS` (the line from step 4). They are not credentials, but as secrets GitHub hides them in logs and settings.
   - Environment variable `SFTP_PATH`: the web folder, for example `public_html`.
6. Delete the private key file from your computer.

If the key may have leaked, delete it at the host first, then create a new one.

## Local use

Run `python3 -m http.server` in the unzipped folder and open `http://localhost:8000/`. Opening `index.html` from the file system does not work, because service workers need a web server.

## Troubleshooting

- **500 Internal Server Error after the upload** (Apache): the folder's `AllowOverride` lacks `FileInfo`, so the `AddType` lines in `.htaccess` are not allowed. Ask the host to allow `FileInfo`, or delete `.htaccess` and set the MIME types and caching in the host's control panel, if it offers that.
- **Wrong MIME type** (the manifest or scripts are not loaded): the server ignores `.htaccess` or `web.config`. Enable `AllowOverride`, or set `application/manifest+json` for `.webmanifest` and `text/javascript` for `.js` in the server configuration.
- **Stale version after an update**: `index.html`, `sw.js` and `manifest.webmanifest` must be served with `Cache-Control: no-cache`. Check the response headers in the browser's developer tools.
- **No install button**: the page is not served over HTTPS (except on `localhost`).

## Checking a deployment

CI runs a smoke test against Apache (`httpd:2.4`) and nginx: the app starts, works offline, sends the security headers, runs without policy violations, compresses text files, answers unknown addresses with the 404 page and does not serve `README.txt`, `web.config` or `.htaccess`. To run it against your own server:

```sh
DEPLOY_URLS=https://example.com/apps/caldence/ npx playwright test -c playwright.deploy.config.ts
```
