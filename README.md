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

Relative asset and nav paths work from the project Pages base path `/website/`.

Shared header, nav, and footer are assembled by `scripts/build_pages.py`. Re-run after copy or chrome changes:

```bash
python3 scripts/build_pages.py
```

## Brand assets

- `assets/logo.png`: BISONEL wordmark (header)
- `assets/favicon.png`: bison mark (favicon)

## Local preview

```bash
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.
