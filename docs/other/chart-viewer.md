# View daily chart quotes in a browser

Use the default array response from `chart()` to make a local snapshot. The
request runs in Node.js. The browser only reads the exported OHLCV data. Use a
new directory outside the checkout with Node.js 22.12+.

```sh
npm init -y
npm install vite@6 yahoo-finance2@4 https://github.com/OpenByteInc/dinger-charts/releases/download/v0.1.0/dinger-charts-0.1.0.tgz
```

## Export complete quote rows

Save as `export.mjs`. Run `node export.mjs` to create or replace `quotes.json`
in the same directory.

```js
import { writeFile } from "node:fs/promises";
import YahooFinance from "yahoo-finance2";

const yahooFinance = new YahooFinance();
const { meta, quotes } = await yahooFinance.chart("AAPL", {
  period1: "2024-01-01",
  period2: "2024-04-01",
  interval: "1d",
});

const bars = [];
for (const { date, open, high, low, close, volume } of quotes) {
  const timestamp = date.getTime();
  if (![timestamp, open, high, low, close, volume].every(Number.isFinite)) {
    continue;
  }
  bars.push({ timestamp, open, high, low, close, volume });
}
if (!bars.length) throw new Error("No complete daily quotes");

const snapshot = {
  symbol: meta.symbol,
  currency: meta.currency,
  skipped: quotes.length - bars.length,
  bars,
};
await writeFile(
  new URL("./quotes.json", import.meta.url),
  JSON.stringify(snapshot),
);
```

The quote's `date` is a JavaScript `Date`. Calling `getTime()` before
serialization preserves the instant in milliseconds. A missing volume skips the
row, while a reported zero stays zero. Keep `close` alongside `open`, `high` and
`low`. Substituting only `adjclose` can put prices in the same row on different
scales.

## Display the snapshot

Save as `index.html`, run `npx vite` and open the local URL in a WebGL 2
browser.

```html
<!doctype html>
<html lang="en">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Daily chart quotes</title>
  <p id="summary"></p>
  <div id="chart" style="height: 65vh; min-height: 340px"></div>
  <script type="module">
  import { createDingerChart } from "dinger-charts";
  import "dinger-charts/style.css";
  import snapshot from "./quotes.json";

  const { symbol, bars, currency, skipped } = snapshot;
  document.querySelector("#summary").textContent = symbol + " · " + bars.length +
    " daily bars · " + skipped + " skipped";
  const chart = createDingerChart(document.querySelector("#chart"), {
    view: "heatmap",
    priceUnit: currency,
    timeZone: "UTC",
    observations: false,
  });
  chart.setData(bars).fitContent();
  </script>
</html>
```

Dinger Charts estimates volume at price from each daily range. The original
quotes provide a total for each day, without individual trade prices.
