"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var root = path.join(__dirname, "..");
var logic = require(path.join(root, "schedule-logic.js"));

function loadVar(file, name) {
  var code = fs.readFileSync(path.join(root, file), "utf8");
  var prefix = "var " + name + " = ";
  if (code.indexOf(prefix) !== 0) throw new Error("missing " + name + " in " + file);
  var body = code.slice(prefix.length).trim();
  if (body.charAt(body.length - 1) === ";") body = body.slice(0, -1);
  return JSON.parse(body);
}

function extractConstArray(src, name) {
  var token = "const " + name + " = ";
  var start = src.indexOf(token);
  if (start < 0) throw new Error("missing " + name);
  start += token.length;
  if (src[start] !== "[") throw new Error(name + " is not an array");
  var i = start;
  var depth = 0;
  var quote = null;
  for (; i < src.length; i++) {
    var ch = src[i];
    if (quote) {
      if (ch === "\\") { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        var literal = src.slice(start, i + 1);
        var BOTH = ["weekday", "weekend"];
        return vm.runInNewContext("(" + literal + ")", { BOTH: BOTH });
      }
    }
  }
  throw new Error("unterminated " + name);
}

var seasonal = loadVar("data/seasonal-trains.js", "SEASONAL_DATA");
var seasonalJson = JSON.parse(fs.readFileSync(path.join(root, "data/seasonal-trains.json"), "utf8"));
var disruption = loadVar("data/disruption-notices.js", "DISRUPTION_DATA");
var html = fs.readFileSync(path.join(root, "index.html"), "utf8");
var arrivals = extractConstArray(html, "arrivals");
var departures = extractConstArray(html, "departures");
var jrArrivals = extractConstArray(html, "jrArrivals");
var jrDepartures = extractConstArray(html, "jrDepartures");

var fixedNow = new Date("2026-11-07T06:00:00Z");
var trains = {};
seasonal.trains.forEach(function (t) { trains[t.id] = t; });

function planned(id, ymd) {
  return logic.evaluateTrain(trains[id], ymd).planned_status;
}

function arrivalRows(ymd) {
  return logic.buildJrDirection(jrArrivals, seasonal, ymd, "arrival");
}
function departureRows(ymd) {
  return logic.buildJrDirection(jrDepartures, seasonal, ymd, "departure");
}
function activeIds(rows) {
  return rows.filter(logic.isActiveJrRow).map(function (r) { return r.seasonal_id || r.route; });
}

assert.deepStrictEqual(seasonal, seasonalJson, "seasonal js and json drifted");

assert.strictEqual(logic.jstYmd(new Date("2026-11-07T14:59:30Z")), "2026-11-07");
assert.strictEqual(logic.jstYmd(new Date("2026-11-07T15:00:00Z")), "2026-11-08");
assert.strictEqual(logic.jstYmd(new Date("2026-11-07T15:30:00+09:00")), "2026-11-07");
assert.strictEqual(logic.formatJaDate("2026-11-07"), "2026年11月7日（土）");
assert.strictEqual(logic.busDayForDate("2026-11-07"), "weekend");
assert.strictEqual(logic.busDayForDate("2026-11-06"), "weekday");
assert.strictEqual(logic.busDayForDate("2026-11-08"), "weekend");
assert.strictEqual(logic.busDayForDate("2026-08-13"), "weekend");
assert.strictEqual(logic.busDayForDate("2026-12-29"), "weekend");
assert.strictEqual(logic.busDayForDate("2027-01-03"), "weekend");
assert.strictEqual(logic.busDayForDate("2027-01-04"), "weekday");
assert.strictEqual(logic.busDayForDate("2026-11-03"), "weekday");

["mori1", "mori2", "mori3", "mori4", "mori5", "mori6", "aru_am", "aru_pm"].forEach(function (id) {
  assert.strictEqual(planned(id, "2026-11-07"), "scheduled", id + " on Nov 7");
});
assert.strictEqual(planned("yufu73", "2026-11-07"), "not_scheduled");
assert.strictEqual(planned("yufu74", "2026-11-07"), "not_scheduled");
assert.strictEqual(planned("kanpachi", "2026-11-07"), "unconfirmed");
assert.strictEqual(planned("ichiroku", "2026-11-07"), "unconfirmed");
assert.strictEqual(planned("kanpachi", "2026-11-09"), "unconfirmed");
assert.strictEqual(planned("ichiroku", "2026-11-08"), "unconfirmed");
assert.strictEqual(planned("aru_pm", "2026-11-15"), "scheduled");
assert.strictEqual(planned("ichiroku", "2026-11-15"), "scheduled");
assert.strictEqual(planned("kanpachi", "2026-11-15"), "not_scheduled");
assert.strictEqual(planned("aru_am", "2026-11-15"), "scheduled");
assert.strictEqual(planned("ichiroku", "2026-11-16"), "unconfirmed");
assert.strictEqual(planned("kanpachi", "2026-11-16"), "unconfirmed");
assert.strictEqual(trains.kanpachi.operation.reference_weekday_pattern_must_not_generate_dates, true);
assert.deepStrictEqual(trains.kanpachi.operation.scheduled_dates, [
  "2026-12-03", "2026-12-05", "2026-12-07", "2026-12-10", "2026-12-12",
  "2026-12-14", "2026-12-17", "2026-12-19", "2026-12-21"
]);
assert.ok(trains.kanpachi.operation.non_scheduled_dates.indexOf("2026-11-15") !== -1);
assert.deepStrictEqual(trains.ichiroku.operation.scheduled_dates, [
  "2026-11-15", "2026-12-01", "2026-12-04", "2026-12-06", "2026-12-08",
  "2026-12-11", "2026-12-13", "2026-12-15", "2026-12-18", "2026-12-20"
]);
assert.strictEqual(trains.kanpachi.live_status, "unconfirmed");
assert.strictEqual(trains.ichiroku.live_status, "unconfirmed");
assert.strictEqual(planned("kanpachi", "2027-01-04"), "unconfirmed");
assert.strictEqual(planned("ichiroku", "2027-01-04"), "unconfirmed");
assert.strictEqual(planned("kanpachi", "2027-02-01"), "unconfirmed");
assert.strictEqual(planned("ichiroku", "2027-02-01"), "unconfirmed");

