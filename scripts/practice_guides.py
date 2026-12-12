"""First-timer's guides for the practice pages (/p/<slug>/).

Each practice page already has an intro and an FAQ in PRACTICES
(build_site.py). These guides add what those don't cover: how a first
session runs from arrival to close, what to bring where the FAQ doesn't
already say, and how to pick between the sessions listed.

Keys:
  first   paragraphs: a session from arrival to close
  bring   one line, or None when the FAQ already answers it
  choose  bullets: what to look at when choosing between sessions

Written December 2026, after the November core update, so the pages
carry more of the site's own words than listings. Keep it plain and
practical, say "usually" where London varies, and make no health claims.
"""

GUIDES: dict[str, dict] = {
    "ecstatic-dance": {
        "first": [
            "Arrive ten or fifteen minutes early: there's usually a queue for "
            "shoes off and bags down, and some nights open with a short circle "
            "or a cup of cacao. The facilitator will explain the agreements "
            "(no talking on the floor, no phones, no alcohol) before the music "
            "starts.",
            "The set begins slow. Most people start on the floor or walking, "
            "and nobody expects you to dance from the first track. Over the "
            "next hour or so the tempo builds to a peak and then comes back "
            "down, and most nights end lying on the floor in silence, "
            "sometimes with a closing circle where people can share a word.",
        ],
        "bring": "Clothes you can sweat in, a water bottle and something warm "
                 "for the lie-down at the end. Most floors are barefoot.",
        "choose": [
            "Size: a Friday or Saturday floor can be two hundred people; a "
            "weekday or sunrise session is often thirty or forty, which can be "
            "easier for a first go.",
            "The DJ and the arc: listings usually name the DJ, and some run "
            "deeper and more tribal while others stay melodic. If you liked "
            "one night, follow the DJ rather than the venue.",
            "Extras: a cacao opening, a breathwork warm-up or a live musician "
            "makes for a longer evening; check the end time.",
        ],
    },
    "5rhythms": {
        "first": [
            "A class or 'wave' is led by a teacher trained in Gabrielle Roth's "
            "method. You'll usually get a little guidance at the start, about "
            "noticing your feet or your breath, and then the music moves "
            "through flowing, staccato, chaos, lyrical and stillness, roughly "
            "an hour in all.",
            "Some classes repeat the wave or add a theme and a short partner "
            "exercise; the teacher may speak over the music now and then. "
            "There's no talking between dancers, and like ecstatic dance, you "
            "can rest at the side whenever you like.",
        ],
        "bring": "Loose clothes and water. Most people dance barefoot or in "
                 "dance shoes; outdoor shoes stay off the floor.",
        "choose": [
            "Drop-in or workshop: an evening wave is the easy start; "
            "day-long and weekend workshops go deeper and assume you've "
            "danced the rhythms before.",
            "The teacher: each brings their own music and way of guiding. "
            "Regulars tend to stick with a teacher, so try two or three.",
            "Weekly or one-off: many London 5Rhythms nights run every week "
            "in the same hall, so missing one is no loss.",
        ],
    },
    "sound-bath": {
        "first": [
            "You'll be shown to a mat, often with a blanket, cushion and eye "
            "mask laid out. The practitioner usually says a few words about "
            "the instruments and how the session will run, and may lead a "
            "short breathing or body-scan practice to settle the room.",
            "Then you lie still while the gongs, bowls and chimes are played, "
            "usually for forty-five minutes to an hour. Some people fall "
            "asleep; that's fine. The sound fades out, there's a minute or two "
            "of quiet, and you're invited to come back slowly before getting "
            "up.",
        ],
        "bring": None,  # the FAQ covers it
        "choose": [
            "Length: an hour is standard; 'extended' or overnight sessions "
            "exist, and half-hour lunchtime ones are a cheap way to try it.",
            "Instruments: a gong bath is louder and more immersive; a "
            "crystal-bowl or Tibetan-bowl session is softer. The listing "
            "usually says which.",
            "The room: hammocks, infrared mats and candlelit churches all "
            "change the feel. Comfort matters more than you'd think when "
            "you're lying still for an hour.",
            "Numbers: a small group (often under fifteen) means more space and "
            "sometimes a bowl placed on your body; big halls are cheaper.",
        ],
    },
    "cacao-ceremony": {
        "first": [
            "People usually sit in a circle on cushions. The facilitator "
            "introduces the cacao (where it's from, how it's been prepared) "
            "and asks everyone to set an intention, sometimes out loud, "
            "sometimes privately.",
            "You drink a cup slowly, then the ceremony moves into whatever "
            "this host does: music, meditation, journaling, sharing, "
            "breathwork or dance. Most close with a sharing round where you "
            "can speak or pass. Allow two to three hours.",
        ],
        "bring": "Comfortable clothes, layers, and a notebook if you like to "
                 "write. Go easy on coffee beforehand.",
        "choose": [
            "What follows the cacao: a ceremony that leads into ecstatic "
            "dance is a very different night from one that leads into a sound "
            "bath or a quiet sharing circle. The listing's description says "
            "which.",
            "Group size: circles of ten to twenty feel intimate; bigger "
            "gatherings are more of an event.",
            "Lineage: some hosts work in a particular tradition and say so; "
            "others keep it simple. Neither is better for a first time.",
        ],
    },
    "breathwork": {
        "first": [
            "Sessions start with an introduction: what kind of breathwork "
            "this is, what you might feel (tingling, emotion, heat or cold) "
            "and how to slow down if it's too much. The facilitator will "
            "usually ask about health conditions privately or on a form.",
            "You lie on a mat and follow the breathing pattern, often to "
            "music, for thirty to sixty minutes. Facilitators walk the room "
            "and may offer support. The breathing ends, you rest, and most "
            "sessions close with a short integration or sharing.",
        ],
        "bring": None,  # the FAQ covers it
        "choose": [
            "Style: conscious connected and holotropic sessions are intense; "
            "box breathing or Wim Hof-style classes are shorter and more "
            "structured. Pick the gentler kind first if you're unsure.",
            "Who's leading: look for the facilitator's training in the "
            "listing, and how many assistants support the room.",
            "Format: a drop-in class is a good start; full-day and "
            "'journey' sessions go further and run long.",
            "Health: if you're pregnant, have epilepsy, heart or blood "
            "pressure conditions, or a history of panic, talk to the host "
            "before booking.",
        ],
    },
    "somatics": {
        "first": [
            "A session usually opens with a check-in and some slow, guided "
            "attention: to your breath, the floor under you, small movements. "
            "There's no performance and no right way to do it.",
            "From there it might be gentle movement, shaking, voice work or "
            "pair exercises, depending on the practitioner. Good facilitators "
            "say what's coming and make every exercise optional. Most end "
            "with time to rest and a closing round.",
        ],
        "bring": "Comfortable clothes you can lie on the floor in, water, and "
                 "a layer for when you're still.",
        "choose": [
            "What kind: TRE and shaking practices, somatic movement, and "
            "embodiment workshops are all filed here. The title usually says "
            "which.",
            "Touch: some sessions involve partner work; the listing or host "
            "can tell you, and you can always opt out.",
            "Class or workshop: a ninety-minute class is an easy start; "
            "longer workshops build on a theme.",
        ],
    },
    "qigong": {
        "first": [
            "Classes usually begin standing, with loosening and warming "
            "movements for the joints. The teacher then leads a sequence "
            "(often a named set such as the Eight Brocades) slowly and with "
            "the breath, demonstrating each movement before you follow.",
            "There's often some standing meditation, and classes close quietly. "
            "Most last about an hour, and you can sit for any part of it.",
        ],
        "bring": None,  # the FAQ covers it
        "choose": [
            "Indoors or outdoors: some London groups practise in parks in the "
            "morning, which is free or cheap but weather-dependent.",
            "Style: medical or health qigong is gentle and repetitive; "
            "martial and Daoist styles can be more demanding. Ask if unsure.",
            "Regular group: qigong builds with repetition, so a weekly class "
            "near you beats a one-off far away.",
        ],
    },
    "tantra": {
        "first": [
            "A workshop opens with the facilitator setting out how the day "
            "will go and the agreements: consent, confidentiality, and that "
            "every exercise is optional. Expect an opening circle where "
            "people say their name and maybe a word about why they came.",
            "Practices are usually breath, movement, eye contact, meditation "
            "and structured exercises with a partner, all clothed. Partners "
            "often rotate, and you can sit out at any point. Sessions close "
            "with a sharing round.",
        ],
        "bring": None,  # the FAQ covers it
        "choose": [
            "Who it's for: some events are women-only, men-only, for couples, "
            "or for singles; the title usually says.",
            "Format: an evening class is a low-cost start; full-day "
            "workshops and retreats go deeper.",
            "Consent culture: a good listing says how consent is handled. If "
            "it doesn't, ask the host before booking.",
            "Experience: many events are marked open to beginners; "
            "'advanced' or 'level 2' sessions assume you've done the "
            "foundation.",
        ],
    },
    "family-constellations": {
        "first": [
            "The facilitator explains the method and the group sits in a "
            "circle. A few people each bring an issue (a family relationship, "
            "a pattern) and talk it through briefly with the facilitator.",
            "Others in the room are then asked to stand in as 'representatives' "
            "for family members, and the facilitator works with what they "
            "notice and feel. You can watch the whole time, step in as a "
            "representative, or bring your own issue. Workshops are long: "
            "an evening, or a full day with several constellations.",
        ],
        "bring": "Water and something to eat for a day workshop, and a "
                 "notebook. No preparation needed if you're only watching.",
        "choose": [
            "Bringing an issue or not: many workshops have a lower price for "
            "people who come only to represent and observe.",
            "Group or one-to-one: groups are cheaper and you learn by "
            "watching others; one-to-one sessions use figures or markers "
            "instead of people.",
            "The facilitator's training: listings usually say where they "
            "trained and how long they've practised.",
        ],
    },
    "authentic-relating": {
        "first": [
            "An evening usually opens with the facilitators explaining the "
            "agreements (confidentiality, saying what's true for you, "
            "permission to pass) and a warm-up to get people talking.",
            "Then come a series of structured games, mostly in pairs or "
            "small groups, with prompts such as 'What I notice about you "
            "is…'. Prompts get a little deeper as the evening goes on. It "
            "closes with a group round, and people often go on to the pub.",
        ],
        "bring": "Nothing but yourself. It's a talking practice, so no special "
                 "clothes.",
        "choose": [
            "Games night or circling: games nights are structured and easy "
            "for a first time; circling is freer and more intense.",
            "Size: twenty to forty people is typical; small groups go deeper "
            "faster.",
            "Regulars: many London groups meet weekly or monthly, so a "
            "familiar crowd builds over time.",
        ],
    },
    "contact-improvisation": {
        "first": [
            "Beginners usually start with a class rather than a jam. The "
            "teacher leads a warm-up, then exercises in rolling, sharing "
            "weight and following a point of contact, first alone, then with "
            "a partner.",
            "A jam is open practice: people dance in pairs or small groups, "
            "join and leave as they like, and rest at the edge. There's no "
            "music on some nights. Saying no to a dance, or ending one, is "
            "normal.",
        ],
        "bring": None,  # the FAQ covers it
        "choose": [
            "Class first: a class with a jam afterwards is the usual way in. "
            "Jams with no teaching are better after a few classes.",
            "Level: some classes are marked beginners; others work on lifts "
            "and flying and assume experience.",
            "The space: sprung wooden floors are kinder for rolling. "
            "Listings for regular jams usually name the studio.",
        ],
    },
    "bohm-dialogue": {
        "first": [
            "Chairs go in a circle. A facilitator may say a few words about "
            "David Bohm's idea of dialogue: suspending your assumptions and "
            "listening to the whole group's thinking, not winning a point.",
            "Then the conversation starts, usually with no set topic. People "
            "speak when moved to, and there are often long silences. After "
            "about ninety minutes to two hours there's a short check-out.",
        ],
        "bring": "Nothing; some groups ask for a small donation for the room.",
        "choose": [
            "Topic or open: most Bohm groups have no topic. Some set a "
            "theme, which can make a first visit easier.",
            "Regular or one-off: dialogue works best with the same people "
            "over time, so a monthly group you can return to is worth more "
            "than a one-off.",
            "Size: around twelve to thirty is the usual range.",
        ],
    },
    "kirtan": {
        "first": [
            "Musicians sit at the front with a harmonium, drums and often "
            "other instruments, and everyone else sits on cushions or chairs. "
            "Words are usually shown on a screen or sheet, and the leader may "
            "explain what a mantra means.",
            "The leader sings a line and the room sings it back, slowly at "
            "first and then faster and louder before settling again. Each "
            "chant lasts ten to twenty minutes. Evenings usually run two to "
            "three hours, often with food or tea afterwards.",
        ],
        "bring": "Comfortable clothes for sitting on the floor; a cushion if "
                 "you like your own.",
        "choose": [
            "Setting: temple kirtans are free and devotional; studio and "
            "yoga-centre evenings are usually ticketed and lighter on "
            "ritual.",
            "Fusion or traditional: some nights blend kirtan with reggae, "
            "folk or electronic music; the listing names the musicians.",
            "Food: many temple and community kirtans end with a shared meal.",
        ],
    },
    "shamanic": {
        "first": [
            "Sessions usually open with the practitioner explaining the "
            "journey and setting a question or intention. Some include a "
            "smudging or opening ritual.",
            "You lie down with eyes closed or covered while a drum or rattle "
            "keeps a steady beat for fifteen to thirty minutes. A change in "
            "rhythm calls you back. Then there's time to write down what you "
            "noticed and, in groups, to share.",
        ],
        "bring": "A blanket, an eye mask and a notebook.",
        "choose": [
            "Journey circle or healing: drum-journey circles are for "
            "practising; healing sessions are done to you by the "
            "practitioner.",
            "Tradition: some teachers work in core shamanism, others in a "
            "named culture's lineage. Listings usually say.",
            "Trance dance: a more active cousin, danced blindfolded; check "
            "which one you're booking.",
        ],
    },
    "sufi-whirling": {
        "first": [
            "A teacher shows you how to stand, where to put your hands and "
            "eyes, and how to turn on one foot. You start slowly and for a "
            "minute or two at a time.",
            "As the class goes on you whirl for longer, often to live or "
            "recorded music. Classes usually end lying on your front, which "
            "settles the dizziness, and a short rest.",
        ],
        "bring": "Socks or bare feet (no grippy soles), and a long skirt or "
                 "loose trousers if you have them.",
        "choose": [
            "Class or ceremony: a class teaches the turn; a 'sema' or "
            "whirling ceremony is mostly for watching or joining once you "
            "can whirl.",
            "Length: start with a two-hour class rather than a day-long "
            "workshop.",
        ],
    },
    "psychedelic-integration": {
        "first": [
            "Integration circles usually open with the facilitator going over "
            "the agreements: confidentiality, no advice-giving unless asked, "
            "and no sourcing or discussion of where to get substances.",
            "Then people take turns to talk about an experience and what "
            "they're making of it, while the group listens. Some circles add "
            "a short meditation, journaling or a theme. You can come only to "
            "listen.",
        ],
        "bring": "Nothing; a notebook if you like to write.",
        "choose": [
            "Peer circle or facilitated: peer-led groups are free or cheap; "
            "circles led by therapists or trained facilitators cost more.",
            "Focus: some circles are open to any experience; others focus "
            "on ceremony, retreat or clinical-trial experiences.",
            "If you're struggling after an experience, a circle is a start, "
            "not a substitute for professional support.",
        ],
    },
}
