# Verdict — design (v0, 02/12/2026)

**Pitch :** des marchés de prédiction dont on peut faire confiance au résultat. Verdict remplace « l'admin qui décide » par une résolution optimiste avec caution, et en cas de litige un jury d'humains uniques (World ID) dont les détenteurs de positions sont exclus. Construit sur le pm-AMM de PREDICT (devnet).

## Pourquoi
- Résolution = douleur n°1 des marchés de prédiction (litiges Polymarket/UMA, votants en conflit d'intérêts).
- pm-AMM : résolution par une autorité unique, « oracle/dispute » listé comme problème ouvert par l'équipe.
- Solana : cautions, votes et paiements on-chain quasi gratuits ; CPI direct dans pm-AMM.

## Flux
1. **Créer** : l'utilisateur crée un marché via Verdict. Verdict fait un CPI `initialize_market` pm-AMM avec comme `authority` le PDA `["authority"]` (PDA sans données, financé en SOL, pour pouvoir payer le rent).
2. **Trader** : directement sur pm-AMM (SDK `@pm-amm/sdk`).
3. **Proposer** (après `end_ts`) : n'importe qui propose YES/NO en déposant une caution (mUSDC). Fenêtre de contestation (liveness).
4. **Pas de contestation** → `finalize` : CPI `resolve_market`, caution rendue.
5. **Contestation** : caution égale → litige, fenêtre de vote.
6. **Vote** : jurés enregistrés (World ID, 1 humain = 1 juré). Un juré qui détient des tokens YES/NO du marché (ATA passées en compte) ne peut pas voter.
7. **Finalisation du litige** : majorité → CPI `resolve_market`. Caution du perdant → gagnant + jurés de la majorité.

## Composants
- `programs/verdict` (Anchor 1.x) : Config, MarketMeta, Proposal/Dispute, Juror (PDA par nullifier World ID), Vote.
- `app/` : Next.js + wallet adapter (web3.js v1, imposé par le SDK pm-AMM) ; pages marchés, marché (trade + timeline de résolution), jurés.
- API `app/api/worldid` : vérifie la preuve World ID (API cloud) et co-signe `register_juror` avec la clé « attester » (côté serveur).
- RPC : OrbitFlare devnet (proxy serveur pour la clé), fallback RPC public.

## Hypothèses à vérifier tôt
- pm-AMM `resolve_market` exige signer == market.authority et `end_ts` dépassé.
- `initialize_market` via CPI avec un PDA payeur (system-owned, sans données).
- World ID : app staging + simulateur pour la démo ; vérification off-chain + attestation co-signée (pas de vérif ZK on-chain).

## Limites assumées (à dire dans le README)
- Exclusion des détenteurs vérifiée sur les ATA du wallet du juré seulement (World ID empêche le multi-jurés, pas les positions sur un autre wallet).
- Attester World ID centralisé (clé serveur) pour la v1.