assert.strictEqual(logic.evaluateTrain(trains.aru_am, "2026-11-07").arrival_display, "14:08頃");
assert.strictEqual(logic.evaluateTrain(trains.aru_pm, "2026-11-07").departure_display, "15:00頃");
assert.strictEqual(logic.evaluateTrain(trains.aru_am, "2026-11-08").planned_status, "scheduled");
assert.strictEqual(logic.evaluateTrain(trains.aru_pm, "2026-11-08").planned_status, "unconfirmed");
assert.strictEqual(logic.evaluateTrain(trains.aru_am, "2026-11-03").planned_status, "unconfirmed");
assert.strictEqual(logic.evaluateTrain(trains.aru_pm, "2026-11-03").planned_status, "unconfirmed");
assert.ok(logic.evaluateTrain(trains.aru_am, "2026-11-03").summary.indexOf("運休の証明ではなく") !== -1);

["2026-11-14", "2026-11-15", "2026-11-16", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23"].forEach(function (ymd) {
  assert.strictEqual(planned("mori3", ymd), "scheduled", ymd);
  assert.strictEqual(planned("yufu73", ymd), "not_scheduled", ymd);
});

["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2027-01-13", "2027-01-14", "2027-01-15", "2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21"].forEach(function (ymd) {
  assert.strictEqual(planned("yufu73", ymd), "scheduled", ymd);
  assert.strictEqual(planned("yufu74", ymd), "scheduled", ymd);
  assert.strictEqual(planned("mori3", ymd), "not_scheduled", ymd);
  assert.strictEqual(planned("mori4", ymd), "not_scheduled", ymd);
  assert.strictEqual(planned("mori1", ymd), "scheduled", ymd);
  assert.strictEqual(planned("mori6", ymd), "scheduled", ymd);
});

["2026-12-03", "2026-12-04"].forEach(function (ymd) {
  assert.strictEqual(planned("aru_am", ymd), "unconfirmed", ymd);
  assert.strictEqual(planned("aru_pm", ymd), "unconfirmed", ymd);
  assert.ok(logic.evaluateTrain(trains.aru_am, ymd).summary.indexOf("運休の証明ではなく") !== -1, ymd);
  assert.strictEqual(planned("sevenstars_yufuin", ymd), "unconfirmed", ymd);
  assert.strictEqual(planned("sevenstars_waita", ymd), "unconfirmed", ymd);
  assert.strictEqual(planned("sevenstars_premium_b", ymd), "unconfirmed", ymd);
  assert.strictEqual(planned("sevenstars_qualita_1128", ymd), "not_scheduled", ymd);
});
assert.strictEqual(trains.aru_am.operation.valid_to, "2027-02-28");
assert.ok(trains.aru_am.operation.scheduled_dates.indexOf("2027-03-01") === -1);
assert.strictEqual(logic.evaluateTrain(trains.mori3, "2026-12-04").counts_as_active, false);
assert.strictEqual(logic.evaluateTrain(trains.yufu73, "2026-12-04").counts_as_active, true);
assert.strictEqual(logic.evaluateTrain(trains.mori4, "2026-12-04").counts_as_active, false);
assert.strictEqual(logic.evaluateTrain(trains.yufu74, "2026-12-04").counts_as_active, true);
assert.strictEqual(logic.evaluateTrain(trains.mori3, "2026-12-06").counts_as_active, true);
assert.strictEqual(logic.evaluateTrain(trains.yufu73, "2026-12-06").counts_as_active, false);
assert.strictEqual(logic.evaluateTrain(trains.mori4, "2026-12-06").counts_as_active, true);
assert.strictEqual(logic.evaluateTrain(trains.yufu74, "2026-12-06").counts_as_active, false);
assert.strictEqual(planned("aru_am", "2026-12-06"), "scheduled");
assert.strictEqual(planned("aru_pm", "2026-12-06"), "unconfirmed");
assert.strictEqual(planned("ichiroku", "2026-12-06"), "scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-06"), "not_scheduled");
assert.strictEqual(logic.evaluateTrain(trains.mori3, "2026-12-07").counts_as_active, true);
assert.strictEqual(logic.evaluateTrain(trains.yufu73, "2026-12-07").counts_as_active, false);
assert.strictEqual(logic.evaluateTrain(trains.mori4, "2026-12-07").counts_as_active, true);
assert.strictEqual(logic.evaluateTrain(trains.yufu74, "2026-12-07").counts_as_active, false);
assert.strictEqual(planned("aru_am", "2026-12-07"), "unconfirmed");
assert.strictEqual(planned("aru_pm", "2026-12-07"), "scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-07"), "scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-07"), "not_scheduled");

