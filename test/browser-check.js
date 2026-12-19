"use strict";

var http = require("http");
var fs = require("fs");
var path = require("path");
var { spawn } = require("child_process");

var root = path.join(__dirname, "..");
var port = 8765;

function contentType(file) {
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".json")) return "application/json; charset=utf-8";
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  return "application/octet-stream";
}

var server = http.createServer(function (req, res) {
  var url = req.url.split("?")[0];
  if (url === "/") url = "/index.html";
  var file = path.normalize(path.join(root, url));
  if (!file.startsWith(root)) {
    res.writeHead(403);
    res.end("no");
    return;
  }
  fs.readFile(file, function (err, buf) {
    if (err) {
      res.writeHead(404);
      res.end("missing");
      return;
    }
    res.writeHead(200, { "Content-Type": contentType(file) });
    res.end(buf);
  });
});

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function cdp(ws, method, params, session) {
  var id = cdp.next = (cdp.next || 0) + 1;
  var msg = { id: id, method: method, params: params || {} };
  if (session) msg.sessionId = session;
  ws.send(JSON.stringify(msg));
  return new Promise(function (resolve, reject) {
    function onMessage(event) {
      var raw = typeof event.data === "string" ? event.data : event.data.toString();
      var data = JSON.parse(raw);
      if (data.id !== id) return;
      ws.removeEventListener("message", onMessage);
      if (data.error) reject(new Error(method + " " + JSON.stringify(data.error)));
      else resolve(data.result || {});
    }
    ws.addEventListener("message", onMessage);
  });
}

