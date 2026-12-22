// Coins the app knows by name. "p" is the id used to look up past dollar prices.
const K = (s) => Object.fromEntries(s.trim().split("\n").map((l) => { const [sym, p, ...n] = l.trim().split(/\s+/); return [sym, { sym, name: n.join(" "), p: "coingecko:" + p }]; }));
export const COINS = K(`
BTC bitcoin Bitcoin
ETH ethereum Ether
XRP ripple XRP
XLM stellar Stellar
ADA cardano Cardano
DOT polkadot Polkadot
XDC xdce-crowd-sale XDC Network
BNB binancecoin BNB
DAG constellation-labs Constellation
XCN chain-2 Onyxcoin
USDC usd-coin USD Coin
USDT tether Tether
DAI dai Dai
SOL solana Solana
LTC litecoin Litecoin
DOGE dogecoin Dogecoin
LINK chainlink Chainlink
POL polygon-ecosystem-token Polygon
MATIC matic-network Polygon (old)
AVAX avalanche-2 Avalanche
ATOM cosmos Cosmos
ALGO algorand Algorand
HBAR hedera-hashgraph Hedera
TRX tron TRON
SHIB shiba-inu Shiba Inu
UNI uniswap Uniswap
AAVE aave Aave
ARB arbitrum Arbitrum
OP optimism Optimism
BCH bitcoin-cash Bitcoin Cash
ETC ethereum-classic Ethereum Classic
XTZ tezos Tezos
FIL filecoin Filecoin
NEAR near NEAR
FLR flare-networks Flare
SGB songbird Songbird
QNT quant-network Quant
ONDO ondo-finance Ondo
PEPE pepe Pepe
WBTC wrapped-bitcoin Wrapped Bitcoin
CBBTC coinbase-wrapped-btc Coinbase Wrapped BTC
STETH staked-ether Lido Staked Ether
BUSD binance-usd Binance USD
FET fetch-ai Artificial Superintelligence Alliance
RENDER render-token Render
SUI sui Sui
APT aptos Aptos
ICP internet-computer Internet Computer
VET vechain VeChain
GRT the-graph The Graph
CRO crypto-com-chain Cronos
TAO bittensor Bittensor
INJ injective-protocol Injective
KAS kaspa Kaspa
MKR maker Maker
CRV curve-dao-token Curve
COMP compound-governance-token Compound
SAND the-sandbox The Sandbox
MANA decentraland Decentraland
APE apecoin ApeCoin
LDO lido-dao Lido DAO
RUNE thorchain THORChain
DASH dash Dash
ZEC zcash Zcash
XMR monero Monero
EOS eos EOS
KSM kusama Kusama
RLUSD ripple-usd Ripple USD
PYUSD paypal-usd PayPal USD
EURC euro-coin EURC
`);
export const STABLE = new Set(["USDC", "USDT", "DAI", "BUSD", "RLUSD", "PYUSD"]);
export const MAJOR = new Set(["BTC", "ETH", "BNB", "XRP", "XLM", "ADA", "SOL", "DOT", "XDC", "LTC", "LINK", "POL", "WBTC", "CBBTC", "STETH", ...STABLE]);
export const FIAT = new Set(["USD", "EUR", "GBP", "CAD", "AUD", "CHF", "JPY"]);
// Wrapped ether is treated as ether: wrapping it changes nothing you own.
const C = {
  ethereum: { "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": "ETH", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": "USDC", "0xdac17f958d2ee523a2206206994597c13d831ec7": "USDT", "0x6b175474e89094c44da98b954eedeac495271d0f": "DAI",
    "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599": "WBTC", "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": "CBBTC", "0x514910771af9ca656af840dff83e8264ecf986ca": "LINK", "0xa2cd3d43c775978a96bdbf12d733d5a1ed94fb18": "XCN",
    "0x2e3cfe45e3ee7c017277f22e35d2f29edc99d570": "DAG", "0x8292bb45bf1ee4d140127049757c2e0ff06317ed": "RLUSD", "0xae7ab96520de3a18e5e111b5eaab095312d7fe84": "STETH", "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984": "UNI", "0x455e53cbb86018ac2b8092fdcd39d8444affc3f6": "POL", "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce": "SHIB", "0x6982508145454ce325ddbe47a25d4ec3d2311933": "PEPE", "0x4a220e6096b25eadb88358cb44068a3248254675": "QNT" },
  base: { "0x4200000000000000000000000000000000000006": "ETH", "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": "USDC", "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2": "USDT", "0x50c5725949a6f0c72e6c4a641f24049a917db0cb": "DAI", "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": "CBBTC",
    "0xecff4d80f54cf55c626e52f304a8891645961e72": "DAG", "0x74299a718b2c44483a27325d7725f0b2646de3b1": "DAG", "0x9c632e6aaa3ea73f91554f8a3cb2ed2f29605e0c": "XCN" },
  arbitrum: { "0x82af49447d8a07e3bd95bd0d56f35241523fbab1": "ETH", "0xaf88d065e77c8cc2239327c5edb3a432268e5831": "USDC", "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9": "USDT", "0x912ce59144191c1204e64559fe8253a0e49e6548": "ARB" },
  optimism: { "0x4200000000000000000000000000000000000006": "ETH", "0x0b2c639c533813f4aa9d7837caf62653d097ff85": "USDC", "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58": "USDT", "0x4200000000000000000000000000000000000042": "OP" },
  polygon: { "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270": "POL", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359": "USDC", "0xc2132d05d31c914a87c6611c10748aeb04b58e8f": "USDT", "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619": "ETH" },
  ink: { "0x4200000000000000000000000000000000000006": "ETH" },
  bsc: { "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c": "BNB", "0x55d398326f99059ff775485246999027b3197955": "USDT", "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d": "USDC", "0xe9e7cea3dedca5984780bafc599bd69add087d56": "BUSD", "0x7324c7c0d95cebc73eea7e85cbaac0dbdf88a05b": "XCN", "0x2170ed0880ac9a755fd29b2688956bd959f933f8": "ETH", "0x3ee2200efb3400fabb9aacf31297cbdd1d435d47": "ADA", "0x1d2f0da169ceb9fc7b3144628db156f3f6c60dbe": "XRP", "0x7083609fce4d1d8dc0c979aab8c869ea2c873402": "DOT" },
  xdc: { "0x951857744785e80e2de051c32ee7b25f9c458c42": "XDC" },
};
const LURE = /(https?:|www\.|t\.me|\.(com|org|net|io|xyz|app|fi|gift|site|top|vip|cc)\b|claim|airdrop|visit|reward[s]? at|voucher|giveaway)/i;
export const looksSpam = (sym, name) => LURE.test(sym || "") || LURE.test(name || "");
// Every coin gets one id. Known coins use their symbol, whatever network they are on; anything else keeps its network and contract.
export function tokenId(reg, chain, contract, sym, name) {
  const c = (contract || "").toLowerCase(), known = C[chain]?.[c];
  if (known) return known;
  const id = `${(sym || "?").slice(0, 24)}@${chain}:${c}`;
  if (!reg[id]) reg[id] = { sym: (sym || "?").slice(0, 24), name: (name || sym || "?").slice(0, 60), p: chain === "xrpl" || chain === "stellar" || chain === "cardano" ? null : `${chain}:${c}`, chain, contract: c, ...(looksSpam(sym, name) ? { spam: 1 } : {}) };
  return id;
}
export const FILE_SYM = { XBT: "BTC", XXBT: "BTC", XETH: "ETH", ETH2: "ETH", WETH: "ETH", XXRP: "XRP", XXLM: "XLM", XXDG: "DOGE", XDG: "DOGE", XLTC: "LTC", XETC: "ETC", XXMR: "XMR", XZEC: "ZEC", XREP: "REP", ZUSD: "USD", ZEUR: "EUR", ZGBP: "GBP", ZCAD: "CAD", ZAUD: "AUD", ZJPY: "JPY", CBETH: "CBETH", RNDR: "RENDER", CGLD: "CELO" };
export const symId = (s) => { const u = String(s || "").trim().toUpperCase(); return FILE_SYM[u] || u; };
export const coin = (reg, id) => COINS[id] || reg[id] || { sym: id, name: id, p: null };
