import test from "node:test"; import assert from "node:assert/strict";
import { readText, readWallets, walletCSV, when, num } from "../src/files.js";
const leg = (e) => `${e.out.map((x) => +x.q.toFixed(8) + " " + x.a).join("+")} > ${e.in.map((x) => +x.q.toFixed(8) + " " + x.a).join("+")}${e.fee ? " fee " + e.fee.q + " " + e.fee.a : ""}${e.label ? " [" + e.label + "]" : ""}`;
const read = (t) => { const r = readText(t); assert.equal(r.error, undefined); return r; };
test("Coinbase 2024 layout", () => {
  const r = read(`Transactions\nUser,Demo,abc\nID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes
a1,2025-01-10 10:00:00 UTC,Buy,BTC,0.1,USD,$90000.00,"$9,000.00","$9,100.00",$100.00,Bought 0.1 BTC for 9100 USD
a2,2025-02-10 10:00:00 UTC,Advanced Trade Sell,BTC,-0.05,USD,"$100,000.00","-$5,000.00","-$4,980.00",$20.00,Sold 0.05 BTC for 4980 USD on BTC-USD at 100000 USD/BTC
a3,2025-03-10 10:00:00 UTC,Convert,ETH,-0.5,USD,$2000.00,-$1000.00,-$990.00,$10.00,Converted 0.5 ETH to 990.5 USDC
a4,2025-04-10 10:00:00 UTC,Staking Income,ADA,3.5,USD,$0.70,$2.45,$2.45,$0.00,
a5,2025-05-10 10:00:00 UTC,Send,XRP,-100,USD,$2.20,-$220.00,-$220.00,$0.00,Sent 100 XRP to rabc
a6,2025-05-11 10:00:00 UTC,Deposit,USD,500,USD,$1.00,$500.00,$500.00,$0.00,
a7,2025-06-11 10:00:00 UTC,Advanced Trade Buy,DAG,1000,USD,$0.05,$50.00,$50.50,$0.50,Bought 1000 DAG for 50.5 USDC on DAG-USDC at 0.05 USDC/DAG`);
  assert.equal(r.source, "Coinbase"); assert.deepEqual(r.events.map(leg), ["9100 USD > 0.1 BTC", "0.05 BTC > 4980 USD", "0.5 ETH > 990.5 USDC", " > 3.5 ADA [reward]", "100 XRP > ", "50.5 USDC > 1000 DAG"]); assert.equal(r.events[2].usd, 990); assert.equal(r.events[3].in[0].usd, 2.45); assert.equal(r.skipped.Deposit, 1);
});
test("Coinbase 2021 and 2022 layouts", () => {
  assert.deepEqual(read(`Transactions\nUser,Demo\nTimestamp,Transaction Type,Asset,Quantity Transacted,USD Spot Price at Transaction,USD Subtotal,USD Total (inclusive of fees),USD Fees,Notes\n2021-01-05T18:07:47Z,Buy,BTC,0.01,31000.5,310.0,313.99,3.99,Bought\n2021-02-05T09:00:00Z,Coinbase Earn,GRT,10,0.85,8.5,8.5,0,Earn`).events.map(leg), ["313.99 USD > 0.01 BTC", " > 10 GRT [reward]"]);
  assert.deepEqual(read(`"You can use this transaction report"\n\nTimestamp,Transaction Type,Asset,Quantity Transacted,Spot Price Currency,Spot Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes\n2022-04-02T11:30:00Z,Convert,ETH,0.1,USD,3400,340,340,5,"Converted 0.1 ETH to 1,234.5 DOGE"`).events.map(leg), ["0.1 ETH > 1234.5 DOGE"]);
});
test("Kraken ledgers", () => {
  const r = read(`"txid","refid","time","type","subtype","aclass","asset","wallet","amount","fee","balance"
"","D0","2025-01-01 00:00:00","deposit","","currency","XXRP","spot / main",100,0,""
"L1","D1","2025-01-01 00:00:05","deposit","","currency","XXRP","spot / main",100,0,100
"L2","T1","2025-01-02 00:00:00","trade","tradespot","currency","XXRP","spot / main",-50,0,50
"L3","T1","2025-01-02 00:00:00","trade","tradespot","currency","ZUSD","spot / main",120,0.31,119.69
"L4","S1","2025-01-03 00:00:00","earn","reward","currency","DOT28.S","earn / bonded",0.5,0.1,0.4
"L5","S2","2025-01-03 00:00:00","earn","allocation","currency","DOT","earn / bonded",-5,0,0
"L6","W1","2025-01-04 00:00:00","withdrawal","","currency","XXBT","spot / main",-0.1,0.0001,0
"L7","T2","2025-01-05 00:00:00","spend","","currency","ZUSD","spot / main",-100,1.5,0
"L8","T2","2025-01-05 00:00:00","receive","","currency","XBT","spot / main",0.001,0,0`);
  assert.deepEqual(r.events.map(leg), [" > 100 XRP", "50 XRP > 119.69 USD", " > 0.4 DOT [reward]", "0.1 BTC >  fee 0.0001 BTC", "101.5 USD > 0.001 BTC"]);
  assert.match(readText("txid,ordertxid,pair,time,type,ordertype,price,cost,fee,vol,margin,misc,ledgers\na,b,c,d,e,f,1,1,1,1,1,1,1").error, /Ledgers/);
});
test("Binance.com groups one trade into one swap", () => {
  const r = read(`User_ID,UTC_Time,Account,Operation,Coin,Change,Remark
1,2025-03-01 10:00:00,Spot,Transaction Buy,XCN,1000,""
1,2025-03-01 10:00:00,Spot,Transaction Spend,USDT,-20,""
1,2025-03-01 10:00:00,Spot,Transaction Fee,BNB,-0.00003,""
1,2025-03-02 10:00:00,Earn,Simple Earn Flexible Interest,USDT,0.01,""
1,2025-03-02 11:00:00,Spot,Simple Earn Flexible Subscription,USDT,-10,""
1,2025-03-03 11:00:00,Spot,Withdraw,XCN,-500,"Withdraw fee is included"`);
  assert.deepEqual(r.events.map(leg), ["20 USDT+0.00003 BNB > 1000 XCN", " > 0.01 USDT [reward]", "500 XCN > "]); assert.equal(r.skipped["Moves inside Binance"], 1);
});
test("Binance.US, Exodus, Trezor and the blank form", () => {
  assert.deepEqual(read(`User_Id,Time,Category,Operation,Order_Id,Transaction_Id,Primary_Asset,Realized_Amount_For_Primary_Asset,Realized_Amount_For_Primary_Asset_In_USD_Value,Base_Asset,Realized_Amount_For_Base_Asset,Realized_Amount_For_Base_Asset_In_USD_Value,Quote_Asset,Realized_Amount_For_Quote_Asset,Realized_Amount_For_Quote_Asset_In_USD_Value,Fee_Asset,Realized_Amount_For_Fee_Asset,Realized_Amount_For_Fee_Asset_In_USD_Value,Payment_Method,Withdrawal_Method,Additional_Note
1,2025-01-01 00:00:00.123,Spot Trading,Buy,1,2,,,,ADA,100,80,USD,80,80,BNB,0.001,0.6,Wallet,,
1,2025-01-02 00:00:00,Withdrawal,Crypto Withdrawal,1,0xabc,ADA,50,40,,,,,,,ADA,1,0.8,,,
1,2025-01-03 00:00:00,Distribution,Staking Rewards,1,2,ADA,0.5,0.4,,,,,,,,,,,,`).events.map(leg), ["80 USD+0.001 BNB > 100 ADA", "50 ADA >  fee 1 ADA", " > 0.5 ADA [reward]"]);
  const e = read(`ACCOUNT,DATE,TYPE,FROMPORTFOLIO,TOPORTFOLIO,OUTAMOUNT,OUTCURRENCY,FEEAMOUNT,FEECURRENCY,FROMADDRESS,TOADDRESS,OUTTXID,OUTTXURL,INAMOUNT,INCURRENCY,INTXID,INTXURL,ORDERID,PERSONALNOTE\nexodus_0,2025-03-01T10:00:00.000Z,exchange,exodus_0,exodus_0,-100,XRP,-0.1,XRP,,,AAA,,0.05,ETH,BBB,,1,\nexodus_0,2025-03-02T10:00:00.000Z,deposit,,exodus_0,,,,,,,,,20,XLM,CCC,,,`);
  assert.deepEqual(e.events.map(leg), ["100 XRP > 0.05 ETH fee 0.1 XRP", " > 20 XLM"]); assert.equal(e.events[0].hashIn, "BBB");
  assert.deepEqual(read(`Timestamp;Date;Time;Type;Transaction ID;Fee;Fee unit;Address;Label;Amount;Amount unit;Fiat (USD);Other\n1741000000;3/3/2025;11:06;SENT;ff00;0.00001;BTC;bc1q;;0.02;BTC;1800;\n1740000000;2/19/2025;1:06;RECV;ee00;;;bc1q;;0.05;BTC;4800;`).events.map(leg), [" > 0.05 BTC", "0.02 BTC >  fee 0.00001 BTC"]);
  assert.deepEqual(read(`Date (UTC),Sent amount,Sent coin,Received amount,Received coin,Fee amount,Fee coin,Value in USD,Label,Note,Transaction ID\n2025-05-05 10:00,10,XLM,3,XRP,,,,,,\n2025-05-06 10:00,,,2,DOT,,,8.5,reward,,`).events.map(leg), ["10 XLM > 3 XRP", " > 2 DOT [reward]"]);
});
test("Reading the same file twice gives the same ids, and true repeats are kept", () => {
  const f = `Date,Sent amount,Sent coin,Received amount,Received coin\n2025-05-05 10:00,10,XLM,3,XRP\n2025-05-05 10:00,10,XLM,3,XRP`; const a = read(f).events.map((e) => e.id); assert.deepEqual(a, read(f).events.map((e) => e.id)); assert.equal(new Set(a).size, 2);
});
test("Wallet list goes out and comes back", () => {
  const w = [{ name: 'Cold, "main"', chain: "bitcoin", address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" }, { name: "MM", chain: "base", address: "0xd8da6bf26964af9d7eed9e03e53415d37aa96045" }, { name: "MM", chain: "xdc", address: "0xd8da6bf26964af9d7eed9e03e53415d37aa96045" }], r = readWallets(walletCSV(w)); assert.deepEqual(r.list.map((x) => ({ name: x.name, chain: x.chains.join(), address: x.address })), w);
  assert.ok(readWallets("Name,Network,Address\nx,Bitcoin,abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about").secret);
});
test("Dates and numbers", () => { assert.equal(when("2025-01-01 00:00:00"), 1735689600); assert.equal(when("1/1/2025 0:00"), 1735689600); assert.equal(num("-$1,234.50"), -1234.5); assert.ok(isNaN(num(""))); assert.ok(isNaN(when("soon"))); });
