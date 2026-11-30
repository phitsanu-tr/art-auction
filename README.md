# SiamCraft

Artists open auctions; winners pay the artist directly by PromptPay QR; the site never holds money.
Same stack as VanTrip: plain HTML, Vercel functions, Upstash Redis, LINE Login.

## What works
- Auction page with live countdown, bids that must end in 0, minimum step 50, auto-extend 3 minutes for bids in the last 3 minutes
- Bids are serialized with a lock, so two simultaneous bids cannot both win
- Seller profile (display name, PromptPay mobile number), open an auction with 1-5 photos
- After close: winner sees a PromptPay QR with the exact amount (price + shipping, +remote surcharge), uploads the slip
- Seller confirms receipt, enters tracking number, or marks "unpaid" after the 24 h deadline
- Two "unpaid" marks block a buyer from bidding
- Monthly auction quota per plan (env), LINE / Facebook / Google / email-code Login (one account can connect several), signed session cookie
- `npm test` runs 63 tests (rules, PromptPay payload/CRC, slips, orders, realtime, page rendering, prefixing); GitHub Actions runs them on every push

## Not built yet
- Seller package payments (Stripe) and an admin page: set a seller's plan by editing `user:<id>` in Redis (`"plan":"standard"`)
- Phone OTP login, LINE push notifications
- Auctions close lazily (when someone opens them). A daily Vercel cron (`/api/hub?op=cron`, needs `CRON_SECRET`) sends the 24 h payment and closing reminders, so a work can sit closed without a notice until that run
- Photos and slips are stored in Redis as small JPEGs (fine for early use; move to blob storage if it grows)
- The PromptPay QR decodes to the exact payload, but has not been scanned with a real banking app. Test with a small amount first.

## Run locally
    npm run dev          # http://localhost:3000, in-memory data, test login
    npm test

## Deploy (Vercel)
1. Create a Vercel project from this folder and an Upstash Redis database; copy the REST URL and token.
2. Create a LINE Login channel; add `https://<your-site>/api/auth/callback` as a callback URL; copy channel ID and secret.
3. Set the variables in `.env.example` in Vercel, then deploy.

Credits: `public/vendor/qrcode.js` is qrcode-generator (MIT, Kazuhiko Arase).
