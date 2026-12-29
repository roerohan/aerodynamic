# How aerodynamic is your profile picture?

A wind tunnel for X profile pictures. The fluid simulation, the cut-out of flat backgrounds and the smoke are written in [Blood](https://blood-lang.org) (`engine/`), compiled to one `.wasm` with no imports. The page and the Cloudflare Worker run the same file. The simulation runs only in the browser, because it takes a Worker 25 to 48 seconds. The page sends the Worker a snapshot of the wind to draw the share card from, and the drag in the link sets the score on it.

## Run it

```sh
npm install
npm run dev          # http://localhost:8799, uses your real Cloudflare Images quota
npm test             # engine checks
npm run test:browser # needs the dev server and Chrome
```

`npm run build` rebuilds the engine. It needs Blood 0.0.25 and `brew install llvm lld`. Run `node test/lettering.mjs` after changing a verdict.

## Deploy

```sh
npx wrangler r2 bucket create aerodynamic
npm run deploy
```

Cutting out pictures and drawing share cards take seconds of CPU, so this needs the Workers Paid plan. Cloudflare Images sharpens pictures and removes backgrounds. Each new picture uses two transformations (a few more if a step fails), so the 5,000 free ones cover about 2,500 new pictures a month. After that it is $0.50 per 1,000 transformations on Images Paid. On the free plan, new X pictures and most uploads stop working at the limit.

Usernames are looked up from the visitor's browser with unavatar.io, which allows 25 a day per address and asks for the credit in the footer.
