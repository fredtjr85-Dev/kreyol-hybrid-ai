# BAZ lexicon datasets — honest status (2026-12-31)

NOT merged yet (huge datasets; do not claim otherwise):
- UD_Haitian_Creole-Adolphe (Universal Dependencies, CC BY-SA) — pending import.
- cmudict (ARPAbet) — pending; unknown-foreign-word conversion is rule/lexicon
  based today, not full cmudict-backed.
- Lexique383 (French IPA) — pending.
- ht.wiktionary.org / Kaikki.org JSONL — pending.

Shipped now: 15-region diaspora lexicon (<=200 active terms, worker
REGION_LEXICON), dual offline/online normalizer with spec places/loanwords,
address/compass/ZIP handling. Next step: offline ETL -> compact JSON packs
with license attribution, then contract vectors per dataset.