["2026-12-05", "2027-01-16", "2027-01-17", "2027-02-28"].forEach(function (ymd) {
  assert.strictEqual(planned("mori3", ymd), "scheduled", ymd);
  assert.strictEqual(planned("mori4", ymd), "scheduled", ymd);
  assert.strictEqual(planned("yufu73", ymd), "not_scheduled", ymd);
  assert.strictEqual(planned("yufu74", ymd), "not_scheduled", ymd);
});

assert.strictEqual(planned("mori1", "2027-03-01"), "unconfirmed");
assert.strictEqual(planned("aru_am", "2027-03-01"), "unconfirmed");
assert.strictEqual(planned("mori3", "2027-03-01"), "unconfirmed");
assert.ok(logic.calendarBanner("2027-03-01").indexOf("未確認") !== -1);

logic.eachDate("2026-10-01", "2027-02-28", function (ymd) {
  var a = planned("mori3", ymd) === "scheduled";
  var b = planned("yufu73", ymd) === "scheduled";
  assert.strictEqual(a !== b, true, "mori3/yufu73 overlap " + ymd);
  var c = planned("mori4", ymd) === "scheduled";
  var d = planned("yufu74", ymd) === "scheduled";
  assert.strictEqual(c !== d, true, "mori4/yufu74 overlap " + ymd);
});

var premium = logic.evaluateTrain(trains.sevenstars_premium_b, "2026-11-07");
assert.strictEqual(premium.planned_status, "unconfirmed");
assert.strictEqual(premium.arrival_display, "時刻未確認");
assert.strictEqual(premium.departure_display, "時刻未確認");
assert.strictEqual(trains.sevenstars_premium_b.arrival, null);
assert.ok(premium.summary.indexOf("14:58") === -1);
assert.strictEqual(premium.views.arrival, true);
assert.strictEqual(premium.views.departure, true);

var yufuinCourse = logic.evaluateTrain(trains.sevenstars_yufuin, "2026-12-15");
assert.strictEqual(yufuinCourse.planned_status, "unconfirmed");
assert.strictEqual(yufuinCourse.arrival_display, "時刻未確認");
assert.strictEqual(yufuinCourse.departure_display, "時刻未確認");
assert.ok(yufuinCourse.summary.indexOf("ツアー出発日") !== -1);
assert.ok(yufuinCourse.summary.indexOf("14:58") === -1);
assert.ok(trains.sevenstars_yufuin.operation.tour_departure_dates.indexOf("2026-12-15") !== -1);

assert.strictEqual(planned("sevenstars_qualita_1128", "2026-11-28"), "scheduled");
assert.strictEqual(planned("sevenstars_qualita_1128", "2026-11-27"), "not_scheduled");
assert.strictEqual(logic.evaluateTrain(trains.sevenstars_qualita_1128, "2026-11-28").arrival_display, "14:58頃");
assert.strictEqual(logic.evaluateTrain(trains.sevenstars_qualita_1128, "2026-11-28").departure_display, "18:35頃");

var kan = logic.evaluateTrain(trains.kanpachi, "2026-11-07");
assert.strictEqual(kan.arrival_display, "15:41");
assert.strictEqual(kan.views.arrival, true);
assert.strictEqual(kan.views.departure, false);
assert.strictEqual(kan.counts_as_active, false);
var ichi = logic.evaluateTrain(trains.ichiroku, "2026-11-07");
assert.strictEqual(ichi.departure_display, "12:27");
assert.strictEqual(ichi.views.departure, true);
assert.strictEqual(ichi.views.arrival, false);

