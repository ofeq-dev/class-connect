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
  const seatAt = (n) => [-196 + (n % 8) * 48, 158 + Math.floor(n / 8) * 76];
  /** The server's inside is drawn at its own size, 1485 × 886, and shrunk into the server's box. */
  const IN = { x: 540, y: 180, k: 0.35 };
  const inside = (x, y) => [IN.x + x * IN.k, IN.y + y * IN.k];

  const COL = [40, 518, 996], ROW = [190, 428], BW = 449, BH = 210;
  const BOXES = {
    course: { x: COL[0], y: ROW[0], name: "Course", sub: "who's who", tags: [24, 25] },
    feedback: { x: COL[1], y: ROW[0], name: "Feedback", sub: "comments, polls", tags: [30, 31] },
    attendance: { x: COL[2], y: ROW[0], name: "Attendance", sub: "who's here", tags: [26, 27, 28] },
    summaries: { x: COL[0], y: ROW[1], name: "Summaries", sub: "the lecture, short", tags: [32, 33, 34] },
    homework: { x: COL[1], y: ROW[1], name: "Homework", sub: "reviews, help", tags: [35, 36, 37] },
    words: { x: COL[2], y: ROW[1], name: "Word links", sub: "easy addresses", tags: [69] },
  };
  /** Where a dot stands in a box: bottom right, clear of the words. */
  const spot = (id) => inside(BOXES[id].x + 405, BOXES[id].y + 178);
  const AISLE = 981, BETWEEN = 414, BELOW = 651; // the gaps between the boxes, where dots cross the server
  const at = {
    edge: inside(0, 140), door: inside(923, 140), events: inside(1395, 757),
    toDb: [inside(AISLE, BETWEEN), inside(1485, BETWEEN), [1130, 324.9], [1130, 190], [1270, 190]],
    toScreen: [[1060, 445], [1180, 445]],
    job: inside(700, 757), jobOut: inside(700, 886), ai: [785, 552],
    cloud: [290, 229], pipe: [392, 229],
  };

  function draw() {
    const seat = "M-34 48C-64 56-80 78-80 112V230H80V112C80 78 64 56 34 48 48 36 54 20 54 0 54-34 30-56 0-56S-54-34-54 0C-54 20-48 36-34 48Z";
    const bar = (id, x, y, w, h, name, sub, wide) =>
      `<g class="box" data-box="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/><text x="${x + 28}" y="${y + (wide ? 82 : 80)}" font-size="58">${name}</text>` +
      `<text class="sub" x="${x + (wide ? 370 : 28)}" y="${y + (wide ? 80 : 128)}" font-size="38">${sub}</text></g>`;
    const boxes = Object.entries(BOXES).map(([id, b]) =>
      `<g class="box" data-box="${id}"><rect x="${b.x}" y="${b.y}" width="${BW}" height="${BH}"/>` +
      `<text x="${b.x + 28}" y="${b.y + 76}" font-size="60">${b.name}</text><text class="sub" x="${b.x + 28}" y="${b.y + 126}" font-size="38">${b.sub}</text>` +
      b.tags.map((t, i) => `<text class="tag" x="${b.x + 28 + i * 112}" y="${b.y + 150}" font-size="48">#${t}</text>`).join("") + `</g>`).join("");

    world.innerHTML = `
      <g class="part" data-part="home"><path class="ln house" stroke-width="7" d="M512 505V158L800 42L1088 158V505"/><text x="800" y="138" font-size="36">My house</text></g>
      <g class="roads">
        <path class="road part" data-part="wire" stroke-width="7" d="M180 229H540"/>
        <path class="road part" data-part="db" stroke-width="7" d="M1060 324.9H1130V190H1270"/>
        <path class="road part" data-part="screen" stroke-width="7" d="M1060 445H1180"/>
        <path class="road part" data-part="ai" stroke-width="7" d="M785 488V548"/>
      </g>
      <g id="seats">${Array.from({ length: SEATS }, (_, n) => { const [x, y] = seatAt(n); return `<path class="seat${n === DAVID ? " david" : ""}" data-seat="${n}" transform="translate(${x} ${y}) scale(.235)" d="${seat}"/>`; }).join("")}</g>
      <text class="part" data-part="label" x="-28" y="572" font-size="38">Your phones</text>

      <g class="part" data-part="cf">
        <path d="M386 229H540" stroke="#14246B" stroke-width="34"/><path d="M380 229H543" stroke="#fff" stroke-width="22"/>
        <path class="ln" stroke-width="6" d="M226 278c-30 0-48-20-48-44s18-42 44-41c6-30 32-49 64-49 30 0 54 17 62 42 32-3 56 18 56 48 0 25-18 44-46 44z"/>
        <text x="290" y="244" font-size="35">Cloudflare</text>
      </g>

      <g class="part" data-part="server">
        <rect class="shell" x="${IN.x}" y="${IN.y}" width="520" height="310" stroke-width="5"/>
        <g id="outer-label"><text x="800" y="348" font-size="70">Server</text><text class="sub" x="800" y="394" font-size="32">one Node.js program</text></g>
        <g id="inner" transform="translate(${IN.x} ${IN.y}) scale(${IN.k})">
          ${bar("door", 40, 36, 1405, 126, "Front door", "every request comes in here", true)}
          ${boxes}
          ${bar("jobs", 40, 665, 926, 185, "Waiting line", "for slow jobs")}
          ${bar("events", 996, 665, 449, 185, "Live events", "tells the pages")}
        </g>
      </g>

      <g class="part" data-part="db">
        <path class="ln" stroke-width="6" d="M1270 112v168c0 22 43 38 100 38s100-16 100-38V112"/><ellipse class="ln" cx="1370" cy="112" rx="100" ry="34" stroke-width="6"/>
        <text x="1370" y="194" font-size="37">Database</text><text class="sub" x="1370" y="224" font-size="25">SQLite, one file</text>
      </g>

      <g class="part" data-part="screen">
        <rect class="ln" x="1180" y="345" width="370" height="226" stroke-width="6"/><path class="ln" stroke-width="6" d="M1148 594H1582"/>
        <text x="1365" y="640" font-size="38">Lecturer's screen</text>
        <g id="one" opacity="0"><rect x="1204" y="405" width="322" height="104" fill="#FF6FA8"/><text x="1365" y="451" font-size="44">I'm lost</text><text class="sub" x="1365" y="489" font-size="29" style="fill:#14246B">David Levi</text></g>
        <g id="counts" opacity="0">
          <text x="1272" y="466" font-size="92" data-v="present">0</text><text class="sub" x="1272" y="522" font-size="36">here</text>
          <rect x="1372" y="366" width="156" height="184" fill="#FF6FA8"/>
          <text x="1450" y="466" font-size="92" data-v="lost">0</text><text class="sub" x="1450" y="522" font-size="36" style="fill:#14246B">lost</text></g>
      </g>

      <g class="part" data-part="ai"><rect class="ln ai-box" x="690" y="548" width="190" height="88" rx="44" stroke-width="6"/><text x="785" y="607" font-size="48">AI</text></g>
      <g class="ticket" id="t-db"><rect x="1294" y="238" width="152" height="50"/><text x="1370" y="270">Git summary</text></g>
      <g class="ticket" id="t-line"><rect x="709" y="420" width="152" height="50"/><text x="785" y="452">Git summary</text></g>
      <g id="dots"></g>`;
  }
  const parts = (...names) => $$(".part", world).forEach((p) => p.classList.toggle("in", names.includes(p.dataset.part)));
  const hot = (id, on = true) => $(`[data-box=${id}]`, world)?.classList.toggle("hot", on);
  /** Only these boxes matter now; the others fade back. No names: all of them do. */
  const focusOn = (...ids) => $$(".box", world).forEach((b) => b.classList.toggle("back", ids.length > 0 && !ids.includes(b.dataset.box)));
  const ticket = (id, on) => $(id, world).classList.toggle("in", on);
  const cap = (id, html) => { const el = $(`#${id}-cap`); if (el.innerHTML !== html) el.innerHTML = html; };
  const shown = (sel, on) => $(sel, world).setAttribute("opacity", on ? 1 : 0);

  // ---------- 2. camera and dots ----------
  const REGIONS = {
    david: { x: -150, y: 318, w: 100, h: 190 },
    seats: { x: -222, y: 138, w: 388, h: 385 },
    all: { x: -222, y: 70, w: 1806, h: 590 },
    server: { x: 536, y: 176, w: 528, h: 318 },
    wire: { x: 866, y: 300, w: 724, h: 350 },
    tunnel: { x: 24, y: 34, w: 1072, h: 480 },
    back: { x: 524, y: 70, w: 1066, h: 590 },
  };
  let view = { x: 0, y: 0, w: 1600 }, flight = null;
  /** The camera that puts `region` in the middle of `area`, a part of the window given in fractions. */
  /** The camera so close that the inside of one box is all there is: an empty page to write on. */
  function into(id) {
    const b = BOXES[id], [x, y] = inside(b.x, b.y), w0 = BW * IN.k, h0 = BH * IN.k;
    const w = 0.9 * Math.min(w0, (h0 * innerWidth) / innerHeight), h = (w * innerHeight) / innerWidth;
    return { w, x: x + (w0 - w) / 2, y: y + (h0 - h) / 2 };
  }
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
    tap: (step) => {
      if (step === 0) return aim(REGIONS.david, tall() ? { x: 0.3, y: 0.62, w: 0.4, h: 0.2 } : { x: 0.6, y: 0.1, w: 0.34, h: 0.66 });
      return aim(REGIONS.all, step === 2 && !tall() ? { x: 0.25, y: 0.05, w: 0.72, h: 0.76 } : WIDE);
    },
    inside: () => aim(REGIONS.server, WIDE), nudge: () => aim(REGIONS.wire, WIDE),
    poll: () => aim(REGIONS.all, tall() ? { x: 0.03, y: 0.62, w: 0.94, h: 0.34 } : { x: 0.56, y: 0.2, w: 0.42, h: 0.6 }),
    tunnel: () => aim(REGIONS.tunnel, WIDE), net: () => into("attendance"),
    ai: () => aim(REGIONS.back, WIDE), built: () => aim(REGIONS.server, WIDE),
    end: () => aim(REGIONS.all, { ...WIDE, h: 0.72 }),
  };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  function look(v) {
    view = v;
    world.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${(v.w * innerHeight) / innerWidth}`);
    // Far away the server is one box with a name; close up, it's what's inside.
    const near = v.w < 1400;
    world.classList.toggle("deep", v.w < 330);
    $("#inner").style.opacity = near ? 1 : 0;
    $("#outer-label").style.opacity = near ? 0 : 1;
  }
  function frame(to, instant) {
    flight = null;
    if (instant || calm) return look(to);
    const from = view, t0 = performance.now(), me = (flight = {});
    const ms = 1100 + 380 * Math.abs(Math.log(to.w / from.w)); // further takes longer
    const tick = (now) => {
      if (flight !== me) return;
      const t = Math.min(1, (now - t0) / ms), e = ease(t);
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
  function makeDot(start, { kind = "", size = 10, trail = false } = {}) {
    const mine = act;
    const el = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    el.setAttribute("class", `dot ${kind}`);
    let line = null;
    let been = [start];
    if (trail) { // the way it has come, drawn as it goes and left there
      line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      line.setAttribute("class", "trail");
      $("#dots").append(line);
    }
    $("#dots").append(el);
    let pos = start, bubble = null, gone = false;
    const place = () => {
      const u = view.w / 1600 * (tall() ? 2 : 1);
      el.setAttribute("cx", pos[0]); el.setAttribute("cy", pos[1]);
      el.setAttribute("r", size * u); el.setAttribute("stroke-width", 2.5 * u);
      if (line) { line.setAttribute("stroke-width", 6 * u); line.setAttribute("points", [...been, pos].map((p) => p.join()).join(" ")); }
      if (!bubble) return;
      const [x, y] = onScreen(pos), b = bubble.getBoundingClientRect();
      // Inside the server it hangs below and to the left, over a box that has faded back, not over a name that matters.
      const within = now.id === "inside", gap = innerWidth / 70;
      const left = Math.max(8, Math.min(innerWidth - b.width - 8, within ? x - b.width + gap : x - b.width / 2));
      const top = within ? y + gap : y - b.height - gap;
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
        const all = [pos, ...points], before = been;
        const legs = all.slice(1).map((p, i) => Math.hypot(p[0] - all[i][0], p[1] - all[i][1]));
        const total = legs.reduce((a, b) => a + b, 0) || 1, t0 = performance.now();
        return new Promise((ok, no) => {
          const tick = (now) => {
            if (gone || mine !== act) return no(new Stop());
            const t = Math.min(1, (now - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
            let d = e * total, i = 0;
            while (i < legs.length - 1 && d > legs[i]) d -= legs[i++];
            been = [...before, ...all.slice(1, i + 1)];
            const f = legs[i] ? Math.min(1, d / legs[i]) : 1;
            pos = [all[i][0] + (all[i + 1][0] - all[i][0]) * f, all[i][1] + (all[i + 1][1] - all[i][1]) * f];
            if (t < 1) return void requestAnimationFrame(tick);
            been = [...before, ...points]; ok();
          };
          requestAnimationFrame(tick);
        });
      },
      /** The dot goes; its trail stays until the slide changes. */
      gone() { gone = true; el.remove(); bubble?.remove(); },
    };
    loop();
    return dot;
  }
  const seatHand = (n) => { const [x, y] = seatAt(n); return [x, y + 30]; };
  const fromSeat = (n) => { const [x, y] = seatHand(n); return [[x, y + 30], [180, y + 30], [180, 229], at.edge]; };
  const toBox = (id) => [at.door, [spot(id)[0], at.door[1]], spot(id)];
  const toEvents = [inside(AISLE, BETWEEN), inside(AISLE, BELOW), inside(1395, BELOW), at.events];

  /** One of the class's taps, all the way: phone, server, box, database, and (as a nudge) the screen. */
  async function classTap(n, box, { screen = true, then, slow = 1 } = {}) {
    const dot = makeDot(seatHand(n), { size: 9 });
    try {
      await dot.go([...fromSeat(n), ...toBox(box)], 1700 * slow);
      await dot.go([[spot(box)[0], at.toDb[0][1]], ...at.toDb], 1000 * slow);
      if (screen) await dot.go([...at.toDb.slice(0, -1).reverse(), ...toEvents.slice(1), ...at.toScreen], 1300 * slow);
      then?.();
    } finally { dot.gone(); }
  }
  const onMap = () => ["poll", "end", "ai"].includes(now.id) || (now.id === "tap" && now.step === 2);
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
      const list = (await api(`${link.base}/comments`)).filter((c) => new Date(c.createdAt).toDateString() === new Date().toDateString());
      const fresh = link.seen ? list.filter((c) => !link.seen.has(c.id)) : [];
      link.seen = new Set(list.map((c) => c.id));
      klass.taps = list.length;
      const lost = list.filter((c) => c.reaction === "lost").length;
      // The dot leaves from any filled seat, never the writer's own: who's lost is the Lecturer's to know.
      fresh.forEach((_, i) => setTimeout(() => sendTap(someSeat(), "feedback"), i * 90));
      // The count waits for the first dot to arrive.
      if (lost > klass.lost && now.id === "tap") setTimeout(() => { klass.lost = lost; paint(); }, 3600);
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
  const EVERYTHING = ["wire", "label", "server", "db", "screen"];
  const TUNNEL = [...EVERYTHING, "cf"];
  const scenes = {
    title() { parts(); ring(seatHand(DAVID)); },

    join() { parts(); if (!klass.live) play(() => trickle(() => klass.present < 31 && pretend.join(), 31, 420)); },

    // David's phone, then his tap across the map, then everyone's.
    tap(step) {
      seated();
      shown("#one", false); shown("#counts", step === 2);
      if (step === 0) {
        parts(); phone("today"); cap("tap", "After the scan, <b>you're in the app</b>");
        return play(async () => {
          await wait(3200); touch(61.8, 93.7); cap("tap", "Press <b>Comment</b>, at the bottom");
          await wait(2200); phone("comment");
          await wait(1300); touch(15.3, 35.7); cap("tap", "Then <b>I'm lost</b>");
          await wait(1800); phone("sent");
        });
      }
      phone("comment");
      if (step === 2) {
        parts(...EVERYTHING); touch(15.3, 35.7);
        cap("tap", "Your turn: <b>Comment</b>, then <b>I'm lost</b>");
        if (!klass.live) play(() => trickle(() => pretend.lost(someSeat()), 14, 800));
        return;
      }
      parts("label"); cap("tap", "David's <b>phone</b> sends it");
      play(async () => {
        await wait(1500);
        const dot = makeDot(seatHand(DAVID), { size: 17, trail: true }).say("I'm lost");
        await wait(900);
        parts("label", "wire", "server"); await dot.go([...fromSeat(DAVID), [1000, 229]], 2600); dot.say(""); cap("tap", "The <b>server</b> checks who it is");
        await wait(1900);
        parts("label", "wire", "server", "db"); await dot.go([[1000, 324.9], ...at.toDb.slice(1)], 1800); cap("tap", "The <b>database</b> keeps it");
        await wait(1900);
        parts(...EVERYTHING); await dot.go([...at.toDb.slice(1, -1).reverse(), [1000, 324.9], [1000, 445], ...at.toScreen], 2200);
        dot.gone(); shown("#one", true); cap("tap", "The <b>lecturer</b> sees it");
      });
    },

    // Nothing is drawn between the boxes until something really goes there: the trail is the diagram.
    inside(step) {
      seated(); parts(...EVERYTHING);
      if (step === 1) {
        cap("inside", "A box can't <b>take</b> from another box…");
        focusOn("homework", "course");
        return play(async () => {
          await wait(1800);
          const grab = makeDot(inside(620, 440), { size: 15, trail: true });
          await grab.go([spot("course")], 1100);
          $("[data-box=course]", world).classList.add("bad"); grab.say("Not yours!", "stop");
          await wait(2600);
          $("#dots").replaceChildren(); grab.gone(); $("[data-box=course]", world).classList.remove("bad");
          cap("inside", "…it has to <b>ask</b>");
          await wait(900);
          const ask = makeDot(spot("homework"), { size: 15, trail: true }).say("Who is 1001?"); hot("homework");
          await wait(1200); await ask.go([[spot("homework")[0], inside(0, BETWEEN)[1]], [spot("course")[0], inside(0, BETWEEN)[1]], spot("course")], 1700); hot("course");
          await wait(700); ask.say("David Levi");
          await wait(1500); await ask.go([[spot("course")[0], inside(0, BETWEEN)[1]], [spot("homework")[0], inside(0, BETWEEN)[1]], spot("homework")], 1700);
        });
      }
      cap("inside", "Six boxes, and each has <b>one job</b>");
      play(async () => {
        await wait(2400);
        focusOn("door"); hot("door"); cap("inside", "The tap comes in at the <b>front door</b>");
        const dot = makeDot(at.edge, { size: 17, trail: true });
        await dot.go([at.door], 1500); await wait(1300);
        focusOn("door", "feedback"); hot("door", false); hot("feedback"); cap("inside", "<b>Feedback</b> looks after comments");
        await dot.go([spot("feedback")], 1000); await wait(1500);
        focusOn("feedback", "course"); dot.say("Who sent this?"); await wait(1000); cap("inside", "It asks <b>Course</b> who this is");
        await dot.go([spot("course")], 1400); hot("course"); await wait(700); dot.say("David Levi"); await wait(1200);
        await dot.go([spot("feedback")], 1400); hot("course", false); await wait(500);
        focusOn("feedback"); dot.say(""); cap("inside", "Then it's saved in the <b>database</b>");
        await dot.go([[spot("feedback")[0], at.toDb[0][1]], ...at.toDb.slice(0, 2), [1100, 324.9]], 1500); await wait(1200);
        focusOn("events"); hot("feedback", false); hot("events"); cap("inside", "<b>Live events</b> tells the lecturer's screen");
        await dot.go([...at.toDb.slice(0, 2).reverse(), ...toEvents.slice(1)], 1700); await wait(500);
        await dot.go([[1100, 445]], 900); await wait(2500);
        focusOn(); hot("events", false);
      });
    },

    nudge(step) {
      seated(); parts("server", "screen"); shown("#one", false); shown("#counts", true); focusOn("events");
      const out = [1060, 445], lid = [1180, 445];
      if (step === 0) {
        const t0 = performance.now();
        play(async () => {
          for (;;) {
            cap("nudge", `40 phones asking: <span class="n">${(40 * Math.floor((performance.now() - t0) / 1000)).toLocaleString("en")}</span> questions so far`);
            await wait(200);
          }
        });
        return play(async () => {
          await wait(1200);
          for (;;) {
            const ask = makeDot(lid, { kind: "grey", size: 14 }).say("Anything new?");
            await ask.go([out], 900); ask.say("No."); await wait(250); await ask.go([lid], 700); ask.gone(); await wait(150);
          }
        });
      }
      cap("nudge", "The server <b>speaks first</b>");
      play(async () => {
        for (;;) {
          await wait(1800);
          hot("events");
          const nudge = makeDot(at.events, { size: 17 }); await wait(500);
          await nudge.go([out], 700); nudge.say("Something changed"); await nudge.go([lid], 1400); hot("events", false); await wait(900);
          nudge.say("What?"); await nudge.go([out], 1300); await wait(400);
          nudge.say("David is lost"); await nudge.go([lid], 1400); await wait(1500); nudge.gone();
          await wait(2500);
        }
      });
    },

    poll(step) {
      seated(); parts(...EVERYTHING); shown("#one", false); shown("#counts", true);
      if (klass.live) return void (step ? sharePoll() : openPoll());
      if (step === 0 && klass.votes < 24) play(() => trickle(() => pretend.vote([0, 2, 2, 0, 1, 2, 3, 0][klass.votes % 8]), 24 - klass.votes, 420));
    },

    // Where the server is, and the only way to it.
    tunnel(step) {
      seated(); focusOn();
      if (step === 0) {
        parts("server", "home"); cap("tunnel", "The server is a computer <b>at my house</b>");
        return play(async () => {
          await wait(4200); cap("tunnel", "Nothing from outside <b>gets in</b>");
          for (;;) {
            const knock = makeDot([230, 400], { kind: "grey", size: 17 });
            await knock.go([[496, 400]], 1300); knock.say("No open door", "stop"); await wait(1500);
            knock.say(""); await knock.go([[230, 400]], 1500); knock.gone(); await wait(1600);
          }
        });
      }
      parts("server", "home"); cap("tunnel", "So the server <b>calls out</b> to Cloudflare");
      play(async () => {
        await wait(1200);
        const call = makeDot(at.edge, { size: 17, trail: true }).say("Hello, I'm cc.ofeq.dev");
        await wait(1200); await call.go([at.pipe], 1800); parts("server", "home", "cf");
        await wait(1500); $("#dots").replaceChildren(); call.gone(); parts("server", "home", "cf", "wire");
        cap("tunnel", "Your taps come back <b>down the tunnel</b>");
        for (;;) {
          const n = klass.live ? someSeat() : [6, 15, 22, 31, 38][Math.floor(Math.random() * 5)];
          const tap = makeDot(seatHand(n), { size: 14 });
          await tap.go([...fromSeat(n).slice(0, 3), at.cloud], 1700); tap.say("From 192.114.52.14"); await wait(700);
          await tap.go([at.edge, inside(300, 140)], 2000); await wait(900); tap.gone(); await wait(600);
        }
      });
    },

    net() { seated(); parts(...TUNNEL); focusOn(); },

    ai(step) {
      seated(); parts("wire", "server", "db", "screen", "ai", "cf"); shown("#one", false); shown("#counts", true); focusOn();
      const ai = $(".ai-box"), busy = (on) => ai.classList.toggle("busy", on);
      const down = [inside(AISLE - 463, BELOW), inside(700, BELOW)];
      const toDisk = [inside(700, BELOW), inside(AISLE, BELOW), ...at.toDb];
      ticket("#t-db", step > 0); ticket("#t-line", false); busy(false);
      const carry = async () => {
        const dot = makeDot(at.job, { kind: "todo", size: 14 }); await dot.go([at.jobOut, at.ai], 1800); dot.gone(); busy(true);
      };
      /** One calm tap at a time, to show the rest of the app doesn't wait for the AI. */
      const taps = async () => { for (;;) { await wait(2600); await classTap(someSeat(), "feedback", { slow: 1.3 }); } };
      if (step === 0) {
        cap("ai", "A slow job becomes a <b>ticket</b>");
        return play(async () => {
          await wait(1800);
          hot("summaries"); const dot = makeDot(spot("summaries"), { kind: "todo", size: 17 }).say("Summarise the Git lecture");
          await wait(2200); dot.say(""); await dot.go([inside(445, BELOW), ...down.slice(1), at.job], 1800); hot("summaries", false); ticket("#t-line", true);
          await wait(1200); cap("ai", "It's saved in the <b>database</b>");
          await dot.go(toDisk, 2600); ticket("#t-db", true); dot.gone();
          await wait(1500); cap("ai", "The AI takes its time. <b>Nobody else waits.</b>"); await carry();
          await taps();
        });
      }
      if (step === 1) {
        cap("ai", "Somebody pulls the plug");
        ticket("#t-line", true); busy(true);
        return play(async () => {
          await wait(1200); body.classList.add("dead"); ticket("#t-line", false); busy(false);
          await wait(2600); cap("ai", "The ticket is <b>still in the database</b>");
        });
      }
      cap("ai", "The server comes back…");
      body.classList.add("dead");
      play(async () => {
        await wait(500); body.classList.remove("dead");
        await wait(2200);
        const dot = makeDot([1290, 264], { kind: "todo", size: 17 }).say("Where were we?");
        await wait(1500); await dot.go([...[...toDisk].reverse(), at.job], 2800); dot.gone(); ticket("#t-line", true); cap("ai", "…and <b>starts the job again</b>");
        await wait(900); await carry();
        await wait(4000);
        busy(false); ticket("#t-line", false); ticket("#t-db", false);
        const done = makeDot(at.ai, { size: 17 }).say("Summary ready");
        await done.go([at.jobOut, inside(700, BELOW), inside(445, BELOW), spot("summaries")], 2400); hot("summaries"); await wait(2500); done.gone(); hot("summaries", false);
      });
    },

    built() {
      seated(); parts(...EVERYTHING); focusOn();
      const boxes = $$(".box", world);
      boxes.forEach((b) => { b.classList.remove("up"); $$(".tag", b).forEach((t) => t.classList.remove("in")); });
      play(async () => {
        await wait(1200);
        for (const id of ["door", "events", "jobs"]) $(`[data-box=${id}]`, world).classList.add("up");
        const order = Object.entries(BOXES).sort((a, b) => a[1].tags[0] - b[1].tags[0]);
        for (const [id] of order) {
          const b = $(`[data-box=${id}]`, world);
          for (const t of $$(".tag", b)) { b.classList.add("up"); t.classList.add("in"); await wait(400); }
        }
      });
    },

    end() {
      seated(); parts(...TUNNEL, "ai"); shown("#one", false); shown("#counts", true); focusOn();
      play(async () => { for (;;) { await wait(900); sendTap(someSeat(), ["course", "feedback", "attendance"][Math.floor(Math.random() * 3)]); } });
    },
  };
  /** David's phone: real screens of the app, and a finger where he presses (in % of the screen). */
  function phone(name) {
    $$(".tap .phone img").forEach((im) => im.classList.toggle("in", im.dataset.screen === name));
    $(".tap .finger").classList.remove("in");
  }
  function touch(x, y) {
    const f = $(".tap .finger"); f.style.insetInlineStart = `${x}%`; f.style.insetBlockStart = `${y}%`;
    f.classList.remove("in"); void f.getBoundingClientRect(); f.classList.add("in");
  }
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
    body.classList.toggle("can-tap", id === "tap" && step === 2);
    $("#dots").replaceChildren();
    $$(".say").forEach((e) => e.remove());
    for (const t of $$(".ticket", world)) t.classList.remove("in");
    for (const b of $$(".box", world)) b.classList.remove("hot", "bad", "back");
    $(".ai-box").classList.remove("busy");
    frame(FRAMES[id](step), first);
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
    if (seat && !klass.live && now.id === "tap" && now.step === 2) pretend.lost(Number(seat.dataset.seat));
  });
  $$(".poll .opt").forEach((el, k) => el.addEventListener("click", () => { if (!klass.live && now.step === 0) pretend.vote(k); el.blur(); }));
  $("#prev").addEventListener("click", (e) => { back(); e.currentTarget.blur(); });
  $("#next").addEventListener("click", (e) => { next(); e.currentTarget.blur(); });
  let resting;
  addEventListener("pointermove", () => { body.classList.add("moving"); clearTimeout(resting); resting = setTimeout(() => body.classList.remove("moving"), 1800); });
  let x0 = null;
  addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  addEventListener("touchend", (e) => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 60) (dx < 0 ? next : back)(); });
  addEventListener("resize", () => frame(FRAMES[now.id](now.step), true));

  show((parseInt(location.hash.slice(1), 10) || 1) - 1);
  void connect();
})();
