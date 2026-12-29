# Bisonel Limited website

Static marketing site for [Bisonel Limited](https://bisonel.com).

Public preview (GitHub Pages project site):

**https://bisonel-com.github.io/website/**

## Stack

Plain multipage HTML, CSS, and a small amount of JavaScript. No runtime build step on Pages.

Pages:

- `/` Home
- `/services/` (includes Modernisation Strategy, MbDD book, and MbDD Tool)
- `/clients/`
- `/incubation/`
- `/about/`
- `/contact/`
- `/privacy/`

Relative asset and nav paths work from the project Pages base path `/website/`.

Shared header, nav, and footer are assembled by `scripts/build_pages.py`. Re-run after copy or chrome changes:

```bash
python3 scripts/build_pages.py
```

### MbDD book store link

The Services and About pages show an **Order now** control for the MbDD book. Set the store URL in one place:

1. Edit `MBDD_BOOK_STORE_URL` near the top of `scripts/build_pages.py`.
2. Leave it as an empty string until the real store URL is ready. The button stays visible, disabled, and does nothing.
3. When you have the URL, set `MBDD_BOOK_STORE_URL` to the full `https://` link, then re-run `python3 scripts/build_pages.py`. The control becomes an active link that opens the store and records `book_purchase_click` analytics.

Do not invent or placeholder store URLs. Keep the existing links to [mbddbook.com](https://mbddbook.com/) and the MbDD Tool.

## Brand assets

- `assets/logo.png`: BISONEL wordmark (header)
- `assets/favicon.png`: bison mark (favicon)

## Local preview

```bash
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.

Google Analytics loads only on `bisonel.com` and `www.bisonel.com`, and only after a visitor accepts analytics cookies.

## Tests

```bash
npm install
npx playwright install chromium
npm test
```

## Enable GitHub Pages

1. Open **Settings → Pages** on [bisonel-com/website](https://github.com/bisonel-com/website).
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Set **Branch** to `main` and **Folder** to `/ (root)`.
4. Save. After deploy, the site is at `https://bisonel-com.github.io/website/`.

No `CNAME` is included yet. When ready for the custom domain `bisonel.net`, add a `CNAME` file and DNS per GitHub Pages docs.
