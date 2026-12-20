const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("./schedule.js");

const plan = { productionDay: "2026-12-18", start: "2026-12-18T20:50" };
const group = (carts, extra = {}) => ({
  name: "10以上", carts, cook: "4:38", spray: "2:30",
  stagger: 5, toSpray: 3, toRoom: 3, ...extra
});
const round = (specs, direction = "forward", overrides = {}) => ({ direction, specs, overrides });
const build = (rounds, catalog = [], settings = plan) => S.buildSchedule(rounds, catalog, settings);
const at = (result, id) => result.batches.find(batch => batch.id === id);
const minutes = (a, b) => (a - b) / 60000;

test("shared start crosses midnight with transfer intervals", () => {
  const result = build([round([group(90)])]);
  assert.equal(result.batches.length, 15);
  assert.equal(at(result, "A1").inPot, S.parseLocalDateTime(plan.start));
  assert.equal(minutes(at(result, "A15").inPot, at(result, "A1").inPot), 70);
  assert.equal(at(result, "A1").outPot, S.parseLocalDateTime("2026-12-19T01:28"));
  assert.equal(minutes(at(result, "A1").inSpray, at(result, "A1").outPot), 3);
  assert.equal(minutes(at(result, "A1").inRoom, at(result, "A1").endSpray), 3);
  assert.deepEqual(result.errors, []);
});

