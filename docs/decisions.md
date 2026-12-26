# Technical decisions

- **2026-12-24: Add the Australian example as a third tenant instead of replacing one.** Tenants are only rows and config, so it reuses the existing isolation, and a third company makes the cross-tenant test more convincing.
- **2026-12-24: Open the demo on the Australian tenant.** The demo is aimed at Australian businesses, and the other tenants stay one click away.
- **2026-12-24: Use an electrical contractor.** Field crews need procedures quickly while pay rates must stay private, which shows both halves of the product in one business.
- **2026-12-24: Test every scenario button.** The buttons are the first thing visitors try, so each one is checked for each tenant, language and role in the keyless mode.
- **2026-12-25: Show no contact details on the demo page, and no link to this repository.** Upwork does not allow contact details on [sites linked from a portfolio](https://support.upwork.com/hc/en-us/articles/360016144974-How-to-enhance-your-freelancer-profile), and the README here shows an email address.
- **2026-12-26: Block only commands aimed at the assistant itself.** The first patterns also blocked staff questions such as "Can I bypass the lock and tag rules?". Access is enforced in SQL, so a missed attempt leaks nothing, while a false alarm loses a real answer.
- **2026-12-26: Check each claim against its source in two steps.** A citation only proved that the passage exists. Figures are compared in code because that is exact and free; meaning is checked by a second model call, Groq first, so a different model than the writer normally does it.
- **2026-12-26: If the claim check is unavailable, show the answer with a "Not double-checked" label.** The free model tiers run out easily, and refusing every answer then would hide correct ones.
- **2026-12-26: Move the scenario buttons next to the question box after the first question.** The newest answer then has room at the top of the chat, and the next scenario stays one click away.
- **2026-12-26: Tell the model that the rule itself answers "can I skip this rule?".** Once the block was gone, the model still refused such questions because no passage talks about skipping, although staff need the rule most at that moment.
- **2026-12-26: Search by keyword when the question cannot be embedded.** The embedding model was the only part without a backup, so an empty free quota failed every question. Postgres full-text search needs no new service and uses the same access predicate. It misses synonyms, and so does quoting without a model, so a refusal in either case says that an answer may have been missed.
- **2026-12-26: Score answers with the vectors already stored.** Cited passages were embedded again for every answer; reusing them cuts the embedding calls per answer from three to two.
- **2026-12-26: Retry only on the last provider.** Switching to the other model is faster than waiting for a rate limit to pass.
- **2026-12-26: Show a fixed sentence when an answer is partial.** The model only sets a yes/no flag, because a free-text note about what is missing would be a claim without a source.
- **2026-12-26: Return no passages with a "not in the documents" refusal.** Five loosely related passages under a refusal looked like evidence.
- **2026-12-26: Name the demo after the offer and keep technical terms in one tab.** Business owners decide on the purchase, and engineers still find the SQL, scores and models under "Technical details".
