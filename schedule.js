(function (root) {
  "use strict";

  const POTS = 15;
  const CARTS_PER_POT = 6;
  const STAGGER_MIN = 5;
  const TRANSFER_MIN = 3;
  const MINUTE = 60000;

  function parseDuration(value) {
    const text = String(value ?? "").trim();
    const match = /^(\d{1,3}):([0-5]\d)$/.exec(text);
    const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : /^\d+$/.test(text) ? Number(text) : NaN;
    return Number.isInteger(minutes) && minutes > 0 && minutes <= 1440 ? minutes : null;
  }

  function durationText(minutes) {
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  }

  function addMinutes(time, minutes) {
    return time + minutes * MINUTE;
  }

  function parseLocalDateTime(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.getTime();
  }

  function resolveStartTime(roundStart, value) {
    if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
    const date = new Date(roundStart);
    const [hours, minutes] = value.split(":").map(Number);
    date.setHours(hours, minutes, 0, 0);
    if (date.getTime() < roundStart) date.setDate(date.getDate() + 1);
    return date.getTime();
  }

  function roundName(index) {
    return index < 26 ? String.fromCharCode(65 + index) : `R${index + 1}`;
  }

  function productionDay(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return date.getTime() / 86400000;
  }

  function potOrder(rounds, roundIndex, count) {
    const baseDate = rounds[0]?.productionDay ?? rounds[0]?.start?.slice(0, 10);
    const currentDate = rounds[roundIndex]?.productionDay ?? baseDate;
    const baseDay = productionDay(baseDate);
    const currentDay = productionDay(currentDate);
    const reverse = baseDay !== null && currentDay !== null &&
      Math.abs(currentDay - baseDay) % 2 === 1;
    return Array.from({ length: count }, (_, index) => reverse ? POTS - index : index + 1);
  }

  function buildSchedule(rounds, catalog = []) {
    const batches = [];
    const errors = [];
    catalog.forEach((item, index) => {
      if (!String(item.name ?? "").trim()) errors.push(`规格库：第 ${index + 1} 个规格名称不能为空。`);
      if (catalog.some((other, otherIndex) => otherIndex < index && String(other.name ?? "").trim() === String(item.name ?? "").trim())) {
        errors.push(`规格库：规格“${item.name}”重复。`);
      }
      if (item.cook && parseDuration(item.cook) === null) errors.push(`规格库：${item.name || index + 1} 的蒸煮时长无效。`);
      if (item.spray && parseDuration(item.spray) === null) errors.push(`规格库：${item.name || index + 1} 的喷淋时长无效。`);
    });
    rounds.forEach((round, roundIndex) => {
      const name = roundName(roundIndex);
      const carts = Number(round.carts);
      const start = parseLocalDateTime(round.start);
      const day = round.productionDay ?? rounds[0]?.productionDay ?? rounds[0]?.start?.slice(0, 10);
      const cookDefault = parseDuration(round.cook);
      const sprayDefault = parseDuration(round.spray);
      if (!Number.isInteger(carts) || carts < 1 || carts > POTS * CARTS_PER_POT) {
        errors.push(`${name}轮：蒸煮车数须为 1–90。`);
      }
      if (start === null) errors.push(`${name}轮：请选择有效的开始日期和时间。`);
      if (productionDay(day) === null) errors.push(`${name}轮：请选择有效的生产日期。`);
      if (cookDefault === null) errors.push(`${name}轮：蒸煮时长须为 1 分钟至 24 小时。`);
      if (sprayDefault === null) errors.push(`${name}轮：喷淋时长须为 1 分钟至 24 小时。`);
      if (!Number.isInteger(carts) || carts < 1 || carts > 90 || start === null || productionDay(day) === null || cookDefault === null || sprayDefault === null) return;

      const count = Math.ceil(carts / CARTS_PER_POT);
      const order = potOrder(rounds, roundIndex, count);
      const potSpecs = Array(count).fill("");
      const potGroups = Array(count).fill(null);
      const potStarts = Array.from({ length: count }, (_, index) => addMinutes(start, index * STAGGER_MIN));
      if (Array.isArray(round.specs)) {
        let allocated = 0;
        round.specs.forEach((group, groupIndex) => {
          const preset = group.presetId ? catalog.find(item => item.id === group.presetId) : null;
          const label = String(group.presetId ? preset?.name ?? "" : group.name ?? "").trim();
          const pots = Number(group.pots);
          if (!label) errors.push(`${name}轮：第 ${groupIndex + 1} 个规格未选择有效规格。`);
          if (group.presetId && !preset) errors.push(`${name}轮：第 ${groupIndex + 1} 个规格已不在规格库中。`);
          if (!Number.isInteger(pots) || pots < 1 || pots > POTS) {
            errors.push(`${name}轮：第 ${groupIndex + 1} 个规格的锅数须为 1–15。`);
            return;
          }
          const expected = addMinutes(start, allocated * STAGGER_MIN);
          const groupStart = group.startTime
            ? resolveStartTime(start, group.startTime)
            : group.start ? parseLocalDateTime(group.start) : expected;
          if (groupStart === null) errors.push(`${name}轮：第 ${groupIndex + 1} 个规格的首锅进锅时间无效。`);
          for (let index = allocated; index < Math.min(allocated + pots, count); index++) {
            potSpecs[index] = label;
            potGroups[index] = group;
            potStarts[index] = groupStart === null ? null : addMinutes(groupStart, (index - allocated) * STAGGER_MIN);
          }
          allocated += pots;
        });
        if (allocated !== count) errors.push(`${name}轮：各规格锅数合计 ${allocated} 锅，应等于本轮 ${count} 锅。`);
      }
      for (let index = 0; index < count; index++) {
        const lane = order[index];
        const override = round.overrides?.[lane - 1] || {};
        const group = potGroups[index];
        const preset = group?.presetId ? catalog.find(item => item.id === group.presetId) : null;
        const cook = parseDuration(override.cook || group?.cook || preset?.cook || round.cook);
        const spray = parseDuration(override.spray || group?.spray || preset?.spray || round.spray);
        if (cook === null || spray === null) {
          errors.push(`${name}${lane}：蒸煮和喷淋时长须为 1 分钟至 24 小时，请检查规格及逐锅设置。`);
          continue;
        }
        const inPot = override.start ? parseLocalDateTime(override.start) : potStarts[index];
        if (inPot === null) {
          errors.push(`${name}${lane}：进锅时间无效，请检查规格首锅及逐锅设置。`);
          continue;
        }
        const outPot = addMinutes(inPot, cook);
        const inSpray = addMinutes(outPot, TRANSFER_MIN);
        const endSpray = addMinutes(inSpray, spray);
        const inRoom = addMinutes(endSpray, TRANSFER_MIN);
        batches.push({
          id: `${name}${lane}`,
          round: name,
          roundIndex,
          lane,
          sequence: index + 1,
          carts: Math.min(CARTS_PER_POT, carts - index * CARTS_PER_POT),
          spec: potSpecs[index],
          cook,
          spray,
          inPot,
          outPot,
          inSpray,
          endSpray,
          inRoom
        });
      }
    });

    const warnings = [];
    for (let lane = 1; lane <= POTS; lane++) {
      const laneBatches = batches.filter(batch => batch.lane === lane).sort((a, b) => a.inPot - b.inPot);
      for (let index = 1; index < laneBatches.length; index++) {
        const next = laneBatches[index];
        for (const previous of laneBatches.slice(0, index)) {
          if (next.inPot < previous.outPot) {
            warnings.push({ type: "pot", lane, previous: previous.id, next: next.id, time: next.inPot,
              text: `${next.id} 进锅时，${previous.id} 尚未出锅。` });
          }
          if (next.outPot >= previous.inSpray && next.outPot < previous.endSpray) {
            warnings.push({ type: "spray", lane, previous: previous.id, next: next.id, time: next.outPot,
              text: `${next.id} 出锅时，${previous.id} 仍在 ${lane} 号喷淋栏喷淋。` });
          } else if (next.outPot >= previous.endSpray && next.outPot < previous.inRoom) {
            warnings.push({ type: "transfer", lane, previous: previous.id, next: next.id, time: next.outPot,
              text: `${next.id} 出锅时，${previous.id} 喷淋已结束，但尚未进喷雾间。` });
          }
          if (next.inSpray < previous.inRoom && next.inRoom > previous.inSpray) {
            const text = next.inSpray < previous.inSpray
              ? `${next.id} 与 ${previous.id} 的 ${lane} 号喷淋栏使用时间重叠。`
              : `${next.id} 要进 ${lane} 号喷淋栏时，${previous.id} 尚未移入喷雾间。`;
            warnings.push({ type: "bay", lane, previous: previous.id, next: next.id, time: next.inSpray, text });
          }
        }
      }
    }
    warnings.sort((a, b) => a.time - b.time);

    const events = batches.flatMap(batch => [
      { time: batch.inPot, id: batch.id, lane: batch.lane, kind: "进锅", tone: "cook", carts: batch.carts, spec: batch.spec },
      { time: batch.outPot, id: batch.id, lane: batch.lane, kind: "出锅", tone: "cook", carts: batch.carts, spec: batch.spec },
      { time: batch.inSpray, id: batch.id, lane: batch.lane, kind: "进喷淋", tone: "spray", carts: batch.carts, spec: batch.spec },
      { time: batch.endSpray, id: batch.id, lane: batch.lane, kind: "喷淋结束", tone: "spray", carts: batch.carts, spec: batch.spec },
      { time: batch.inRoom, id: batch.id, lane: batch.lane, kind: "进喷雾间", tone: "room", carts: batch.carts, spec: batch.spec }
    ]).sort((a, b) => a.time - b.time || a.lane - b.lane);
    return { batches, warnings, events, errors };
  }

  function statusAt(batch, time) {
    if (time < batch.inPot) return "待进锅";
    if (time < batch.outPot) return "蒸煮中";
    if (time < batch.inSpray) return "去喷淋栏";
    if (time < batch.endSpray) return "喷淋中";
    if (time < batch.inRoom) return "去喷雾间";
    return "已进喷雾间";
  }

  const api = { POTS, CARTS_PER_POT, STAGGER_MIN, TRANSFER_MIN, parseDuration, durationText, parseLocalDateTime, resolveStartTime, roundName, potOrder, buildSchedule, statusAt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Schedule = api;
})(typeof window !== "undefined" ? window : globalThis);