var nov7arr = arrivalRows("2026-11-07");
var nov7dep = departureRows("2026-11-07");
function findRoute(rows, needle) {
  return rows.filter(function (r) { return r.route.indexOf(needle) !== -1; });
}
assert.strictEqual(findRoute(nov7arr, "或る列車 午前便").length, 1);
assert.strictEqual(findRoute(nov7arr, "或る列車 午前便")[0].time, "14:08頃");
assert.strictEqual(findRoute(nov7arr, "或る列車 午前便")[0].planned_status, "scheduled");
assert.strictEqual(findRoute(nov7dep, "或る列車 午後便").length, 1);
assert.strictEqual(findRoute(nov7dep, "或る列車 午後便")[0].time, "15:00頃");
assert.strictEqual(findRoute(nov7arr, "ゆふいんの森3号").length, 1);
assert.strictEqual(findRoute(nov7arr, "ゆふいんの森3号")[0].time, "12:27");
assert.strictEqual(findRoute(nov7arr, "ゆふ73号").filter(logic.isActiveJrRow).length, 0);
assert.strictEqual(findRoute(nov7arr, "かんぱち")[0].planned_status, "unconfirmed");
assert.strictEqual(findRoute(nov7arr, "かんぱち")[0].time, "15:41");
assert.strictEqual(findRoute(nov7arr, "いちろく").length, 0);
assert.strictEqual(findRoute(nov7dep, "いちろく")[0].time, "12:27");
assert.strictEqual(findRoute(nov7dep, "いちろく")[0].planned_status, "unconfirmed");
assert.ok(findRoute(nov7arr, "プレミアム").length >= 1);
assert.strictEqual(findRoute(nov7arr, "プレミアム")[0].time, "時刻未確認");
assert.ok(findRoute(nov7dep, "プレミアム").length >= 1);
assert.strictEqual(findRoute(nov7dep, "由布院コース")[0].time, "時刻未確認");
assert.strictEqual(findRoute(nov7arr, "QUALITA")[0].planned_status, "not_scheduled");
assert.ok(activeIds(nov7arr).indexOf("sevenstars_qualita_1128") === -1);
assert.ok(nov7arr.some(function (r) { return r.time === "11:31" && r.route.indexOf("ゆふいんの森1号") !== -1; }));

var unknownIndex = nov7arr.findIndex(function (r) { return r.time === "時刻未確認"; });
var lastTimed = -1;
nov7arr.forEach(function (r, i) { if (logic.timeSortKey(r.time) < 24 * 60) lastTimed = i; });
assert.ok(unknownIndex > lastTimed);

var nov30 = arrivalRows("2026-11-30");
var row73 = nov30.filter(function (r) { return r.time === "12:27"; })[0];
assert.ok(row73.route.indexOf("ゆふ73号") !== -1);
assert.strictEqual(row73.planned_status, "scheduled");
assert.strictEqual(nov30.filter(function (r) { return r.time === "12:27" && logic.isActiveJrRow(r); }).length, 1);
assert.strictEqual(findRoute(nov30, "ゆふいんの森3号").filter(logic.isActiveJrRow).length, 0);

var dec5 = arrivalRows("2026-12-05");
assert.ok(dec5.some(function (r) { return r.time === "12:27" && r.route.indexOf("ゆふいんの森3号") !== -1 && r.planned_status === "scheduled"; }));
var mar1 = arrivalRows("2027-03-01");
var marMori = mar1.filter(function (r) { return r.time === "12:27"; })[0];
assert.ok(marMori.route.indexOf("ゆふいんの森3号") !== -1);
assert.strictEqual(marMori.planned_status, "unconfirmed");
assert.strictEqual(logic.isActiveJrRow(marMori), false);

var nov28 = arrivalRows("2026-11-28");
var nov27 = arrivalRows("2026-11-27");
assert.strictEqual(findRoute(nov28, "QUALITA")[0].planned_status, "scheduled");
assert.strictEqual(findRoute(nov27, "QUALITA")[0].planned_status, "not_scheduled");
assert.strictEqual(logic.isActiveJrRow(findRoute(nov27, "QUALITA")[0]), false);

var cardDec15 = logic.seasonalCardRows(seasonal, "2026-12-15", "arrival");
var course = cardDec15.filter(function (r) { return r.id === "sevenstars_yufuin"; })[0];
assert.ok(course);
assert.strictEqual(course.clock, "時刻未確認");
assert.ok(course.summary.indexOf("14:58") === -1);

var yufurin = arrivals.filter(function (r) { return r.route.indexOf("ゆふりん") !== -1; });
assert.ok(yufurin.length >= 1);
assert.ok(arrivals.some(function (r) { return r.time === "8:48" && r.route.indexOf("ゆふりん") !== -1; }));
assert.ok(jrArrivals.some(function (r) { return r.time === "11:31"; }));
var before = logic.busRowStatus(yufurin[0], "2026-10-16");
var after = logic.busRowStatus(yufurin[0], "2026-10-17");
assert.strictEqual(before.active, true);
assert.strictEqual(after.active, false);
assert.strictEqual(after.badge, "運休");
var weekend = logic.partitionBus(arrivals, "weekend", "all", "2026-11-07");
var weekday = logic.partitionBus(arrivals, "weekday", "all", "2026-11-07");
assert.ok(weekend.inactive.some(function (x) { return x.row.time === "8:48"; }));
assert.strictEqual(weekend.active.some(function (x) { return x.row.route.indexOf("ゆふりん") !== -1; }), false);
assert.strictEqual(weekday.inactive.filter(function (x) { return x.row.route.indexOf("ゆふりん") !== -1; }).length, 1);
var htmlRow = logic.busRowHtml(yufurin[0], after);
assert.ok(htmlRow.indexOf("8:48") !== -1 || htmlRow.indexOf(yufurin[0].time) !== -1);
assert.ok(htmlRow.indexOf("観光快速ゆふりん") !== -1);
assert.ok(htmlRow.indexOf("運休") !== -1);
assert.ok(htmlRow.indexOf("color:#fff") === -1);
assert.ok(htmlRow.indexOf("color: #fff") === -1);

