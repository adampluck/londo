# PsyConnect — App Store submission

Everything App Store Connect asks for, plus the review-risk notes. Keep the
privacy answers in step with `PsyConnect/PrivacyInfo.xcprivacy` and the
"the iPhone app" section of `PRIVACY_CONTENT` in `scripts/build_site.py`.

## URLs

| Field | Value |
|---|---|
| Support URL (required) | https://psyconnect.london/app/ |
| Marketing URL | https://psyconnect.london/app/ |
| Privacy Policy URL (required) | https://psyconnect.london/privacy/ |
| Contact | hello@psyconnect.london (Namecheap email forwarding) |

`/app/` is noindex and unlinked until `APP_STORE_URL` in `build_site.py` is
set. Once the app is live, set it: the page gets the download button and
joins the sitemap. Then add an "iPhone app" footer link if wanted.

## Listing

- **Name:** PsyConnect: London Events (30 max)
- **Subtitle:** Ceremony, breathwork & dance (30 max)
- **Category:** Lifestyle (secondary: Health & Fitness, or none)
- **Price:** Free, no in-app purchases
- **Keywords** (100 chars, comma-separated, no spaces):
  `breathwork,ecstatic dance,cacao,sound bath,tantra,meditation,retreat,ceremony,consciousness,kirtan`
- **Promotional text:** This week's gatherings across London: cacao circles,
  sound baths, ecstatic dance, breathwork and more.
- **Description:**

  > PsyConnect brings London's in-person consciousness, ceremony and
  > connection events together in one place: breathwork, ecstatic dance,
  > cacao ceremonies, sound baths, meditation, tantra, authentic relating,
  > talks and more.
  >
  > • Browse the next 30 days by day, practice, vibe, area or price
  > • See everything on a map of London
  > • Save events and get a reminder before they start
  > • Follow a practice or a host and hear when they list something new
  > • Add events to your calendar, or ask Siri what's on tonight
  > • Read short guides to each practice before you go
  > • Saved events still work offline
  >
  > Listings come from organisers' own pages and ticketing platforms,
  > checked several times a day. Tickets are bought from the organiser:
  > nothing is sold in the app and nothing is sponsored.
  >
  > Free, with no account, no ads and no tracking.

Check the description against the pasted rules: no "beta"/"coming soon", no
Android mention, no competitor names (no Eventbrite/Luma/Fatsoma by name).

## App Privacy ("nutrition label")

- Data collection: **No, we do not collect data from this app.**
  (Saved events, follows and reminders stay in UserDefaults on the device;
  no analytics SDK; Supabase/GitHub Pages/image hosts only see IP addresses
  for serving requests, which Apple does not count as collection when not
  stored or linked.)
- Tracking: No.

## Age rating

Answer the questionnaire honestly. The rating comes out of Apple's
questionnaire; **18+** is the likely result. Listings mention
psychedelics (talks, integration circles) and some tantra/intimacy events.
- Alcohol, Tobacco, or Drug Use or References: **Frequent**
- Sexual Content or Nudity: **Infrequent/Mild** (tantra and intimacy
  workshop titles and descriptions; no imagery is moderated, so be honest)
- Mature or Suggestive Themes: **Infrequent/Mild**
- Medical or Treatment Information: **Infrequent** (healing/wellbeing events)
- Unrestricted web access: **No** (links open Safari, no in-app browser)
- User-generated content, messaging, gambling, contests: **No**

## App Review notes (paste into "Notes")

> PsyConnect is a free directory of in-person consciousness and wellbeing
> events in London: breathwork, ecstatic dance, cacao ceremonies, sound
> baths, meditation, talks and similar gatherings. It sells nothing and
> takes no payments; tapping "Get tickets" opens the organiser's own page
> in Safari.
>
> No account or login is needed, so there are no test credentials. All
> features are available straight away.
>
> Listings are gathered automatically from public ticketing platforms and
> organisers' calendars, and filtered to this scene. The app leaves out
> listings that name a specific controlled substance in the title, and
> those whose description mentions plant medicines such as ayahuasca or
> psilocybin. It does not promote, sell or facilitate drug use.
>
> Where to find things: Events tab (list, search, filters, guides to each
> practice), Map tab, Saved tab (saved events, follows, reminders). The ⓘ
> button on the Saved tab has the privacy policy, contact email and a
> "report a problem with a listing" link.
>
> Notification permission is only requested on use, when you set a
> reminder or follow something. "Add to calendar" uses the system's own
> event screen, so the app never asks for calendar access.
>
> Contact: hello@psyconnect.london

Attach a short screen recording (save → reminder → follow → map) if review
asks; there's nothing complex enough to need one up front.

## Review risks

1. **Guideline 1.4.3 (drugs).** The biggest one. `filter.appExclude` in
   SITE-JSON (sites/psyconnect/config.js) drops titles/organisers naming a
   specific drug (microdose, ayahuasca, psilocybin, ketamine, MDMA…), and
   `filter.appExcludeText` checks descriptions for plant medicines. It is
   read live, so it can be tightened after a rejection without a new build.
   The bundled `site.json` and `SiteFilter.defaultAppExclude` are the
   fallbacks. Before submitting, scroll the feed for anything else that
   reads as "come and take X".
2. **Third-party images.** Event images are the organisers' own, hot-linked.
   For the store screenshots, prefer events whose images are plainly the
   organiser's photo, or blur/replace them. Avoid other brands' artwork.
3. **4.2 minimum functionality.** Covered: native list, map, reminders,
   follows, calendar, Siri, Spotlight, offline.
4. **Seller name.** An individual developer account shows your legal name as
   the seller. Enrol as an organisation (needs a D-U-N-S number) if that
   matters.

## Screenshots

iPhone only (TARGETED_DEVICE_FAMILY = 1), so only the 6.9" set is required:
1320 × 2868 (iPhone 17 Pro Max simulator). 3–6 shots, using the DEBUG launch
args (see the psyconnect-ios notes):
1. Events list with the spotlight row
2. Event detail
3. Map tab (`-tab map`)
4. Filters sheet (`-sheet filters`)
5. Saved tab with a follow and a reminder (`-tab saved`, `-save`, `-remind`)
6. A practice guide (`-guide ecstatic-dance`)

Use a Release build for anything shown to review; DEBUG args don't exist
there.

## Before submitting

- [ ] Paid Apple Developer Program membership ($99/yr)
- [ ] Push this repo so `/app/` and the updated `/privacy/` are live
- [ ] Test on the smallest (iPhone SE / 16e) and largest (Pro Max) simulators,
      in dark mode and with the largest Dynamic Type size
- [ ] Test on a real iPhone: reminders, follow notification, calendar add,
      Siri "what's on tonight", offline (airplane mode)
- [ ] Notification and calendar prompts appear only on first use
- [ ] Fresh install with no network shows a clear message, not a blank screen
- [ ] Archive with Release config, upload, run through TestFlight once
- [ ] Reply to any rejection within 24 hours (Resolution Center)
