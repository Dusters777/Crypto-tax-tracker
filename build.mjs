import { build } from "esbuild"; import { readFileSync, writeFileSync } from "node:fs";
const js = (await build({ entryPoints: ["src/ui.js"], bundle: true, minify: true, format: "iife", target: "es2022", write: false, legalComments: "none" })).outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
await build({ entryPoints: ["src/irs.js"], bundle: true, minify: true, format: "iife", globalName: "IRS", target: "es2022", outfile: "docs/irs.js", legalComments: "none" });
const css = (await build({ stdin: { contents: readFileSync("src/style.css", "utf8"), loader: "css" }, minify: true, write: false })).outputFiles[0].text;
const font = "data:font/woff2;base64," + readFileSync("node_modules/@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2").toString("base64");
// the page may only talk to these places; anything else is blocked by the browser
const hosts = [...new Set([...js.matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]+)/g)].map((m) => m[1]))].filter((h) => /blockscout|optimism\.io|inkonchain|etherscan\.io$|deep-index\.moralis|mempool\.space|blockstream|helius-rpc|xrplcluster|horizon\.stellar|koios|statescan|constellationnetwork|llama\.fi/.test(h) && !/^(etherscan\.io|koios\.rest|optimistic.*)$/.test(h)).map((h) => "https://" + h).join(" ");
const page = readFileSync("src/index.html", "utf8"), fill = { HOSTS: hosts, CSS: css.replace("FONT", () => font), JS: js }, html = page.replace(/%%(HOSTS|CSS|JS)%%/g, (_, k) => fill[k]);
writeFileSync("docs/index.html", html); console.log("docs/index.html", Math.round(html.length / 1024) + " KB", hosts.split(" ").length + " allowed hosts");
