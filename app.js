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
  const defaultCatalog = () => [
    { id: "spec-1", name: "10以上", cook: "4:38", spray: "2:30", stagger: 5, toSpray: 3 },
    { id: "spec-2", name: "3.4/4.5", cook: "", spray: "", stagger: 5, toSpray: 3 },
    { id: "spec-3", name: "1.8/2.3", cook: "", spray: "", stagger: 5, toSpray: 3 }
  ];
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
      const used = state.rounds.some(round => round.specs.some(group => group.presetId === preset.id));
      return `<div class="catalog-row">
        <div class="field"><label for="catalog-name-${index}">规格</label><input id="catalog-name-${index}" data-catalog="${index}" data-catalog-field="name" value="${escapeHTML(preset.name)}" placeholder="输入规格名称"></div>
        <div class="field"><label for="catalog-cook-${index}">蒸煮 (时:分)</label><input id="catalog-cook-${index}" data-catalog="${index}" data-catalog-field="cook" inputmode="numeric" value="${escapeHTML(preset.cook || "")}" placeholder="如 4:38"></div>
        <div class="field"><label for="catalog-stagger-${index}">逐锅进锅间隔 (分)</label><input id="catalog-stagger-${index}" type="number" min="0" max="1440" data-catalog="${index}" data-catalog-field="stagger" value="${escapeHTML(preset.stagger)}"></div>
        <div class="field"><label for="catalog-to-spray-${index}">出锅→喷淋 (分)</label><input id="catalog-to-spray-${index}" type="number" min="0" max="1440" data-catalog="${index}" data-catalog-field="toSpray" value="${escapeHTML(preset.toSpray)}"></div>
        <div class="field"><label for="catalog-spray-${index}">喷淋 (时:分)</label><input id="catalog-spray-${index}" data-catalog="${index}" data-catalog-field="spray" inputmode="numeric" value="${escapeHTML(preset.spray || "")}" placeholder="如 2:30"></div>
        <button type="button" class="button danger" data-remove-preset="${index}" ${used ? "disabled title=\"先从轮次中移除此规格\"" : ""} aria-label="删除规格 ${escapeHTML(preset.name || index + 1)}">删除</button>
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
          <div class="round-actions"><button type="button" class="button" data-toggle="${index}" aria-expanded="${expanded.has(index)}">${expanded.has(index) ? "收起逐锅更改" : "逐锅更改"}</button><button type="button" class="button danger" data-remove="${index}" ${state.rounds.length === 1 ? "disabled" : ""} aria-label="删除第 ${index + 1} 轮">删除</button></div></div>
        <div class="specs"><div class="specs-heading"><strong>鱼的规格</strong><button type="button" class="button" data-add-spec="${index}" ${canAddSpec ? "" : "disabled"}>＋ 添加规格</button></div>${specRows}</div>
        <div class="round-expand" ${expanded.has(index) ? "" : "hidden"}><div class="advanced-specs">${advancedRows}</div><div class="round-expand-title">逐锅时间留空则按规格设置；时长优先级：逐锅、当前规格、规格库。</div><div class="override-scroll"><table class="override-table"><thead><tr><th>锅次</th><th>规格</th><th>车数</th><th>进锅时间</th><th>蒸煮时长</th><th>喷淋时长</th></tr></thead><tbody>${rows}</tbody></table></div></div>
      </article>`;
    }).join("");
  }

  function renderSummary(schedule, time) {
    const active = schedule.batches.filter(batch => batch.inPot <= time && time < batch.inRoom);
    const cooking = active.filter(batch => time < batch.outPot).length;
    const spraying = active.filter(batch => batch.inSpray <= time && time < batch.endSpray).length;
    $("summary").innerHTML = [
      ["计划锅次", schedule.batches.length, `${state.rounds.length} 轮`, ""],
      ["计划蒸煮车", schedule.batches.reduce((total, batch) => total + batch.carts, 0), "车", ""],
      ["指定时刻蒸煮 / 喷淋", `${cooking} / ${spraying}`, "锅", ""],
      ["需要核对", schedule.warnings.length, "处冲突", schedule.warnings.length ? "alert" : "good"]
    ].map(([label, value, unit, tone]) => `<div class="metric ${tone}"><div class="metric-label">${label}</div><div class="metric-value">${value}<small>${unit}</small></div></div>`).join("");
  }

  function renderWatch(schedule, time) {
    const active = schedule.batches.filter(batch => batch.inPot <= time && time < batch.inRoom);
    const groups = [
      ["蒸煮中", active.filter(batch => S.statusAt(batch, time) === "蒸煮中")],
      ["喷淋中", active.filter(batch => S.statusAt(batch, time) === "喷淋中")],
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
    const end = Math.ceil(Math.max(...schedule.batches.map(batch => batch.inRoom)) / hour) * hour + hour;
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
          `<div class="bar spray ${conflicted ? "conflict" : ""}" style="left:${x(batch.inSpray)}%;width:${x(batch.endSpray) - x(batch.inSpray)}%" title="${escapeHTML(`${batch.id} ${batch.spec || "未分配"} 喷淋 ${stamp(batch.inSpray)}–${stamp(batch.endSpray)}`)}">${batch.id}</div>`
        ];
      }).join("");
      return `<div class="lane-row"><div class="lane-label">${pad(lane)} 号位</div><div class="lane-track">${ticks.replace(/<div class="tick-text".*?<\/div>/g, "")}${bars}${cursor}</div></div>`;
    }).join("");
    $("timeline").innerHTML = `<div class="chart" style="width:${width}px"><div class="axis"><div class="axis-label">锅 / 栏</div><div class="axis-track">${ticks}${cursor}</div></div>${lanes}</div>`;
  }

  function renderDetails(schedule, time) {
    $("detail-count").textContent = `${schedule.batches.length} 锅次`;
    $("detail-body").innerHTML = schedule.batches.slice().sort((a, b) => a.inPot - b.inPot).map(batch => {
      const status = S.statusAt(batch, time);
      const tone = status === "喷淋中" ? "spray" : status === "已进喷雾间" ? "room" : status === "待进锅" ? "wait" : "";
      return `<tr><td>${batch.id}</td><td>${escapeHTML(batch.spec || "未分配")}</td><td>${batch.carts}</td><td>${stamp(batch.inPot)}</td><td>${stamp(batch.outPot)}</td><td>${stamp(batch.inSpray)}</td><td>${stamp(batch.endSpray)}</td><td>${stamp(batch.inRoom)}</td><td><span class="status ${tone}">${status}</span></td></tr>`;
    }).join("");
  }

  function render(options = {}) {
    const schedule = S.buildSchedule(state.rounds, state.catalog, state);
    const time = S.parseLocalDateTime(state.watch) ?? Date.now();
    if (!options.keepRounds) renderRounds(schedule);
    $("production-day").value = state.productionDay;
    $("plan-start").value = state.start?.slice(11, 16) || "";
    $("direction-toggle").textContent = `排锅 ${state.direction === "reverse" ? "15→1" : "1→15"}`;
    $("direction-toggle").setAttribute("aria-label", `切换为${state.direction === "reverse" ? "1→15" : "15→1"}排锅`);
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
    const toggle = event.target.closest("[data-toggle]");
    const remove = event.target.closest("[data-remove]");
    const addSpec = event.target.closest("[data-add-spec]");
    const removeSpec = event.target.closest("[data-remove-spec]");
    if (toggle) {
      const index = Number(toggle.dataset.toggle);
      expanded.has(index) ? expanded.delete(index) : expanded.add(index);
      render();
    } else if (remove && state.rounds.length > 1) {
      state.rounds.splice(Number(remove.dataset.remove), 1);
      expanded.clear();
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
    state.productionDay = event.target.value;
    state.start = `${state.productionDay}T${state.start?.slice(11, 16) || "20:50"}`;
    render();
  });
  $("plan-start").addEventListener("change", event => {
    state.start = `${state.productionDay}T${event.target.value}`;
    render();
  });
  $("catalog").addEventListener("change", event => {
    const index = Number(event.target.dataset.catalog);
    const field = event.target.dataset.catalogField;
    if (!Number.isInteger(index) || !state.catalog[index] || !["name", "cook", "spray", "stagger", "toSpray"].includes(field)) return;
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
    if (!preset || state.rounds.some(round => round.specs.some(group => group.presetId === preset.id))) return;
    state.catalog.splice(index, 1);
    render();
  });
  $("add-preset").addEventListener("click", () => {
    state.catalog.push({ id: nextPresetId(), name: "", cook: "", spray: "", stagger: 5, toSpray: 3 });
    render();
    $(`catalog-name-${state.catalog.length - 1}`).focus();
  });
  $("watch-time").addEventListener("change", event => { state.watch = event.target.value; render({ keepRounds: true }); });
  $("now-btn").addEventListener("click", () => { state.watch = localInput(new Date()); render({ keepRounds: true }); });
  for (const [id, direction] of [["prev-event", -1], ["next-event", 1]]) {
    $(id).addEventListener("click", () => {
      const events = S.buildSchedule(state.rounds, state.catalog, state).events;
      const time = S.parseLocalDateTime(state.watch) ?? Date.now();
      const event = direction < 0 ? events.filter(item => item.time < time).at(-1) : events.find(item => item.time > time);
      if (event) { state.watch = localInput(new Date(event.time)); render({ keepRounds: true }); }
    });
  }
  $("reset-btn").addEventListener("click", () => {
    if (window.confirm("恢复示例排程和规格库？当前本机保存的计划与规格时长将被替换。")) {
      state = example();
      expanded.clear();
      render();
    }
  });
  $("export-btn").addEventListener("click", () => {
    const { batches } = S.buildSchedule(state.rounds, state.catalog, state);
    const rows = [["锅次", "锅位/喷淋栏", "规格", "车数", "蒸煮分钟", "喷淋分钟", "进锅", "出锅", "进喷淋", "喷淋结束", "进喷雾间"]];
    for (const batch of batches) {
      rows.push([batch.id, batch.lane, batch.spec, batch.carts, batch.cook, batch.spray, fullStamp(batch.inPot), fullStamp(batch.outPot), fullStamp(batch.inSpray), fullStamp(batch.endSpray), fullStamp(batch.inRoom)]);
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
