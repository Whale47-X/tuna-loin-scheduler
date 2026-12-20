(function (root) {
  "use strict";

  const HOUR = 3600000;
  const EPS = 1e-7;
  const schedule = typeof module !== "undefined" && module.exports ? require("./schedule.js") : root.Schedule;

  function buildPeeling(batches, catalog, plan = {}) {
    const errors = [];
    const arrivals = batches.map(batch => ({ time: batch.readyAt ?? batch.inRoom, spec: batch.spec, carts: batch.carts, id: batch.id }))
      .filter(item => Number.isFinite(item.time) && item.spec && item.carts > 0)
      .sort((a, b) => a.time - b.time);
    const windows = (plan.windows || []).map((item, index) => ({
      start: schedule.parseLocalDateTime(item.start),
      end: schedule.parseLocalDateTime(item.end),
      index
    }));
    windows.forEach((item, index) => {
      if (item.start === null || item.end === null || item.end <= item.start) errors.push(`去皮时段 ${index + 1}：开始和结束时间无效。`);
      if (index && item.start !== null && windows[index - 1].end !== null && item.start < windows[index - 1].end) {
        errors.push(`去皮时段 ${index + 1}：请按时间顺序填写，时段不能重叠。`);
      }
    });
    if (!windows.length) errors.push("请添加去皮工作时段。");

    const requested = new Map();
    const blocks = (plan.blocks || []).map((item, index) => {
      const preset = catalog.find(entry => entry.id === item.presetId);
      const spec = preset?.name?.trim() || "";
      const carts = Number(item.carts);
      const rate = Number(preset?.peelRate);
      if (!spec) errors.push(`去皮任务 ${index + 1}：请选择有效规格。`);
      if (!Number.isInteger(carts) || carts < 1) errors.push(`去皮任务 ${index + 1}：车数须为正整数。`);
      if (!Number.isFinite(rate) || rate <= 0) errors.push(`去皮任务 ${index + 1}：请在规格时长库设置去皮速度。`);
      if (spec && Number.isInteger(carts) && carts > 0) requested.set(spec, (requested.get(spec) || 0) + carts);
      return { index, spec, carts, rate, parts: [], done: 0, start: null, end: null, status: "待排" };
    });
    const totals = new Map();
    arrivals.forEach(item => totals.set(item.spec, (totals.get(item.spec) || 0) + item.carts));
    if (errors.length) return { arrivals, windows, blocks, errors, parts: [], invalid: true };
    requested.forEach((count, spec) => {
      if (count > (totals.get(spec) || 0)) errors.push(`${spec}：去皮任务共 ${count} 车，蒸煮计划仅有 ${totals.get(spec) || 0} 车。`);
    });

    const consumed = new Map();
    const parts = [];
    let cursor = windows[0].start;
    let windowIndex = 0;
    for (const block of blocks) {
      let remaining = block.carts;
      while (remaining > EPS && windowIndex < windows.length) {
        const window = windows[windowIndex];
        if (cursor < window.start) {
          const part = { kind: "break", start: cursor, end: window.start, block: block.index, spec: block.spec, carts: 0 };
          block.parts.push(part); parts.push(part);
          cursor = window.start;
        }
        if (cursor >= window.end - 1) { windowIndex++; continue; }
        const arrived = arrivals.filter(item => item.spec === block.spec && item.time <= cursor).reduce((sum, item) => sum + item.carts, 0);
        const stock = arrived - (consumed.get(block.spec) || 0);
        const nextArrival = arrivals.find(item => item.spec === block.spec && item.time > cursor);
        const boundary = Math.min(window.end, nextArrival?.time ?? Infinity);
        if (stock <= EPS) {
          const part = { kind: "wait", start: cursor, end: boundary, block: block.index, spec: block.spec, carts: 0 };
          if (part.end > part.start) { block.parts.push(part); parts.push(part); }
          cursor = boundary;
          continue;
        }
        if (block.start === null) block.start = cursor;
        const done = Math.min(remaining, stock, (boundary - cursor) / HOUR * block.rate);
        const end = Math.min(boundary, cursor + done / block.rate * HOUR);
        const part = { kind: "work", start: cursor, end, block: block.index, spec: block.spec, carts: done };
        block.parts.push(part); parts.push(part);
        block.done += done;
        consumed.set(block.spec, (consumed.get(block.spec) || 0) + done);
        remaining -= done;
        cursor = end;
      }
      if (remaining <= EPS) {
        block.done = block.carts;
        block.end = cursor;
        block.status = "完成排程";
      } else {
        const short = (totals.get(block.spec) || 0) - (consumed.get(block.spec) || 0) < remaining - EPS;
        block.status = short ? "供鱼不足" : "工作时段不足";
        errors.push(`去皮任务 ${block.index + 1}：尚有 ${Math.ceil(remaining - EPS)} 车未排完，${short ? "请核对供鱼量" : "请增加工作时段"}。后续任务暂停。`);
        break;
      }
    }
    return { arrivals, windows, blocks, errors, parts };
  }

  function stockAt(result, time) {
    const stock = new Map();
    result.arrivals.filter(item => item.time <= time).forEach(item => stock.set(item.spec, (stock.get(item.spec) || 0) + item.carts));
    result.parts.filter(item => item.kind === "work" && item.start < time).forEach(item => {
      const done = item.carts * Math.min(1, (time - item.start) / (item.end - item.start));
      stock.set(item.spec, (stock.get(item.spec) || 0) - done);
    });
    stock.forEach((count, spec) => { if (count < EPS) stock.set(spec, 0); });
    return stock;
  }

  // Replay the remaining queue using only fish already in the room.
  function coverageAt(result, time) {
    const stock = stockAt(result, time);
    let until = null;
    for (const part of result.parts) {
      if (part.end <= time || part.kind === "break") continue;
      const available = stock.get(part.spec) || 0;
      if (part.kind === "wait" || available <= EPS) break;
      const start = Math.max(part.start, time);
      const rate = result.blocks[part.block].rate;
      const needed = (part.end - start) / HOUR * rate;
      if (available + EPS < needed) return start + available / rate * HOUR;
      until = part.end;
      stock.set(part.spec, available - needed);
    }
    return until;
  }

  const api = { buildPeeling, stockAt, coverageAt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Peeling = api;
})(typeof window !== "undefined" ? window : globalThis);
