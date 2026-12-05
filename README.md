# Giftly 🎁

**Family wish lists that keep the surprise.**

Everyone in the group makes a wish list for an occasion (Christmas, a birthday, anything). Everyone else can see it and tick off what they're buying, so nobody buys the same thing twice. Bigger gifts can be shared, with the cost split between whoever's in. The person receiving never sees in the app what's been bought or by whom: they find out when they open their presents.

It's built for a group of about 6 to 10 people, works on iPhone and Android, installs to the home screen, and has no ads, no accounts and no tracking.

**App:** https://clk1408-byte.github.io/giftly/ (tap *Try the demo* to play with a pretend family)

## How it works

| Screen | What it does |
|---|---|
| **My list** | Add what you'd like: name, brand/model, details (size, colour…), approximate price, how many, how much you want it, and a link. Paste a store link and tap **Fill in** to pull the name, picture and price from the page. You never see any purchase info here. |
| **Shop for** | Everyone else's lists, with how many ideas are still available. Tap **I'm getting this** and it shows as *Taken* for every other gift giver. Or tap **Go in on it together** to start a group gift. You can also add a gift that's not on their list (alone or as a group), so others know it's covered. |
| **Budget** | Your private budget for the occasion and per person, what you've **planned** vs **bought** (with the price you actually paid), and how much is left. Also, who owes you money for group gifts, and who you owe. |

**Group gifts:** whoever starts one is the organizer: they buy it and collect the money. They pick who's in, or leave it open so others can join. The cost splits evenly, or with custom amounts (anyone without one splits the rest evenly). Paid / not paid is tracked per person: the organizer taps *Got it*, or each person taps *I've paid*.

**Occasions** (tap the name at the top): Christmas includes everyone. A birthday is for one person: only they have a list, and everyone else shops. Anyone can create an occasion. Options:
- Suggested spend per person (everyone sees it), and notes for everyone (time and place).
- **Gift givers can see who's getting what.** Off by default, so givers only see *Taken*. Group gifts always show who's in.
- Archive, and copy items from an earlier list.

### The secrecy rules
These are enforced on the server, so the receiving person's phone never downloads the information. There is no reveal in the app: the surprise is opening the present.
- On your own list you see only what you wrote: no *taken* marks, buyers, group gifts or extra gifts, ever.
- If you remove an item someone already picked, it disappears for you, but the buyer keeps it (marked *taken off their list after you picked it*). The app answers exactly as it does for a normal delete.
- If you edit an item after someone picked it, the buyer sees *changed since you picked it*.
- Budgets, prices paid and notes are private to each person.

**What it can't stop:** the organizer who owns the Google Sheet can open it, and organizers can send themselves anyone's link. The purchase tabs are hidden and marked *(spoilers)*. Just don't open them. 😉

## How it's built
- **App** (this repo, GitHub Pages): plain HTML/CSS/JS, an installable web app that works offline (last loaded lists).
- **Server**: a Google Apps Script attached to a Google Sheet in your Google Drive. The Sheet holds the data. Each person has a private link with a secret key, and the script decides what each person is allowed to see. Nobody needs a Google or GitHub account.
- `js/core.js` holds all the rules. The same file runs on the server and in the demo, and `tests/` checks every secrecy rule.

```
index.html, css/, js/app.js   the app
js/api.js                     talks to the server (or the demo)
js/core.js                    the rules, shared by server and demo
apps-script/server.js         Sheet storage, web endpoint, "Fill in" link reader
apps-script/Code.gs           GENERATED: core.js + server.js, the one file to paste into Apps Script
tools/build.js                rebuilds Code.gs
tests/                        node tests/core.test.js && node tests/server.test.js
```

## Set up
See [SETUP.md](SETUP.md), about 10 minutes.
