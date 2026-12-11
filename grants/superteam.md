# Superteam Earn: CLEOPAD grant application (draft, updated 11 Dec 2026)

## Current status (checked 11 Dec 2026)

- Grants list: https://superteam.fun/earn/grants (loads, HTTP 200). Public data: https://earn.superteam.fun/api/grants/ (47 listings).
- **All Superteam / Solana Foundation regional grants are paused or closed.** Every regional "Solana Foundation … Grants" listing (India, Brazil, Spain/La Familia, USA, UK, etc.), every "Touching Grass Fund", and the Superteam UK agentic grants show "Applications Paused".
- **New finding: "Solana Foundation Argentina Grants"** (https://earn.superteam.fun/grants/solana-foundation-argentina-grants/, run by Solana Argentina) exists but is **Closed**, and says "This grant is only open for people in Argentina".
- **Venezuela: no Superteam chapter and no Venezuela grant.** https://earn.superteam.fun/grants/venezuela-grants/ and /solana-foundation-venezuela-grants/ return 404; there is no LatAm-wide listing either. Regional grants require residence in the listing's country, so a Venezuela-based applicant could not use Spain's, Brazil's or Argentina's even if they reopened.
- The only open grant on Earn is DD.xyz by Webacy's "Startup Accelerator Grant" (global, up to $10k in **API credits** for Webacy's risk engine, not cash). Possible later, if the AI explainer needs third-party risk data.
- Local ecosystem (not a grant program): the community **Solana Venezuela** (@SolanaVenezuela) and the Spanish-language chapters La Familia (Spain) and Superteam Argentina.
- When open, regional Instagrants paid $1–$10,000 in USDG, 25% upfront and the rest by milestones; KYC on Earn was required to get paid.

**Conclusion:** there is nothing to submit on Superteam Earn right now. This draft is ready for when regional grants reopen or a LatAm/Venezuela route appears. The open route today is the Solana Foundation form (see `solana-foundation.md`).

---

## Draft answers (English)

**Project name:** CLEOPAD
**One-liner:** A Spanish, mobile-first Solana memecoin terminal and launchpad with a free token safety analyzer.
**Website:** https://cleopad.pages.dev
**Code (public):** https://github.com/CLEOPAD/cleopad
**X / Twitter:** https://x.com/CleopadApp
**Contact email:** cleopadvv@gmail.com

**Tell us about you (name, country):**
> Francisco Fidel Gotera González, Venezuela, solo founder of CLEOPAD.

**Your Solana wallet address (for payout):**
> BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p (CLEOPAD treasury, public address)

**Grant amount requested:** 5,000 USDG

**What are you building / proposal:**
> CLEOPAD is live on Solana mainnet: discover, check, trade and launch memecoins in Spanish, from a phone. Launches run on Meteora's Dynamic Bonding Curve (about 0.035 SOL in network fees and rent) and graduate at 85 SOL to a DAMM v2 pool. Swaps carry a 0.5% fee, and 25% of it goes to the referrer who brought the trader. The stack costs $0/month: Cloudflare Pages, Supabase and Privy.
>
> Shipped on 11 Dec 2026:
> - **Token safety analyzer** with a green/yellow/red traffic light, on every token page and from an "Analizar un token" box in Explore, backed by `/api/analyze`. It reads on-chain mint and freeze authority, risky Token-2022 extensions, top-10 holder concentration (excluding identified curves/pools) and token age. Anything it cannot read is marked unknown, never safe.
> - **Depositar sheet** with three ways to fund: Crypto (address + QR), Cash (card / Google Pay via Privy → MoonPay, depending on region) and Wallets (Phantom or Solflare via a Solana Pay link).
> - **"Invitar y ganar 25%"** share button (profile and after a trade).
> - **Installable PWA**, including an iOS "Add to Home Screen" hint.
>
> Also live before today: live on-chain prices, security badges, shareable token cards, referrals with payouts, and public How-it-works, Transparency and Legal pages. The code is now public at https://github.com/CLEOPAD/cleopad.

**Why should we fund you / proof of work:**
> The product is shipped, not a pitch: test it at https://cleopad.pages.dev and read the code at https://github.com/CLEOPAD/cleopad. I built it alone, from Venezuela, for the Spanish-speaking community I belong to. The analyzer turns our public message "No compres a ciegas" (don't buy blind) into a free tool anyone can use on any Solana mint.

**Current traction (honest):**
> Very early. About 30 followers on X (@CleopadApp) and few users so far. The product is ready; the gap is distribution and trust.

**Milestones and budget ($5,000, about 90 days):**

| Milestone | Timing | Deliverables | Amount |
|---|---|---|---|
| 1. Trust | Days 0–30 | Independent security review of the fee split and referral payout code, with fixes and a summary published; MIT license added to the public repo | $1,500 |
| 2. AI explainer | Days 31–60 | AI token-risk explainer in plain Spanish on top of `/api/analyze`, demo video, submitted to the Solana Latam Hackathon 2027 (build window 22–25 Jan 2027) | $1,500 |
| 3. Domain + infra | Days 31–60 | Own domain live, one year of domain + infra headroom (RPC/DB) | $500 |
| 4. LatAm growth | Days 61–90 | Spanish safety guides and short videos, online sessions with LatAm Solana communities, referral campaign; public report with on-chain-verifiable numbers | $1,500 |

Budget by item: security review $1,500 · AI explainer (model usage + build) $1,500 · domain + infra $500 · LatAm community growth $1,500.

**Open source:**
> The source code is public at https://github.com/CLEOPAD/cleopad (no license file yet; adding MIT is Milestone 1).

**Anything else?**
> Happy to post weekly progress updates.