test("one direction applies to every round independently of date", () => {
  const rounds = [round([group(18)]), round([group(18)], "reverse"), round([group(12)])];
  const forward = build(rounds, [], { ...plan, direction: "forward" });
  assert.deepEqual(forward.batches.map(batch => batch.id), ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2"]);
  const reverse = build(rounds, [], { ...plan, direction: "reverse" });
  assert.deepEqual(reverse.batches.map(batch => batch.id), ["A15", "A14", "A13", "B15", "B14", "B13", "C15", "C14"]);
  assert.deepEqual(S.potOrder([{ direction: "reverse" }], 0, 3), [15, 14, 13]);
});

test("spec carts independently fill pots, including partial pots", () => {
  const result = build([round([group(13), group(8, { name: "小规格" })])]);
  assert.deepEqual(result.batches.map(batch => [batch.id, batch.spec, batch.carts]),
    [["A1", "10以上", 5], ["A2", "10以上", 4], ["A3", "10以上", 4],
      ["A4", "小规格", 4], ["A5", "小规格", 4]]);
  assert.equal(at(result, "A4").inPot, S.parseLocalDateTime("2026-12-18T21:05"));
});

test("each spec controls pot spacing and both transfer intervals", () => {
  const result = build([round([
    group(12, { stagger: 7, toSpray: 4, toRoom: 8 }),
    group(12, { name: "小规格", stagger: 2, toSpray: 10, toRoom: 1 })
  ])]);
  assert.equal(minutes(at(result, "A2").inPot, at(result, "A1").inPot), 7);
  assert.equal(minutes(at(result, "A3").inPot, at(result, "A1").inPot), 14);
  assert.equal(minutes(at(result, "A4").inPot, at(result, "A3").inPot), 2);
  assert.equal(minutes(at(result, "A1").inSpray, at(result, "A1").outPot), 4);
  assert.equal(minutes(at(result, "A1").inRoom, at(result, "A1").endSpray), 8);
  assert.equal(minutes(at(result, "A3").inSpray, at(result, "A3").outPot), 10);
  assert.equal(minutes(at(result, "A3").inRoom, at(result, "A3").endSpray), 1);
});

test("spec start rolls to the next day and per-pot override wins", () => {
  const result = build([round([
    group(6), group(12, { name: "小规格", startTime: "01:30", stagger: 9 })
  ], "reverse", { 12: { start: "2026-12-19T01:42", cook: "3:00" } })]);
  assert.equal(at(result, "A15").inPot, S.parseLocalDateTime(plan.start));
  assert.equal(at(result, "A14").inPot, S.parseLocalDateTime("2026-12-19T01:30"));
  assert.equal(at(result, "A13").cook, 180);
  assert.equal(at(result, "A13").inPot, S.parseLocalDateTime("2026-12-19T01:42"));
});

test("first spec time uses the cooking date even when earlier than plan start", () => {
  const result = build([round([group(6, { startTime: "19:00" })])]);
  assert.equal(at(result, "A1").inPot, S.parseLocalDateTime("2026-12-18T19:00"));
});

test("catalog durations apply per spec, with group and pot precedence", () => {
  const catalog = [{ id: "large", name: "大鱼", cook: "4:38", spray: "2:30" }];
  const result = build([round([
    group(6, { presetId: "large", cook: "", spray: "" }),
    group(6, { presetId: "large", cook: "2:00", spray: "" })
  ], "forward", { 1: { spray: "1:00" } })], catalog);
  assert.deepEqual(result.batches.map(batch => [batch.spec, batch.cook, batch.spray]),
    [["大鱼", 278, 150], ["大鱼", 120, 60]]);
});

test("catalog intervals apply per spec and group overrides take precedence", () => {
  const catalog = [
    { id: "large", name: "大鱼", cook: "4:38", spray: "2:30", stagger: 7, toSpray: 4 },
    { id: "small", name: "小鱼", cook: "2:00", spray: "1:00", stagger: 2, toSpray: 8 }
  ];
  const result = build([round([
    { presetId: "large", pots: 2, carts: 8, toRoom: 3 },
    { presetId: "small", pots: 2, carts: 9, stagger: 3, toSpray: 10, toRoom: 3 }
  ])], catalog);
  assert.deepEqual(result.batches.map(batch => batch.carts), [4, 4, 5, 4]);
  assert.equal(minutes(at(result, "A2").inPot, at(result, "A1").inPot), 7);
  assert.equal(minutes(at(result, "A4").inPot, at(result, "A3").inPot), 3);
  assert.equal(minutes(at(result, "A1").inSpray, at(result, "A1").outPot), 4);
  assert.equal(minutes(at(result, "A3").inSpray, at(result, "A3").outPot), 10);
  assert.deepEqual(result.errors, []);
});

test("explicit pot count enforces one to six carts per pot", () => {
  const valid = build([round([group(9, { pots: 3 })])]);
  assert.deepEqual(valid.batches.map(batch => batch.carts), [3, 3, 3]);
  const tooFew = build([round([group(2, { pots: 3 })])]);
  assert.equal(tooFew.batches.length, 0);
  assert.ok(tooFew.errors.some(error => error.includes("每锅 1–6 车")));
  const tooMany = build([round([group(13, { pots: 2 })])]);
  assert.equal(tooMany.batches.length, 0);
  assert.ok(tooMany.errors.some(error => error.includes("每锅 1–6 车")));
});

test("invalid durations, intervals and excess pots cannot create misleading batches", () => {
  const missing = build([round([group(6, { cook: "", spray: "" })])]);
  assert.equal(missing.batches.length, 0);
  assert.ok(missing.errors.some(error => error.includes("蒸煮和喷淋")));
  const invalid = build([round([group(6, { toSpray: -1 })])]);
  assert.equal(invalid.batches.length, 0);
  assert.ok(invalid.errors.some(error => error.includes("间隔")));
  const over = build([round([group(90), group(6)])]);
  assert.equal(over.batches.length, 0);
  assert.ok(over.errors.some(error => error.includes("最多 15 锅")));
  assert.equal(build([round([group(6)])], [], { productionDay: "", start: plan.start }).batches.length, 0);
});

test("later out-pot checks the previous spray and room transfer", () => {
  const first = round([group(6, { cook: "1:00", spray: "2:00", toRoom: 10 })]);
  const spraying = build([first, round([group(6, { startTime: "21:55", cook: "1:00" })])]);
  assert.ok(spraying.warnings.some(w => w.type === "spray"));
  const transferring = build([first, round([group(6, { startTime: "21:55", cook: "2:06" })])]);
  assert.ok(transferring.warnings.some(w => w.type === "transfer"));
  const collision = build([first, round([group(6, { startTime: "21:20" })])]);
  assert.ok(collision.warnings.some(w => w.type === "pot"));
});

test("third round checks an earlier batch occupying the spray bay", () => {
  const result = build([
    round([group(6, { cook: "1:00", spray: "10:00" })]),
    round([group(6, { startTime: "22:00", cook: "1:00", spray: "1:00" })]),
    round([group(6, { startTime: "23:00", cook: "1:00", spray: "1:00" })])
  ], [], { productionDay: "2026-12-18", start: "2026-12-18T20:00" });
  assert.ok(result.warnings.some(w => w.previous === "A1" && w.next === "C1" && w.type === "spray"));
});
