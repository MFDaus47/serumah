# Quick add: less typing, more photos

Agreed with the user on 2026-12-22 ("let's build all").

**Why.** Adding a listing took 28 fields, photos sat four phone screens down, only one link fitted, and blank deposits counted as RM0, so a dearer place could look cheaper to move into.

**Goals**
1. A short form: paste box, photos, name, rent, location, move-in cost, links. Everything else under "More details".
2. Deposits estimated from the rent (2 months security, 1 month advance, half a month utilities) wherever move-in money shows, always labelled as an estimate. A typed amount wins.
3. Several links per listing.
4. A street photo picked by itself when a listing has a pin and no photos. Room photos always come first. Removing it sticks.
5. Large photos on the Listings page.

**Not goals.** Duplicate warnings, agent contacts, saving a searched area as a listing, moving photos out of the saved data (15 MB limit), any way round a site that refuses to be read.

**Approaches**
- *Paste box (chosen).* The person copies the page they are looking at; the browser reads the copied text and picture links. Works on any site, nothing is sent anywhere. Pasted photos stay links, so they can disappear with the ad.
- *Browser button.* One click, but each person must install it, awkward on phones, breaks when a site changes.
- *The server reads the link.* PropertyGuru, Mudah and iProperty refuse it. The existing single honest try for PropertyGuru links stays.

**How it works**
- `depositsOf(p)`: each blank (0) deposit is an estimate unless `depositsExact` says blanks really are RM0. Costs, Compare, Map, Costs page and the PDF use it. The public share page shows only typed amounts.
- `url` stays the first link; `links` holds the others.
- `readListing(text, html)`: pure function, clipboard in, form fields out. Unknown stays blank. Agent names and numbers are ignored.
- `bestStreetPhoto`: of the up to 12 nearby photos, drop low quality, 360 degree, rail and no-sky ones, then rate by how much building is in the middle, times Mapillary's quality score. Nothing good enough means no photo.
- The street photo is kept apart from `photos` (`street`, `streetCredit`), with the pin it was looked up for (`streetSig`), so moving the pin looks again and removing it does not.
