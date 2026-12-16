<p align="center">
  <a href="https://parampara-a-e-com-website.vercel.app/"><img src="./parampara-heritage.png" width="100%" alt="PARAMPARA — One Country. One Masterpiece. Infinite Pride. A Jaipur blue pottery vase framed by a maroon arch."></a>
</p>

<p align="center">
  <strong><a href="https://parampara-a-e-com-website.vercel.app/">Visit PARAMPARA</a>　 ✦　 <a href="https://parampara-a-e-com-website.vercel.app/states">Explore 30 regions</a>　 ✦　 <a href="https://parampara-a-e-com-website.vercel.app/artisans">Meet the artisans</a>　 ✦　 <a href="https://parampara-a-e-com-website.vercel.app/search">Shop the collection</a></strong>
</p>

# PARAMPARA · A marketplace for Indian crafts

A collector might know the name of a craft, the place it comes from, or simply what they want to spend. I built PARAMPARA so they can start with any of the three and search **95 products across 28 states and 2 union territories**.

> **Portfolio demo** · Payments and artisan payouts are simulated. Use sample details at checkout. Some listings use labelled image placeholders.

## ✦  A journey through the collection

| [Jaipur · Rajasthan](https://parampara-a-e-com-website.vercel.app/masterpiece?id=rj-blue-pottery-01) | [Channapatna · Karnataka](https://parampara-a-e-com-website.vercel.app/masterpiece?id=ka-channapatna-02) | [Kullu · Himachal Pradesh](https://parampara-a-e-com-website.vercel.app/masterpiece?id=hp-kullu-shawl-01) |
| --- | --- | --- |
| A blue pottery vase with a floral motif | A set of painted wooden stacking dolls | A handwoven woollen shawl |

## ✦  Ask for a craft in your own words

Select a search below to try it in the shop. Then ask **Mitra**, the shopping assistant, the same question and compare the results.

> *“Kullu ki shawl chahiye, topi nahi.”*  
> I want a shawl from Kullu, no cap. Both items match the place name. The last two words decide which one belongs in the results.

| Query | What to look for |
| --- | --- |
| [Channapatna toys under 1000](https://parampara-a-e-com-website.vercel.app/search?q=Channapatna%20toys%20under%201000) | Wooden stacking dolls priced at ₹950 |
| [Kullu ki shawl chahiye, topi nahi](https://parampara-a-e-com-website.vercel.app/search?q=Kullu%20ki%20shawl%20chahiye%2C%20topi%20nahi) | A Kullu shawl with caps excluded |
| [Crafts from Jaipur, preferably jewellery](https://parampara-a-e-com-website.vercel.app/search?q=Crafts%20from%20Jaipur%2C%20preferably%20jewellery) | Jaipur origin is required. Jewellery gets a ranking boost. |
| [१००० पेक्षा कमी लाकडी खेळणी](https://parampara-a-e-com-website.vercel.app/search?q=%E0%A5%A7%E0%A5%A6%E0%A5%A6%E0%A5%A6%20%E0%A4%AA%E0%A5%87%E0%A4%95%E0%A5%8D%E0%A4%B7%E0%A4%BE%20%E0%A4%95%E0%A4%AE%E0%A5%80%20%E0%A4%B2%E0%A4%BE%E0%A4%95%E0%A4%A1%E0%A5%80%20%E0%A4%96%E0%A5%87%E0%A4%B3%E0%A4%A3%E0%A5%80) | Marathi search for wooden toys below ₹1,000 |
| [೧೦೦೦ಕ್ಕಿಂತ ಕಡಿಮೆ ಮರದ ಆಟಿಕೆಗಳು](https://parampara-a-e-com-website.vercel.app/search?q=%E0%B3%A7%E0%B3%A6%E0%B3%A6%E0%B3%A6%E0%B2%95%E0%B3%8D%E0%B2%95%E0%B2%BF%E0%B2%82%E0%B2%A4%20%E0%B2%95%E0%B2%A1%E0%B2%BF%E0%B2%AE%E0%B3%86%20%E0%B2%AE%E0%B2%B0%E0%B2%A6%20%E0%B2%86%E0%B2%9F%E0%B2%BF%E0%B2%95%E0%B3%86%E0%B2%97%E0%B2%B3%E0%B3%81) | Kannada search for wooden toys below ₹1,000 |

**Try the ₹950 boundary.** Compare [under ₹950](https://parampara-a-e-com-website.vercel.app/search?q=Channapatna%20toys%20under%20950) with [at most ₹950](https://parampara-a-e-com-website.vercel.app/search?q=Channapatna%20toys%20at%20most%20950). Only the second request includes the ₹950 dolls.

## ✦  Behind the search

Shop and Mitra share the catalogue service so a budget means the same thing in both interfaces.

1. **Read the query.** Normalize digits, recognize regional vocabulary and spelling variants, and separate preferences from requirements.
2. **Filter the catalogue.** Apply price bounds, stock, origin and explicit exclusions. Keep craft identity and product type intact.
3. **Rank eligible products.** Weight matches by field and term rarity, then boost optional preferences.
4. **Return product cards.** Use catalogue names, IDs and prices. Distinguish an empty result from a failed lookup.

The search engine uses curated vocabulary and rules for English, Hinglish, Marathi and Kannada, including selected Romanised forms. Unfamiliar phrasing and regional spellings can still cause missed matches.

### What the ranking experiment taught me

I compared three frozen search variants on **32 synthetic English and Hinglish queries**. Twenty-four had relevant products and eight should return nothing. I graded the catalogue before scoring. A hit required a product graded at least 2 out of 3 in the first three results.

| Search variant | Hit@3 | Correct empty | NDCG@3 | NDCG@5 |
| --- | ---: | ---: | ---: | ---: |
| Earlier retrieval | 12/24 | 7/8 | 0.4397 | 0.4290 |
| Improved retrieval with original ranker | 16/24 | 8/8 | 0.5819 | 0.5776 |
| Improved retrieval with BM25 | 16/24 | 8/8 | 0.5834 | 0.5748 |

The two improved variants received identical candidate sets. **Only one query had multiple candidates to rank.** On that query BM25 improved the top three and weakened the top five. The experiment gave me a reason to improve retrieval, but too little evidence to justify maintaining a BM25 index.

One failure was especially useful. The engine returned a cap for the Kullu query above. I added exclusion handling and regression coverage after the evaluation. The table describes the frozen experiment. It does not measure the revised live system, Marathi or Kannada.

## ✦  How the marketplace runs

| Layer | Implementation |
| --- | --- |
| Storefront | HTML, JavaScript and locally compiled Tailwind CSS |
| API | Node.js and Express |
| Data | MongoDB Atlas through Mongoose, with a JSON catalogue fallback for supported reads |
| Search | Shared catalogue service, weighted term matching and preference handling |
| Checkout | Server-side product validation and shared pricing calculations in integer paise |
| Delivery | Vercel frontend, Render backend, GitHub Actions |
| Verification | Jest, MongoDB Memory Server and local Playwright browser checks |

### From the shopping bag to the artisan share

A ₹2,100 fruit set qualifies for free standard shipping. Applying the optional **HERITAGE10** code reduces the merchandise subtotal to ₹1,890, below the ₹2,000 threshold. Standard shipping adds ₹149, bringing the demo total to **₹2,039**. The simulated artisan share is ₹1,323, or 70% of discounted merchandise. Shipping is excluded from that calculation.

## ✦  Developer guide

<details>
<summary><strong>Run PARAMPARA locally</strong></summary>


Use Node.js 22 or 24 and npm. From a terminal in your projects directory, run

```sh
git clone https://github.com/ganiharpruthviraj-lgtm/Parampara-A-E-COM-WEBSITE.git
cd Parampara-A-E-COM-WEBSITE
npm ci
npm --prefix backend ci
npm run build:css
```

Create a private `backend/.env` using a local development database. Replace the placeholder with a unique random secret. Keep credentials out of Git.

```dotenv
NODE_ENV=development
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/parampara_dev
JWT_SECRET=replace_with_a_random_local_secret
ALLOWED_ORIGINS=http://localhost:5000
ENABLE_LIVE_PAYMENTS=false
```

Start MongoDB locally, then run

```sh
cd backend
npm start
```

Open [localhost:5000](http://localhost:5000). Google Sign-In requires a separately configured OAuth web client. An empty development database may need catalogue data for database-backed flows.

</details>

<details>
<summary><strong>Run the verification suite</strong></summary>


Run from the repository root with development dependencies installed.

```sh
npm run test:syntax
npm run test:assets
npm run test:html
npm --prefix backend test
```

The security update passed **214 tests across 23 Jest suites** in a clean local checkout. GitHub Actions also passed the backend jobs on Node 22 and 24. The production build uses `npm ci --omit=dev` inside `backend`. Development tooling has a separate dependency audit.

</details>

### Explore the code

- [Catalogue search](backend/services/catalogService.js) and [Mitra](backend/routes/chat.js)
- [Shipping and pricing](backend/services/shippingPolicy.js) and [order validation](backend/routes/orders.js)
- [Multilingual tests](backend/tests/multilingualSearch.test.js), [search integration tests](backend/tests/searchIntegrationVariantC.test.js) and [checkout tests](backend/tests/checkoutConsistency.test.js)

---

Built by [Pruthviraj Ganihar](https://github.com/ganiharpruthviraj-lgtm) · B.Tech Computer Science and Engineering, AI & Data Science
