"""Articles for /articles/ (psyconnect: features.articles in SITE-JSON).

Long-form pieces in the site's own words: seasonal pieces journalists
can link to, and evergreen guides that go further than a practice
page's first-timer's guide without repeating it.

Each article:
  slug         URL path under /articles/
  title        the page's H1
  seo_title    <title> (keep under ~60 characters)
  description  meta description and card blurb (under ~160)
  kicker       small label above the title
  published    ISO date
  updated      ISO date: bump it when the words change in substance
  image        file in sites/psyconnect/articles/ (1200x630 JPEG), made
               with scripts/article_image.py
  image_alt    the cover's alt text
  cover        (optional) shorter words for the cover image
  avoid        (optional) words that keep an event out of every listings
               block, matched as whole words in its title
  body         a list of blocks:
                 "## Heading"     an H2
                 "### Heading"    an H3
                 "- a\n- b"       a bulleted list, one item per line
                 "text"           a paragraph
                 {"events": {...}} live listings at build time (below)
               Inline: **bold** and [text](/path/) links. A path that
               starts with "/" gets the site's base URL.

An events block:
  practices  practice slugs (PRACTICES in build_site.py); any one matches
  traits     event traits (e.g. "talky", "sober"); any one matches
  from, to   ISO dates for the window the article is about
  exclude    practice slugs to leave out (a child shown in its own block)
  limit      cards shown (one per series; never one an earlier block showed)
  heading    shown while the window has events
  more       (path, label) for the link under the cards
Once the window is over or empty, the block shows the next 30 days
under "Coming up" instead; with nothing at all it shows only the link,
so a block never renders empty.

Keep claims to what's certain: "alcohol-free" only where the practice's
own agreements say so, no health claims, and figures with the period
they cover (June to December 2026 is the first half-year of data).
"""

