const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("./schedule.js");

const round = (start, carts = 90, cook = "4:38", spray = "2:30", overrides = {}) =>
  ({ start, carts, cook, spray, overrides });

test("staggered batches cross midnight with both transfer intervals", () => {
  const result = S.buildSchedule([round("2026-12-18T20:50", 90)]);
  assert.equal(result.batches.length, 15);
  assert.equal(result.batches[0].carts, 6);
  assert.equal(result.batches[14].id, "A15");
  assert.equal(result.batches[14].inPot - result.batches[0].inPot, 70 * 60000);
  const first = result.batches[0];
  assert.equal(new Date(first.outPot).getHours(), 1);
  assert.equal(new Date(first.outPot).getMinutes(), 28);
  assert.equal(first.inSpray - first.outPot, 3 * 60000);
  assert.equal(first.endSpray - first.inSpray, 150 * 60000);
  assert.equal(first.inRoom - first.endSpray, 3 * 60000);
  assert.equal(result.warnings.length, 0);
});

test("partial final pot and per-pot overrides", () => {
  const result = S.buildSchedule([round("2026-12-18T20:50", 13, "4:38", "2:30", { 1: { cook: "5:10", spray: "90" } })]);
  assert.deepEqual(result.batches.map(batch => batch.carts), [6, 6, 1]);
  assert.equal(result.batches[1].cook, 310);
  assert.equal(result.batches[1].spray, 90);
  assert.equal(result.batches[0].cook, 278);
});

test("spec groups map sequentially across 9 and 6 pots", () => {
  const first = { ...round("2026-12-18T20:50"), productionDay: "2026-12-18", specs: [{ name: "10以上", pots: 15 }] };
  const second = { ...round("2026-12-19T03:00"), productionDay: "2026-12-19", specs: [{ name: "3.4/4.5", pots: 9 }, { name: "1.8/2.3", pots: 6 }] };
  const result = S.buildSchedule([first, second]);
  assert.deepEqual(result.batches.filter(batch => batch.round === "A").map(batch => batch.spec), Array(15).fill("10以上"));
  assert.equal(result.batches.find(batch => batch.id === "B15").spec, "3.4/4.5");
  assert.equal(result.batches.find(batch => batch.id === "B7").spec, "3.4/4.5");
  assert.equal(result.batches.find(batch => batch.id === "B6").spec, "1.8/2.3");
  assert.equal(result.batches.find(batch => batch.id === "B1").spec, "1.8/2.3");
  assert.equal(result.events.find(event => event.id === "B6").spec, "1.8/2.3");
  assert.deepEqual(result.errors, []);
});

test("four rounds per production day retain direction across midnight", () => {
  const plans = [
    { ...round("2026-12-18T20:50", 18), productionDay: "2026-12-18" },
    { ...round("2026-12-18T23:00", 12), productionDay: "2026-12-18" },
    { ...round("2026-12-19T03:00", 18), productionDay: "2026-12-18" },
    { ...round("2026-12-19T09:00", 12), productionDay: "2026-12-18" },
    { ...round("2026-12-19T20:50", 18), productionDay: "2026-12-19" },
    { ...round("2026-12-19T23:00", 12), productionDay: "2026-12-19" },
    { ...round("2026-12-20T03:00", 18), productionDay: "2026-12-19" },
    { ...round("2026-12-20T09:00", 12), productionDay: "2026-12-19" }
  ];
  assert.deepEqual(plans.map((_, index) => S.potOrder(plans, index, Math.ceil(plans[index].carts / 6))),
    [[1, 2, 3], [1, 2], [1, 2, 3], [1, 2], [15, 14, 13], [15, 14], [15, 14, 13], [15, 14]]);
  assert.deepEqual(S.buildSchedule(plans).batches.filter(batch => batch.round === "C").map(batch => batch.id), ["C1", "C2", "C3"]);
  assert.deepEqual(S.buildSchedule(plans).batches.filter(batch => batch.round === "G").map(batch => batch.id), ["G15", "G14", "G13"]);
});

test("each spec start anchors its own five-minute sequence; one pot can override it", () => {
  const first = { ...round("2026-12-18T20:50", 90), productionDay: "2026-12-18", specs: [{ name: "10以上", pots: 15 }] };
  const second = {
    ...round("2026-12-19T03:00", 90, "4:38", "2:30", { 13: { start: "2026-12-19T04:12", cook: "3:00" } }),
    productionDay: "2026-12-19",
    specs: [
      { name: "3.4/4.5", pots: 9, start: "2026-12-19T03:15" },
      { name: "1.8/2.3", pots: 6, start: "2026-12-19T04:00" }
    ]
  };
  const result = S.buildSchedule([first, second]);
  const at = id => result.batches.find(batch => batch.id === id);
  assert.equal(at("B15").inPot, S.parseLocalDateTime("2026-12-19T03:15"));
  assert.equal(at("B14").inPot, S.parseLocalDateTime("2026-12-19T04:12"));
  assert.equal(at("B13").inPot, S.parseLocalDateTime("2026-12-19T03:25"));
  assert.equal(at("B14").cook, 180);
  assert.equal(at("B7").inPot, S.parseLocalDateTime("2026-12-19T03:55"));
  assert.equal(at("B6").inPot, S.parseLocalDateTime("2026-12-19T04:00"));
  assert.equal(at("B1").inPot, S.parseLocalDateTime("2026-12-19T04:25"));
  assert.ok(result.events.some(event => event.id === "B15" && event.kind === "进锅"));
});

