# Giftly 🎁

**Family wish lists that keep the surprise.**

Everyone in the group makes a wish list for an occasion (Christmas, a birthday, anything). Everyone else can see it and tick off what they're buying, so nobody buys the same thing twice. The person receiving never sees what's been bought or by whom until the day the gifts are opened. Then everyone sees exactly who gave what.

It's built for a group of about 6 to 10 people, works on iPhone and Android, installs to the home screen, and has no ads, no accounts and no tracking.

**App:** https://clk1408-byte.github.io/giftly/ (tap *Try the demo* to play with a pretend family)

## How it works

| Screen | What it does |
|---|---|
| **My list** | Add what you'd like: name, brand/model, details (size, colour…), approximate price, how many, how much you want it, and a link. Paste a store link and tap **Fill in** to pull the name, picture and price from the page. You'll never see any purchase info here until the reveal. |
| **Shop for** | Everyone else's lists, with how many ideas are still available. Tap **I'm getting this** and it shows as *Taken* for every other gift giver. You can also add a gift that's not on their list, so others know it's covered. |
| **I'm giving** | Everything you've picked, per person and in total, against the suggested budget. After the reveal: a **Who gave what** table for the whole group. |

**Occasions** (tap the name at the top): Christmas includes everyone. A birthday is for one person: only they have a list, and everyone else shops. Anyone can create an occasion. Options:
- **Reveal automatically on the date** (default). An organizer can also reveal early or hide it again.
- **Gift givers can see who bought what.** Off by default, so givers only see *Taken*. Turn it on to make going in on a gift together easier. The person receiving still sees nothing.
- Suggested budget, notes for everyone (time and place), archive, and copying items from an earlier list.

### The secrecy rules
These are enforced on the server, so the receiving person's phone never downloads the information. Seeing it would take digging through the Google Sheet.
- On your own list you see only what you wrote: no *taken* marks, no buyers, no extra off-list gifts.
- If you remove an item someone already bought, it disappears for you, but the buyer keeps it (marked *taken off their list after you picked it*). The app answers exactly as it does for a normal delete.
- If you edit an item after someone picked it, the buyer sees *changed since you picked it*.
- Someone receiving gifts can't move their occasion's date earlier to peek.
- After the reveal, everyone sees everything for that occasion.

**What it can't stop:** the organizer who owns the Google Sheet can open it, and organizers can send themselves anyone's link. The purchases tab is hidden and named *Purchases (spoilers)*. Just don't open it. 😉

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
