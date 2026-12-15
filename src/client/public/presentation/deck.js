/* global qrcode */
/*
 * The deck at /presentation: one drawing of the architecture, a camera, and dots that travel its roads.
 *
 *   1. the drawing      phones, server (with its modules inside), database, Lecturer's screen, AI
 *   2. camera and dots  frame() moves the camera; travel() sends a dot along a road
 *   3. the class        what the deck knows: from the app when live, made up when not
 *   4. the scenes       what each slide plays, and at which step
 *   5. moving through   keys, buttons, the script window
 *
 * No build step: this is served as it is.
 */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const body = document.body;
  const isScript = new URLSearchParams(location.search).has("script");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const slides = $$(".slide");
  const channel = new BroadcastChannel("cc-presentation");

  // ---------- 1. the drawing ----------
  const world = $("#world");
  const SEATS = 40, DAVID = 26;
  const seatAt = (n) => [74 + (n % 8) * 48, 158 + Math.floor(n / 8) * 76];
  /** The server's inside is drawn at its own size, 1485 × 886, and shrunk into the server's box. */
  const IN = { x: 540, y: 180, k: 0.35 };
  const inside = (x, y) => [IN.x + x * IN.k, IN.y + y * IN.k];

  const BOXES = {
    course: { x: 270, y: 50, name: "Course", sub: "who's who", tags: [24, 25] },
    feedback: { x: 600, y: 50, name: "Feedback", sub: "comments, polls", tags: [30, 31] },
    attendance: { x: 930, y: 50, name: "Attendance", sub: "who's here", tags: [26, 27, 28] },
    summaries: { x: 270, y: 340, name: "Summaries", sub: "the lecture, short", tags: [32, 33, 34] },
    homework: { x: 600, y: 340, name: "Homework", sub: "reviews, help", tags: [35, 36, 37] },
    words: { x: 930, y: 340, name: "Word links", sub: "easy addresses", tags: [69] },
  };
  const GUT = 310; // the road between the two rows of boxes
  const at = {
    edge: inside(0, GUT), door: inside(125, GUT), out: inside(1485, GUT),
    toDb: [inside(1265, GUT), inside(1265, 610), inside(1485, 610), [1160, 393.5], [1160, 535], [1270, 535]],
    toScreen: [[1120, 288.5], [1120, 205], [1180, 205]],
    events: inside(1372, GUT),
    job: inside(857, 745), jobOut: inside(857, 886), ai: [840, 552],
  };
  const mid = (id) => { const b = BOXES[id]; return inside(b.x + 150, b.y + 181); };
  const gate = (id) => inside(BOXES[id].x + 150, GUT);

  function draw() {
    const seat = "M-34 48C-64 56-80 78-80 112V230H80V112C80 78 64 56 34 48 48 36 54 20 54 0 54-34 30-56 0-56S-54-34-54 0C-54 20-48 36-34 48Z";
    const line = (pts) => `M${pts.map((p) => p.join(" ")).join("L")}`;
    const bar = (id, x, y, w, h, name, sub) =>
      `<g class="box" data-box="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/>` +
      `<g transform="translate(${x + w / 2} ${y + h / 2}) rotate(-90)"><text y="-6" font-size="54">${name}</text><text class="sub" y="46" font-size="34">${sub}</text></g></g>`;
    const boxes = Object.entries(BOXES).map(([id, b]) =>
      `<g class="box" data-box="${id}"><rect x="${b.x}" y="${b.y}" width="300" height="230"/>` +
      `<text x="${b.x + 150}" y="${b.y + 78}" font-size="48">${b.name}</text><text class="sub" x="${b.x + 150}" y="${b.y + 124}" font-size="34">${b.sub}</text>` +
      `<rect class="drawer" x="${b.x + 60}" y="${b.y + 158}" width="180" height="46"/><circle class="knob" cx="${b.x + 150}" cy="${b.y + 181}" r="7"/>` +
      b.tags.map((t, i) => `<text class="tag" x="${b.x + 150 + (i - (b.tags.length - 1) / 2) * 88}" y="${b.y + 172}" font-size="42">#${t}</text>`).join("") + `</g>`).join("");

    world.innerHTML = `
      <g class="roads">
        <path class="road part" data-part="server" stroke-width="7" d="M462 288.5H540"/>
        <path class="road part" data-part="db" stroke-width="7" d="M1060 393.5H1160V535H1270"/>
        <path class="road part" data-part="screen" stroke-width="7" d="M1060 288.5H1120V205H1180"/>
        <path class="road part" data-part="ai" stroke-width="7" d="M840 488V548"/>
      </g>
      <g id="seats">${Array.from({ length: SEATS }, (_, n) => { const [x, y] = seatAt(n); return `<path class="seat${n === DAVID ? " david" : ""}" data-seat="${n}" transform="translate(${x} ${y}) scale(.235)" d="${seat}"/>`; }).join("")}</g>
      <text class="part" data-part="server" x="242" y="565" font-size="34">Your phones</text>

      <g class="part" data-part="server">
        <rect class="shell" x="${IN.x}" y="${IN.y}" width="520" height="310" stroke-width="5"/>
        <text id="outer-label" x="800" y="354" font-size="64">Server</text>
        <g id="inner" transform="translate(${IN.x} ${IN.y}) scale(${IN.k})">
          <path class="road" stroke-width="15" d="${line([[0, GUT], [1485, GUT]])}M1265 ${GUT}V610H1485M420 280V340M750 280V340M1080 280V340M570 165H600"/>
          ${bar("door", 40, 50, 170, 790, "Front door", "every request comes in here")}
          ${boxes}
          ${bar("events", 1300, 50, 145, 520, "Live events", "something changed")}
          <g class="box" data-box="jobs"><rect x="270" y="650" width="1175" height="190"/>
            <text x="430" y="742" font-size="52">Waiting line</text><text class="sub" x="430" y="790" font-size="34">for slow jobs</text></g>
        </g>
      </g>

      <g class="part" data-part="db">
        <path class="ln" stroke-width="6" d="M1270 460v150c0 22 43 38 100 38s100-16 100-38V460"/><ellipse class="ln" cx="1370" cy="460" rx="100" ry="34" stroke-width="6"/>
        <text x="1370" y="${545}" font-size="34">Database</text>
      </g>

      <g class="part" data-part="screen">
        <rect class="ln" x="1180" y="88" width="370" height="232" stroke-width="6"/><path class="ln" stroke-width="6" d="M1148 344H1582"/>
        <text x="1365" y="388" font-size="34">Lecturer's screen</text>
        <g id="one" opacity="0"><rect x="1204" y="150" width="322" height="104" fill="#FF6FA8"/><text x="1365" y="196" font-size="42">I'm lost</text><text class="sub" x="1365" y="234" font-size="27" style="fill:#14246B">David Levi</text></g>
        <g id="counts" opacity="0">
          <text x="1272" y="212" font-size="92" data-v="present">0</text><text class="sub" x="1272" y="268" font-size="34">here</text>
          <rect x="1372" y="112" width="156" height="184" fill="#FF6FA8"/>
          <text x="1450" y="212" font-size="92" data-v="lost">0</text><text class="sub" x="1450" y="268" font-size="34" style="fill:#14246B">lost</text></g>
      </g>

      <g class="part" data-part="ai"><rect class="ln ai-box" x="750" y="548" width="180" height="84" rx="42" stroke-width="6"/><text x="840" y="604" font-size="44">AI</text></g>
      <g class="ticket" id="t-db" hidden><rect x="1298" y="565" width="144" height="46"/><text x="1370" y="594">Git summary</text></g>
      <g class="ticket" id="t-line" hidden><rect x="768" y="418" width="144" height="46"/><text x="840" y="447">Git summary</text></g>
      <g id="dots"></g>`;
  }
  const parts = (...names) => $$(".part", world).forEach((p) => p.classList.toggle("in", names.includes(p.dataset.part)));
  const hot = (id, on = true) => $(`[data-box=${id}]`, world)?.classList.toggle("hot", on);
  const cap = (id, html) => { const el = $(`#${id}-cap`); if (el.innerHTML !== html) el.innerHTML = html; };
  const shown = (sel, on) => $(sel, world).setAttribute("opacity", on ? 1 : 0);

  // ---------- 2. camera and dots ----------
  const REGIONS = {
    david: { x: 120, y: 318, w: 100, h: 190 },
    seats: { x: 48, y: 138, w: 388, h: 385 },
    all: { x: 48, y: 80, w: 1536, h: 580 },
    server: { x: 536, y: 176, w: 528, h: 318 },
    wire: { x: 900, y: 76, w: 690, h: 424 },
    back: { x: 524, y: 80, w: 1066, h: 575 },
  };
  let view = { x: 0, y: 0, w: 1600 }, flight = null;
  /** The camera that puts `region` in the middle of `area`, a part of the window given in fractions. */
  function aim(region, area) {
    const W = innerWidth, H = innerHeight;
    const k = Math.min((area.w * W) / region.w, (area.h * H) / region.h);
    const w = W / k, h = H / k;
    return { w, x: region.x + region.w / 2 - (area.x + area.w / 2) * w, y: region.y + region.h / 2 - (area.y + area.h / 2) * h };
  }
  const tall = () => innerHeight > innerWidth;
  const WIDE = { x: 0.03, y: 0.05, w: 0.94, h: 0.76 };
  const FRAMES = {
    title: () => aim(REGIONS.david, tall() ? { x: 0.3, y: 0.42, w: 0.4, h: 0.32 } : { x: 0.66, y: 0.14, w: 0.3, h: 0.72 }),
    join: () => aim(REGIONS.seats, tall() ? { x: 0.05, y: 0.12, w: 0.9, h: 0.4 } : { x: 0.04, y: 0.22, w: 0.46, h: 0.72 }),
    tap: () => aim(REGIONS.all, WIDE), inside: () => aim(REGIONS.server, WIDE), nudge: () => aim(REGIONS.wire, WIDE),
    poll: () => aim(REGIONS.all, tall() ? { x: 0.03, y: 0.62, w: 0.94, h: 0.34 } : { x: 0.57, y: 0.2, w: 0.41, h: 0.6 }),
    net: () => aim(REGIONS.all, WIDE), ai: () => aim(REGIONS.back, WIDE), built: () => aim(REGIONS.server, WIDE),
    end: () => aim(REGIONS.all, { ...WIDE, h: 0.72 }),
  };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  function look(v) {
    view = v;
    world.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${(v.w * innerHeight) / innerWidth}`);
    // Far away the server is one box with a name; close up, it's what's inside.
    const near = v.w < 1400;
    $("#inner").style.opacity = near ? 1 : 0;
    $("#outer-label").style.opacity = near ? 0 : 1;
  }
  function frame(to, instant) {
    flight = null;
    if (instant || calm) return look(to);
    const from = view, t0 = performance.now(), me = (flight = {});
    const tick = (now) => {
      if (flight !== me) return;
      const t = Math.min(1, (now - t0) / 1300), e = ease(t);
      const w = from.w * (to.w / from.w) ** e; // zoom evenly, however far it goes
      const p = Math.abs(to.w - from.w) < 1 ? e : (w - from.w) / (to.w - from.w);
      look({ w, x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p });
      if (t < 1) requestAnimationFrame(tick); else flight = null;
    };
    requestAnimationFrame(tick);
  }
  const onScreen = ([x, y]) => { const k = innerWidth / view.w; return [(x - view.x) * k, (y - view.y) * k]; };

  /** Bumped whenever the slide or step changes; what was playing notices and stops. */
  let act = 0;
  class Stop extends Error {}
  const wait = (ms) => { const mine = act; return new Promise((ok, no) => setTimeout(() => (mine === act ? ok() : no(new Stop())), ms)); };
  const play = (fn) => { fn().catch((e) => { if (!(e instanceof Stop)) console.error(e); }); };

  /** A dot (or a ticket) that goes where it's told, with an optional line of speech above it. */
  function makeDot(start, { kind = "", size = 10 } = {}) {
    const mine = act;
    const el = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    el.setAttribute("class", `dot ${kind}`);
    $("#dots").append(el);
    let pos = start, bubble = null, gone = false;
    const place = () => {
      const u = view.w / 1600 * (tall() ? 2 : 1);
      el.setAttribute("cx", pos[0]); el.setAttribute("cy", pos[1]);
      el.setAttribute("r", size * u); el.setAttribute("stroke-width", 2.5 * u);
      if (!bubble) return;
      const [x, y] = onScreen(pos), b = bubble.getBoundingClientRect();
      const left = Math.max(8, Math.min(innerWidth - b.width - 8, x - b.width / 2));
      // Inside the server it hangs below the dot, so it never covers the name of the box it's in.
      const top = now.id === "inside" ? y + innerWidth / 75 : y - b.height - innerWidth / 70;
      bubble.style.transform = `translate(${left}px, ${Math.max(8, top)}px)`;
    };
    const loop = () => { if (gone) return; if (mine !== act) return dot.gone(); place(); requestAnimationFrame(loop); };
    const dot = {
      say(text, cls = "") {
        bubble?.remove(); bubble = null;
        if (text) { bubble = document.createElement("div"); bubble.className = `say ${cls}`; bubble.textContent = text; body.append(bubble); place(); }
        return dot;
      },
      go(points, ms) {
        const all = [pos, ...points];
        const legs = all.slice(1).map((p, i) => Math.hypot(p[0] - all[i][0], p[1] - all[i][1]));
        const total = legs.reduce((a, b) => a + b, 0) || 1, t0 = performance.now();
        return new Promise((ok, no) => {
          const tick = (now) => {
            if (gone || mine !== act) return no(new Stop());
            const t = Math.min(1, (now - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
            let d = e * total, i = 0;
            while (i < legs.length - 1 && d > legs[i]) d -= legs[i++];
            const f = legs[i] ? Math.min(1, d / legs[i]) : 1;
            pos = [all[i][0] + (all[i + 1][0] - all[i][0]) * f, all[i][1] + (all[i + 1][1] - all[i][1]) * f];
            if (t < 1) requestAnimationFrame(tick); else ok();
          };
          requestAnimationFrame(tick);
        });
      },
      gone() { gone = true; el.remove(); bubble?.remove(); },
    };
    loop();
    return dot;
  }
  const seatHand = (n) => { const [x, y] = seatAt(n); return [x, y + 30]; };
  const fromSeat = (n) => { const [x, y] = seatHand(n); return [[x, y + 30], [462, y + 30], [462, 288.5], at.edge]; };

  /** One of the class's taps, all the way: phone, server, box, database, and (as a nudge) the screen. */
  async function classTap(n, box, { screen = true, then } = {}) {
    const dot = makeDot(seatHand(n), { size: 8 });
    try {
      await dot.go([...fromSeat(n), gate(box), mid(box)], 1100);
      hot(box); setTimeout(() => hot(box, false), 350);
      await dot.go([gate(box), ...at.toDb], 800);
      if (screen) await dot.go([...at.toDb.slice(0, -1).reverse(), at.out, ...at.toScreen], 800);
      then?.();
    } finally { dot.gone(); }
  }
  const onMap = () => ["tap", "poll", "end", "ai"].includes(now.id);
  /** At most a few dozen dots at once, so forty phones tapping together stay smooth. */
  let flying = 0;
  function sendTap(n, box, options) {
    if (!onMap() || flying > 30) return;
    flying++;
    classTap(n, box, options).catch((e) => { if (!(e instanceof Stop)) console.error(e); }).finally(() => flying--);
  }

  // ---------- 3. the class ----------
  const QUESTION = "You just ran git commit. Where's your code now?";
  const ANSWERS = $$(".poll .opt span").map((e) => e.textContent);
  const klass = { live: false, why: "", present: 0, lost: 0, taps: 0, votes: 0, tally: [0, 0, 0, 0] };
  const seatOrder = [DAVID, ...Array.from({ length: SEATS }, (_, n) => n).filter((n) => n !== DAVID).map((n) => [((n * 17 + 5) % 41), n]).sort((a, b) => a[0] - b[0]).map((p) => p[1])];
  const seatEls = () => $$(".seat", world);
  const setSeat = (n, state) => { const el = seatEls()[n]; el.classList.toggle("present", state === "present"); el.classList.toggle("waiting", state === "waiting"); };
  const someSeat = () => { const here = seatEls().filter((e) => e.matches(".present:not(.david)")); const from = here.length ? here : seatEls(); return Number(from[Math.floor(Math.random() * from.length)].dataset.seat); };

  function paint() {
    for (const el of $$("[data-v]")) { const v = String(klass[el.dataset.v]); if (el.textContent !== v) el.textContent = v; }
    const most = Math.max(1, klass.votes), open = now.id === "poll" && now.step === 1;
    $$(".poll .opt").forEach((el, k) => {
      const share = Math.round((100 * klass.tally[k]) / most);
      $("i", el).style.inlineSize = open ? `${share}%` : "0";
      $("b", el).textContent = `${share}%`;
    });
    const s = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    $("#sum").textContent = [s(klass.present, "phone", "phones"), s(klass.taps, "tap", "taps"), s(klass.votes, "vote", "votes"), "cc.ofeq.dev"].join("  ·  ");
  }
  function setMode(live, why) {
    klass.live = live; klass.why = why;
    body.classList.toggle("live", live); body.classList.toggle("sim", !live);
    $("#mode").innerHTML = live ? "Live" : `Simulation<span> · ${why}</span>`;
    tell();
  }
  function showQr(url, label, how) {
    const qr = qrcode(0, "M"); qr.addData(url); qr.make();
    const n = qr.getModuleCount(); let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    $("#qr").innerHTML = `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="QR code for ${label}" shape-rendering="crispEdges"><path fill="#fff" d="M-2-2h${n + 4}v${n + 4}h-${n + 4}z"/><path fill="#14246B" d="${d}"/></svg>`;
    $("#url").textContent = label;
    if (how) $("#how").innerHTML = how;
  }

  // Live: the same API and the same stream of notices the Lecturer's own screen uses.
  const api = async (path, options) => {
    const r = await fetch(`/api/lecturer${path}`, options && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}), ...options });
    if (!r.ok) throw Object.assign(new Error(`${path}: ${r.status}`), { status: r.status });
    return r.json();
  };
  let link = null; // { base, session, topicId, source, roster: Map(rosterEntryId → seat), seen: Set(comment ids) }
  async function connect() {
    try {
      for (const course of await api("/courses")) {
        const base = `/courses/${course.id}`;
        const session = (await api(`${base}/sessions`)).sessions.find((s) => s.checkIn === "open");
        if (!session) continue;
        const [{ view: shownNow }, topics, roster] = await Promise.all([api(`${base}/projector`), api(`${base}/topics`), api(`${base}/roster`)]);
        const sorted = [...roster].sort((a, b) => a.studentId.localeCompare(b.studentId, "en", { numeric: true }));
        const me = (link = {
          base, session, topicId: topics.find((t) => t.sessionId === session.id).id, seen: null, poll: null,
          roster: new Map(sorted.map((e, i) => [e.id, seatOrder[i % SEATS]])),
        });
        Object.assign(klass, { present: 0, lost: 0, taps: 0, votes: 0, tally: [0, 0, 0, 0] });
        seatEls().forEach((_, n) => setSeat(n, ""));
        const ids = sorted.map((e) => Number(e.studentId));
        const run = ids.length > 1 && ids.every((id, i) => id === ids[0] + i);
        const words = shownNow.checkIn?.wordLink;
        showQr(`${location.origin}/s/${session.qrCode}`, words ? `${location.host}/${words.replace(/^.*\//, "")}` : location.host,
          run ? `Scan, then pick a number from <span class="hl">${ids[0]}</span> to <span class="hl">${ids.at(-1)}</span>` : "Scan, then type your student ID");
        me.source = new EventSource(`/api/lecturer/events?course=${course.id}`);
        me.source.onopen = () => refresh.all();
        me.source.onmessage = ({ data }) => {
          const { type } = JSON.parse(data);
          if (type === "attendance.changed") refresh.attendance();
          else if (type === "comment.changed") refresh.comments();
          else if (type === "poll.changed") refresh.poll();
        };
        setMode(true, `${course.name}, ${session.start}`);
        if (now.id === "poll") play(openPoll);
        return;
      }
      setMode(false, "press Start Session to go live");
    } catch (e) {
      setMode(false, e.status === 401 ? "sign in as the Lecturer to go live" : "can't reach the app");
    }
    setTimeout(connect, 4000);
  }
  /** Runs one fetch at a time; notices that arrive meanwhile cause exactly one more. */
  const oneAtATime = (fn) => {
    let busy = false, again = false;
    return async function run() {
      if (busy) return void (again = true);
      busy = true;
      try { await fn(); paint(); } catch (e) { console.warn(e); } finally { busy = false; if (again) { again = false; void run(); } }
    };
  };
  const refresh = {
    attendance: oneAtATime(async () => {
      const a = await api(`${link.base}/sessions/${link.session.id}/attendance`);
      if (a.window.state !== "open") {
        link.source.close(); link = null;
        setMode(false, "Check-in has closed");
        return void setTimeout(connect, 4000);
      }
      klass.present = a.present;
      for (const s of a.students) setSeat(link.roster.get(s.rosterEntryId) ?? 0, s.status);
    }),
    comments: oneAtATime(async () => {
      const list = await api(`${link.base}/comments?topicId=${link.topicId}`);
      const fresh = link.seen ? list.filter((c) => !link.seen.has(c.id)) : [];
      link.seen = new Set(list.map((c) => c.id));
      klass.taps = list.length;
      const lost = list.filter((c) => c.reaction === "lost").length;
      // The dot leaves from any filled seat, never the writer's own: who's lost is the Lecturer's to know.
      fresh.forEach((_, i) => setTimeout(() => sendTap(someSeat(), "feedback"), i * 90));
      // The count waits for the first dot to arrive.
      if (lost > klass.lost && now.id === "tap") setTimeout(() => { klass.lost = lost; paint(); }, 2500);
      else klass.lost = lost;
    }),
    poll: oneAtATime(async () => {
      if (!link.poll) return;
      const poll = (await api(`${link.base}/sessions/${link.session.id}/polls`)).find((p) => p.id === link.poll);
      if (!poll) return;
      const more = poll.votes - klass.votes;
      klass.votes = poll.votes; klass.tally = poll.options.map((o) => o.votes);
      for (let i = 0; i < Math.min(more, 12); i++) setTimeout(() => sendTap(someSeat(), "feedback", { screen: false }), i * 90);
    }),
    all() { refresh.attendance(); refresh.comments(); refresh.poll(); },
  };
  /** Arriving at the Poll slide opens the Poll on every phone; its results step closes it and shares them. */
  let pollWork = Promise.resolve();
  const inTurn = (fn) => (pollWork = pollWork.then(fn).catch((e) => console.warn(e)));
  const openPoll = () => inTurn(async () => {
    if (!link) return;
    const mine = (await api(`${link.base}/sessions/${link.session.id}/polls`)).filter((p) => p.question === QUESTION && !p.shared).at(-1);
    if (mine?.status === "closed" && mine.rerunnable) await api(`${link.base}/polls/${mine.id}/reopen`, {});
    else if (mine?.status === "draft") await api(`${link.base}/polls/${mine.id}/open`, {});
    link.poll = mine?.id ?? (await api(`${link.base}/polls`, { body: JSON.stringify({ topicId: link.topicId, question: QUESTION, options: ANSWERS, opensAt: "now" }) })).id;
    klass.votes = 0;
    refresh.poll();
  });
  const sharePoll = () => inTurn(async () => {
    if (!link?.poll) return;
    const path = `${link.base}/polls/${link.poll}`;
    const poll = (await api(`${link.base}/sessions/${link.session.id}/polls`)).find((p) => p.id === link.poll);
    if (poll?.status === "open") await api(`${path}/close`, {});
    if (poll && !poll.shared) await api(`${path}/share`, {});
    refresh.poll();
  });

  // Simulation: a made-up class, so every slide moves and can be clicked without a Session.
  const pretend = {
    join(count = 1) {
      const empty = seatOrder.filter((n) => !seatEls()[n].classList.contains("present"));
      for (const n of empty.slice(0, count)) { setSeat(n, "present"); klass.present++; }
      paint();
    },
    lost(n) { sendTap(n, "feedback", { then: () => { klass.lost++; klass.taps++; paint(); } }); },
    vote(k) { klass.votes++; klass.tally[k]++; paint(); sendTap(someSeat(), "feedback", { screen: false }); },
  };
  async function trickle(fn, times, ms) {
    for (let i = 0; i < times; i++) { await wait(ms * (0.5 + Math.random())); if (klass.live) return; fn(i); }
  }
  /** Skipping ahead in the simulation: the class is already in its seats. */
  const seated = () => {
    if (klass.live) return;
    if (klass.present < 31) pretend.join(31 - klass.present);
    if (now.id !== "tap" && klass.lost < 9) klass.lost = klass.taps = 9;
  };

  // ---------- 4. the scenes ----------
  let now = { id: "title", step: 0 };
  const EVERYTHING = ["server", "db", "screen"];
  const scenes = {
    title() { parts(); ring(seatHand(DAVID)); },

    join() { parts(); if (!klass.live) play(() => trickle(() => klass.present < 31 && pretend.join(), 31, 420)); },

    tap(step) {
      seated();
      shown("#one", false); shown("#counts", step === 1);
      if (step === 1) {
        parts(...EVERYTHING);
        cap("tap", "Your turn: <b>Comment</b>, then <b>I'm lost</b>");
        if (!klass.live) play(() => trickle(() => pretend.lost(someSeat()), 14, 650));
        return;
      }
      parts(); cap("tap", "David taps <b>I'm lost</b>");
      play(async () => {
        await wait(1300);
        const dot = makeDot(seatHand(DAVID), { size: 15 }).say("I'm lost");
        await wait(1100);
        parts("server"); await dot.go(fromSeat(DAVID), 1300); dot.say("");
        await dot.go([[800, 288.5]], 700); cap("tap", "The <b>server</b> checks who it is");
        await wait(1500);
        parts("server", "db"); await dot.go([[1060, 393.5], ...at.toDb.slice(3)], 1500); cap("tap", "The <b>database</b> remembers it");
        await wait(1500);
        parts(...EVERYTHING); await dot.go([...at.toDb.slice(3, -1).reverse(), [1060, 393.5], at.out, ...at.toScreen], 1600);
        dot.gone(); shown("#one", true); cap("tap", "The <b>lecturer</b> sees it");
      });
    },

    inside(step) {
      seated(); parts(...EVERYTHING);
      if (step === 1) {
        cap("inside", "Every box has <b>one door</b>");
        return play(async () => {
          await wait(500);
          const [hx, hy] = mid("homework"), course = BOXES.course, drawer = inside(course.x + 235, course.y + 181);
          const dot = makeDot([hx, hy], { size: 13 });
          const box = $("[data-box=course]", world);
          try {
            await dot.go([drawer], 1000);
            box.classList.add("bad"); dot.say("Not your drawer", "stop");
            await wait(1700);
            box.classList.remove("bad"); dot.say("");
            await dot.go([[hx, hy]], 600); await wait(300);
            dot.say("Course, who is this?");
            await dot.go([gate("homework"), gate("course"), mid("course")], 1300); hot("course");
            await wait(900); dot.say("David Levi");
            await dot.go([gate("course"), gate("homework"), mid("homework")], 1300); hot("homework");
            await wait(1300);
          } finally { box.classList.remove("bad"); hot("course", false); hot("homework", false); dot.gone(); }
        });
      }
      cap("inside", "Every box has <b>one job</b>");
      play(async () => {
        try {
          await wait(1500);
          const dot = makeDot(at.edge, { size: 15 });
          await dot.go([at.door], 600); hot("door"); dot.say("I'm lost"); await wait(1200);
          await dot.go([gate("feedback"), mid("feedback")], 1200); hot("door", false); hot("feedback"); dot.say("Who is this?"); await wait(1200);
          await dot.go([gate("feedback"), gate("course"), mid("course")], 900); hot("course"); dot.say("David Levi"); await wait(1200);
          await dot.go([gate("course"), gate("feedback"), mid("feedback")], 900); hot("course", false); dot.say("Save it"); await wait(700);
          await dot.go([gate("feedback"), ...at.toDb.slice(0, 3)], 1300); dot.say("Saved"); await wait(800);
          await dot.go([at.toDb[1], at.toDb[0], at.events], 800); hot("feedback", false); hot("events"); dot.say(""); await wait(500);
          await dot.go([at.out, [1100, 288.5]], 700); dot.say("Something changed"); await wait(2200); dot.gone();
        } finally { ["door", "feedback", "course", "events"].forEach((b) => hot(b, false)); }
      });
    },

    nudge(step) {
      seated(); parts("server", "screen"); shown("#one", false); shown("#counts", true);
      const back = [...at.toScreen.slice(0, 2).reverse(), at.out];
      if (step === 0) {
        const t0 = performance.now();
        play(async () => {
          for (;;) {
            cap("nudge", `40 phones asking: <span class="n">${(40 * Math.floor((performance.now() - t0) / 1000)).toLocaleString("en")}</span> questions so far`);
            await wait(200);
          }
        });
        return play(async () => {
          await wait(900);
          for (;;) {
            const ask = makeDot([1180, 205], { kind: "grey", size: 13 }).say("Anything new?");
            await ask.go(back, 620); ask.say("No."); await ask.go(at.toScreen, 420); ask.gone();
          }
        });
      }
      cap("nudge", "The server <b>speaks first</b>");
      play(async () => {
        for (;;) {
          await wait(1500);
          hot("events");
          const nudge = makeDot(at.events, { size: 15 }); await wait(400);
          await nudge.go([at.out], 300); nudge.say("Something changed"); await nudge.go(at.toScreen, 1300); hot("events", false); await wait(500);
          nudge.say("What?"); await nudge.go(back, 900); await wait(200);
          nudge.say("David is lost"); await nudge.go(at.toScreen, 900); await wait(900); nudge.gone();
          await wait(2500);
        }
      });
    },

    poll(step) {
      seated(); parts(...EVERYTHING); shown("#one", false); shown("#counts", true);
      if (klass.live) return void (step ? sharePoll() : openPoll());
      if (step === 0 && klass.votes < 24) play(() => trickle(() => pretend.vote([0, 2, 2, 0, 1, 2, 3, 0][klass.votes % 8]), 24 - klass.votes, 420));
    },

    net() { seated(); parts(...EVERYTHING); },

    ai(step) {
      seated(); parts(...EVERYTHING, "ai"); shown("#one", false); shown("#counts", true);
      const inDb = $("#t-db"), inLine = $("#t-line"), ai = $(".ai-box");
      const show = (el, on) => (on ? el.removeAttribute("hidden") : el.setAttribute("hidden", ""));
      show(inDb, step === 1); show(inLine, step === 1); ai.classList.toggle("busy", step === 1);
      const carry = async () => {
        const dot = makeDot(at.job, { kind: "todo", size: 13 }); await dot.go([at.jobOut, at.ai], 900); dot.gone(); ai.classList.add("busy");
      };
      const taps = () => play(async () => { for (;;) { await wait(650); sendTap(someSeat(), ["feedback", "attendance"][Math.random() < 0.6 ? 0 : 1]); } });
      if (step === 0) {
        cap("ai", "AI is slow, so the job <b>waits in line</b>");
        taps();
        return play(async () => {
          await wait(1600);
          hot("summaries"); const dot = makeDot(mid("summaries"), { kind: "todo", size: 15 }).say("Summarise the Git lecture");
          await wait(1500); await dot.go([inside(420, 600), at.job], 1000); hot("summaries", false); dot.say(""); show(inLine, true);
          await dot.go([inside(1265, 610), ...at.toDb.slice(2)], 1200); show(inDb, true); dot.gone();
          await wait(400); await carry();
        });
      }
      cap("ai", "Pull the plug…");
      play(async () => {
        try {
          await wait(900);
          body.classList.add("dead"); show(inLine, false); ai.classList.remove("busy"); cap("ai", "The ticket is <b>still in the database</b>");
          await wait(3000);
          body.classList.remove("dead"); taps();
          await wait(700);
          const dot = makeDot([1370, 588], { kind: "todo", size: 15 }).say("Where were we?");
          await dot.go([[1270, 535], ...at.toDb.slice(1, -1).reverse(), at.job], 1800); dot.gone(); show(inLine, true);
          await carry(); cap("ai", "Back, and <b>nothing lost</b>");
          await wait(2500);
          ai.classList.remove("busy"); show(inLine, false); show(inDb, false);
          hot("summaries"); const done = makeDot(at.ai, { size: 15 }).say("Summary ready");
          await done.go([at.jobOut, inside(857, 610), inside(420, 610), mid("summaries")], 1600); await wait(1500); done.gone(); hot("summaries", false);
        } finally { body.classList.remove("dead"); hot("summaries", false); }
      });
    },

    built() {
      seated(); parts(...EVERYTHING);
      const boxes = $$(".box", world);
      boxes.forEach((b) => { b.classList.remove("up"); $$(".tag", b).forEach((t) => t.classList.remove("in")); });
      play(async () => {
        await wait(900);
        for (const id of ["door", "events", "jobs"]) $(`[data-box=${id}]`, world).classList.add("up");
        const order = Object.entries(BOXES).sort((a, b) => a[1].tags[0] - b[1].tags[0]);
        for (const [id] of order) {
          const b = $(`[data-box=${id}]`, world);
          for (const t of $$(".tag", b)) { b.classList.add("up"); t.classList.add("in"); await wait(330); }
        }
      });
    },

    end() {
      seated(); parts(...EVERYTHING, "ai"); shown("#one", false); shown("#counts", true);
      play(async () => { for (;;) { await wait(500); sendTap(someSeat(), Object.keys(BOXES)[Math.floor(Math.random() * 5)]); } });
    },
  };
  function ring([x, y]) {
    $("#dots").innerHTML = `<circle class="ring" cx="${x}" cy="${y}" r="7" stroke-width="2"/><circle class="dot phone" cx="${x}" cy="${y}" r="5" stroke-width="1.5"/>`;
  }

  // ---------- 5. moving through the deck ----------
  let i = -1, step = 0, t0 = null;
  const stepsOf = (n) => Number(slides[n].dataset.steps ?? 0);
  function show(n, s = 0) {
    const first = i < 0;
    n = Math.max(0, Math.min(slides.length - 1, n));
    s = Math.max(0, Math.min(stepsOf(n), s));
    if (n === i && s === step) return;
    i = n; step = s; act++;
    if (i > 0 && t0 == null) t0 = Date.now();
    slides.forEach((el, k) => {
      el.classList.toggle("on", k === i);
      for (let q = 1; q <= 2; q++) el.classList.toggle(`s${q}`, k === i && step >= q);
      for (const e of $$("[data-step]", el)) e.classList.toggle("in", k === i && step >= Number(e.dataset.step));
    });
    const id = slides[i].dataset.id;
    now = { id, step };
    for (const c of [...body.classList]) if (c.startsWith("s-")) body.classList.remove(c);
    body.classList.remove("dead");
    body.classList.add(`s-${id}`);
    body.classList.toggle("can-tap", id === "tap" && step === 1);
    $("#dots").replaceChildren();
    $$(".say").forEach((e) => e.remove());
    for (const t of $$(".ticket", world)) t.setAttribute("hidden", "");
    frame(FRAMES[id](), first);
    scenes[id](step);
    paint();
    history.replaceState(null, "", `${location.search}#${i + 1}`);
    tell();
  }
  const next = () => (step < stepsOf(i) ? show(i, step + 1) : i < slides.length - 1 && show(i + 1));
  const back = () => (step > 0 ? show(i, step - 1) : i > 0 && show(i - 1, stepsOf(i - 1)));
  const tell = () => channel.postMessage({ i, step, t0, live: klass.live, why: klass.why });

  const actions = { next, back, home: () => show(0), end: () => show(slides.length - 1), timer: () => { t0 = Date.now(); tell(); } };
  const KEYS = {
    ArrowRight: "next", ArrowDown: "next", PageDown: "next", " ": "next", Enter: "next",
    ArrowLeft: "back", ArrowUp: "back", PageUp: "back", Backspace: "back", Home: "home", End: "end", t: "timer", T: "timer",
  };
  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || ((e.key === "Enter" || e.key === " ") && e.target.closest?.("button, a"))) return;
    const name = KEYS[e.key];
    if (name) { e.preventDefault(); if (isScript) channel.postMessage({ act: name }); else actions[name](); }
    else if (isScript) return;
    else if (e.key === "s" || e.key === "S") window.open("/presentation/?script", "cc-script", "width=820,height=900");
    else if (e.key === "f" || e.key === "F") { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
  });

  if (isScript) return scriptWindow();
  function scriptWindow() {
    document.title = "Script · Class Connect";
    body.className = "script";
    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    let due = 0, start = null;
    const el = document.createElement("div");
    el.id = "script";
    el.innerHTML = `<header><span id="clock">0:00</span><span>→ moves the slides · T restarts the clock</span><span id="state">Waiting for the deck</span></header>` +
      slides.map((s, k) => { const n = $(".note", s); return `<section><h2><span>${k + 1} · ${n.dataset.name}</span><span>done by ${fmt((due += Number(n.dataset.t)))}</span></h2>${n.innerHTML}</section>`; }).join("");
    body.append(el);
    const sections = $$("section", el), clock = $("#clock");
    let current = -1;
    channel.onmessage = ({ data }) => {
      if (data.i == null) return;
      start = data.t0;
      $("#state").textContent = data.live ? `Live: ${data.why}` : `Simulation: ${data.why}`;
      if (data.i === current) return;
      current = data.i;
      sections.forEach((p, k) => p.classList.toggle("now", k === current));
      sections[current]?.scrollIntoView({ behavior: "smooth" });
    };
    setInterval(() => {
      const s = start == null ? 0 : (Date.now() - start) / 1000;
      clock.textContent = fmt(s);
      clock.classList.toggle("over", s > 300);
    }, 250);
    channel.postMessage({ ask: true });
  }
  channel.onmessage = ({ data }) => { if (data.act) actions[data.act]?.(); else if (data.ask) tell(); };

  draw();
  showQr("https://cc.ofeq.dev", "cc.ofeq.dev");
  setMode(false, "connecting");

  // Touching the drawing: in the simulation, any phone taps and any answer votes.
  world.addEventListener("click", (e) => {
    const seat = e.target.closest(".seat");
    if (seat && !klass.live && now.id === "tap" && now.step === 1) pretend.lost(Number(seat.dataset.seat));
  });
  $$(".poll .opt").forEach((el, k) => el.addEventListener("click", () => { if (!klass.live && now.step === 0) pretend.vote(k); el.blur(); }));
  $("#prev").addEventListener("click", (e) => { back(); e.currentTarget.blur(); });
  $("#next").addEventListener("click", (e) => { next(); e.currentTarget.blur(); });
  let resting;
  addEventListener("pointermove", () => { body.classList.add("moving"); clearTimeout(resting); resting = setTimeout(() => body.classList.remove("moving"), 1800); });
  let x0 = null;
  addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  addEventListener("touchend", (e) => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 60) (dx < 0 ? next : back)(); });
  addEventListener("resize", () => frame(FRAMES[now.id](), true));

  show((parseInt(location.hash.slice(1), 10) || 1) - 1);
  void connect();
})();
