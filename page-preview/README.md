# Local multipage prototype

Open `http://127.0.0.1:8765/page-preview/` with the existing portfolio server.

- `index.html`: illustrated Home page.
- `work.html`: the existing looping project gallery.
- `contact.html`: the footer composition as a Contact page.
- `transition-head.js`, `pages.js`, `pages.css`: navigation and the two-colour wave wipe.
- `runtime.js`: a local copy of the original interaction code, allowing the hero
  to run without the work section, skipping its intro on return visits, and
  giving the project reel a shorter entrance.

Navigation uses real document URLs, with ordinary links as its no-JavaScript
and reduced-motion fallback. Back/forward cache restoration clears the cover.

This is an isolated localhost experiment. The root portfolio files and live
Cloudflare site have not been changed or deployed. The prototype does not load
the production analytics beacon.