var yunokaze = arrivals.filter(function (r) { return r.route.indexOf("ゆのかぜ") !== -1; })[0];
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-03").badge, "運休");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-03").active, false);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-04").active, true);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-04").badge, "");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-07").active, false);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-07").badge, "運休");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-08").active, true);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-11-07").active, true);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-13").active, true);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-13").badge, "");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-14").active, false);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-14").badge, "運休");
assert.strictEqual(logic.busRowStatus(yunokaze, "2027-03-19").badge, "運休");
assert.strictEqual(logic.busRowStatus(yunokaze, "2027-03-19").active, false);
assert.strictEqual(logic.busRowStatus(yunokaze, "2027-03-20").badge, "期間外");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-10-06").badge, "期間外");
var yufuingo = arrivals.filter(function (r) { return r.route.indexOf("ゆふいん号") !== -1; })[0];
assert.strictEqual(logic.busRowStatus(yufuingo, "2026-12-06").active, true);
assert.strictEqual(logic.busRowStatus(yufuingo, "2026-12-06").badge, "");
assert.strictEqual(logic.busRowStatus(yufuingo, "2026-12-07").active, false);
assert.strictEqual(logic.busRowStatus(yufuingo, "2026-12-07").badge, "運休");
assert.strictEqual(logic.busRowStatus(yufuingo, "2026-12-08").active, true);
var route36 = arrivals.filter(function (r) { return r.route.indexOf("36") === 0; })[0];
assert.strictEqual(logic.busRowStatus(route36, "2026-12-07").active, true);
assert.strictEqual(logic.busRowStatus(route36, "2026-12-07").badge, "");
assert.strictEqual(logic.busRowStatus(route36, "2026-12-11").active, true);
assert.strictEqual(logic.busRowStatus(yufuingo, "2026-12-10").active, true);
assert.strictEqual(logic.busRowStatus(yufuingo, "2026-12-11").active, true);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-10").active, true);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-11").active, true);
var early36 = arrivals.filter(function (r) { return r.route.indexOf("36") === 0 && r.time === "8:34"; })[0];
var kept36 = arrivals.filter(function (r) { return r.route.indexOf("36") === 0 && r.time === "9:12"; })[0];
assert.strictEqual(logic.busRowStatus(early36, "2026-12-29").active, true);
assert.strictEqual(logic.busRowStatus(early36, "2026-12-31").active, false);
assert.strictEqual(logic.busRowStatus(early36, "2026-12-31").badge, "特別ダイヤ外");
assert.strictEqual(logic.busRowStatus(early36, "2027-01-03").active, false);
assert.strictEqual(logic.busRowStatus(kept36, "2026-12-31").active, true);
assert.strictEqual(logic.busRowStatus(kept36, "2027-01-04").active, true);
var earlyDep = departures.filter(function (r) { return r.route.indexOf("36") === 0 && r.time === "6:56" && r.days.indexOf("weekend") !== -1; })[0];
var keptDep = departures.filter(function (r) { return r.route.indexOf("36") === 0 && r.time === "8:05" && r.days.indexOf("weekend") !== -1; })[0];
assert.strictEqual(logic.busRowStatus(earlyDep, "2026-12-30").active, true);
assert.strictEqual(logic.busRowStatus(earlyDep, "2027-01-01").active, false);
assert.strictEqual(logic.busRowStatus(keptDep, "2027-01-01").active, true);
var weekend36 = arrivals.filter(function (r) {
  return r.route.indexOf("36") === 0 && r.days.indexOf("weekend") !== -1;
}).map(function (r) { return r.time; });
assert.ok(weekend36.indexOf("19:11") !== -1);
assert.strictEqual(weekend36.filter(function (t) { return t === "19:11"; }).length, 1);

var fukuoka = logic.partitionBus(arrivals, "weekend", "fukuoka", "2026-11-07");
assert.strictEqual(fukuoka.matched.some(function (r) { return r.route.indexOf("ゆふりん") !== -1; }), false);
assert.ok(fukuoka.active.length > 0);

var jrFiltered = logic.filterJrRows(nov7arr, "weekday", "hita");
assert.ok(jrFiltered.some(function (r) { return r.route.indexOf("或る列車 午前便") !== -1; }));
var jrOita = logic.filterJrRows(nov7arr, "weekend", "oita");
assert.strictEqual(jrOita.some(function (r) { return r.route.indexOf("或る列車") !== -1; }), false);
var jrSame = logic.filterJrRows(nov7arr, "weekday", "all");
assert.strictEqual(jrSame.length, logic.filterJrRows(nov7arr, "weekend", "all").length);

assert.deepStrictEqual(logic.panelsFor("bus", "arr")["panel-bus"], true);
assert.deepStrictEqual(logic.panelsFor("bus", "arr")["panel-jr"], false);
assert.deepStrictEqual(logic.panelsFor("jr", "dep")["panel-jr-dep"], true);
assert.deepStrictEqual(logic.panelsFor("jr", "dep")["panel-bus"], false);
assert.deepStrictEqual(logic.initialViewFromHash("#jr-dep-limited"), { mode: "jr", dir: "dep" });
assert.deepStrictEqual(logic.initialViewFromHash("#bus-dep-yufurin"), { mode: "bus", dir: "dep" });
assert.deepStrictEqual(logic.initialViewFromHash("#jr-limited"), { mode: "jr", dir: "arr" });