ARTICLES: list[dict] = [
    {
        "slug": "meet-people-london-without-alcohol",
        "title": "Dry January in London: ways to meet people without a drink",
        "seo_title": "Dry January in London: meet people without a drink",
        "description": (
            "Ecstatic dance, 5Rhythms, cacao circles and conversation nights: "
            "the London gatherings where nobody's drinking, what they cost "
            "and what's on this January."
        ),
        "kicker": "Dry January",
        "cover": "Meet people without a drink",
        "published": "2026-12-15",
        "updated": "2026-12-15",
        "image": "meet-people-london-without-alcohol.jpg",
        "image_alt": "The words 'Meet people without a drink' over a hand-drawn swirl of plum and ochre pencil lines",
        # a piece about not drinking, pitched to the mainstream press:
        # no pub nights, and no plant-medicine or snuff ceremonies
        "avoid": ["pub", "bar", "wine", "beer", "cocktail", "cocktails",
                  "rapé", "rape", "sananga", "kambo", "ayahuasca", "psilocybin",
                  "mushroom", "mushrooms", "truffle", "truffles", "medicine"],
        "body": [
            "Most of the ways people meet each other in London start at a bar. "
            "If you're doing Dry January, cutting down, or just tired of "
            "shouting over music in a pub, there's another circuit running "
            "every night of the week: dance floors where nobody drinks, cacao "
            "circles, conversation nights and talks where the drink on offer "
            "is tea.",
            "PsyConnect lists these gatherings, about 50 a week. Between June "
            "and December 2026 we listed 1,289 of them, run by 266 different "
            "hosts. Below are the kinds that work best for actually meeting "
            "people, what they usually cost, and what's on this January. The "
            "dates update every day.",
            "## Ecstatic dance",
            "The biggest of them by far: 234 ecstatic dance events in the six "
            "months to December, with a typical ticket of £15. The agreements "
            "are the same almost everywhere: no talking on the dance floor, no "
            "phones and no alcohol. A DJ builds the music from slow to fast and "
            "back down over a couple of hours, and you move however you like.",
            "No talking sounds like the opposite of meeting people, but the "
            "talking happens around the dance. Many nights open with a circle "
            "or a cup of cacao and close with a lie-down and a closing circle, "
            "and people hang around afterwards. Go to the same night two or "
            "three times and you'll start recognising faces. Our "
            "[ecstatic dance page](/p/ecstatic-dance/) has a first-timer's "
            "guide and every night coming up.",
            {"events": {
                "practices": ["ecstatic-dance"],
                "exclude": ["5rhythms"],  # its own block follows
                "from": "2026-12-29", "to": "2027-01-31", "limit": 4,
                "heading": "Ecstatic dance this January",
                "more": ("/p/ecstatic-dance/", "All ecstatic dance in London"),
            }},
            "## 5Rhythms",
            "The cheapest way onto a dance floor: the median 5Rhythms class we "
            "listed cost £8. It's a moving meditation with a teacher guiding "
            "the room through five rhythms, and most London classes run every "
            "week in the same hall, so the same people come back. That makes "
            "it one of the easier places to become a regular. Classes marked "
            "open level are fine for a first go. See "
            "[5Rhythms in London](/p/5rhythms/).",
            {"events": {
                "practices": ["5rhythms"],
                "from": "2026-12-29", "to": "2027-01-31", "limit": 4,
                "heading": "5Rhythms this January",
                "more": ("/p/5rhythms/", "All 5Rhythms classes"),
            }},
            "## Conversation circles and talks",
            "If you'd rather talk than dance, these are built for it. "
            "[Authentic relating](/p/authentic-relating/) evenings are "
            "structured games in pairs and small groups for honest "
            "conversation with strangers; they sound awkward and usually "
            "aren't. [Bohm dialogue](/p/bohm-dialogue/) groups sit in a circle "
            "and talk with no agenda, often for about £5. Talks from hosts "
            "like [The Study Society](/o/the-study-society/) and "
            "[The Psychedelic Society](/o/the-psychedelic-society/) usually "
            "end with questions, and people stay on to talk.",
            "PsyConnect runs one of its own, too: "
            "[Park Conversations](/o/psyconnect/), a sober gathering of small-"
            "group conversation in Primrose Hill about psychedelics, "
            "consciousness, psychology and wellbeing.",
            {"events": {
                "practices": ["authentic-relating", "bohm-dialogue"],
                "traits": ["talky"],
                "from": "2026-12-29", "to": "2027-01-31", "limit": 4,
                "heading": "Conversation and talks this January",
                "more": ("/t/connection/", "All connection events"),
            }},
            "## Cacao ceremonies",
            "Here the cup of cacao takes the place of the drink. A ceremony "
            "is usually a circle: the host says a little about the cacao, "
            "everyone drinks it together, and there's a sharing round, music "
            "or a meditation. Plenty lead into an ecstatic dance. They're "
            "small, often twenty people or fewer, and the sharing round means "
            "you'll hear everyone speak. The median ticket was £16. See "
            "[cacao ceremonies in London](/p/cacao-ceremony/).",
            {"events": {
                "practices": ["cacao-ceremony"],
                "from": "2026-12-29", "to": "2027-01-31", "limit": 4,
                "heading": "Cacao ceremonies this January",
                "more": ("/p/cacao-ceremony/", "All cacao ceremonies"),
            }},
            "## Sound baths and breathwork",
            "Good for winding down, less good for meeting people: you spend "
            "most of a [sound bath](/p/sound-bath/) or a "
            "[breathwork](/p/breathwork/) session lying down with your eyes "
            "closed. They're worth pairing with something social, and some "
            "nights do that for you by opening with a sound bath and moving "
            "into a dance or a circle.",
            "## How to actually meet people at them",
            "- Arrive ten minutes early. The time before the start, shoes off "
            "and bags down, is when people chat.\n"
            "- Stay for the end. Closing circles, tea and the walk to the "
            "station are where conversations start.\n"
            "- Go back. Most of these run weekly or monthly, and the second "
            "visit is when people say hello.\n"
            "- Pick a smaller one. A Saturday ecstatic dance can be two "
            "hundred people; a weekday session is often thirty or forty.\n"
            "- Going alone is normal. Plenty of people come on their own, and "
            "hosts are used to first-timers: about half of what we list is "
            "marked beginner-friendly.",
            "## The numbers",
            "From the 1,289 gatherings PsyConnect listed between mid-June and "
            "mid-December 2026:",
            "- About 50 a week, from 266 hosts at 258 venues.\n"
            "- A median ticket of £20. About one in five priced events cost "
            "£10 or less, and 9% were free.\n"
            "- Ecstatic dance was the most common (234), then sound baths "
            "(180), cacao ceremonies (111), somatic practice (105) and "
            "breathwork (103).\n"
            "- Saturday was the busiest day (345) and Monday the quietest "
            "(81). Most gatherings start in the evening.\n"
            "- About half were marked beginner-friendly.",
            "Every upcoming gathering is on the [front page](/), and the "
            "[this weekend](/this-weekend/) page shows the next few days.",
        ],
    },
]
