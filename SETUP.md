# Setting up Giftly (about 10 minutes)

You do this once, on a computer. Nobody else in the family needs to set anything up: they just open the link you send them.

## 1. Turn on the app (GitHub Pages)
1. On GitHub, open the **giftly** repo → **Settings → Pages**.
2. Under *Build and deployment*, choose **Deploy from a branch**, then **main** and **/ (root)**, and Save.
3. A minute later the app is at **https://clk1408-byte.github.io/giftly/**

(Skip this if Pages is already on.)

## 2. Create the server (Google Sheet + Apps Script)
1. Go to **https://sheets.new** and name the spreadsheet **Giftly**.
2. In the Sheet, open **Extensions → Apps Script**.
3. Delete the sample code in `Code.gs`. Open
   **https://raw.githubusercontent.com/clk1408-byte/giftly/main/apps-script/Code.gs**,
   select all, copy, and paste it into the editor. Click 💾 **Save**. You can name the project *Giftly*.
4. Click **Deploy → New deployment**.
   - Click the ⚙︎ next to *Select type* → **Web app**.
   - *Execute as*: **Me**
   - *Who has access*: **Anyone** (not "Anyone with a Google account": family members shouldn't need to sign in. Their private link is what lets them in.)
   - Click **Deploy**, then **Authorize access**, and pick your Google account.
   - Google warns *"Google hasn't verified this app"*. That's normal for your own script: click **Advanced → Go to Giftly (unsafe)** → **Allow**.
     It asks to see and edit this spreadsheet (the data), and to connect to external services (for *Fill in* from store links).
5. Back in the editor, pick **setup** in the function menu at the top (next to ▶ Run) and press **▶ Run**.
6. The **Execution log** at the bottom shows your key. To build your link, open **Deploy → Manage deployments** and copy the **Deployment ID** (it starts with `AKfy`). Your link is:
   `https://clk1408-byte.github.io/giftly/#join=<Deployment ID>.<your key>`
   Open it on your phone. You're in as **Christian**, the first organizer. Everyone else's links come from the app, so this is the only one you build by hand.
   - (Google gives the editor a private test address ending in `/dev`, which only works for you, so the script can't print the public link itself.)
   - Lost your link? Run **printLinks** the same way.

## 3. Invite the family
In the app, tap 👤 → **Add a person** → enter a name → **Share…** or **Copy**, then text or email it to that person only.
- Opening the link signs them in on that phone. Then they install it to the home screen:
  - **iPhone (Safari):** Share → **Add to Home Screen**
  - **Android (Chrome):** ⋮ → **Install app**
- Someone got a new phone, or a link went to the wrong person? Open that person in 👤 → **Make a new link**. The old one stops working.
- Make Tami an organizer too (👤 → Tami → Organizer) so she can add her family and manage occasions.

## 4. Make the first occasion
Tap the title at the top → **+ New occasion** → **Christmas** (fills in the name and Dec 25, for everyone) → Create. Everyone can start their lists.

## Changing things later
- **App changes:** edit the files in this repo. When app files change, bump the version in `sw.js` (`const V = 'giftly-1.0.0'`) so phones pick up the new copy.
- **Server changes:** run `node tools/build.js`, paste the new `apps-script/Code.gs` into the editor, then **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. This keeps the same address, so nobody's link changes. (Don't use *New deployment*: that creates a new address, and every link would need resending.)
- **Run the tests:** `node tests/core.test.js && node tests/server.test.js`

## Good to know
- All the data lives in the Google Sheet in your Drive: tabs **People**, **Occasions** and **Items**, plus hidden tabs **Purchases (spoilers)**, **Group shares (spoilers)** and **Budgets (private)**. Don't edit or peek. 🙂
- The *People* tab holds everyone's secret keys. Don't share the Sheet with anyone.
- Apps Script is free. A family this size uses a tiny fraction of the daily limits.