logic.ROUTE_CONTRAST.forEach(function (pair) {
  var ratio = logic.contrastRatio(pair.fg, pair.bg);
  assert.ok(ratio >= 4.5, pair.name + " contrast " + ratio);
});

var fresh = logic.renderDisruption(disruption, "2026-11-07", fixedNow);
assert.ok(fresh.indexOf("観光快速ゆふりん") !== -1);
assert.ok(fresh.indexOf("全便運休") !== -1);
assert.ok(fresh.indexOf("https://kamenoibus.com/archive/3724.html") !== -1);
assert.ok(fresh.indexOf("ゆのかぜ") !== -1);
assert.ok(fresh.indexOf("12月3日") !== -1);
assert.ok(fresh.indexOf("今の告知から外し") !== -1);
assert.ok(fresh.indexOf("https://kamenoibus.com/archive/3728.html") !== -1);
assert.ok(fresh.indexOf("2026-12-16 06:42–06:45 JST") !== -1);
assert.ok(fresh.indexOf("3300") !== -1);
assert.ok(fresh.indexOf("表示日のダイヤとは別の予定です") !== -1);
assert.ok(fresh.indexOf("3841") !== -1);
assert.ok(fresh.indexOf("3784") !== -1);
assert.ok(fresh.indexOf("404") !== -1);
assert.strictEqual(fresh.indexOf("始発から運行見合わせ"), -1);
assert.ok(fresh.indexOf("11月18日") === -1);
assert.ok(fresh.indexOf("リアルタイム") !== -1 || fresh.indexOf("ページを開いた時刻ではない") !== -1);
assert.ok(fresh.indexOf("九州のりものinfo") !== -1);
assert.ok(fresh.indexOf("平常運転") === -1);
assert.ok(fresh.indexOf("すべて通常") === -1);
assert.ok(fresh.indexOf("最新情報を確認できません") === -1);
var onInspection = logic.renderDisruption(disruption, "2026-12-03", fixedNow);
assert.ok(onInspection.indexOf("表示日にはこの告知がかかっています") !== -1);
assert.ok(onInspection.indexOf("観光快速ゆふりん") !== -1);
assert.ok(onInspection.indexOf("今の告知から外し") !== -1);
assert.strictEqual(onInspection.indexOf("定期点検のため終日"), -1);
assert.ok(onInspection.indexOf("別府周遊コース") !== -1);
var onDec4 = logic.renderDisruption(disruption, "2026-12-04", fixedNow);
assert.ok(onDec4.indexOf("表示日のダイヤとは別の予定です") !== -1);
assert.ok(onDec4.indexOf("今の告知から外し") !== -1);
assert.strictEqual(onDec4.indexOf("表示日にはこの告知がかかっています") !== -1, true);
var onWinter = logic.renderDisruption(disruption, "2026-12-14", fixedNow);
assert.ok(onWinter.indexOf("表示日にはこの告知がかかっています") !== -1);
assert.ok(onWinter.indexOf("別府周遊コース") !== -1);
assert.strictEqual(onWinter.indexOf("表示日がこの運休日です"), -1);
var staleNow = new Date("2026-12-16T20:00:00+09:00");
var staleHtml = logic.renderDisruption(disruption, "2026-12-13", staleNow);
assert.ok(staleHtml.indexOf("最新情報を確認できません。前回確認時の参考情報です。公式サイトでご確認ください。") !== -1);
assert.ok(staleHtml.indexOf("観光快速ゆふりん") !== -1);
assert.strictEqual(disruption.checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(disruption.checked_window_jst, "2026-12-16 06:42–06:45 JST");
assert.strictEqual(disruption.is_realtime, false);
assert.strictEqual(disruption.coverage, "partial");
assert.strictEqual(disruption.current_relevant_notices.length, 2);
assert.strictEqual(disruption.current_relevant_notices[0].id, "kamenoi-yufurin-20261017");
assert.strictEqual(disruption.current_relevant_notices[1].id, "kamenoi-yunokaze-winter-beppu-loop-20261214");
assert.strictEqual(disruption.current_relevant_notices.some(function (n) { return n.id === "kamenoi-yufuingo-rain-20261207"; }), false);
assert.strictEqual(disruption.current_relevant_notices.some(function (n) { return n.id === "kamenoi-yunokaze-rain-20261207"; }), false);
assert.strictEqual(disruption.current_relevant_notices.some(function (n) { return n.id === "kamenoi-yunokaze-20261203"; }), false);
assert.strictEqual(disruption.upcoming_relevant_notices.length, 1);
assert.strictEqual(disruption.upcoming_relevant_notices[0].id, "kamenoi-yearend-local-20261229");
assert.strictEqual(disruption.upcoming_relevant_notices[0].effective_from, "2026-12-29");
assert.strictEqual(disruption.upcoming_relevant_notices[0].effective_until, "2027-01-03");
var onYearEnd = logic.renderDisruption(disruption, "2026-12-31", fixedNow);
assert.ok(onYearEnd.indexOf("表示日はこの年末年始の期間です") !== -1);
assert.ok(onYearEnd.indexOf("表示日にはこの告知がかかっています") !== -1);
assert.strictEqual(onYearEnd.indexOf("表示日がこの運休日です"), -1);
var onDec11 = logic.renderDisruption(disruption, "2026-12-11", fixedNow);
assert.ok(onDec11.indexOf("表示日のダイヤとは別の予定です") !== -1);
assert.strictEqual(onDec11.indexOf("表示日はこの年末年始の期間です"), -1);

var card = logic.seasonalCardHtml(seasonal, "2026-11-07", "arrival", fixedNow);
assert.ok(card.indexOf("或る列車 午前便") !== -1);
assert.ok(card.indexOf("運転予定") !== -1);
assert.ok(card.indexOf("運行状況未確認") !== -1);
assert.ok(card.indexOf("平常運転") === -1);
assert.ok(card.indexOf("2026-12-20 06:50 JST") !== -1);
assert.strictEqual(seasonal.checked_at, "2026-12-20T06:50:00+09:00");
assert.strictEqual(seasonal.research_date, "2026-12-20");
function sourceById(id) {
  return seasonal.sources.filter(function (s) { return s.id === id; })[0];
}
assert.strictEqual(sourceById("winter").checked_at, "2026-12-04T06:52:00+09:00");
assert.strictEqual(sourceById("mori").checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(sourceById("mori3_detail").checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(sourceById("yufu73_detail").checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(sourceById("yufu74_detail").checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(sourceById("aru_times").checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(sourceById("kanpachi_news").checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(sourceById("kanpachi_info").checked_at, "2026-12-20T06:50:00+09:00");
assert.strictEqual(sourceById("kanpachi_reserve").checked_at, "2026-12-16T06:45:00+09:00");
assert.strictEqual(sourceById("seven_news").checked_at, "2026-11-15T06:53:16+09:00");
assert.ok(sourceById("seven_news").notes.indexOf("maintenance") !== -1);
var todayById = {};
seasonal.today.forEach(function (row) { todayById[row.train_id] = row; });
["mori1", "mori2", "mori3", "mori4", "mori5", "mori6", "aru_am", "ichiroku"].forEach(function (id) {
  assert.strictEqual(todayById[id].planned_status, "scheduled", "today " + id);
  assert.strictEqual(todayById[id].planned_status, planned(id, "2026-12-20"), "today matches calendar " + id);
});
["yufu73", "yufu74", "kanpachi", "sevenstars_qualita_1128"].forEach(function (id) {
  assert.strictEqual(todayById[id].planned_status, "not_scheduled", "today " + id);
  assert.strictEqual(todayById[id].planned_status, planned(id, "2026-12-20"), "today matches calendar " + id);
});
["aru_pm", "sevenstars_yufuin", "sevenstars_waita", "sevenstars_premium_b"].forEach(function (id) {
  assert.strictEqual(todayById[id].planned_status, "unconfirmed", "today " + id);
  assert.strictEqual(todayById[id].planned_status, planned(id, "2026-12-20"), "today matches calendar " + id);
});
assert.ok(todayById.sevenstars_premium_b.note.indexOf("Nov 7-8") !== -1);
assert.ok(todayById.sevenstars_premium_b.note.indexOf("unverified") !== -1);
assert.ok(todayById.sevenstars_premium_b.note.indexOf("2026-12-20") !== -1);
assert.ok(todayById.kanpachi.note.indexOf("2026-12-20") !== -1);
assert.ok(todayById.kanpachi.note.indexOf("not a disruption") !== -1);
assert.ok(todayById.ichiroku.note.indexOf("2026-12-20") !== -1);
assert.ok(todayById.ichiroku.note.indexOf("orange") !== -1);
assert.ok(todayById.sevenstars_waita.note.indexOf("not a published") !== -1);
assert.ok(todayById.sevenstars_yufuin.note.indexOf("tour departure") !== -1);
assert.ok(todayById.aru_am.note.indexOf("morning direction only") !== -1);
var onDec13 = logic.renderDisruption(disruption, "2026-12-13", fixedNow);
assert.ok(onDec13.indexOf("表示日にはこの告知がかかっています") !== -1);
assert.ok(onDec13.indexOf("別府周遊コース") !== -1);
assert.strictEqual(onDec13.indexOf("表示日がこの運休日です"), -1);
assert.strictEqual(planned("aru_pm", "2026-12-07"), "scheduled");
assert.strictEqual(planned("aru_am", "2026-12-12"), "scheduled");
assert.strictEqual(planned("aru_pm", "2026-12-12"), "scheduled");
assert.strictEqual(planned("aru_pm", "2026-12-11"), "unconfirmed");
assert.strictEqual(planned("ichiroku", "2026-12-12"), "not_scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-12"), "scheduled");
assert.strictEqual(planned("mori3", "2026-12-12"), "scheduled");
assert.strictEqual(planned("yufu73", "2026-12-12"), "not_scheduled");
assert.strictEqual(logic.busDayForDate("2026-12-12"), "weekend");
assert.strictEqual(logic.busDayForDate("2026-12-13"), "weekend");
assert.strictEqual(logic.busDayForDate("2026-12-14"), "weekday");
assert.strictEqual(planned("aru_am", "2026-12-14"), "scheduled");
assert.strictEqual(planned("aru_pm", "2026-12-14"), "scheduled");
assert.strictEqual(planned("mori3", "2026-12-14"), "scheduled");
assert.strictEqual(planned("mori4", "2026-12-14"), "scheduled");
assert.strictEqual(planned("yufu73", "2026-12-14"), "not_scheduled");
assert.strictEqual(planned("yufu74", "2026-12-14"), "not_scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-14"), "scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-14"), "not_scheduled");
assert.strictEqual(logic.busDayForDate("2026-12-15"), "weekday");
assert.strictEqual(planned("aru_am", "2026-12-15"), "unconfirmed");
assert.strictEqual(planned("aru_pm", "2026-12-15"), "unconfirmed");
assert.strictEqual(planned("mori3", "2026-12-15"), "scheduled");
assert.strictEqual(planned("mori4", "2026-12-15"), "scheduled");
assert.strictEqual(planned("yufu73", "2026-12-15"), "not_scheduled");
assert.strictEqual(planned("yufu74", "2026-12-15"), "not_scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-15"), "not_scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-15"), "scheduled");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-15").active, false);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-15").badge, "運休");
assert.strictEqual(logic.busRowStatus(route36, "2026-12-15").active, true);
assert.strictEqual(logic.busDayForDate("2026-12-16"), "weekday");
assert.strictEqual(planned("aru_am", "2026-12-16"), "unconfirmed");
assert.strictEqual(planned("aru_pm", "2026-12-16"), "unconfirmed");
assert.strictEqual(planned("mori3", "2026-12-16"), "scheduled");
assert.strictEqual(planned("mori4", "2026-12-16"), "scheduled");
assert.strictEqual(planned("yufu73", "2026-12-16"), "not_scheduled");
assert.strictEqual(planned("yufu74", "2026-12-16"), "not_scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-16"), "not_scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-16"), "not_scheduled");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-16").active, false);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-16").badge, "運休");
assert.strictEqual(logic.busRowStatus(route36, "2026-12-16").active, true);
assert.strictEqual(logic.busDayForDate("2026-12-20"), "weekend");
assert.strictEqual(planned("aru_am", "2026-12-20"), "scheduled");
assert.strictEqual(planned("aru_pm", "2026-12-20"), "unconfirmed");
assert.strictEqual(planned("mori3", "2026-12-20"), "scheduled");
assert.strictEqual(planned("mori4", "2026-12-20"), "scheduled");
assert.strictEqual(planned("yufu73", "2026-12-20"), "not_scheduled");
assert.strictEqual(planned("yufu74", "2026-12-20"), "not_scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-20"), "not_scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-20"), "scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-03"), "scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-03"), "not_scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-04"), "not_scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-04"), "scheduled");
assert.strictEqual(planned("kanpachi", "2026-12-02"), "not_scheduled");
assert.strictEqual(planned("ichiroku", "2026-12-02"), "not_scheduled");
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-20").active, false);
assert.strictEqual(logic.busRowStatus(yunokaze, "2026-12-20").badge, "運休");
assert.strictEqual(logic.evaluateTrain(trains.kanpachi, "2026-12-20").counts_as_active, false);
assert.strictEqual(logic.evaluateTrain(trains.ichiroku, "2026-12-20").counts_as_active, true);
assert.strictEqual(logic.evaluateTrain(trains.ichiroku, "2026-12-20").departure_display, "12:27");
assert.strictEqual(logic.evaluateTrain(trains.kanpachi, "2026-12-20").arrival_display, "15:41");

assert.ok(html.indexOf('id="disruption-heading"') !== -1);
assert.ok(html.indexOf("data/seasonal-trains.js") !== -1);
assert.ok(html.indexOf("YufuinSchedule.buildJrDirection") !== -1);
assert.ok(html.indexOf("--c-yufurin: #b45309") !== -1);
assert.ok(html.indexOf('id="tab-bus"') !== -1);
assert.ok(html.indexOf('id="tab-jr"') !== -1);
assert.ok(html.indexOf('id="tab-arr"') !== -1);
assert.ok(html.indexOf('id="tab-dep"') !== -1);
assert.ok(html.indexOf("--ink: #1a1a1a") !== -1);
assert.ok(/tr\.rte-yufurin td[\s\S]{0,180}color:\s*var\(--ink\)/.test(html));
assert.ok(html.indexOf("color: #fff") !== -1);

var checked = disruption.checked_at;
logic.renderDisruption(disruption, "2026-11-07", new Date());
assert.strictEqual(disruption.checked_at, checked);

console.log("schedule-logic tests passed");
console.log("bus weekend active", weekend.active.length, "inactive", weekend.inactive.length);
console.log("jr nov7 arrivals", nov7arr.length, "active", nov7arr.filter(logic.isActiveJrRow).length);
