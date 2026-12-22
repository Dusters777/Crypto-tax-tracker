# Crypto tax tracker

Reads public wallet addresses and exchange files, matches swaps and moves between your own wallets, and fills in Form 8949 and Schedule D for a tax year.

**Open the app:** https://dusters777.github.io/Crypto-tax-tracker/

Everything runs in your browser. Your addresses, transactions and keys are never saved to this repository.

- `docs/` is the published site. `docs/forms/` holds the blank IRS forms.
- A weekly GitHub job looks on irs.gov for new forms and adds them. If a form's layout changes, the app won't fill it in until its layout has been checked.
- `npm install`, `npm test`, `npm run build` to change it.

Results are estimates to help you prepare your return, not tax advice.
