# Listing page fixtures

Saved `<head>` sections shaped like real PropertyGuru listing pages (checked in a browser on 2026-12-10), so the
parser can be tested without the network. The listing details are made up and the agent is a placeholder: the
structure (meta tags, JSON-LD `@graph` with `RealEstateListing`, `Apartment`, `Offer`, `RealEstateAgent`) is what matters.

- `propertyguru-rent.html`: full page head with JSON-LD, the normal case.
- `propertyguru-og-only.html`: Open Graph tags only, no JSON-LD (what we fall back to if the structured data goes away).
- `cloudflare-challenge.html`: the "Just a moment..." bot check page. We must report "blocked", never try to get past it.
