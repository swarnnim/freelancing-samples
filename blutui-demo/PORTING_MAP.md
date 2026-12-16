# Havenbrook Homes — Blutui porting map

Demo: `blutui-demo/index.html` (live at `https://swarnnim.github.io/freelancing-samples/blutui-demo/`
once pushed). Sample prepared by Swarnnim Agnihotri for Graeme Blake, CEO of Blutui.

## Status — read this first

- This demo is **not hosted on Blutui**. No Blutui account exists yet for it
  (account creation needs an email + password sign-up; there is no Google
  sign-in, and that tap belongs to Sam).
- What it **is**: a code-first build whose structure already matches how Blutui
  expects a site to be built — content as data, sections as blocks, pages as
  routes. The port below is mechanical, not a redesign.
- Canvas sketches in this file are drawn from Blutui's published docs
  (Canvas = HTML plus variables, expressions and tags; Collections hold typed
  fields; Courier syncs `views/` and `public/`). They are a port plan, **not**
  code tested against a live Blutui project — the first live port will verify
  exact Canvas syntax against the real editor.

## Why this demo answers "show me an example built in Blutui"

Blutui is code-first: developers build in code (Canvas templates), sync with
the Courier CLI, and clients edit on the page (Canopy) only the parts the
developer opened. So the evidence a prospect needs is not the hosting
location — it is (a) front-end quality, (b) content modelled as data, and
(c) sections designed as editable blocks. This demo shows all three, live,
with zero sign-up. The table below shows where each piece lands in Blutui.

## Mapping table

| Demo part (file / element) | Blutui feature | Port step | Effort |
|---|---|---|---|
| `listings-data` JSON — 6 homes, fields: slug, name, area, price, beds, baths, size_sqft, status, blurb | **Collections** — "Homes", 15 field types | Create Collection "Homes" with fields: name (text), area (text/select), price (number), beds/baths/size_sqft (number), status (select: available/reserved/sold), blurb (rich text), photo (file). One entry per home. | ~20 min |
| Card loop rendering all 6 homes from the data | **Canvas** list template in `views/` | Replace the JS loop with a Canvas loop over the Collection, e.g. iterate `collections.homes` sorted by price, rendering the same card markup. Markup, classes and CSS lift unchanged. | ~15 min |
| `#/homes/{slug}` hash detail view | **Route patterns** — `/homes/{slug}` | One detail template bound to the pattern `/homes/{slug}`; the slug resolves the Collection entry. The enquiry link pre-filling the home becomes a real form default. | ~15 min |
| Hero, stats, section headings | **Canopy Blocks** | Wrap each section in a Canopy Block with typed settings (heading, text, stat numbers). Client edits text on the page; structure and CSS stay developer-owned. | ~20 min |
| Enquiry form (name, phone, home, message) + confirmation note | **Forms + submissions manager** | Recreate the same four fields as a Blutui Form; submissions list in the project dashboard instead of email. Validation mirrors the demo's `required` fields. | ~10 min |
| One codebase, one live site | **Cassettes** | Festive-offer variant (e.g. "December viewing weekend" hero + one price badge) as a second Cassette on the same production data; switch active Cassette after client approval. | ~10 min |
| Push to GitHub Pages for review | **Courier + Cassettes** | `courier push` uploads `views/` + `public/` to a Cassette; the Cassette preview link replaces the GitHub Pages link for client review; publish makes it live. | ~10 min |
| Hosting, CDN, SSL, domain | **Managed hosting** | Included per project once published; no separate hosting, CDN or SSL setup. (Each live site needs its own plan — $29/mo per published project per Blutui's published pricing.) | 0 min |

**Total port estimate: ~1.5–2 hours** from account creation to a published
Blutui-native version of this demo, assuming the account and a project exist.
The account itself is the only step this demo cannot do — it is Sam's tap.

## Canvas sketch (from public docs — verify live on first port)

List page — the JS `DATA.map(card)` loop becomes a server-side loop over the
Collection. Sketch only; exact tag spelling to be confirmed in the editor:

```html
<!-- views/homes/list.canvas : sketch -->
{% for home in collections.homes | sort: 'price' %}
  <article class="card">
    <div class="thumb">{{ home.name }}</div>
    <div class="body">
      <div class="price">{{ home.price | inr }}</div>
      <div class="meta">{{ home.beds }} BHK · {{ home.baths }} bath · {{ home.size_sqft }} sq ft</div>
    </div>
  </article>
{% endfor %}
```

Detail page — one template, bound to the route pattern `/homes/{slug}`:

```html
<!-- views/homes/detail.canvas : sketch, route pattern /homes/{slug} -->
<h3>{{ home.name }}</h3>
<p>{{ home.beds }} BHK · {{ home.area }} · {{ home.status }}</p>
```

## What the demo deliberately does not fake

- No Blutui logo, badge or "Built on Blutui" claim anywhere on the page.
- The banner states plainly: "not hosted on Blutui yet".
- The "How this maps to Blutui" section states what is proven (front end,
  data model, block structure) and what is not (no Canopy edit, Collection
  entry or Cassette exists yet).
- Prices, homes and the builder are fictional; the page collects no data.

## Sources (Blutui's own published pages, checked 17 Dec 2026)

- Blutui home — code-first CMS for agencies; Canvas, Courier, Cassettes,
  Context (MCP), Canopy, Collections, hosting/CDN/SSL included:
  https://blutui.com/
- "How Blutui works: from brief to live in 6 steps" — Courier push to a
  Cassette with its own preview link; development projects are free, a
  project is billed once published: https://blutui.com/how-it-works
- "An Agency CTO's Guide to Implementing Blutui" — Collections as the
  database, Cassettes as versioned front ends, Golden Homes brand-site-to-
  web-app story: https://blutui.com/blupaper/an-agency-ctos-guide-to-implementing-blutui
- "Specifying and Selling Blutui: An Agency Guide" — BIMA/Subvert build in
  ~1/3 planned time; Kiltr design-to-published in under a day:
  https://blutui.com/blupaper/specifying-and-selling-blutui-an-agency-guide
- CMS Compared review — Canvas + Courier + MCP detail, $29/mo per live site:
  https://cmscompared.com/cms/blutui
