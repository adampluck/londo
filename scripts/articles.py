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
             (with neither practices nor traits, every event matches)
  max_price  free events, or a known "from" price at or under this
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
    {
        # Goes further than the guide on /p/ecstatic-dance/ (how a session
        # runs, what to bring, how to choose) without repeating it: the
        # worries people have before going. That page links here.
        "slug": "first-time-ecstatic-dance-london",
        "practice": "ecstatic-dance",
        "title": "First time at ecstatic dance in London: what to expect",
        "seo_title": "First time at ecstatic dance? What to expect in London",
        "description": (
            "Can't dance, worried people will watch, not sure what to wear? "
            "Honest answers for your first ecstatic dance in London, with "
            "prices and the nights coming up."
        ),
        "kicker": "First-timer's guide",
        "cover": "Your first ecstatic dance",
        "published": "2026-12-15",
        "updated": "2026-12-15",
        "image": "first-time-ecstatic-dance-london.jpg",
        "image_alt": "The words 'Your first ecstatic dance' over a hand-drawn swirl of plum and ochre pencil lines",
        "body": [
            "Most people's first ecstatic dance starts with a worry. What if I "
            "can't dance? What if everyone's watching? What do I wear? This "
            "is the guide we'd give a friend who's thinking about going.",
            "For how a session runs from start to finish and how to pick "
            "between nights, see the first-timer's guide on our "
            "[ecstatic dance page](/p/ecstatic-dance/). This one covers the "
            "questions people are too shy to ask.",
            "## \"I can't dance\"",
            "You don't need to. There are no steps, nobody leads, and nobody "
            "is facing anyone else. Plenty of people spend the first half hour "
            "walking, stretching or swaying at the edge of the room, and the "
            "music starts slowly for exactly that reason. If moving freely in "
            "front of strangers feels like a lot, stand near the back, close "
            "your eyes and let the music do the work.",
            "## \"Will people watch me?\"",
            "Almost nobody is looking. The no-talking agreement turns everyone "
            "inward, lots of people dance with their eyes closed, and the room "
            "is usually dim. Watching other dancers is seen as bad manners on "
            "most floors, and the facilitator will often say so at the start.",
            "## What to wear",
            "- Whatever you'd wear to a yoga class or the gym. You will get "
            "warm, even in January.\n"
            "- Layers: a T-shirt under a jumper, so you can strip down as the "
            "music builds and wrap up again for the lie-down at the end.\n"
            "- Bare feet or socks on most floors. Some people wear dance "
            "trainers or barefoot shoes; outdoor shoes stay at the door.\n"
            "- Beyond that, anything goes. Some people dress up in colour or "
            "glitter, most wear leggings or joggers, and nobody notices "
            "either way.",
            "## The agreements, and touch",
            "Every floor sets out its agreements before the music starts. The "
            "usual ones: no talking on the dance floor (step to the side if "
            "you need to), no phones or photos, and no alcohol. Most also ask "
            "for no drugs.",
            "Touch is always optional. If someone dances close and you'd "
            "rather be on your own, a small step away is enough. On many "
            "floors, hands pressed together at your chest means \"no thanks\", "
            "and nobody takes it badly. If you'd like to dance with someone, "
            "catch their eye and see whether they come closer, and let anyone "
            "who moves away go.",
            "## Going on your own",
            "Most people do, and it's one of the easiest things in London to "
            "go to alone: you don't have to talk to anyone for two hours, and "
            "if you want to, there's usually a moment for it. An opening "
            "circle is a gentle way in; the closing circle or the tea "
            "afterwards is when people chat. If you go with a friend, don't "
            "expect to dance together much. Most people drift apart once the "
            "music starts.",
            "## Sitting out and leaving early",
            "You can stop whenever you like: sit at the side, get some water, "
            "lie down. If you need to leave before the end, slip out quietly. "
            "The first twenty minutes are usually the most self-conscious "
            "part, so give it longer than that before you decide.",
            "## What it costs and how long it lasts",
            "From the 137 ecstatic dance nights PsyConnect listed between June "
            "and December 2026, not counting 5Rhythms classes:",
            "- The middle ticket was about £15.50, and half cost between £15 "
            "and £17.\n"
            "- A session usually runs two to two and a half hours, longer "
            "when it opens with cacao or breathwork.\n"
            "- Four in five start in the evening, and 44% fall on a Saturday "
            "or Sunday.",
            "If £15 is a stretch, a [5Rhythms](/p/5rhythms/) class is the "
            "cheapest way into similar dancing, at a median of about £8.",
            "## Is it spiritual? Is it a rave?",
            "Somewhere between the two, depending on the night. Some open with "
            "an intention, a cup of cacao or a short ritual; others are closer "
            "to a sober club night with a good sound system. Listings usually "
            "tell you which: words like ceremony, cacao or journey suggest the "
            "first, and \"rave\" or a named DJ the second. You don't need to "
            "believe in anything to go.",
            "## Your first one",
            "Pick a smaller midweek night if you can, arrive a little early, "
            "and plan to stay until the end. Here's what's coming up:",
            {"events": {
                "practices": ["ecstatic-dance"],
                "limit": 6,
                "more": ("/p/ecstatic-dance/", "Every ecstatic dance in London"),
            }},
        ],
    },
    {
        # Evergreen URL with no month in it: the listings refresh every
        # build; bump "updated" when the words are reviewed each month.
        "slug": "free-and-cheap-events-london",
        "title": "Free and cheap conscious events in London: under £10",
        "seo_title": "Free and cheap conscious events in London (under £10)",
        "description": (
            "Free talks, circles and dance classes under £10: where London's "
            "cheapest conscious and connection events are, and every one on "
            "in the next 30 days."
        ),
        "kicker": "On a budget",
        "cover": "Free and under £10",
        "published": "2026-12-15",
        "updated": "2026-12-15",
        "image": "free-and-cheap-events-london.jpg",
        "image_alt": "The words 'Free and under £10' over a hand-drawn swirl of plum and ochre pencil lines",
        "body": [
            "A sound bath can cost £25 and a breathwork workshop £40, but a lot "
            "of London's conscious and connection scene costs far less. Here's "
            "where the free and cheap gatherings are, and every one coming up "
            "in the next 30 days. The list below updates every day.",
            {"events": {
                "max_price": 10,
                "limit": 12,
                "heading": "Free, or from £10 or less: next 30 days",
                "more": ("/", "Everything on in London"),
            }},
            "## How cheap it gets",
            "From the 1,289 gatherings PsyConnect listed between June and "
            "December 2026, 9% were free, and about one in five of those with "
            "a price cost £10 or less. The median ticket was £20.",
            "## Where the free events are",
            "Most free listings are talks, readings and circles rather than "
            "dance floors or ceremonies. Spiritual and philosophical groups "
            "often run free evenings, and community circles, men's and "
            "women's groups and conversation nights tend to be free or "
            "donation-based. The [connection](/t/connection/) and "
            "[spirituality](/t/spirituality/) pages are good places to look.",
            "## The cheapest practices",
            "- **5Rhythms**: the median class cost about £8, and many are "
            "weekly drop-ins. [5Rhythms in London](/p/5rhythms/)\n"
            "- **Bohm dialogue**: conversation groups, often around £5. "
            "[Bohm dialogue](/p/bohm-dialogue/)\n"
            "- **Qigong**: classes cost about £12, and nine in ten are marked "
            "beginner-friendly. [Qigong in London](/p/qigong/)\n"
            "- **Ecstatic dance**: not under £10, but most nights cost about "
            "£15 for two and a half hours. [Ecstatic dance](/p/ecstatic-dance/)",
            "## Paying less for the rest",
            "- Look for \"pay what you can\", sliding-scale or concession "
            "tickets. Plenty of hosts offer them without advertising it "
            "loudly, so it's worth reading the full listing.\n"
            "- Early-bird tickets on Eventbrite and Dandelion are often a few "
            "pounds cheaper.\n"
            "- Some larger events take volunteers in exchange for entry. Ask "
            "the host.\n"
            "- Weekly classes often sell a block of sessions for less than "
            "paying each time.",
        ],
    },
    {
        "slug": "sound-bath-breathwork-5rhythms",
        "title": "Sound bath, breathwork or 5Rhythms: which is for you?",
        "seo_title": "Sound bath vs breathwork vs 5Rhythms: which is for you?",
        "description": (
            "Lie still, breathe hard or dance: how a sound bath, a breathwork "
            "session and a 5Rhythms class feel, what they cost in London and "
            "how to choose."
        ),
        "kicker": "Choosing a practice",
        "cover": "Sound bath, breathwork or 5Rhythms?",
        "published": "2026-12-15",
        "updated": "2026-12-15",
        "image": "sound-bath-breathwork-5rhythms.jpg",
        "image_alt": "The words 'Sound bath, breathwork or 5Rhythms?' over a hand-drawn swirl of plum and ochre pencil lines",
        "body": [
            "Three of the most popular ways into London's conscious scene, "
            "and they could hardly be more different. In a sound bath you lie "
            "still, in breathwork you breathe hard, and in 5Rhythms you dance. "
            "Here's how each one feels, what it costs and who it suits.",
            "The prices and lengths below come from what PsyConnect listed "
            "between June and December 2026: 180 sound baths, 103 breathwork "
            "sessions and 97 5Rhythms classes.",
            "## Sound bath: lie still and listen",
            "You lie on a mat under a blanket while a practitioner plays gongs, "
            "singing bowls and chimes around the room. You don't do anything, "
            "and many people drift somewhere near sleep.",
            "- **Effort**: none.\n"
            "- **Length**: a median of 90 minutes; anything from one hour to "
            "two and a half.\n"
            "- **Price**: a median of £22; half cost between about £17 and £28.\n"
            "- **When**: mostly evenings, a third at the weekend.\n"
            "- **Suits you if** you want to switch off after work, you're "
            "tired, or you'd rather not move or speak.",
            {"events": {
                "practices": ["sound-bath"], "limit": 3,
                "heading": "Sound baths coming up",
                "more": ("/p/sound-bath/", "All sound baths in London"),
            }},
            "## Breathwork: work hard, lying down",
            "A facilitator leads you through a pattern of deep, connected "
            "breathing, usually lying down, often to music. It's more active "
            "than it sounds: people describe tingling, strong emotion or a "
            "lot of energy, and sessions finish with rest. Many facilitators "
            "ask about health conditions before you book, so read the listing.",
            "- **Effort**: high, but you stay on the mat.\n"
            "- **Length**: usually 90 minutes to three hours, with time to "
            "share at the end.\n"
            "- **Price**: a median of £30; half cost between £23 and £40.\n"
            "- **When**: three in four are at the weekend, mostly in the day.\n"
            "- **Suits you if** you want something that feels like it shifts "
            "something, and you're happy to be guided.",
            {"events": {
                "practices": ["breathwork"], "limit": 3,
                "heading": "Breathwork coming up",
                "more": ("/p/breathwork/", "All breathwork in London"),
            }},
            "## 5Rhythms: dance it out",
            "A teacher guides the room through five rhythms (flowing, "
            "staccato, chaos, lyrical and stillness) to music. There are no "
            "steps, nobody talks, and you move however you like. It's the "
            "most physical of the three and, in London, the cheapest.",
            "- **Effort**: as much as you want to give it.\n"
            "- **Length**: almost always two hours.\n"
            "- **Price**: a median of about £8; half start at £3 to £10.\n"
            "- **When**: mostly weekday evenings, many weekly.\n"
            "- **Suits you if** you've been sitting all day, you like music, "
            "or you'd like to become a regular somewhere.",
            {"events": {
                "practices": ["5rhythms"], "limit": 3,
                "heading": "5Rhythms classes coming up",
                "more": ("/p/5rhythms/", "All 5Rhythms classes"),
            }},
            "## So which one?",
            "- **Tired and want to rest**: a sound bath.\n"
            "- **Want to feel something shift**: breathwork.\n"
            "- **Restless, or want to move**: 5Rhythms, or "
            "[ecstatic dance](/p/ecstatic-dance/) for a longer, louder night.\n"
            "- **On a budget**: 5Rhythms.\n"
            "- **Want to meet people**: 5Rhythms, because the same people come "
            "back every week. Sound baths and breathwork are quieter and more "
            "inward.\n"
            "- **Can't decide**: some evenings combine them, opening with "
            "breathwork or a sound bath and moving into a dance.",
            "Each practice page has a first-timer's guide covering how a "
            "session runs and what to bring: [sound bath](/p/sound-bath/), "
            "[breathwork](/p/breathwork/) and [5Rhythms](/p/5rhythms/).",
        ],
    },
]
