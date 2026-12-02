# Recherche concurrence / paysage (01/12/2026)

- Soumissions existantes : non publiques (24 au 01/12), visibles seulement après le 15/12.
- pm-AMM (PREDICT) : live devnet + mainnet. Program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, npm `@pm-amm/sdk`, faucet mock-USDC devnet. Résolution = autorité centralisée unique ; « oracle/dispute » listé comme problème ouvert.
- Perps : Jupiter leader ; Phoenix live (mobile, Rise SDK TS/Rust, intégré Solflare) sans devnet confirmé ; Pacifica ; Drift affaibli (hack avril 2026).
- Douleurs documentées : (1) confiance dans la résolution des marchés (arbitrages Polymarket/UMA, conflits d'intérêts des votants) ; (2) dérive silencieuse vers la liquidation sur perps (borrow fees Jupiter) ; (3) liquidité fragmentée.
- Gagnants passés : récompensent un utilisateur précis + nouveau design de marché/produit, exécution soignée. Saturé : agrégateurs, trading en groupe/chat, agents IA de trading, marchés sur mots/news.

## Idées classées
1. **Verdict** — tribunal de litiges pour marchés pm-AMM : proposition d'issue avec caution, contestation avec caution, jury d'humains uniques (World ID), exclusion des détenteurs de positions ; le verdict appelle `resolve` de pm-AMM (autorité = PDA). Risque : vérif World ID on-chain → fallback attestation off-chain signée.
2. **Liq Radar** — gardien de liquidation perps multi-venues (lecture mainnet read-only) + keeper devnet. Risque faible, nouveauté moindre.
3. **OddsPerps** — perps à levier sur la proba YES d'un marché pm-AMM. Plafond haut, risque élevé.