async function main() {
  await new Promise(function (resolve) { server.listen(port, "127.0.0.1", resolve); });
  var chrome = spawn("google-chrome", [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--remote-debugging-port=9222",
    "--user-data-dir=/tmp/chrome-yufuin",
    "about:blank"
  ], { stdio: "ignore" });
  var browserWs;
  for (var i = 0; i < 40; i++) {
    try {
      var res = await fetch("http://127.0.0.1:9222/json/version");
      var info = await res.json();
      browserWs = info.webSocketDebuggerUrl;
      break;
    } catch (e) {
      await sleep(250);
    }
  }
  if (!browserWs) throw new Error("chrome did not start");
  var ws = new WebSocket(browserWs);
  await new Promise(function (resolve, reject) {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  var created = await cdp(ws, "Target.createTarget", { url: "about:blank" });
  var attached = await cdp(ws, "Target.attachToTarget", { targetId: created.targetId, flatten: true });
  var session = attached.sessionId;
  await cdp(ws, "Page.enable", {}, session);
  await cdp(ws, "Runtime.enable", {}, session);

  async function open(url) {
    await cdp(ws, "Page.navigate", { url: url }, session);
    await sleep(900);
    var expr = await cdp(ws, "Runtime.evaluate", {
      expression: "document.body ? document.body.innerText : ''",
      returnByValue: true
    }, session);
    return expr.result.value || "";
  }

  async function evalIn(expression) {
    var out = await cdp(ws, "Runtime.evaluate", {
      expression: expression,
      returnByValue: true
    }, session);
    if (out.exceptionDetails) throw new Error(JSON.stringify(out.exceptionDetails));
    return out.result.value;
  }

  var failures = [];
  function check(name, ok, detail) {
    if (!ok) failures.push(name + (detail ? ": " + detail : ""));
    else console.log("ok", name);
  }

  var todayText = await open("http://127.0.0.1:" + port + "/?date=2026-11-07");
  check("disruption heading", todayText.indexOf("由布院に関係する運休・遅延のお知らせ") !== -1);
  check("not realtime", todayText.indexOf("リアルタイムの運行情報ではありません") !== -1);
  check("yufurin suspension", todayText.indexOf("全便運休") !== -1);
  check("checked window", todayText.indexOf("2026-12-16 06:42–06:45 JST") !== -1);
  var nov7panel = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec7 rain not current on other dates", nov7panel.indexOf("3784") !== -1 && nov7panel.indexOf("404") !== -1 && nov7panel.indexOf("始発から運行見合わせ") === -1, nov7panel);
  check("dec5 caution is not a suspension", todayText.indexOf("3841") !== -1 && todayText.indexOf("公式PDFの時刻変更や運休ではなく") !== -1);
  check("no normal claim", todayText.indexOf("平常運転") === -1);
  check("selected date", todayText.indexOf("表示日 2026年11月7日（土）") !== -1);
  var yufurinRow = await evalIn("document.querySelector('#chrono-body tr.rte-yufurin') && document.querySelector('#chrono-body tr.rte-yufurin').innerText");
  check("yufurin row kept", yufurinRow && yufurinRow.indexOf("運休") !== -1 && yufurinRow.indexOf("ゆふりん") !== -1, yufurinRow);
  var ink = await evalIn("(function(){var td=document.querySelector('#chrono-body tr.rte-yufurin td'); var s=getComputedStyle(td); return s.color+' '+s.backgroundColor;})()");
  check("yufurin text not white", ink && ink.indexOf("rgb(255, 255, 255)") !== 0, ink);

  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var jrText = await evalIn("document.getElementById('panel-jr').innerText");
  check("jr panel shown", (await evalIn("document.getElementById('panel-jr').hidden")) === false);
  check("aru both directions listed", jrText.indexOf("或る列車 午前便") !== -1 && jrText.indexOf("14:08頃") !== -1);
  check("mori3 today", jrText.indexOf("ゆふいんの森3号") !== -1 && jrText.indexOf("12:27") !== -1);
  check("kanpachi unknown", jrText.indexOf("かんぱち") !== -1 && jrText.indexOf("未確認") !== -1);
  check("premium unknown time", jrText.indexOf("プレミアム") !== -1 && jrText.indexOf("時刻未確認") !== -1);
  check("bus panel hidden on jr", (await evalIn("document.getElementById('panel-bus').hidden")) === true);

  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var depText = await evalIn("document.getElementById('panel-jr-dep').innerText");
  check("aru departure", depText.indexOf("或る列車 午後便") !== -1 && depText.indexOf("15:00頃") !== -1);
  check("ichiroku departure", depText.indexOf("いちろく") !== -1 && depText.indexOf("12:27") !== -1);
  check("disruption still visible", (await evalIn("document.getElementById('disruption-panel').innerText")).indexOf("ゆふりん") !== -1);

  await open("http://127.0.0.1:" + port + "/?date=2026-11-15#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  var nov15aruAm = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr, #jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("nov15 aru morning scheduled", nov15aruAm.indexOf("或る列車 午前便") !== -1 && nov15aruAm.indexOf("運転予定") !== -1, nov15aruAm);
  var nov15kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr, #jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("nov15 kanpachi not scheduled", nov15kan.indexOf("かんぱち") !== -1 && nov15kan.indexOf("運転設定なし") !== -1 && nov15kan.indexOf("運転予定") === -1, nov15kan);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var nov15dep = await evalIn("document.getElementById('panel-jr-dep').innerText");
  var nov15aruPm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-chrono-body tr, #jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  var nov15ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-chrono-body tr, #jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("nov15 aru afternoon scheduled", nov15aruPm.indexOf("或る列車 午後便") !== -1 && nov15aruPm.indexOf("運転予定") !== -1, nov15aruPm);
  check("nov15 ichiroku scheduled", nov15ichi.indexOf("いちろく") !== -1 && nov15ichi.indexOf("運転予定") !== -1, nov15ichi);
  check("nov15 departure panel", nov15dep.indexOf("或る列車 午後便") !== -1 && nov15dep.indexOf("いちろく") !== -1);

  await open("http://127.0.0.1:" + port + "/?date=2026-11-30#jr-limited");
  await evalIn("document.getElementById('tab-jr').click()");
  var sub = await evalIn("document.getElementById('panel-jr').innerText");
  check("nov30 yufu73", sub.indexOf("ゆふ73号") !== -1 && sub.indexOf("12:27") !== -1);
  check("nov30 mori3 inactive label", sub.indexOf("ゆふいんの森3号") !== -1 && sub.indexOf("運転設定なし") !== -1);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-05#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  var restored = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('12:27')===0 || tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.cells[2].innerText;}).join('|')");
  check("dec5 mori restored", restored.indexOf("ゆふいんの森3号") !== -1 && restored.indexOf("ゆふ73号") === -1, restored);

  await open("http://127.0.0.1:" + port + "/?date=2026-11-28#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  var charter = await evalIn("document.getElementById('panel-jr').innerText");
  check("nov28 charter", charter.indexOf("14:58頃") !== -1 && charter.indexOf("QUALITA") !== -1);

  await open("http://127.0.0.1:" + port + "/?date=2026-11-27#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  var not27 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('QUALITA')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("nov27 charter not active", not27.indexOf("運転設定なし") !== -1 && not27.indexOf("運転予定") === -1, not27);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-15#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  var dec15 = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('由布院コース')!==-1 && tr.innerText.indexOf('QUALITA')===-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec15 tour kept", dec15.indexOf("由布院コース") !== -1 && dec15.indexOf("時刻未確認") !== -1, dec15);
  check("dec15 no invented time", dec15.indexOf("14:58") === -1, dec15);

  await open("http://127.0.0.1:" + port + "/?date=2027-03-01#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  var march = await evalIn("document.getElementById('panel-jr').innerText");
  check("march unknown", march.indexOf("未確認") !== -1 && march.indexOf("2027年3月1日以降") !== -1);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-03");
  var dec3 = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec3 inspection not current", dec3.indexOf("今の告知から外し") !== -1 && dec3.indexOf("定期点検のため終日") === -1, dec3);
  check("dec3 yufurin still applies", dec3.indexOf("全便運休") !== -1 && dec3.indexOf("表示日にはこの告知がかかっています") !== -1);
  check("dec3 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月3日（木）") !== -1);
  var yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("yunokaze suspended row", yuno.indexOf("運休") !== -1, yuno);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec3 yufu73 only at 12:27", slot.indexOf("特急ゆふ73号") !== -1 && slot.indexOf("運転予定") !== -1 && slot.split("12:27\t").length === 2, slot);
  var dec3jr = await evalIn("document.getElementById('panel-jr').innerText");
  check("dec3 mori3 kept as not scheduled", dec3jr.indexOf("ゆふいんの森3号") !== -1 && dec3jr.indexOf("運転設定なし") !== -1);
  var dec3aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec3 aru unconfirmed", dec3aru.indexOf("未確認") !== -1 && dec3aru.indexOf("運休の証明ではなく") !== -1 && dec3aru.indexOf("運転設定なし") === -1, dec3aru);
  var dec3kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec3 kanpachi scheduled from calendar", dec3kan.indexOf("かんぱち") !== -1 && dec3kan.indexOf("運転予定") !== -1 && dec3kan.indexOf("運転設定なし") === -1, dec3kan);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-04");
  check("dec4 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月4日（金）") !== -1);
  var dec4 = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec4 inspection removed", dec4.indexOf("今の告知から外し") !== -1 && dec4.indexOf("定期点検のため終日") === -1, dec4);
  check("dec4 yufurin still", dec4.indexOf("全便運休") !== -1);
  var yuno4 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec4 yunokaze running", yuno4.indexOf("ゆのかぜ") !== -1 && yuno4.indexOf("運休") === -1, yuno4);
  var late36 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('19:11')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("weekday hides weekend 19:11", late36 === "", late36);
  await evalIn("document.querySelector('#day-seg button[data-value=\"weekend\"]').click()");
  await sleep(50);
  var we36 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('19:11')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("weekend 19:11 arrival", we36.indexOf("19:11") !== -1 && we36.indexOf("36") !== -1, we36);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot4 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec4 yufu73 only at 12:27", slot4.indexOf("特急ゆふ73号") !== -1 && slot4.indexOf("運転予定") !== -1 && slot4.split("12:27\t").length === 2, slot4);
  var dec4jr = await evalIn("document.getElementById('panel-jr').innerText");
  check("dec4 mori3 not scheduled", dec4jr.indexOf("ゆふいんの森3号") !== -1 && dec4jr.indexOf("運転設定なし") !== -1);
  var dec4aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec4 aru unconfirmed", dec4aru.indexOf("未確認") !== -1 && dec4aru.indexOf("運休の証明ではなく") !== -1 && dec4aru.indexOf("運転設定なし") === -1, dec4aru);
  var dec4kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec4 kanpachi not scheduled from calendar", dec4kan.indexOf("かんぱち") !== -1 && dec4kan.indexOf("運転設定なし") !== -1 && dec4kan.indexOf("運転予定") === -1, dec4kan);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec4ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec4 ichiroku scheduled from calendar", dec4ichi.indexOf("いちろく") !== -1 && dec4ichi.indexOf("運転予定") !== -1 && dec4ichi.indexOf("12:27") !== -1, dec4ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-06#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot6 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec6 mori3 only at 12:27", slot6.indexOf("ゆふいんの森3号") !== -1 && slot6.indexOf("運転予定") !== -1 && slot6.indexOf("ゆふ73号は運転設定なし") !== -1 && slot6.split("12:27\t").length === 2, slot6);
  var dec6ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr, #jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec6 ichiroku scheduled from calendar", dec6ichi.indexOf("いちろく") !== -1 && dec6ichi.indexOf("運転予定") !== -1 && dec6ichi.indexOf("12:27") !== -1, dec6ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-07");
  check("dec7 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月7日（月）") !== -1);
  var dec7notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec7 yufurin applies rain page gone", dec7notice.indexOf("表示日にはこの告知がかかっています") !== -1 && dec7notice.indexOf("ゆふりん") !== -1 && dec7notice.indexOf("3784") !== -1 && dec7notice.indexOf("404") !== -1, dec7notice);
  check("dec7 not a live claim", dec7notice.indexOf("リアルタイムの運行情報ではありません") !== -1);
  var dec7yufuin = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆふいん号')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec7 yufuingo suspended", dec7yufuin.indexOf("運休") !== -1 && dec7yufuin.indexOf("10:59") !== -1, dec7yufuin);
  var dec7yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec7 yunokaze suspended", dec7yuno.indexOf("運休") !== -1, dec7yuno);
  var dec736 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('36')!==-1 && tr.cells[0].innerText.indexOf('8:35')===0;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec7 route 36 not suspended", dec736.indexOf("8:35") !== -1 && dec736.indexOf("運休") === -1, dec736);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot7 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec7 mori3 only at 12:27", slot7.indexOf("ゆふいんの森3号") !== -1 && slot7.indexOf("運転予定") !== -1 && slot7.indexOf("ゆふ73号は運転設定なし") !== -1 && slot7.split("12:27\t").length === 2, slot7);
  var dec7aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec7 aru morning unconfirmed", dec7aru.indexOf("或る列車 午前便") !== -1 && dec7aru.indexOf("未確認") !== -1 && dec7aru.indexOf("運転予定") === -1, dec7aru);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec7pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec7 aru afternoon scheduled", dec7pm.indexOf("運転予定") !== -1 && dec7pm.indexOf("15:00頃") !== -1, dec7pm);
  var dec7kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec7 kanpachi scheduled from calendar", dec7kan.indexOf("かんぱち") !== -1 && dec7kan.indexOf("運転予定") !== -1 && dec7kan.indexOf("運転設定なし") === -1, dec7kan);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-10");
  check("dec10 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月10日（木）") !== -1);
  var dec10notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec10 yufurin applies", dec10notice.indexOf("ゆふりん") !== -1 && dec10notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec10notice);
  check("dec10 rain page not current", dec10notice.indexOf("3784") !== -1 && dec10notice.indexOf("404") !== -1 && dec10notice.indexOf("始発から運行見合わせ") === -1, dec10notice);
  check("dec10 not a live claim", dec10notice.indexOf("リアルタイムの運行情報ではありません") !== -1);
  var dec10yufuin = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆふいん号')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec10 yufuingo not suspended", dec10yufuin.indexOf("10:59") !== -1 && dec10yufuin.indexOf("運休") === -1, dec10yufuin);
  var dec10yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec10 yunokaze not suspended", dec10yuno.indexOf("ゆのかぜ") !== -1 && dec10yuno.indexOf("運休") === -1, dec10yuno);
  var dec1036 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('36')!==-1 && tr.cells[0].innerText.indexOf('8:35')===0;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec10 route 36 weekday", dec1036.indexOf("8:35") !== -1 && dec1036.indexOf("運休") === -1, dec1036);
  var dec10late = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('19:11')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec10 weekday hides weekend 19:11", dec10late === "", dec10late);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot10 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec10 mori3 only at 12:27", slot10.indexOf("ゆふいんの森3号") !== -1 && slot10.indexOf("運転予定") !== -1 && slot10.indexOf("ゆふ73号は運転設定なし") !== -1 && slot10.split("12:27\t").length === 2, slot10);
  var dec10aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec10 aru morning unconfirmed", dec10aru.indexOf("未確認") !== -1 && dec10aru.indexOf("運転予定") === -1 && dec10aru.indexOf("運転設定なし") === -1, dec10aru);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec10pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec10 aru afternoon unconfirmed", dec10pm.indexOf("未確認") !== -1 && dec10pm.indexOf("15:00頃") !== -1 && dec10pm.indexOf("運転予定") === -1, dec10pm);
  var dec10kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec10 kanpachi scheduled from calendar", dec10kan.indexOf("かんぱち") !== -1 && dec10kan.indexOf("運転予定") !== -1 && dec10kan.indexOf("運転設定なし") === -1, dec10kan);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-11");
  check("dec11 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月11日（金）") !== -1);
  var dec11notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec11 yufurin applies", dec11notice.indexOf("ゆふりん") !== -1 && dec11notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec11notice);
  check("dec11 year-end not today", dec11notice.indexOf("3300") !== -1 && dec11notice.indexOf("表示日のダイヤとは別の予定です") !== -1 && dec11notice.indexOf("表示日はこの年末年始の期間です") === -1, dec11notice);
  check("dec11 rain not current", dec11notice.indexOf("3784") !== -1 && dec11notice.indexOf("404") !== -1, dec11notice);
  var dec11yufuin = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆふいん号')!==-1 && tr.cells[0].innerText.indexOf('10:59')===0;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec11 yufuingo not suspended", dec11yufuin.indexOf("10:59") !== -1 && dec11yufuin.indexOf("運休") === -1, dec11yufuin);
  var dec11yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec11 yunokaze not suspended", dec11yuno.indexOf("ゆのかぜ") !== -1 && dec11yuno.indexOf("運休") === -1, dec11yuno);
  var dec1136 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('36')!==-1 && tr.cells[0].innerText.indexOf('8:35')===0;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec11 route 36 weekday", dec1136.indexOf("8:35") !== -1 && dec1136.indexOf("運休") === -1 && dec1136.indexOf("特別ダイヤ外") === -1, dec1136);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot11 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec11 mori3 only at 12:27", slot11.indexOf("ゆふいんの森3号") !== -1 && slot11.indexOf("運転予定") !== -1 && slot11.indexOf("ゆふ73号は運転設定なし") !== -1 && slot11.split("12:27\t").length === 2, slot11);
  var dec11aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec11 aru unconfirmed", dec11aru.indexOf("或る列車 午前便") !== -1 && dec11aru.indexOf("未確認") !== -1 && dec11aru.indexOf("運転予定") === -1, dec11aru);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec11pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1 || tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec11 aru afternoon unconfirmed", dec11pm.indexOf("或る列車 午後便") !== -1 && dec11pm.indexOf("未確認") !== -1, dec11pm);
  var dec11ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec11 ichiroku scheduled from calendar", dec11ichi.indexOf("いちろく") !== -1 && dec11ichi.indexOf("運転予定") !== -1 && dec11ichi.indexOf("12:27") !== -1, dec11ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-12");
  check("dec12 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月12日（土）") !== -1);
  var dec12notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec12 yufurin applies", dec12notice.indexOf("ゆふりん") !== -1 && dec12notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec12notice);
  check("dec12 year-end not today", dec12notice.indexOf("3300") !== -1 && dec12notice.indexOf("表示日のダイヤとは別の予定です") !== -1 && dec12notice.indexOf("表示日はこの年末年始の期間です") === -1, dec12notice);
  check("dec12 yunokaze winter not yet", dec12notice.indexOf("別府周遊コース") !== -1 && dec12notice.indexOf("表示日がこの運休日です") === -1, dec12notice);
  check("dec12 weekend selected", (await evalIn("document.querySelector('#day-seg button[aria-pressed=\"true\"]').innerText")).indexOf("土日祝") !== -1);
  var dec12early = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:34')===0 && tr.innerText.indexOf('36')!==-1;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec12 weekend 8:34 runs", dec12early.indexOf("8:34") !== -1 && dec12early.indexOf("運休") === -1 && dec12early.indexOf("特別ダイヤ外") === -1, dec12early);
  var dec12weekday36 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:35')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec12 hides weekday 8:35", dec12weekday36 === "", dec12weekday36);
  var dec12yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec12 yunokaze not suspended", dec12yuno.indexOf("ゆのかぜ") !== -1 && dec12yuno.indexOf("運休") === -1, dec12yuno);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot12 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec12 mori3 only at 12:27", slot12.indexOf("ゆふいんの森3号") !== -1 && slot12.indexOf("運転予定") !== -1 && slot12.indexOf("ゆふ73号は運転設定なし") !== -1 && slot12.split("12:27\t").length === 2, slot12);
  var dec12aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec12 aru morning scheduled", dec12aru.indexOf("運転予定") !== -1 && dec12aru.indexOf("14:08頃") !== -1 && dec12aru.indexOf("運行状況未確認") !== -1, dec12aru);
  var dec12kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec12 kanpachi scheduled from calendar", dec12kan.indexOf("かんぱち") !== -1 && dec12kan.indexOf("運転予定") !== -1 && dec12kan.indexOf("運転設定なし") === -1, dec12kan);
  var dec12waita = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('ななつ星in九州 わいたコース')!==-1 && tr.innerText.indexOf('QUALITA')===-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec12 waita stays unconfirmed", dec12waita.indexOf("わいたコース") !== -1 && dec12waita.indexOf("未確認") !== -1 && dec12waita.indexOf("14:58") === -1 && dec12waita.indexOf("運転予定") === -1, dec12waita);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec12pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec12 aru afternoon scheduled", dec12pm.indexOf("運転予定") !== -1 && dec12pm.indexOf("15:00頃") !== -1 && dec12pm.indexOf("運行状況未確認") !== -1, dec12pm);
  var dec12ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec12 ichiroku not scheduled from calendar", dec12ichi.indexOf("いちろく") !== -1 && dec12ichi.indexOf("運転設定なし") !== -1 && dec12ichi.indexOf("運転予定") === -1, dec12ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-13");
  check("dec13 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月13日（日）") !== -1);
  var dec13notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec13 yufurin applies", dec13notice.indexOf("ゆふりん") !== -1 && dec13notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec13notice);
  check("dec13 yunokaze winter not yet", dec13notice.indexOf("別府周遊コース") !== -1 && dec13notice.indexOf("表示日がこの運休日です") === -1, dec13notice);
  check("dec13 weekend selected", (await evalIn("document.querySelector('#day-seg button[aria-pressed=\"true\"]').innerText")).indexOf("土日祝") !== -1);
  var dec13early = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:34')===0 && tr.innerText.indexOf('36')!==-1;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec13 weekend 8:34 runs", dec13early.indexOf("8:34") !== -1 && dec13early.indexOf("運休") === -1 && dec13early.indexOf("特別ダイヤ外") === -1, dec13early);
  var dec13yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec13 yunokaze still runs", dec13yuno.indexOf("ゆのかぜ") !== -1 && dec13yuno.indexOf("運休") === -1, dec13yuno);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot13 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec13 mori3 only at 12:27", slot13.indexOf("ゆふいんの森3号") !== -1 && slot13.indexOf("運転予定") !== -1 && slot13.indexOf("ゆふ73号は運転設定なし") !== -1 && slot13.split("12:27\t").length === 2, slot13);
  var dec13aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec13 aru morning scheduled", dec13aru.indexOf("運転予定") !== -1 && dec13aru.indexOf("14:08頃") !== -1 && dec13aru.indexOf("運行状況未確認") !== -1, dec13aru);
  var dec13kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec13 kanpachi not scheduled from calendar", dec13kan.indexOf("かんぱち") !== -1 && dec13kan.indexOf("運転設定なし") !== -1 && dec13kan.indexOf("運転予定") === -1, dec13kan);
  var dec13waita = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('ななつ星in九州 わいたコース')!==-1 && tr.innerText.indexOf('QUALITA')===-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec13 waita stays unconfirmed", dec13waita.indexOf("わいたコース") !== -1 && dec13waita.indexOf("未確認") !== -1 && dec13waita.indexOf("14:58") === -1 && dec13waita.indexOf("運転予定") === -1, dec13waita);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec13pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec13 aru afternoon scheduled", dec13pm.indexOf("運転予定") !== -1 && dec13pm.indexOf("15:00頃") !== -1 && dec13pm.indexOf("運行状況未確認") !== -1, dec13pm);
  var dec13ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec13 ichiroku scheduled from calendar", dec13ichi.indexOf("いちろく") !== -1 && dec13ichi.indexOf("運転予定") !== -1 && dec13ichi.indexOf("12:27") !== -1, dec13ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-14");
  check("dec14 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月14日（月）") !== -1);
  var dec14notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec14 yunokaze winter applies", dec14notice.indexOf("別府周遊コース") !== -1 && dec14notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec14notice);
  check("dec14 weekday selected", (await evalIn("document.querySelector('#day-seg button[aria-pressed=\"true\"]').innerText")).indexOf("平日") !== -1);
  var dec14weekday36 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:35')===0 && tr.innerText.indexOf('36')!==-1;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec14 weekday 8:35 runs", dec14weekday36.indexOf("8:35") !== -1 && dec14weekday36.indexOf("運休") === -1 && dec14weekday36.indexOf("特別ダイヤ外") === -1, dec14weekday36);
  var dec14weekend36 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:34')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec14 hides weekend 8:34", dec14weekend36 === "", dec14weekend36);
  var dec14yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec14 yunokaze suspended", dec14yuno.indexOf("ゆのかぜ") !== -1 && dec14yuno.indexOf("運休") !== -1, dec14yuno);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot14 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec14 mori3 only at 12:27", slot14.indexOf("ゆふいんの森3号") !== -1 && slot14.indexOf("運転予定") !== -1 && slot14.indexOf("ゆふ73号は運転設定なし") !== -1 && slot14.split("12:27\t").length === 2, slot14);
  var dec14kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec14 kanpachi scheduled from calendar", dec14kan.indexOf("かんぱち") !== -1 && dec14kan.indexOf("運転予定") !== -1 && dec14kan.indexOf("運転設定なし") === -1, dec14kan);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec14pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec14 aru afternoon scheduled", dec14pm.indexOf("運転予定") !== -1 && dec14pm.indexOf("15:00頃") !== -1 && dec14pm.indexOf("運行状況未確認") !== -1, dec14pm);
  var dec14ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec14 ichiroku not scheduled from calendar", dec14ichi.indexOf("いちろく") !== -1 && dec14ichi.indexOf("運転設定なし") !== -1 && dec14ichi.indexOf("運転予定") === -1, dec14ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-15");
  check("dec15 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月15日（火）") !== -1);
  var dec15notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec15 yunokaze winter applies", dec15notice.indexOf("別府周遊コース") !== -1 && dec15notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec15notice);
  check("dec15 yufurin applies", dec15notice.indexOf("ゆふりん") !== -1 && dec15notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec15notice);
  check("dec15 weekday selected", (await evalIn("document.querySelector('#day-seg button[aria-pressed=\"true\"]').innerText")).indexOf("平日") !== -1);
  var dec15weekday36 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:35')===0 && tr.innerText.indexOf('36')!==-1;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec15 weekday 8:35 runs", dec15weekday36.indexOf("8:35") !== -1 && dec15weekday36.indexOf("運休") === -1 && dec15weekday36.indexOf("特別ダイヤ外") === -1, dec15weekday36);
  var dec15yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec15 yunokaze suspended", dec15yuno.indexOf("ゆのかぜ") !== -1 && dec15yuno.indexOf("運休") !== -1, dec15yuno);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot15 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec15 mori3 only at 12:27", slot15.indexOf("ゆふいんの森3号") !== -1 && slot15.indexOf("運転予定") !== -1 && slot15.indexOf("ゆふ73号は運転設定なし") !== -1 && slot15.split("12:27\t").length === 2, slot15);
  var dec15aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec15 aru morning unconfirmed", dec15aru.indexOf("或る列車 午前便") !== -1 && dec15aru.indexOf("未確認") !== -1 && dec15aru.indexOf("運転予定") === -1, dec15aru);
  var dec15kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec15 kanpachi not scheduled from calendar", dec15kan.indexOf("かんぱち") !== -1 && dec15kan.indexOf("運転設定なし") !== -1 && dec15kan.indexOf("運転予定") === -1, dec15kan);
  var dec15course = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('由布院コース')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec15 yufuin course times unknown", dec15course.indexOf("由布院コース") !== -1 && dec15course.indexOf("時刻未確認") !== -1 && dec15course.indexOf("14:58") === -1, dec15course);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec15pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec15 aru afternoon unconfirmed", dec15pm.indexOf("或る列車 午後便") !== -1 && dec15pm.indexOf("未確認") !== -1 && dec15pm.indexOf("運転予定") === -1 && dec15pm.indexOf("15:00頃") !== -1, dec15pm);
  var dec15ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec15 ichiroku scheduled from calendar", dec15ichi.indexOf("いちろく") !== -1 && dec15ichi.indexOf("運転予定") !== -1 && dec15ichi.indexOf("12:27") !== -1, dec15ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-16");
  check("dec16 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月16日（水）") !== -1);
  var dec16notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec16 yunokaze winter applies", dec16notice.indexOf("別府周遊コース") !== -1 && dec16notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec16notice);
  check("dec16 yufurin applies", dec16notice.indexOf("ゆふりん") !== -1 && dec16notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec16notice);
  check("dec16 weekday selected", (await evalIn("document.querySelector('#day-seg button[aria-pressed=\"true\"]').innerText")).indexOf("平日") !== -1);
  var dec16weekday36 = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:35')===0 && tr.innerText.indexOf('36')!==-1;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec16 weekday 8:35 runs", dec16weekday36.indexOf("8:35") !== -1 && dec16weekday36.indexOf("運休") === -1 && dec16weekday36.indexOf("特別ダイヤ外") === -1, dec16weekday36);
  var dec16yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec16 yunokaze suspended", dec16yuno.indexOf("ゆのかぜ") !== -1 && dec16yuno.indexOf("運休") !== -1, dec16yuno);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot16 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec16 mori3 only at 12:27", slot16.indexOf("ゆふいんの森3号") !== -1 && slot16.indexOf("運転予定") !== -1 && slot16.indexOf("ゆふ73号は運転設定なし") !== -1 && slot16.split("12:27\t").length === 2, slot16);
  var dec16kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec16 kanpachi not scheduled from calendar", dec16kan.indexOf("かんぱち") !== -1 && dec16kan.indexOf("運転設定なし") !== -1 && dec16kan.indexOf("運転予定") === -1, dec16kan);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec16pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec16 aru afternoon unconfirmed", dec16pm.indexOf("或る列車 午後便") !== -1 && dec16pm.indexOf("未確認") !== -1 && dec16pm.indexOf("運転予定") === -1 && dec16pm.indexOf("15:00頃") !== -1, dec16pm);
  var dec16ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec16 ichiroku not scheduled from calendar", dec16ichi.indexOf("いちろく") !== -1 && dec16ichi.indexOf("運転設定なし") !== -1 && dec16ichi.indexOf("運転予定") === -1, dec16ichi);

  await open("http://127.0.0.1:" + port + "/?date=2026-12-20");
  check("dec20 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月20日（日）") !== -1);
  var dec20notice = await evalIn("document.getElementById('disruption-panel').innerText");
  check("dec20 yunokaze winter applies", dec20notice.indexOf("別府周遊コース") !== -1 && dec20notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec20notice);
  check("dec20 yufurin applies", dec20notice.indexOf("ゆふりん") !== -1 && dec20notice.indexOf("表示日にはこの告知がかかっています") !== -1, dec20notice);
  check("dec20 weekend selected", (await evalIn("document.querySelector('#day-seg button[aria-pressed=\"true\"]').innerText")).indexOf("土日祝") !== -1);
  var dec20early = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:34')===0 && tr.innerText.indexOf('36')!==-1;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec20 weekend 8:34 runs", dec20early.indexOf("8:34") !== -1 && dec20early.indexOf("運休") === -1 && dec20early.indexOf("特別ダイヤ外") === -1, dec20early);
  var dec20yuno = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.innerText.indexOf('ゆのかぜ')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec20 yunokaze suspended", dec20yuno.indexOf("ゆのかぜ") !== -1 && dec20yuno.indexOf("運休") !== -1, dec20yuno);
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  var slot20 = await evalIn("[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec20 mori3 only at 12:27", slot20.indexOf("ゆふいんの森3号") !== -1 && slot20.indexOf("運転予定") !== -1 && slot20.indexOf("ゆふ73号は運転設定なし") !== -1 && slot20.split("12:27\t").length === 2, slot20);
  var dec20aru = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec20 aru morning scheduled", dec20aru.indexOf("運転予定") !== -1 && dec20aru.indexOf("14:08頃") !== -1 && dec20aru.indexOf("運行状況未確認") !== -1, dec20aru);
  var dec20kan = await evalIn("[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('かんぱち')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec20 kanpachi not scheduled", dec20kan.indexOf("かんぱち") !== -1 && dec20kan.indexOf("運転設定なし") !== -1 && dec20kan.indexOf("運転予定") === -1, dec20kan);
  await evalIn("document.getElementById('tab-dep').click()");
  await sleep(100);
  var dec20pm = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午後便')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec20 aru afternoon unconfirmed", dec20pm.indexOf("或る列車 午後便") !== -1 && dec20pm.indexOf("未確認") !== -1 && dec20pm.indexOf("運転予定") === -1 && dec20pm.indexOf("15:00頃") !== -1, dec20pm);
  var dec20ichi = await evalIn("[].slice.call(document.querySelectorAll('#jr-dep-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('いちろく')!==-1;}).map(function(tr){return tr.innerText;}).join('\\n')");
  check("dec20 ichiroku scheduled", dec20ichi.indexOf("いちろく") !== -1 && dec20ichi.indexOf("運転予定") !== -1 && dec20ichi.indexOf("12:27") !== -1 && dec20ichi.indexOf("運転設定なし") === -1, dec20ichi);

  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  await cdp(ws, "Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false
  }, session);
  await open("http://127.0.0.1:" + port + "/?date=2026-12-12");
  await evalIn("window.scrollTo(0, 0)");
  await sleep(200);
  var dec12busShot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/dec12-disruption-desktop.png", Buffer.from(dec12busShot.data, "base64"));
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(150);
  await evalIn("(function(){var el=[].slice.call(document.querySelectorAll('#jr-seasonal-body tr')).filter(function(tr){return tr.innerText.indexOf('或る列車 午前便')!==-1;})[0]; if(!el) return; window.scrollTo(0, el.getBoundingClientRect().top+window.scrollY-80);})()");
  await sleep(200);
  var dec12jrShot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/dec12-jr-desktop.png", Buffer.from(dec12jrShot.data, "base64"));

  await open("http://127.0.0.1:" + port + "/?date=2026-12-31");
  check("dec31 date", (await evalIn("document.getElementById('date-readout').innerText")).indexOf("2026年12月31日（木）") !== -1);
  await evalIn("document.querySelector('#day-seg button[data-value=\"weekend\"]').click()");
  await sleep(50);
  var dec31early = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:34')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec31 drops weekend 8:34", dec31early.indexOf("特別ダイヤ外") !== -1 && dec31early.indexOf("36") !== -1, dec31early);
  var dec31kept = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('9:12')===0 && tr.innerText.indexOf('36')!==-1;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec31 keeps 9:12", dec31kept.indexOf("9:12") !== -1 && dec31kept.indexOf("特別ダイヤ外") === -1 && dec31kept.indexOf("運休") === -1, dec31kept);
  await open("http://127.0.0.1:" + port + "/?date=2026-12-29");
  await evalIn("document.querySelector('#day-seg button[data-value=\"weekend\"]').click()");
  await sleep(50);
  var dec29early = await evalIn("[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:34')===0;}).map(function(tr){return tr.innerText;}).join('|')");
  check("dec29 keeps weekend 8:34", dec29early.indexOf("8:34") !== -1 && dec29early.indexOf("特別ダイヤ外") === -1, dec29early);
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  await cdp(ws, "Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false
  }, session);
  await open("http://127.0.0.1:" + port + "/?date=2026-12-04#jr");
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(100);
  await evalIn("(function(){var el=[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;})[0]; var y=el.getBoundingClientRect().top+window.scrollY-80; window.scrollTo(0, y);})()");
  await sleep(200);
  var dec4jrShot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/dec4-jr-desktop.png", Buffer.from(dec4jrShot.data, "base64"));
  await open("http://127.0.0.1:" + port + "/?date=2026-12-04");
  await evalIn("window.scrollTo(0, 0)");
  await sleep(200);
  var dec4busShot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/dec4-disruption-desktop.png", Buffer.from(dec4busShot.data, "base64"));
  await open("http://127.0.0.1:" + port + "/?date=2026-12-11");
  await evalIn("window.scrollTo(0, 0)");
  await sleep(200);
  var dec11busShot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/dec11-disruption-desktop.png", Buffer.from(dec11busShot.data, "base64"));
  await open("http://127.0.0.1:" + port + "/?date=2026-12-31");
  await evalIn("document.querySelector('#day-seg button[data-value=\"weekend\"]').click()");
  await sleep(80);
  await evalIn("(function(){var el=[].slice.call(document.querySelectorAll('#chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('8:34')===0;})[0]; if(!el) return; window.scrollTo(0, el.getBoundingClientRect().top+window.scrollY-80);})()");
  await sleep(200);
  var dec31shot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/dec31-route36-desktop.png", Buffer.from(dec31shot.data, "base64"));
  await evalIn("document.getElementById('tab-jr').click()");
  await sleep(150);
  await evalIn("(function(){var el=[].slice.call(document.querySelectorAll('#jr-chrono-body tr')).filter(function(tr){return tr.cells[0].innerText.indexOf('12:27')===0;})[0]; if(!el) return; var y=el.getBoundingClientRect().top+window.scrollY-80; window.scrollTo(0, y);})()");
  await sleep(200);
  var dec10jrShot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/dec10-jr-desktop.png", Buffer.from(dec10jrShot.data, "base64"));

  await evalIn("document.querySelector('#group-seg button[data-value=\"fukuoka\"]').click()");
  await sleep(50);
  var fukuoka = await evalIn("document.getElementById('chrono-body').innerText");
  check("fukuoka filter drops yufurin", fukuoka.indexOf("ゆふりん") === -1 && fukuoka.indexOf("ゆふいん号") !== -1);

  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  await cdp(ws, "Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true
  }, session);
  await open("http://127.0.0.1:" + port + "/?date=2026-11-07#yufurin");
  await evalIn("document.getElementById('yufurin').scrollIntoView()");
  await sleep(200);
  var shot = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/yufurin-mobile.png", Buffer.from(shot.data, "base64"));
  await cdp(ws, "Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false
  }, session);
  await open("http://127.0.0.1:" + port + "/?date=2026-11-07#jr-seasonal");
  await evalIn("document.getElementById('tab-jr').click(); document.getElementById('jr-seasonal').scrollIntoView()");
  await sleep(300);
  var desk = await cdp(ws, "Page.captureScreenshot", { format: "png" }, session);
  fs.writeFileSync("/opt/cursor/artifacts/jr-seasonal-desktop.png", Buffer.from(desk.data, "base64"));

  chrome.kill();
  server.close();
  if (failures.length) {
    console.error("FAILED");
    failures.forEach(function (f) { console.error(f); });
    process.exit(1);
  }
  console.log("browser checks passed");
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