test("blank spec start inherits round spacing and invalid time removes affected batches", () => {
  const plan = {
    ...round("2026-12-18T20:50", 18),
    specs: [{ name: "10以上", pots: 1 }, { name: "3.4/4.5", pots: 2, start: "" }]
  };
  assert.deepEqual(S.buildSchedule([plan]).batches.map(batch => batch.inPot),
    ["2026-12-18T20:50", "2026-12-18T20:55", "2026-12-18T21:00"].map(S.parseLocalDateTime));
  plan.specs[1].start = "invalid";
  const invalid = S.buildSchedule([plan]);
  assert.equal(invalid.batches.length, 1);
  assert.ok(invalid.errors.some(error => error.includes("首锅进锅时间无效")));
  plan.overrides = { 1: { start: "2026-12-18T21:10" } };
  assert.equal(S.buildSchedule([plan]).batches.find(batch => batch.id === "A2").inPot,
    S.parseLocalDateTime("2026-12-18T21:10"));
});

test("time-only spec start derives its date from the round and rolls past midnight", () => {
  const plan = {
    ...round("2026-12-18T20:50", 18),
    specs: [
      { name: "10以上", pots: 1, startTime: "20:50" },
      { name: "3.4/4.5", pots: 2, startTime: "01:30" }
    ]
  };
  const result = S.buildSchedule([plan]);
  assert.deepEqual(result.batches.map(batch => batch.inPot),
    ["2026-12-18T20:50", "2026-12-19T01:30", "2026-12-19T01:35"].map(S.parseLocalDateTime));
  assert.equal(S.resolveStartTime(S.parseLocalDateTime(plan.start), "25:10"), null);
  assert.equal(S.resolveStartTime(S.parseLocalDateTime(plan.start), "21:00"), S.parseLocalDateTime("2026-12-18T21:00"));
  plan.specs[1].startTime = "";
  plan.specs[1].start = "2026-12-20T03:00";
  assert.equal(S.buildSchedule([plan]).batches[1].inPot, S.parseLocalDateTime("2026-12-20T03:00"));
});

test("catalog choices use editable durations unless the round or pot overrides them", () => {
  const catalog = [
    { id: "large", name: "10以上", cook: "4:38", spray: "2:30" },
    { id: "small", name: "1.8/2.3", cook: "1:40", spray: "1:10" }
  ];
  const plan = {
    ...round("2026-12-18T20:50", 18, "5:00", "3:00", { 2: { spray: "0:45" } }),
    specs: [{ presetId: "large", pots: 1 }, { presetId: "small", pots: 2, cook: "2:00" }]
  };
  const first = S.buildSchedule([plan], catalog);
  assert.deepEqual(first.batches.map(batch => [batch.spec, batch.cook, batch.spray]), [
    ["10以上", 278, 150], ["1.8/2.3", 120, 70], ["1.8/2.3", 120, 45]
  ]);
  catalog[1].name = "小规格";
  catalog[1].spray = "1:25";
  const updated = S.buildSchedule([plan], catalog);
  assert.equal(updated.batches[1].spec, "小规格");
  assert.equal(updated.batches[1].spray, 85);
  assert.equal(updated.batches[2].spray, 45);
  assert.equal(updated.batches[1].cook, 120);
  assert.deepEqual(updated.errors, []);
});

test("missing catalog durations fall back to round defaults and invalid catalog values warn", () => {
  const catalog = [{ id: "small", name: "3.4/4.5", cook: "", spray: "" }];
  const plan = { ...round("2026-12-18T20:50", 6), specs: [{ presetId: "small", pots: 1 }] };
  assert.deepEqual(S.buildSchedule([plan], catalog).batches.map(batch => [batch.cook, batch.spray]), [[278, 150]]);
  catalog[0].cook = "bad";
  assert.ok(S.buildSchedule([plan], catalog).errors.some(error => error.includes("规格库")));
  assert.equal(S.buildSchedule([plan], catalog).batches.length, 0);
});

