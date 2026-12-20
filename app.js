(function () {
  "use strict";

  const S = window.Schedule;
  const KEY = "tuna-cook-schedule-v2";
  const OLD_KEY = "tuna-cook-schedule-v1";
  const $ = id => document.getElementById(id);
  const pad = value => String(value).padStart(2, "0");
  const localInput = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const fullStamp = time => localInput(new Date(time)).replace("T", " ");
  const stamp = time => {
    const date = new Date(time);
    return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  const clock = time => `${pad(new Date(time).getHours())}:${pad(new Date(time).getMinutes())}`;
  const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const rates = new Map([["10以上",60],["3.4/4.5",55],["1.8/2.3",36],["2.8/3.4",36],["1.4/1.8",28],["1.4以下",20]]);
  const defaultCatalog = () => [...rates].map(([name, peelRate], i) => ({
    id: `spec-${i + 1}`, name, peelRate, cook: i ? "" : "4:38", spray: i ? "" : "2:30", stagger: 5, toSpray: 3
  }));
  const presetFor = group => state.catalog.find(item => item.id === group?.presetId);
  const nextPresetId = () => `spec-${Math.max(0, ...state.catalog.map(item => Number(/^spec-(\d+)$/.exec(item.id)?.[1]) || 0)) + 1}`;

  function example() {
    const day = new Date();
    day.setHours(20, 50, 0, 0);
    return {
      productionDay: localInput(day).slice(0, 10),
      start: localInput(day),
      direction: "forward",
      rounds: [
        { overrides: {}, specs: [{ presetId: "spec-1", pots: 15, carts: 90, toRoom: 3 }] },
        { overrides: {}, specs: [
          { presetId: "spec-2", pots: 9, carts: 54, startTime: "03:00", cook: "4:38", spray: "2:30", toRoom: 3 },
          { presetId: "spec-3", pots: 6, carts: 36, cook: "4:38", spray: "2:30", toRoom: 3 }
        ] }
      ],
      catalog: defaultCatalog(),
      watch: localInput(new Date(day.getTime() + 10 * 60000))
    };
  }

  function load() {
    try {
      const current = localStorage.getItem(KEY);
      const saved = JSON.parse(current || localStorage.getItem(OLD_KEY));
      if (saved && Array.isArray(saved.rounds) && saved.rounds.length && typeof saved.watch === "string") {
        if (!Array.isArray(saved.catalog)) saved.catalog = defaultCatalog();
        saved.productionDay ??= saved.rounds[0].productionDay || saved.rounds[0].start?.slice(0, 10) || "";
        saved.start ??= saved.rounds[0].start || "";
        saved.direction ??= saved.rounds[0].direction || "forward";
        const legacyIntervals = saved.catalog.every(preset => preset.stagger === undefined && preset.toSpray === undefined);
        saved.catalog.forEach(preset => {
          preset.stagger ??= 5;
          preset.toSpray ??= 3;
        });
        saved.rounds.forEach((round, index) => {
          if (!Array.isArray(round.specs) || !round.specs.length) {
            round.specs = [{ name: "", pots: Math.max(1, Math.min(15, Math.ceil(Number(round.carts) / 6) || 1)) }];
          }
          let remaining = Number(round.carts) || 90;
          round.specs.forEach((group, groupIndex) => {
            if (group.carts === undefined) {
              group.carts = Math.min(remaining, (Number(group.pots) || 1) * 6);
              remaining -= group.carts;
              if (groupIndex === 0 && index > 0 && !group.start && !group.startTime) group.startTime = round.start?.slice(11, 16) || "";
              if (group.startTime && round.start) {
                const absolute = S.resolveStartTime(S.parseLocalDateTime(round.start), group.startTime);
                if (absolute !== null) group.startTime = clock(absolute);
              }
              if (!group.cook && !saved.catalog.find(item => item.id === group.presetId)?.cook) group.cook = round.cook || "";
              if (!group.spray && !saved.catalog.find(item => item.id === group.presetId)?.spray) group.spray = round.spray || "";
            }
            if (group.start && !group.startTime) group.startTime = group.start.slice(11, 16);
            if (group.startTime) group.start = "";
            group.pots ??= Math.ceil(Number(group.carts) / 6) || 1;
            if (legacyIntervals && group.stagger === 5) group.stagger = "";
            if (legacyIntervals && group.toSpray === 3) group.toSpray = "";
            group.toRoom ??= 3;
            if (group.presetId || !group.name) return;
            let preset = saved.catalog.find(item => item.name === group.name);
            if (!preset) {
              const ids = saved.catalog.map(item => Number(/^spec-(\d+)$/.exec(item.id)?.[1]) || 0);
              preset = { id: `spec-${Math.max(0, ...ids) + 1}`, name: group.name, cook: "", spray: "", stagger: 5, toSpray: 3 };
              saved.catalog.push(preset);
            }
            group.presetId = preset.id;
          });
        });
        if (!current) {
          try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (_) { /* Continue in memory. */ }
        }
        return saved;
      }
    } catch (_) { /* Storage can be unavailable for local files. */ }
    return example();
  }

  let state = load();
  function initPeeling() {
    if (state.peeling) return;
    for (const preset of state.catalog) preset.peelRate ??= rates.get(preset.name?.trim()) ?? "";
    for (const preset of defaultCatalog()) {
      if (!state.catalog.some(p => p.name?.trim() === preset.name)) {
        state.catalog.push({ ...preset, id: nextPresetId() });
      }
    }
    const batches = S.buildSchedule(state.rounds, state.catalog, state).batches;
    const date = new Date(batches.length ? Math.min(...batches.map(b => b.readyAt)) : S.parseLocalDateTime(state.start) ?? Date.now());
    if (date.getHours() >= 19) date.setDate(date.getDate() + 1);
    const day = localInput(date).slice(0,10);
    state.peeling = { auto: true, blocks: [], windows: [
      { start: `${day}T07:00`, end: `${day}T12:00` },
      { start: `${day}T13:00`, end: `${day}T18:00` }
    ] };
  }
  initPeeling();
  const usedPreset = id => state.rounds.some(r => r.specs.some(g => g.presetId === id)) ||
    state.peeling.blocks.some(b => b.presetId === id);
  const expanded = new Set();
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      $("save-indicator").textContent = "已在本机保存";
    } catch (_) {
      $("save-indicator").textContent = "本机保存不可用";
    }
  };

  function renderCatalog() {
    $("catalog").innerHTML = state.catalog.map((preset, index) => {
      const used = usedPreset(preset.id);
      return `<div class="catalog-row">
        <div class="field"><label for="catalog-name-${index}">规格</label><input id="catalog-name-${index}" data-catalog="${index}" data-catalog-field="name" value="${escapeHTML(preset.name)}" placeholder="输入规格名称"></div>
        <div class="field"><label for="catalog-cook-${index}">蒸煮 (时:分)</label><input id="catalog-cook-${index}" data-catalog="${index}" data-catalog-field="cook" inputmode="numeric" value="${escapeHTML(preset.cook || "")}" placeholder="如 4:38"></div>
        <div class="field"><label for="catalog-stagger-${index}">逐锅进锅间隔 (分)</label><input id="catalog-stagger-${index}" type="number" min="0" max="1440" data-catalog="${index}" data-catalog-field="stagger" value="${escapeHTML(preset.stagger)}"></div>
        <div class="field"><label for="catalog-to-spray-${index}">出锅→喷淋 (分)</label><input id="catalog-to-spray-${index}" type="number" min="0" max="1440" data-catalog="${index}" data-catalog-field="toSpray" value="${escapeHTML(preset.toSpray)}"></div>
        <div class="field"><label for="catalog-spray-${index}">喷淋 (时:分)</label><input id="catalog-spray-${index}" data-catalog="${index}" data-catalog-field="spray" inputmode="numeric" value="${escapeHTML(preset.spray || "")}" placeholder="如 2:30"></div>
        <div class="field"><label for="mist-${index}">喷雾 (时:分)</label><input id="mist-${index}" data-catalog="${index}" data-catalog-field="mist" value="${escapeHTML(preset.mist ?? "0:00")}" placeholder="如 0:30"></div>
        <div class="field"><label for="rate-${index}">去皮速度 (车/h)</label><input id="rate-${index}" type="number" min="0.01" step="any" data-catalog="${index}" data-catalog-field="peelRate" value="${escapeHTML(preset.peelRate ?? "")}" placeholder="待设置"></div>
        <button type="button" class="button danger" data-remove-preset="${index}" ${used ? "disabled title=\"先从轮次和去皮任务中移除此规格\"" : ""} aria-label="删除规格 ${escapeHTML(preset.name || index + 1)}">删除</button>
      </div>`;
    }).join("");
  }

  function renderRounds(schedule) {
    $("rounds").innerHTML = state.rounds.map((round, index) => {
      const name = S.roundName(index);
      const count = Math.min(15, round.specs.reduce((total, group) => total + (Number(group.pots) || 0), 0));
      const totalCarts = round.specs.reduce((total, group) => total + (Number(group.carts) || 0), 0);
      const canAddSpec = count < 15 || round.specs.some(group => Number(group.pots) > 1);
      const order = S.potOrder([{ direction: state.direction }], 0, count);
      const batches = schedule.batches.filter(batch => batch.roundIndex === index);
      const rows = Array.from({ length: count }, (_, pot) => {
        const lane = order[pot];
        const override = round.overrides?.[lane - 1] || {};
        let offset = 0;
        const group = round.specs.find(item => {
          const start = offset;
          offset += Number(item.pots) || 0;
          return pot >= start && pot < offset;
        });
        const batch = batches.find(item => item.lane === lane);
        const suggested = batch ? stamp(batch.inPot) : "";
        const preset = presetFor(group);
        return `<tr><td>${name}${lane}</td><td>${escapeHTML(preset?.name || group?.name || "未分配")}</td><td>${batch?.carts ?? "—"} 车</td>
          <td><input type="datetime-local" aria-label="${name}${lane} 进锅时间" data-round="${index}" data-pot="${lane - 1}" data-override="start" value="${escapeHTML(override.start || "")}"><span class="default-time">${suggested ? `默认 ${suggested}` : "请检查时间"}</span></td>
          <td><input aria-label="${name}${lane} 蒸煮时长" data-round="${index}" data-pot="${lane - 1}" data-override="cook" value="${escapeHTML(override.cook || "")}" placeholder="${escapeHTML(group?.cook || preset?.cook || "时:分")}"></td>
          <td><input aria-label="${name}${lane} 喷淋时长" data-round="${index}" data-pot="${lane - 1}" data-override="spray" value="${escapeHTML(override.spray || "")}" placeholder="${escapeHTML(group?.spray || preset?.spray || "时:分")}"></td></tr>`;
      }).join("");
      const specRows = round.specs.map((group, groupIndex) => {
        const priorPots = round.specs.slice(0, groupIndex).reduce((total, item) => total + (Number(item.pots) || 0), 0);
        const actual = batches.find(batch => batch.sequence === priorPots + 1)?.inPot;
        const suggested = actual ? stamp(actual) : "";
        return (
        `<div class="spec-row">
          <div class="field"><label for="spec-choice-${index}-${groupIndex}">规格 ${groupIndex + 1}</label><select id="spec-choice-${index}-${groupIndex}" data-round="${index}" data-spec="${groupIndex}" data-spec-field="presetId"><option value="">选择规格</option>${state.catalog.map(item => `<option value="${escapeHTML(item.id)}" ${group.presetId === item.id ? "selected" : ""}>${escapeHTML(item.name || "未命名规格")}</option>`).join("")}</select></div>
          <div class="field"><label for="spec-pots-${index}-${groupIndex}">锅数</label><input id="spec-pots-${index}-${groupIndex}" type="number" min="1" max="15" step="1" data-round="${index}" data-spec="${groupIndex}" data-spec-field="pots" value="${escapeHTML(group.pots)}"></div>
          <div class="field"><label for="spec-carts-${index}-${groupIndex}">车数</label><input id="spec-carts-${index}-${groupIndex}" type="number" min="1" max="90" step="1" data-round="${index}" data-spec="${groupIndex}" data-spec-field="carts" value="${escapeHTML(group.carts)}"></div>
          <div class="field"><label for="spec-start-${index}-${groupIndex}">首锅进锅 (时:分)</label><input id="spec-start-${index}-${groupIndex}" type="time" data-round="${index}" data-spec="${groupIndex}" data-spec-field="startTime" value="${escapeHTML(group.startTime || group.start?.slice(11, 16) || "")}"><span class="default-time">${suggested ? `生效 ${suggested}` : "请检查时间"}</span></div>
          <button type="button" class="button danger spec-remove" data-remove-spec="${index}" data-spec="${groupIndex}" ${round.specs.length === 1 ? "disabled" : ""} aria-label="删除第 ${index + 1} 轮规格 ${groupIndex + 1}">删除</button>
        </div>`);
      }).join("");
      const advancedRows = round.specs.map((group, groupIndex) => {
        const preset = presetFor(group);
        return `<div class="advanced-spec"><strong>${escapeHTML(preset?.name || group.name || `规格 ${groupIndex + 1}`)}</strong><div class="advanced-grid">
          <div class="field"><label for="spec-cook-${index}-${groupIndex}">蒸煮 (时:分)</label><input id="spec-cook-${index}-${groupIndex}" inputmode="numeric" data-round="${index}" data-spec="${groupIndex}" data-spec-field="cook" value="${escapeHTML(group.cook || "")}" placeholder="${escapeHTML(preset?.cook || "未设置")}"></div>
          <div class="field"><label for="spec-spray-${index}-${groupIndex}">喷淋 (时:分)</label><input id="spec-spray-${index}-${groupIndex}" inputmode="numeric" data-round="${index}" data-spec="${groupIndex}" data-spec-field="spray" value="${escapeHTML(group.spray || "")}" placeholder="${escapeHTML(preset?.spray || "未设置")}"></div>
          <div class="field"><label for="spec-stagger-${index}-${groupIndex}">逐锅进锅间隔 (分)</label><input id="spec-stagger-${index}-${groupIndex}" type="number" min="0" max="1440" data-round="${index}" data-spec="${groupIndex}" data-spec-field="stagger" value="${escapeHTML(group.stagger ?? "")}" placeholder="${escapeHTML(preset?.stagger ?? 5)}"></div>
          <div class="field"><label for="spec-to-spray-${index}-${groupIndex}">出锅→喷淋 (分)</label><input id="spec-to-spray-${index}-${groupIndex}" type="number" min="0" max="1440" data-round="${index}" data-spec="${groupIndex}" data-spec-field="toSpray" value="${escapeHTML(group.toSpray ?? "")}" placeholder="${escapeHTML(preset?.toSpray ?? 3)}"></div>
          <div class="field"><label for="spec-to-room-${index}-${groupIndex}">喷淋→喷雾间 (分)</label><input id="spec-to-room-${index}-${groupIndex}" type="number" min="0" max="1440" data-round="${index}" data-spec="${groupIndex}" data-spec-field="toRoom" value="${escapeHTML(group.toRoom ?? 3)}"></div>
        </div></div>`;
      }).join("");
      const error = schedule.errors.some(text => text.startsWith(`${name}轮`) || new RegExp(`^${name}\\d+：`).test(text));
      return `<article class="round">
        <div class="round-head"><div class="round-title"><span class="round-letter">${name}</span><div>第 ${index + 1} 轮 <span class="round-meta">${count} 锅 · ${totalCarts} 车${error ? " · 需修正" : ""}</span></div></div>
          <div class="round-actions">
            <button type="button" class="button" data-move="${index}" data-step="-1" ${index === 0 ? "disabled" : ""} aria-label="上移第 ${index + 1} 轮">↑ 上移</button>
            <button type="button" class="button" data-move="${index}" data-step="1" ${index === state.rounds.length - 1 ? "disabled" : ""} aria-label="下移第 ${index + 1} 轮">↓ 下移</button>
            <button type="button" class="button" data-toggle="${index}" aria-expanded="${expanded.has(round)}">${expanded.has(round) ? "收起逐锅更改" : "逐锅更改"}</button><button type="button" class="button danger" data-remove="${index}" ${state.rounds.length === 1 ? "disabled" : ""} aria-label="删除第 ${index + 1} 轮">删除</button></div></div>
        <div class="specs"><div class="specs-heading"><strong>鱼的规格</strong><button type="button" class="button" data-add-spec="${index}" ${canAddSpec ? "" : "disabled"}>＋ 添加规格</button></div>${specRows}</div>
        <div class="round-expand" ${expanded.has(round) ? "" : "hidden"}><div class="advanced-specs">${advancedRows}</div><div class="round-expand-title">逐锅时间留空则按规格设置；时长优先级：逐锅、当前规格、规格库。</div><div class="override-scroll"><table class="override-table"><thead><tr><th>锅次</th><th>规格</th><th>车数</th><th>进锅时间</th><th>蒸煮时长</th><th>喷淋时长</th></tr></thead><tbody>${rows}</tbody></table></div></div>
      </article>`;
    }).join("");
  }

  function renderSummary(schedule, time) {
    const active = schedule.batches.filter(batch => batch.inPot <= time && time < batch.readyAt);
    const cooking = active.filter(batch => time < batch.outPot).length;
    const spraying = active.filter(batch => batch.inSpray <= time && time < batch.endSpray).length;
    $("summary").innerHTML = [
      ["计划锅次", schedule.batches.length, `${state.rounds.length} 轮`, ""],
      ["计划蒸煮车", schedule.batches.reduce((total, batch) => total + batch.carts, 0), "车", ""],
      ["指定时刻蒸煮 / 喷淋 / 喷雾", `${cooking} / ${spraying} / ${active.filter(b => b.inRoom <= time).length}`, "锅", ""],
      ["需要核对", schedule.warnings.length, "处冲突", schedule.warnings.length ? "alert" : "good"]
    ].map(([label, value, unit, tone]) => `<div class="metric ${tone}"><div class="metric-label">${label}</div><div class="metric-value">${value}<small>${unit}</small></div></div>`).join("");
  }

  function renderWatch(schedule, time) {
    const active = schedule.batches.filter(batch => batch.inPot <= time && time < batch.readyAt);
    const groups = [
      ["蒸煮中", active.filter(batch => S.statusAt(batch, time) === "蒸煮中")],
      ["喷淋中", active.filter(batch => S.statusAt(batch, time) === "喷淋中")],
      ["喷雾中", active.filter(batch => time >= batch.inRoom)],
      ["转运中", active.filter(batch => S.statusAt(batch, time).startsWith("去"))]
    ];
    $("at-time").innerHTML = `<div class="at-title">${Number.isFinite(time) ? stamp(time) : "请选择有效时刻"} · 当前占用</div>` +
      groups.map(([label, batches]) => `<div class="state-line"><strong>${label}</strong><span>${batches.length ? batches.map(batch => batch.id).join("、") : "无"}</span></div>`).join("");
    const upcoming = schedule.events.filter(event => event.time >= time).slice(0, 12);
    $("upcoming").innerHTML = upcoming.length ? `<div class="event-list">${upcoming.map(event =>
      `<div class="event"><div><div class="event-time">${clock(event.time)}</div><div class="event-day">${stamp(event.time).slice(0, 5)}</div></div><div><span class="event-id">${event.id}</span> · ${escapeHTML(event.spec || "未分配")} · ${event.carts} 车</div><span class="event-kind">${event.kind}</span></div>`
    ).join("")}</div>` : `<div class="empty">此时刻之后没有计划事项。</div>`;
    const previous = schedule.events.filter(event => event.time < time).at(-1);
    const next = schedule.events.find(event => event.time > time);
    $("prev-event").disabled = !previous;
    $("next-event").disabled = !next;
  }

  function renderWarnings(schedule) {
    $("warning-count").textContent = schedule.warnings.length ? `${schedule.warnings.length} 处需核对` : "无冲突";
    $("warning-count").classList.toggle("has-warning", !!schedule.warnings.length);
    $("validation").innerHTML = schedule.errors.map(error => `<div class="error">${escapeHTML(error)}</div>`).join("");
    $("warnings").innerHTML = schedule.warnings.length ? schedule.warnings.map(item =>
      `<div class="warning"><div class="warning-time">${stamp(item.time)}</div><div><strong>${item.previous} → ${item.next} · ${item.lane} 号位</strong><span>${escapeHTML(item.text)}</span></div></div>`
    ).join("") : `<div class="success">已排出的锅次中，同号锅位和喷淋栏没有发现时间冲突。${schedule.errors.length ? "请先修正无效输入，才能完成全部检查。" : ""}</div>`;
  }

  function renderTimeline(schedule, time) {
    if (!schedule.batches.length) {
      $("timeline").innerHTML = `<div class="empty" style="padding:22px">暂无有效锅次。</div>`;
      return;
    }
    const hour = 3600000;
    const start = Math.floor(Math.min(...schedule.batches.map(batch => batch.inPot)) / hour) * hour;
    const end = Math.ceil(Math.max(...schedule.batches.map(batch => batch.readyAt)) / hour) * hour + hour;
    const hours = (end - start) / hour;
    const width = Math.max(1000, hours * 76);
    const x = value => ((value - start) / (end - start) * 100);
    const ticks = Array.from({ length: hours + 1 }, (_, index) => {
      const t = start + index * hour;
      return `<div class="tick" style="left:${x(t)}%"></div><div class="tick-text" style="left:${x(t)}%">${index === 0 || new Date(t).getHours() === 0 ? stamp(t) : clock(t)}</div>`;
    }).join("");
    const cursor = time >= start && time <= end ? `<div class="cursor" style="left:${x(time)}%"></div>` : "";
    const lanes = S.potOrder([{ direction: state.direction }], 0, S.POTS).map(lane => {
      const bars = schedule.batches.filter(batch => batch.lane === lane).flatMap(batch => {
        const conflicted = schedule.warnings.some(warning => warning.next === batch.id);
        return [
          `<div class="bar cook ${conflicted ? "conflict" : ""}" style="left:${x(batch.inPot)}%;width:${x(batch.outPot) - x(batch.inPot)}%" title="${escapeHTML(`${batch.id} ${batch.spec || "未分配"} 蒸煮 ${stamp(batch.inPot)}–${stamp(batch.outPot)}`)}">${batch.id} · ${escapeHTML(batch.spec || "未分配")}</div>`,
          `<div class="bar spray ${conflicted ? "conflict" : ""}" style="left:${x(batch.inSpray)}%;width:${x(batch.endSpray) - x(batch.inSpray)}%" title="${escapeHTML(`${batch.id} ${batch.spec || "未分配"} 喷淋 ${stamp(batch.inSpray)}–${stamp(batch.endSpray)}`)}">${batch.id}</div>`,
          batch.mist ? `<div class="bar mist" style="left:${x(batch.inRoom)}%;width:${x(batch.readyAt)-x(batch.inRoom)}%" title="${escapeHTML(`${batch.id} ${batch.spec} 喷雾 ${stamp(batch.inRoom)}–${stamp(batch.readyAt)}`)}">${batch.id}</div>` : ""
        ];
      }).join("");
      return `<div class="lane-row"><div class="lane-label">${pad(lane)} 号位</div><div class="lane-track">${ticks.replace(/<div class="tick-text".*?<\/div>/g, "")}${bars}${cursor}</div></div>`;
    }).join("");
    $("timeline").classList.toggle("with-mist", schedule.batches.some(b => b.mist));
    $("timeline").innerHTML = `<div class="chart" style="width:${width}px"><div class="axis"><div class="axis-label">锅 / 栏</div><div class="axis-track">${ticks}${cursor}</div></div>${lanes}</div>`;
  }

  function renderDetails(schedule, time) {
    $("detail-count").textContent = `${schedule.batches.length} 锅次`;
    $("detail-body").innerHTML = schedule.batches.slice().sort((a, b) => a.inPot - b.inPot).map(batch => {
      const status = S.statusAt(batch, time);
      const tone = status === "喷淋中" ? "spray" : status === "喷雾中" ? "mist" : status === "已转待生产" ? "room" : status === "待进锅" ? "wait" : "";
      return `<tr><td>${batch.id}</td><td>${escapeHTML(batch.spec || "未分配")}</td><td>${batch.carts}</td><td>${stamp(batch.inPot)}</td><td>${stamp(batch.outPot)}</td><td>${stamp(batch.inSpray)}</td><td>${stamp(batch.endSpray)}</td><td>${stamp(batch.inRoom)}</td><td>${stamp(batch.readyAt)}</td><td><span class="status ${tone}">${status}</span></td></tr>`;
    }).join("");
  }

  const qty = value => Number(Math.max(0, value).toFixed(2));
  const sumStock = stock => [...stock.values()].reduce((sum, n) => sum + n, 0);
  const peelStamp = t => {
    if (t == null) return "—";
    const date = new Date(Math.round(t / 1000) * 1000);
    return stamp(date) + (date.getSeconds() ? `:${pad(date.getSeconds())}` : "");
  };
  function syncBlocks() {
    const plan = state.peeling;
    if (plan.auto) plan.blocks = state.rounds.flatMap(r => r.specs.map(({presetId, carts}) => ({presetId, carts})));
  }

  function stockChart(result, time) {
    const {windows, arrivals, parts} = result;
    const start = windows[0].start, end = windows.at(-1).end;
    const x = t => 100 * (t-start)/(end-start);
    const times = new Set([start,end,...arrivals.map(a=>a.time),...parts.flatMap(p=>[p.start,p.end])]);
    const points = [];
    let peak = 0;
    for (const t of [...times].sort((a,b)=>a-b)) {
      if (t<start || t>end) continue;
      const n = sumStock(Peeling.stockAt(result,t));
      const added = arrivals.filter(a=>a.time===t).reduce((s,a)=>s+a.carts,0);
      if (added && t>start) points.push([x(t),Math.max(0,n-added)]);
      points.push([x(t),n]);
      peak = Math.max(peak,n);
    }
    const path = points.map(([pos,n])=>`${pos},${96-90*n/(peak||1)}`).join(" ");
    const segments = [];
    for (const part of parts) {
      const last = segments.at(-1);
      if (last && last.kind===part.kind && last.block===part.block && last.end===part.start) last.end = part.end;
      else segments.push({...part});
    }
    const slots = segments.map(p=>{
      const text = p.kind==="break" ? "休息" : p.kind==="wait" ? `等 ${p.spec}` : `${p.block+1} · ${p.spec}`;
      return `<div class="slot ${p.kind} color${p.block%3}" style="left:${x(p.start)}%;width:${x(p.end)-x(p.start)}%" title="${escapeHTML(text)} ${peelStamp(p.start)} → ${peelStamp(p.end)}">${x(p.end)-x(p.start)<4?"":escapeHTML(text)}</div>`;
    }).join("");
    return `<div class="stock-head"><b>待生产库存 · 峰值 ${qty(peak)} 车</b><span>去皮　<b class="red">■ 等鱼</b>　▧ 休息</span></div>
      <div class="stock-chart" id="stock-chart" title="点击查看此时库存">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="0,100 ${path} 100,100" fill="#dcf2eb"/><polyline points="${path}" stroke="#148071" stroke-width="2" vector-effect="non-scaling-stroke" fill="none"/></svg>
        ${slots}${time>=start && time<=end?`<div class="cursor" style="left:${x(time)}%"></div>`:""}
      </div><div class="stock-head">${[0,.25,.5,.75,1].map(f=>`<span>${f===0||f===1?stamp(start+f*(end-start)):clock(start+f*(end-start))}</span>`).join("")}</div>`;
  }

  function renderStock(result,time,incomplete) {
    const {arrivals,blocks,parts,windows,errors} = result;
    const report = $("peel-report");
    report.innerHTML = (incomplete ? `<div class="error">蒸煮输入有误，供鱼预测只计有效锅次，请核对。</div>` : "") +
      errors.map(msg=>`<div class="error">${escapeHTML(msg)}</div>`).join("");
    if (result.invalid) return;
    const stock = Peeling.stockAt(result,time);
    const active = parts.find(p=>p.start<=time && time<p.end);
    const waits = parts.filter(p=>p.kind==="wait");
    const next = waits.find(p=>p.end>time);
    const finish = blocks.at(-1)?.end;
    const coverage = Peeling.coverageAt(result,time);
    const status = !active ? "未作业" : active.kind==="break" ? "休息中" :
      `${active.kind==="wait"?"等鱼":"去皮"} · ${escapeHTML(active.spec)}`;
    const specs = new Set([...arrivals.map(a=>a.spec),...blocks.map(b=>b.spec)]);
    const rows = [...specs].map(spec=>{
      const supply = arrivals.filter(a=>a.spec===spec);
      const total = supply.reduce((n,a)=>n+a.carts,0);
      const unplanned = total - blocks.filter(b=>b.spec===spec).reduce((n,b)=>n+b.carts,0);
      const coming = supply.find(a=>a.time>time);
      const n = stock.get(spec)||0;
      return `<tr><td>${escapeHTML(spec)}</td><td><b>${qty(n)} 车</b></td><td>${coming?`${stamp(coming.time)} · ${coming.carts} 车`:"—"}</td><td>${total} 车</td><td>${unplanned<0?"超排 "+(-unplanned):unplanned} 车</td></tr>`;
    }).join("");
    const gaps = waits.map(p=>{
      const other = [...Peeling.stockAt(result,p.start)].filter(([,n])=>n>0).map(([s,n])=>`${escapeHTML(s)} ${qty(n)} 车`);
      const supply = arrivals.find(a=>a.spec===p.spec && a.time>p.start);
      return `<div class="warning"><b class="warning-time">${peelStamp(p.start)} → ${peelStamp(p.end)}</b><div>任务 ${p.block+1} 等 ${escapeHTML(p.spec)} · ${qty((p.end-p.start)/60000)} 分钟。开始等待时${other.length?"可用："+other.join("、"):"没有待生产的鱼"}。${supply?`下一锅 ${supply.id} 于 ${stamp(supply.time)} 可生产。`:"后续无该规格转为待生产。"}</div></div>`;
    }).join("");
    report.insertAdjacentHTML("beforeend",`<div class="summary">
      ${[[`${stamp(time)} · 待生产`,`${qty(sumStock(stock))} 车`],["当前状态",status],["下次断料",next?next.start<=time?"正在等鱼":peelStamp(next.start):"—"],["预计全部任务完成",peelStamp(finish)]].map(([label,value],i)=>`<div class="metric ${i===2&&next?"alert":""}"><div class="metric-label">${label}</div><div class="metric-value">${value}</div></div>`).join("")}
      </div><div class="coverage">仅用此时库存，按顺序去皮：<b>${coverage == null ? "没有可接续的任务" : `可做到 ${peelStamp(coverage)}`}</b>（含休息，后续喷雾完成的鱼另计）</div>${stockChart(result,time)}
      <p class="hint">点击图表查看该时刻库存。喷雾结束后整锅转为待生产，按速度连续扣减，小数表示折合车数。</p>
      <div class="gap-list">${gaps || (!blocks.length ? `<div class="empty">请添加去皮任务。</div>` : !errors.length && !incomplete ? `<div class="success">已排任务供鱼连续，工作时段内无需等鱼。</div>` : "")}</div>
      <div class="table-scroll"><table><thead><tr><th>规格</th><th>此时待生产</th><th>下一锅可生产</th><th>计划供鱼</th><th>未安排去皮</th></tr></thead><tbody>${rows}</tbody></table></div>`);
    $("stock-chart").onclick = e => {
      const box = e.currentTarget.getBoundingClientRect();
      const t = windows[0].start + (e.clientX-box.left)/box.width*(windows.at(-1).end-windows[0].start);
      setPeelTime(localInput(new Date(Math.round(t/60000)*60000)));
    };
  }

  function renderPeeling(schedule, time) {
    syncBlocks();
    const plan = state.peeling;
    const result = Peeling.buildPeeling(schedule.batches, state.catalog, plan);
    $("peel-watch").value = state.watch;
    if (!$("windows").contains(document.activeElement) || document.activeElement.tagName !== "INPUT")
      $("windows").innerHTML = plan.windows.map((w,i) => `<div class="work-window">
      ${["start","end"].map((key,j) => `<div class="field"><label>${i+1} · ${j ? "停工" : "开工"}<input type="datetime-local" data-index="${i}" data-key="${key}" value="${escapeHTML(w[key])}"></label></div>`).join("")}
      <button class="button danger" data-del="${i}" ${plan.windows.length === 1 ? "disabled" : ""}>删除</button></div>`).join("");
    $("auto-blocks").disabled = plan.auto;
    $("block-mode").innerHTML = `${plan.auto ? "跟随蒸煮计划，修改任务后转为手动。" : "手动排序，蒸煮变更后请核对车数。"} 同规格可分多次添加，缺鱼时按顺序等待。<a href="#rates">设置去皮速度 ↓</a>`;
    $("blocks").innerHTML = result.blocks.map((b,i) => {
      const item = plan.blocks[i];
      const wait = b.parts.filter(p => p.kind === "wait").reduce((n,p) => n + p.end - p.start,0);
      return `<div class="task">
        <span class="round-letter">${i+1}</span>
        <div class="field"><select aria-label="任务 ${i+1} 规格" data-index="${i}" data-key="presetId"><option value="">选择规格</option>${state.catalog.map(p => `<option value="${escapeHTML(p.id)}" ${p.id === item.presetId ? "selected" : ""}>${escapeHTML(p.name)} · ${escapeHTML(p.peelRate || "—")} 车/h</option>`).join("")}</select></div>
        <div class="field"><input aria-label="任务 ${i+1} 车数" type="number" min="1" data-index="${i}" data-key="carts" value="${escapeHTML(item.carts)}"></div>车
        <div class="task-time">${peelStamp(b.start)} → ${b.end == null ? b.status : peelStamp(b.end)}${wait ? `<strong> · 等鱼 ${qty(wait/60000)} 分</strong>` : ""}</div>
        <div class="plan-actions">${["↑","↓","删除"].map((label,j) => `<button class="button ${j===2?"danger":""}" data-row="${i}" data-action="${j}" ${(!j && !i || j===1 && i===plan.blocks.length-1)?"disabled":""} aria-label="${["上移","下移","删除"][j]}任务 ${i+1}">${label}</button>`).join("")}</div>
      </div>`;
    }).join("");
    renderStock(result, time, schedule.errors.length);
  }

  let live = false;
  function setPeelTime(value, follow = false, keepRounds = true) {
    live = follow;
    $("peel-now").textContent = live ? "暂停跟时" : "现在";
    state.watch = value;
    render({keepRounds});
  }
  $("peel-watch").onchange = e => setPeelTime(e.target.value);
  $("peel-now").onclick = () => setPeelTime(localInput(new Date()), !live);
  setInterval(() => {
    const now = localInput(new Date());
    if (live && state.watch !== now && !document.activeElement.matches("input,select")) setPeelTime(now,true);
  }, 5000);
  $("peel-start").onclick = () => setPeelTime(state.peeling.windows[0].start);
  $("add-window").onclick = () => {
    const list = state.peeling.windows;
    const t = S.parseLocalDateTime(list.at(-1).end);
    list.push({start:t == null ? "" : localInput(new Date(t+3600000)), end:t == null ? "" : localInput(new Date(t+21600000))});
    render();
  };
  $("windows").onclick = e => {
    if (e.target.dataset.del === undefined || state.peeling.windows.length < 2) return;
    state.peeling.windows.splice(Number(e.target.dataset.del),1);
    render();
  };
  for (const key of ["blocks","windows"]) {
    $(key).onchange = e => {
      const field = e.target.dataset;
      if (key === "blocks") state.peeling.auto = false;
      state.peeling[key][field.index][field.key] = e.target.value;
      render();
    };
  }
  $("auto-blocks").onclick = () => {
    if (!confirm("按蒸煮轮次和车数重新生成去皮任务？将替换手动顺序。")) return;
    state.peeling.auto = true;
    render();
  };
  $("add-block").onclick = () => {
    state.peeling.auto = false;
    state.peeling.blocks.push({presetId:"",carts:1});
    render();
  };
  $("blocks").onclick = e => {
    const {row,action} = e.target.dataset;
    if (row === undefined) return;
    state.peeling.auto = false;
    const list = state.peeling.blocks;
    const [item] = list.splice(Number(row),1);
    if (action !== "2") list.splice(Number(row)+(action==="0"?-1:1),0,item);
    render();
  };

  function render(options = {}) {
    const schedule = S.buildSchedule(state.rounds, state.catalog, state);
    const time = S.parseLocalDateTime(state.watch) ?? Date.now();
    if (!options.keepRounds) renderRounds(schedule);
    $("production-day").value = state.productionDay;
    $("plan-start").value = state.start?.slice(11, 16) || "";
    $("direction-toggle").textContent = `排锅 ${state.direction === "reverse" ? "15→1" : "1→15"}`;
    $("direction-toggle").setAttribute("aria-label", `切换为${state.direction === "reverse" ? "1→15" : "15→1"}排锅`);
    renderPeeling(schedule, time);
    renderCatalog();
    $("watch-time").value = state.watch;
    renderSummary(schedule, time);
    renderWatch(schedule, time);
    renderWarnings(schedule);
    renderTimeline(schedule, time);
    renderDetails(schedule, time);
    save();
  }

  $("rounds").addEventListener("change", event => {
    const target = event.target;
    const index = Number(target.dataset.round);
    if (!Number.isInteger(index) || !state.rounds[index]) return;
    if (target.dataset.override) {
      state.rounds[index].overrides ||= {};
      state.rounds[index].overrides[target.dataset.pot] ||= {};
      state.rounds[index].overrides[target.dataset.pot][target.dataset.override] = target.value.trim();
    } else if (target.dataset.specField) {
      const group = state.rounds[index].specs[Number(target.dataset.spec)];
      if (!group) return;
      if (target.dataset.specField === "startTime") group.start = "";
      if (target.dataset.specField === "presetId") {
        group.name = "";
        group.cook = "";
        group.spray = "";
        group.stagger = "";
        group.toSpray = "";
      }
      group[target.dataset.specField] = ["pots", "carts", "stagger", "toSpray", "toRoom"].includes(target.dataset.specField)
        ? target.value === "" ? "" : Number(target.value)
        : target.value.trim();
    }
    render();
  });
  $("rounds").addEventListener("click", event => {
    const move = event.target.closest("[data-move]");
    if (move) {
      const from = Number(move.dataset.move);
      const to = from + Number(move.dataset.step);
      if (!state.rounds[to]) return;
      const [round] = state.rounds.splice(from, 1);
      state.rounds.splice(to, 0, round);
      render();
      $("rounds").children[to].querySelector(".round-head").scrollIntoView({block:"nearest"});
      return;
    }
    const toggle = event.target.closest("[data-toggle]");
    const remove = event.target.closest("[data-remove]");
    const addSpec = event.target.closest("[data-add-spec]");
    const removeSpec = event.target.closest("[data-remove-spec]");
    if (toggle) {
      const round = state.rounds[Number(toggle.dataset.toggle)];
      expanded.has(round) ? expanded.delete(round) : expanded.add(round);
      render();
    } else if (remove && state.rounds.length > 1) {
      const [removed] = state.rounds.splice(Number(remove.dataset.remove), 1);
      expanded.delete(removed);
      render();
    } else if (addSpec) {
      const groups = state.rounds[Number(addSpec.dataset.addSpec)].specs;
      const occupied = groups.reduce((total, item) => total + (Number(item.pots) || 0), 0);
      let newCarts = 6;
      if (occupied >= 15) {
        const donor = [...groups].reverse().find(item => Number(item.pots) > 1);
        if (!donor) return;
        newCarts = Math.floor(Number(donor.carts) / Number(donor.pots));
        donor.carts -= newCarts;
        donor.pots -= 1;
      }
      groups.push({ presetId: "", pots: 1, carts: newCarts, startTime: "", cook: "", spray: "", toRoom: 3 });
      render();
    } else if (removeSpec) {
      const groups = state.rounds[Number(removeSpec.dataset.removeSpec)].specs;
      if (groups.length <= 1) return;
      groups.splice(Number(removeSpec.dataset.spec), 1);
      render();
    }
  });
  $("add-round").addEventListener("click", () => {
    state.rounds.push({ overrides: {}, specs: [
      { presetId: "", pots: 15, carts: 90, startTime: "", cook: "", spray: "", toRoom: 3 }
    ] });
    render();
  });
  $("direction-toggle").addEventListener("click", () => {
    state.direction = state.direction === "reverse" ? "forward" : "reverse";
    render();
  });
  $("production-day").addEventListener("change", event => {
    const delta = Date.parse(event.target.value) - Date.parse(state.productionDay);
    if (Number.isFinite(delta)) {
      const shift = value => {
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) return value;
        date.setDate(date.getDate() + delta / 86400000);
        return localInput(date);
      };
      state.watch = shift(state.watch);
      for (const w of state.peeling.windows) {
        w.start = shift(w.start);
        w.end = shift(w.end);
      }
    }
    state.productionDay = event.target.value;
    state.start = `${state.productionDay}T${state.start?.slice(11, 16) || "20:50"}`;
    setPeelTime(state.watch,false,false);
  });
  $("plan-start").addEventListener("change", event => {
    state.start = `${state.productionDay}T${event.target.value}`;
    render();
  });
  $("catalog").addEventListener("change", event => {
    const index = Number(event.target.dataset.catalog);
    const field = event.target.dataset.catalogField;
    if (!Number.isInteger(index) || !state.catalog[index] || !["name", "cook", "spray", "mist", "stagger", "toSpray", "peelRate"].includes(field)) return;
    state.catalog[index][field] = ["stagger", "toSpray"].includes(field)
      ? event.target.value === "" ? "" : Number(event.target.value)
      : event.target.value.trim();
    render();
  });
  $("catalog").addEventListener("click", event => {
    const button = event.target.closest("[data-remove-preset]");
    if (!button) return;
    const index = Number(button.dataset.removePreset);
    const preset = state.catalog[index];
    if (!preset || usedPreset(preset.id)) return;
    state.catalog.splice(index, 1);
    render();
  });
  $("add-preset").addEventListener("click", () => {
    state.catalog.push({ id: nextPresetId(), name: "", cook: "", spray: "", stagger: 5, toSpray: 3 });
    render();
    $(`catalog-name-${state.catalog.length - 1}`).focus();
  });
  $("watch-time").addEventListener("change", event => setPeelTime(event.target.value));
  $("now-btn").addEventListener("click", () => setPeelTime(localInput(new Date()),true));
  for (const [id, direction] of [["prev-event", -1], ["next-event", 1]]) {
    $(id).addEventListener("click", () => {
      const events = S.buildSchedule(state.rounds, state.catalog, state).events;
      const time = S.parseLocalDateTime(state.watch) ?? Date.now();
      const event = direction < 0 ? events.filter(item => item.time < time).at(-1) : events.find(item => item.time > time);
      if (event) setPeelTime(localInput(new Date(event.time)));
    });
  }
  $("reset-btn").addEventListener("click", () => {
    if (window.confirm("恢复示例排程和规格库？当前本机保存的计划与规格时长将被替换。")) {
      state = example();
      initPeeling();
      expanded.clear();
      setPeelTime(state.watch,false,false);
    }
  });
  $("export-btn").addEventListener("click", () => {
    const { batches } = S.buildSchedule(state.rounds, state.catalog, state);
    const rows = [["锅次", "锅位/喷淋栏", "规格", "车数", "蒸煮分钟", "喷淋分钟", "进锅", "出锅", "进喷淋", "喷淋结束", "进喷雾间", "喷雾分钟", "喷雾结束（待生产）"]];
    for (const batch of batches) {
      rows.push([batch.id, batch.lane, batch.spec, batch.carts, batch.cook, batch.spray, fullStamp(batch.inPot), fullStamp(batch.outPot), fullStamp(batch.inSpray), fullStamp(batch.endSpray), fullStamp(batch.inRoom), batch.mist, fullStamp(batch.readyAt)]);
    }
    const csv = "\ufeff" + rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `蒸煮排程-${localInput(new Date()).slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  render();
})();
