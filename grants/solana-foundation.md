# Solana Foundation funding application for CLEOPAD (ready to paste, updated 11 Dec 2026)

**Sources (checked 11 Dec 2026):**
- Official page: https://solana.org/grants-funding (loads, HTTP 200). https://solana.com/grants-funding returned HTTP 429 (rate limit / checkpoint) today.
- The page's "fill out the application **here**" link goes to the **Airtable form**: https://airtable.com/app683f1deSq018D4/pagPjvaFp8VZsSD3A/form (loads, HTTP 200; rendered with JavaScript, so its fields were not readable with curl).
- HubSpot form "Solana Foundation Funding Application": https://share.hsforms.com/1GE1hYdApQGaDiCgaiWMXHA5lohw (loads, HTTP 200). The fields below come from this form's public definition, read on 9 Dec 2026. If the Airtable form asks different questions, the answers below can be copied into it.
- The page says: milestone-based **grants** for public goods, and milestone-based **convertible grants** for public goods with a commercial component. "Anyone can apply for funding from the Solana Foundation… includes individuals." It does not list excluded countries. Review is rolling; the Foundation only contacts projects that fit.
- ⚠️ **Venezuela risk:** a Solana Foundation token purchase agreement filed with the SEC (May 2026) lists "Bolivarian Republic of Venezuela" among its prohibited jurisdictions for token purchasers. That is a sale agreement, not the grant page, but a grant agreement could carry similar compliance terms. Worth asking the Foundation before investing time, and a reason to prefer being paid in a stablecoin.
- Fit: CLEOPAD charges a 0.5% swap fee, so it is partly commercial. Ask for a **convertible grant** and present the free, open analyzer as the public good. The code is now public (no license file yet).

---

## Fields (in order) and answers

1. **Company name:** CLEOPAD
2. **Website URL:** https://cleopad.pages.dev
3. **Country:** Venezuela
4. **First Name:** Francisco Fidel
5. **Last Name:** Gotera González
6. **Email Address:** cleopadvv@gmail.com
7. **Solana On-Chain Accounts:**
   `FkMBsTNW42UW942TArUJDxx79gahEUNdTJzLZ7XM2wuC, ASTahW8hYeNQBWAF8gjcBZVUai6ZUqgFZWBXbFQrtvGY, BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p, 2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7`
   (in order: $CLEOPAD mint, Meteora DBC config, treasury / receiving wallet, payout wallet and fee claimer)
8. **Funding Amount:** 5000
9. **Which funding category are you applying for?:** Consumer
10. **Why You?**
    > I'm a solo founder from Venezuela building for the Spanish-speaking crypto community I'm part of. CLEOPAD is live on mainnet, not a pitch deck: a Spanish, mobile-first Solana memecoin terminal and launchpad on Meteora's Dynamic Bonding Curve, built on a $0/month stack (Cloudflare Pages, Supabase, Privy). On 11 Dec 2026 I shipped a free on-chain token safety analyzer with a green/yellow/red traffic light, a three-way deposit sheet (crypto QR, card via MoonPay, Phantom/Solflare via Solana Pay), a referral share button and an installable PWA, and published the code at https://github.com/CLEOPAD/cleopad. My edge: the big terminals and launchpads are English-first and desktop-oriented, while most LATAM users come in on a phone, in Spanish, often with little capital and little protection from copycat tokens. I build exactly for them, and I ship fast with almost no resources.

11. **Your project / idea** (What are you building?):
    > CLEOPAD (https://cleopad.pages.dev, X @CleopadApp, code https://github.com/CLEOPAD/cleopad) is a Spanish-language, mobile-first memecoin terminal and launchpad on Solana for the Hispanic/LATAM community.
    > - Launch: anyone can launch a token on Meteora DBC for about 0.035 SOL in network fees and rent. At 85 SOL the curve graduates to a Meteora DAMM v2 pool.
    > - Trade: swaps with a 0.5% fee; 25% of that fee goes to the referrer.
    > - Safety: the token safety analyzer (/api/analyze, shown on every token page and from an "Analizar un token" box) reads mint and freeze authority, risky Token-2022 extensions, top-10 holder concentration and token age, and gives a traffic-light verdict. Data it cannot read is marked unknown, never safe. Free, no account needed.
    > - Onboarding: Privy email/social login with embedded wallets; the Depositar sheet funds the wallet by crypto transfer (QR), card/Google Pay (MoonPay, where the region allows) or from Phantom/Solflare.
    > - Growth: "Invitar y ganar 25%" shares the user's referral link; the app installs as a PWA.
    >
    > Next: an AI token-risk explainer that turns the analyzer's on-chain checks into a plain-Spanish explanation, planned for the Solana Latam Hackathon 2027 (build window 22–25 Jan 2027). This grant would fund a security review of the fee and referral code, that AI explainer, a domain and infrastructure, and LATAM community growth. Not referred by a Solana Foundation partner.
12. **Is / will this project be open sourced?:** Partially
    > The source is public at https://github.com/CLEOPAD/cleopad. It has no license file yet; adding an MIT license is part of Milestone 1.
13. **Specify the amount of funding you are requesting and list the milestones…:**
    > Total request: $5,000 (convertible grant), paid in four milestones over about 90 days.
    > - **$1,500 on Milestone 1, Trust (day 30):** independent security review of the swap-fee split and referral payout code; findings and fixes published; MIT license added to the public repo.
    > - **$1,500 on Milestone 2, AI explainer (day 60):** AI token-risk explainer in plain Spanish on top of /api/analyze, free for users; demo video; entry to the Solana Latam Hackathon 2027 (22–25 Jan 2027).
    > - **$500 on Milestone 3, Domain + infra (day 60):** own domain live in place of cleopad.pages.dev, and one year of domain and infrastructure headroom (RPC/database).
    > - **$1,500 on Milestone 4, LATAM growth (day 90):** free Spanish token-safety guides and short videos, online sessions with LatAm Solana communities, referral campaign, and a public report with on-chain-verifiable numbers.
    >
    > Budget: security review of fee/referral code $1,500 · AI explainer (model usage and build) $1,500 · domain + infra $500 · LatAm community growth $1,500.
14. **Relevant metrics about the usage of your project/product:**
    > Very early, reported honestly. Live on Solana mainnet; the token safety analyzer is live and working (checked on $CLEOPAD, mint FkMBsTNW42UW942TArUJDxx79gahEUNdTJzLZ7XM2wuC). About 30 followers on X (@CleopadApp) and few users so far. Infrastructure cost: $0/month. The product is built; the grant targets trust, safety tooling and distribution.
15. **Competition:**
    > pump.fun, Axiom, Photon and other Solana launchpads and terminals. They are strong but English-first and built for desktop traders. CLEOPAD's differences: (1) fully Spanish, mobile-first UX with embedded wallets, no extension needed; (2) a free traffic-light safety analyzer on every token, built into the trading flow, to protect newcomers from copycat tokens; (3) three deposit routes that fit LATAM users, including transfers from exchanges and Phantom/Solflare; (4) a 25% referral share that turns local community members into distributors.
16. **How is this project a public good?:**
    > The public good is free token-safety tooling and education in Spanish. The analyzer is free and works on any Solana mint without an account, including tokens not listed on CLEOPAD, and its code is public at https://github.com/CLEOPAD/cleopad so other builders can reuse the checks (mint/freeze authority, Token-2022 extensions, holder concentration, age). We will add an MIT license, publish the results of the security review, and release free Spanish guides on reading token risks. The planned AI explainer will make those checks understandable to first-time users in their own language.

17. **Button:** Submit. Clicking it confirms you can act on behalf of the project.
