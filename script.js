(() => {
  "use strict";

  // 主記憶装置の中身（例題：3＋5 の答えを12番地へ）
  const PROGRAM = {
    1: "READ A, (10)",
    2: "READ B, (11)",
    3: "ADD A, B",
    4: "WRITE (12), A",
    5: "STOP",
    10: "3",
    11: "5",
    12: ""
  };
  const ROWS = [1, 2, 3, 4, 5, null, 10, 11, 12]; // null は「⋮」
  const ADDRS = ROWS.filter((n) => n !== null);
  const NAMES = { pc: "プログラムカウンタ", ir: "命令レジスタ", dec: "命令解読器", alu: "演算装置" };

  const $ = (id) => document.getElementById(id);
  const svg = $("overlay");
  const SVG_NS = "http://www.w3.org/2000/svg";

  // 主記憶装置の表をつくる
  ROWS.forEach((n) => {
    const row = document.createElement("div");
    if (n === null) {
      row.className = "mem-gap";
      row.innerHTML = "<span>⋮</span><span>⋮</span>";
    } else {
      row.className = "mem-row";
      row.dataset.node = `mem-${n}`;
      row.innerHTML = `<span class="addr">${n}</span><output class="val"></output>`;
    }
    $("memTable").appendChild(row);
  });

  // ドロップできる場所（すべての装置の枠）
  const allNodes = [...document.querySelectorAll("[data-node]")];
  allNodes.forEach((el) => el.classList.add("droppable"));

  const node = (id) => document.querySelector(`[data-node="${id}"]`);
  const val = (id) => node(id).querySelector(".val");
  const label = (id) => {
    if (id.startsWith("mem-")) return `${id.slice(4)}番地`;
    if (id.startsWith("reg-")) return `レジスタ${id.slice(4)}`;
    return NAMES[id];
  };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const chip = (t) => `<span class="chip">${esc(t)}</span>`;
  const TO = `<span class="to">→</span>`;

  // 命令を分ける："READ A, (10)" → { op:"READ", reg:"A", addr:10 }
  function parse(t) {
    const [op, rest = ""] = t.split(/\s+(.*)/);
    const args = rest.split(",").map((x) => x.trim()).filter(Boolean);
    const addrOf = (x) => Number(x.replace(/[()]/g, ""));
    if (op === "READ") return { op, reg: args[0], addr: addrOf(args[1]) };
    if (op === "WRITE") return { op, addr: addrOf(args[0]), reg: args[1] };
    if (op === "ADD") return { op, r1: args[0], r2: args[1] };
    return { op };
  }
  // 命令解読器に出す意味
  function meaning(c) {
    if (c.op === "READ") return `${c.addr}番地 → レジスタ${c.reg}`;
    if (c.op === "ADD") return `${c.r1} ＋ ${c.r2} → ${c.r1}`;
    if (c.op === "WRITE") return `レジスタ${c.reg} → ${c.addr}番地`;
    return "終了";
  }

  let s;            // 状態
  let timers = [];  // 演出のタイマー
  let drag = null;
  let challenge = false; // 「矢印なしで挑戦」

  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  function reset(asChallenge = challenge) {
    challenge = asChallenge;
    timers.forEach(clearTimeout);
    timers = [];
    if (drag) { drag.ghost.remove(); drag = null; }
    closeModal();
    document.body.classList.remove("dragging-on");
    s = {
      pc: 1, ir: "", dec: "", alu: "", reg: { A: "", B: "", C: "" }, mem: { ...PROGRAM },
      phase: 0, busy: false, done: false, doneAddrs: [], addressed: [],
      misses: 0,   // このステップでまちがえた回数（1回目：ヒント、2回目：矢印も）
      log: [],     // 終わった命令の記録（最後のまとめ用）
      before: null // 命令を始めたときの状態（まとめ用）
    };
    render();
  }

  // 1番地の命令は「見本」（矢印つき）。2番地からは「自分で」。挑戦では最初から矢印なし
  const guided = () => !challenge && s.pc === 1;
  const modeName = () => (challenge ? "挑戦" : guided() ? "見本" : "自分で");

  // 1つの命令でするドラッグの順番（ask：考えさせる問い／why：まちがえたときのヒント）
  function stepsFor(pc) {
    const t = s.mem[pc];
    const c = parse(t);
    const list = [
      { name: "番地指定", ask: "次に実行する命令は何番地？", src: "pc", dst: `mem-${pc}`, chip: String(pc),
        why: `プログラムカウンタの数 <b>${pc}</b> が、次の命令の番地`,
        act: () => { s.addressed = [pc]; } },
      { name: "命令の読み込み", ask: "命令をCPUのどこに入れる？", src: `mem-${pc}`, dst: "ir", chip: t,
        why: "取り出した命令は <b>命令レジスタ</b> に入れる",
        act: () => { s.ir = t; } },
      { name: "命令の解読", ask: "命令の意味を調べるのはどこ？", src: "ir", dst: "dec", chip: t,
        why: "命令の意味を調べるのは <b>命令解読器</b>",
        act: () => {
          s.dec = meaning(c);
          s.addressed = c.op === "READ" ? [c.addr] : [];
          if (c.op === "STOP") s.done = true;
        } }
    ];
    if (c.op === "READ") {
      list.push({ name: "データの読み込み", ask: "このデータはどのレジスタへ？", src: `mem-${c.addr}`, dst: `reg-${c.reg}`, chip: s.mem[c.addr],
        why: `命令解読器を見よう：<b>${esc(meaning(c))}</b>`,
        act: () => { s.reg[c.reg] = s.mem[c.addr]; } });
    } else if (c.op === "ADD") {
      const x = Number(s.reg[c.r1]), y = Number(s.reg[c.r2]);
      list.push(
        { name: "加算", ask: "たし算をするのはどこ？", src: `reg-${c.r1}`, dst: "alu", chip: s.reg[c.r1],
          why: "計算をするのは <b>演算装置</b>",
          act: () => { s.alu = `${x}`; } },
        { name: "加算", ask: "もう1つの数はどこへ？", src: `reg-${c.r2}`, dst: "alu", chip: s.reg[c.r2],
          why: "もう1つの数も <b>演算装置</b> へ",
          act: () => { s.alu = `${x} ＋ ${y} ＝ ${x + y}`; } },
        { name: "加算", ask: "答えはどのレジスタへ？", src: "alu", dst: `reg-${c.r1}`, chip: String(x + y),
          why: `命令解読器を見よう：<b>${esc(meaning(c))}</b>`,
          act: () => { s.reg[c.r1] = String(x + y); s.alu = ""; } }
      );
    } else if (c.op === "WRITE") {
      list.push({ name: "保存", ask: "レジスタAの答えをどこに保存する？", src: `reg-${c.reg}`, dst: `mem-${c.addr}`, chip: s.reg[c.reg],
        why: `命令解読器を見よう：<b>${esc(meaning(c))}</b>`,
        act: () => { s.mem[c.addr] = s.reg[c.reg]; s.addressed = []; } });
    }
    return list;
  }

  // いまのステップ
  function step() {
    if (s.done || s.busy) return null;
    const list = stepsFor(s.pc);
    return { ...list[s.phase], no: s.phase + 1, last: s.phase === list.length - 1 };
  }

  function setHeader(no, name, subHTML, kind = "", mode = null) {
    $("stepNo").textContent = no;
    $("stepNo").className = "step-no" + (kind ? " " + kind : "");
    $("stepName").textContent = name;
    $("stepSub").innerHTML = subHTML;
    const m = $("mode");
    m.hidden = !mode;
    if (mode) {
      m.textContent = mode;
      m.classList.toggle("self", mode !== "見本");
    }
  }

  function render() {
    val("pc").textContent = s.pc;
    val("ir").textContent = s.ir;
    val("dec").textContent = s.dec;
    val("alu").textContent = s.alu;
    ["A", "B", "C"].forEach((r) => { val(`reg-${r}`).textContent = s.reg[r]; });
    ADDRS.forEach((n) => {
      const row = node(`mem-${n}`);
      row.querySelector(".val").textContent = s.mem[n];
      row.classList.toggle("addressed", s.addressed.includes(n) && !s.done);
      row.classList.toggle("done", s.doneAddrs.includes(n));
      row.querySelector(".val").classList.toggle("result", s.done && n === 12);
    });

    document.querySelectorAll(".grab, .target, .over, .lifted").forEach((el) => el.classList.remove("grab", "target", "over", "lifted"));
    document.querySelectorAll(".val[tabindex]").forEach((el) => el.removeAttribute("tabindex"));

    // 4つの命令：いま実行中の命令
    const nowOp = s.ir && !s.done ? parse(s.ir).op : "";
    document.querySelectorAll("#ops li").forEach((li) => li.classList.toggle("now", li.dataset.op === nowOp));

    const st = step();
    const showArrow = !!st && (guided() || s.misses >= 2);
    if (st) {
      const dest = showArrow ? `<span>${esc(label(st.dst))}</span>` : `<span class="q">？</span>`;
      setHeader(st.no, st.name, `<span class="ask">${esc(st.ask)}</span>${chip(st.chip)}${TO}${dest}`, "", modeName());
      const g = val(st.src);
      g.classList.add("grab");
      g.tabIndex = 0;
      if (showArrow) node(st.dst).classList.add("target");
    } else if (s.done) {
      setHeader("✓", "終了！", `<span>3 ＋ 5 ＝ 8 が</span>${chip("12番地")}<span>に保存されました</span>`, "done");
    }
    // 終了後は「ふり返り」ボタンで、いつでもまとめに戻れる
    $("reviewBtn").hidden = !(s.done && !s.busy);
    // まちがえたときのヒント（見本のときは矢印があるので出さない）
    const hint = !!st && s.misses >= 1 && !guided();
    $("hint").hidden = !hint;
    if (hint) $("hintText").innerHTML = st.why + (s.misses >= 2 ? `　<span style="color:#2a6fdb">矢印も見よう</span>` : "");

    // いま使っている装置のまとまり（制御・演算・記憶）をうすく色づけ
    document.querySelectorAll(".unit").forEach((u) => {
      u.classList.toggle("active", !!st && [st.src, st.dst].some((id) => u.contains(node(id))));
    });
    drawHint(showArrow ? st : null);
  }

  function flash(id) {
    const el = node(id);
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
    later(() => el.classList.remove("flash"), 900);
  }

  // ---------- お知らせ（モーダル） ----------
  // ボタンは出てから0.6秒は押せない（ドラッグの勢いで押してしまわないように）
  function showModal({ icon, kind = "", title, body, buttons }) {
    $("modalIcon").textContent = icon;
    $("modalIcon").className = "modal-icon" + (kind ? " " + kind : "");
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = body;
    const area = $("modalActions");
    area.innerHTML = "";
    buttons.forEach((b) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "m-btn" + (b.style ? " " + b.style : "");
      el.textContent = b.label;
      el.disabled = true;
      el.addEventListener("click", () => { closeModal(); b.onClick(); });
      area.appendChild(el);
    });
    $("modalBack").hidden = false;
    svg.innerHTML = "";
    $("hint").hidden = true;
    later(() => {
      area.querySelectorAll("button").forEach((el) => { el.disabled = false; });
      area.querySelector("button").focus();
    }, 600);
  }
  function closeModal() { $("modalBack").hidden = true; }

  // 命令1つの結果を、ことばで表す
  function resultText(t, before) {
    const c = parse(t);
    if (c.op === "READ") return `${c.addr}番地の ${chip(before.mem[c.addr])} ${TO} レジスタ${c.reg}`;
    if (c.op === "ADD") return `${chip(before.reg[c.r1])} ＋ ${chip(before.reg[c.r2])} ＝ ${chip(s.reg[c.r1])} ${TO} レジスタ${c.r1}`;
    if (c.op === "WRITE") return `レジスタ${c.reg}の ${chip(s.reg[c.reg])} ${TO} ${c.addr}番地`;
    return "処理を終了";
  }

  // 正しい場所に置けたとき
  function commit(st) {
    if (s.phase === 0) s.before = { mem: { ...s.mem }, reg: { ...s.reg } };
    s.misses = 0;
    st.act();
    s.phase++;
    if (s.done) {
      s.doneAddrs.push(s.pc);
      s.log.push({ addr: s.pc, t: s.mem[s.pc], text: resultText(s.mem[s.pc], s.before) });
      s.busy = true;
      later(showFinish, 900);
    } else if (st.last) {
      s.busy = true;
      later(showInstructionDone, 900);
    }
    render();
    flash(st.dst);
  }

  // 命令が1つ終わった：結果のまとめ ＋ プログラムカウンタ＋1
  function showInstructionDone() {
    const pc = s.pc, t = s.mem[pc];
    const text = resultText(t, s.before);
    s.log.push({ addr: pc, t, text });
    s.doneAddrs.push(pc);
    render();
    showModal({
      icon: "✓", kind: "pc",
      title: `${pc}番地の命令が終わりました`,
      body: `
        <div class="m-block"><span class="m-label">${esc(t)}</span><div class="m-flow">${text}</div></div>
        <div class="m-block pc"><span class="m-label">プログラムカウンタの更新</span>
          <div class="m-flow"><span class="pcnum">${pc}</span>${TO}<span class="pcnum">${pc + 1}</span><span class="m-plus">＋1</span></div>
          <p class="sub">次は ${pc + 1}番地 の命令</p></div>`,
      buttons: [{ label: "次の命令へ", onClick: nextInstruction }]
    });
  }

  function nextInstruction() {
    s.pc++;
    s.ir = s.dec = s.alu = "";
    s.addressed = [];
    s.phase = 0;
    render();
    flash("pc");
    const plus = $("pcPlus");
    plus.classList.remove("show");
    void plus.offsetWidth;
    plus.classList.add("show");
    // 見本 → 自分で に変わるとき
    if (s.pc === 2 && !challenge) {
      later(() => showModal({
        icon: "!", kind: "self",
        title: "ここからは自分で！",
        body: `<p class="big">矢印は出ません</p>
          <p>光っているものを、どこへ置くか<br>考えてドラッグしよう</p>
          <p class="sub">まちがえるとヒントが出ます</p>`,
        buttons: [{ label: "やってみる", onClick: () => { s.busy = false; render(); } }]
      }), 900);
    } else {
      later(() => { s.busy = false; render(); }, 700);
    }
  }

  // 全部終わった：ふり返り（「ふり返り」ボタンから何度でも開ける）
  function showFinish() {
    s.busy = false;
    $("reviewBtn").hidden = true;
    const rows = s.log.map((l) => `<tr><th>${l.addr}</th><td>${esc(l.t)}</td><td>${l.text}</td></tr>`).join("");
    showModal({
      icon: "✓", kind: "done",
      title: "終了！",
      body: `<p class="big">3 ＋ 5 ＝ 8 が 12番地に<br>保存されました</p>
        <table class="m-summary"><tbody>${rows}</tbody></table>`,
      buttons: [
        { label: "矢印なしで挑戦", onClick: () => reset(true) },
        { label: "もう一度（見本あり）", style: "secondary", onClick: () => reset(false) },
        { label: "閉じて画面を見る", style: "link", onClick: render }
      ]
    });
  }

  // ---------- 「どれを・どこへ」の矢印 ----------
  const mk = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  };
  const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  function edge(r, from, to, pad) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const tx = dx ? (r.width / 2 + pad) / Math.abs(dx) : Infinity;
    const ty = dy ? (r.height / 2 + pad) / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty, 0.45);
    return { x: from.x + dx * t, y: from.y + dy * t };
  }
  // 矢印の行き先：表の行・装置は「値の枠」をねらう
  const aim = (id) => (val(id) || node(id)).getBoundingClientRect();

  function drawHint(st) {
    svg.innerHTML = "";
    if (!st) return;
    const a = val(st.src).getBoundingClientRect();
    const b = aim(st.dst);
    const ca = center(a), cb = center(b);
    const p1 = edge(a, ca, cb, 6), p2 = edge(b, cb, ca, 10);

    const defs = mk("defs", {});
    const marker = mk("marker", { id: "head", viewBox: "0 0 10 10", refX: "6", refY: "5", markerWidth: "4.5", markerHeight: "4.5", orient: "auto" });
    marker.appendChild(mk("path", { d: "M0,0 L10,5 L0,10 z", fill: "#f59a00" }));
    defs.appendChild(marker);
    svg.appendChild(defs);
    svg.appendChild(mk("path", { d: `M${p1.x},${p1.y} L${p2.x},${p2.y}`, class: "hint-line", "marker-end": "url(#head)" }));

    // 動く見本（ここからここへ動かす）
    const g = mk("g", { class: "hint-chip", opacity: "0" });
    const rect = mk("rect", { rx: "6", height: "32" });
    const text = mk("text", { "text-anchor": "middle", "dominant-baseline": "central" });
    text.textContent = st.chip;
    g.append(rect, text);
    svg.appendChild(g);
    const w = text.getBBox().width + 20;
    rect.setAttribute("x", -w / 2);
    rect.setAttribute("y", -16);
    rect.setAttribute("width", w);
    const dur = "2.4s";
    g.appendChild(mk("animateMotion", { path: `M${ca.x},${ca.y} L${cb.x},${cb.y}`, dur, repeatCount: "indefinite", keyPoints: "0;0;1;1", keyTimes: "0;0.15;0.75;1", calcMode: "linear" }));
    g.appendChild(mk("animate", { attributeName: "opacity", values: "0;0.9;0.9;0", keyTimes: "0;0.15;0.75;1", dur, repeatCount: "indefinite" }));
  }

  // ---------- ドラッグ（マウス・タッチ・ペン共通） ----------
  const inside = (el, x, y, pad = 0) => {
    const r = el.getBoundingClientRect();
    return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  };
  const place = (ghost, x, y) => {
    ghost.style.transform = `translate(${x - ghost.offsetWidth / 2}px, ${y - ghost.offsetHeight / 2}px)`;
  };
  function flyAndRemove(ghost, to, done) {
    ghost.style.transition = "transform .2s ease-out";
    place(ghost, to.x, to.y);
    setTimeout(() => { ghost.remove(); if (done) done(); }, 210);
  }
  // 指の下にある枠（正しい場所は少し広めに判定）
  function nodeAt(x, y, st) {
    const correct = node(st.dst);
    if (inside(correct, x, y, 10)) return correct;
    return allNodes.find((el) => el.dataset.node !== st.src && inside(el, x, y)) || null;
  }

  document.addEventListener("pointerdown", (e) => {
    const g = e.target.closest(".grab");
    if (!g || drag || e.button > 0 || !$("modalBack").hidden) return;
    const st = step();
    if (!st) return;
    e.preventDefault();
    const ghost = document.createElement("div");
    ghost.className = "ghost";
    ghost.textContent = st.chip;
    document.body.appendChild(ghost);
    drag = { st, g, ghost, id: e.pointerId, over: null };
    g.classList.add("lifted");
    svg.classList.add("dragging");
    document.body.classList.add("dragging-on");
    moveTo(e);
  });

  function moveTo(e) {
    place(drag.ghost, e.clientX, e.clientY);
    const over = nodeAt(e.clientX, e.clientY, drag.st);
    if (over !== drag.over) {
      if (drag.over) drag.over.classList.remove("over");
      if (over) over.classList.add("over");
      drag.over = over;
    }
  }

  document.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    moveTo(e);
  }, { passive: false });

  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.id) return;
    const { st, g, ghost, over } = drag;
    drag = null;
    svg.classList.remove("dragging");
    document.body.classList.remove("dragging-on");
    if (over) over.classList.remove("over");

    if (!cancelled && over && over.dataset.node === st.dst) {
      flyAndRemove(ghost, center(aim(st.dst)));
      commit(st);
      return;
    }
    // 正しくなければ元にもどる
    flyAndRemove(ghost, center(g.getBoundingClientRect()), () => g.classList.remove("lifted"));
    if (!cancelled && over) {
      // ちがう装置に置いた → 赤くゆれる。1回目はヒント、2回目からは矢印も
      over.classList.remove("wrong");
      void over.offsetWidth;
      over.classList.add("wrong");
      setTimeout(() => over.classList.remove("wrong"), 650);
      s.misses++;
      setTimeout(render, 220);
    }
  }
  document.addEventListener("pointerup", (e) => endDrag(e, false));
  document.addEventListener("pointercancel", (e) => endDrag(e, true));

  // キーボードでも進められるように（Enter / スペース）
  document.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("grab")) {
      e.preventDefault();
      const st = step();
      if (st) commit(st);
    }
  });

  const redraw = () => { if (!drag && $("modalBack").hidden) render(); };
  window.addEventListener("resize", redraw);
  window.addEventListener("orientationchange", redraw);
  window.addEventListener("scroll", () => { if (!drag && svg.firstChild) drawHint(step()); }, { passive: true });
  if (document.fonts) document.fonts.ready.then(redraw);

  $("resetBtn").addEventListener("click", () => reset(false));
  $("reviewBtn").addEventListener("click", showFinish);
  reset(false);
})();