test("spec durations affect only their pots and per-pot values take precedence", () => {
  const plan = {
    ...round("2026-12-18T20:50", 90, "4:38", "2:30", { 9: { cook: "2:10", spray: "1:05" } }),
    specs: [
      { name: "3.4/4.5", pots: 9, cook: "3:20", spray: "2:00" },
      { name: "1.8/2.3", pots: 6, cook: "1:50", spray: "1:30" }
    ]
  };
  const result = S.buildSchedule([plan]);
  const byId = id => result.batches.find(batch => batch.id === id);
  assert.deepEqual([byId("A9").cook, byId("A9").spray], [200, 120]);
  assert.deepEqual([byId("A10").cook, byId("A10").spray], [130, 65]);
  assert.deepEqual([byId("A11").cook, byId("A11").spray], [110, 90]);
  assert.equal(byId("A11").outPot - byId("A11").inPot, 110 * 60000);
  assert.equal(byId("A11").inRoom - byId("A11").endSpray, 3 * 60000);
  assert.deepEqual(result.errors, []);
});

test("blank spec durations inherit the round and invalid durations flag affected pots", () => {
  const plan = { ...round("2026-12-18T20:50", 12), specs: [{ name: "10以上", pots: 2, cook: "", spray: "" }] };
  const inherited = S.buildSchedule([plan]);
  assert.deepEqual(inherited.batches.map(batch => [batch.cook, batch.spray]), [[278, 150], [278, 150]]);
  plan.specs[0].cook = "0:00";
  const invalid = S.buildSchedule([plan]);
  assert.equal(invalid.batches.length, 0);
  assert.ok(invalid.errors.some(error => error.includes("规格及逐锅设置")));
  plan.overrides = { 1: { cook: "3:00" } };
  assert.equal(S.buildSchedule([plan]).batches.find(batch => batch.id === "A2").cook, 180);
});

test("spec totals and blank names are reported without losing batch times", () => {
  const result = S.buildSchedule([{ ...round("2026-12-18T20:50", 90), specs: [{ name: "3.4/4.5", pots: 9 }, { name: "", pots: 5 }] }]);
  assert.equal(result.batches.length, 15);
  assert.ok(result.errors.some(error => error.includes("未选择有效规格")));
  assert.ok(result.errors.some(error => error.includes("合计 14 锅")));
  assert.equal(result.batches[14].spec, "");
  assert.equal(S.buildSchedule([round("2026-12-18T20:50", 6)]).errors.length, 0);
});

test("later out-pot detects previous spray and room transfer", () => {
  const first = round("2026-12-18T20:50", 6);
  const duringSpray = S.buildSchedule([first, round("2026-12-18T22:00", 6, "5:00")]);
  assert.ok(duringSpray.warnings.some(w => w.type === "spray"));
  assert.ok(duringSpray.warnings.some(w => w.type === "bay"));
  const duringTransfer = S.buildSchedule([first, round("2026-12-18T22:00", 6, "6:02")]);
  assert.ok(duringTransfer.warnings.some(w => w.type === "transfer"));
  assert.ok(!duringTransfer.warnings.some(w => w.type === "bay"));
});

test("pot collision and clean later round", () => {
  const collided = S.buildSchedule([
    { ...round("2026-12-18T20:50", 6), productionDay: "2026-12-18" },
    { ...round("2026-12-19T00:00", 6), productionDay: "2026-12-18" }
  ]);
  assert.ok(collided.warnings.some(w => w.type === "pot"));
  const clear = S.buildSchedule([round("2026-12-18T20:50", 6), round("2026-12-19T03:00", 6)]);
  assert.equal(clear.warnings.length, 0);
});

test("third round checks an earlier batch still occupying the bay", () => {
  const result = S.buildSchedule([
    round("2026-12-18T20:00", 6, "1:00", "10:00"),
    round("2026-12-18T22:00", 6, "1:00", "1:00"),
    round("2026-12-18T23:00", 6, "1:00", "1:00")
  ]);
  assert.ok(result.warnings.some(w => w.previous === "A1" && w.next === "C1" && w.type === "spray"));
});

test("out-of-order spray intervals avoid false occupancy warnings", () => {
  const result = S.buildSchedule([
    round("2026-12-18T20:00", 6, "10:00", "1:00"),
    round("2026-12-18T21:00", 6, "1:00", "1:00")
  ]);
  assert.ok(result.warnings.some(w => w.type === "pot"));
  assert.ok(!result.warnings.some(w => w.type === "spray" || w.type === "bay"));
});

test("invalid values do not create phantom batches", () => {
  const result = S.buildSchedule([round("bad", 91), round("2026-12-18T20:50", 1, "0:00")]);
  assert.equal(result.batches.length, 0);
  assert.ok(result.errors.length >= 3);
  const badDay = S.buildSchedule([{ ...round("2026-12-18T20:50", 6), productionDay: "2026-02-30" }]);
  assert.equal(badDay.batches.length, 0);
  assert.ok(badDay.errors.some(error => error.includes("生产日期")));
  assert.equal(S.buildSchedule([{ ...round("2026-12-18T20:50", 6), productionDay: "" }]).batches.length, 0);
});
