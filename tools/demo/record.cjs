/**
 * Records a demo of the Describe desk: the opening of Träumerei described in six remarks, one
 * after the other, each turned into steps by the expert while the recording waits.
 *
 * Frames come from the CDP screencast and are kept as JPEGs with their timestamps; `events.json`
 * marks where the expert was being waited for, so that `assemble.py` can speed those stretches up.
 *
 *   node tools/demo/record.cjs <demo dir> [--expert]
 *
 * `<demo dir>` is what `prepare.py` wrote: the transcription and the work cut back to its base
 * text. The run goes to `<demo dir>/run`. With `--expert` the key in `EXPERT_KEY` is put where the
 * desk keeps the reader's key; without it nothing is asked, and the remarks stay words: a dry run
 * of the gestures. The editor is expected at `DESK_URL` (default http://localhost:5173/editor).
 */
/* global require, process, console, document, window, localStorage, Buffer, setTimeout */
/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, run as it is */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.resolve(process.argv[2] ?? 'demo');
const OUT = `${DIR}/run`;
const URL = process.env.DESK_URL ?? 'http://localhost:5173/editor';
const EXPERT = process.argv.includes('--expert');
const ONLY = Number(process.env.ONLY ?? Infinity); // how many remarks to make
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(`${OUT}/frames`, { recursive: true });

const W = 1280, H = 720, SCALE = 1.5;
const t0 = Date.now();
const events = [];
const mark = (kind, more = {}) => {
    const e = { kind, t: (Date.now() - t0) / 1000, ...more };
    events.push(e);
    console.log(`[${e.t.toFixed(1)}s] ${kind}`, Object.keys(more).length ? JSON.stringify(more) : '');
};

/** In English, or with `REMARKS=de` in German as the reader wrote them. */
const GERMAN = process.env.REMARKS === 'de';
const say = (english, german) => (GERMAN ? german : english);

/** The remarks, after the reader's screenshot: Träumerei, upbeat and bars 1–2. */
const REMARKS = [
    // Its answer times the whole roll anew, so the expert is waited for before going on; the
    // other remarks are made one after the other while it reads them, and waited for at the end.
    { kind: 'piece', text: say('steady tempo in half bars', 'auf Halbtakte gleichmäßiges Tempo'), settle: true },
    { kind: 'span', from: 4320, to: 5760, text: say('arpeggio with a late melody note', 'Arpeggio mit spätem Melodieton') },
    // The chord on beat 3 of bar 1: c, f, a, c′.
    { kind: 'notes', notes: ['n1ubfgy0', 'n1obi0t8', 'n1yas34a', 'nd80ywu'], text: say('arpeggio before the beat', 'Arpeggio vor dem Schlag') },
    { kind: 'notes', notes: ['n1obi0t8', 'nd80ywu'], text: say('release f and c′ early', 'f und c′ früh wegnehmen') },
    // The line rises from the e′ to the long f″ on the downbeat of bar 2 (velocity 36 to 75).
    { kind: 'span', from: 2520, to: 5760, text: say('cresc.', 'cresc.') },
    { kind: 'span', from: 2520, to: 4320, text: say('slight overlegato', 'leichtes Überlegato') },
];

/** Onsets of the notes of the opening, from the roll (see _demo_notes.ts). */
const ONSETS = {
    npk4lw6: 0, n4vqmkc: 720, nxbdd6x: 720, n1ubfgy0: 1440, n1obi0t8: 1440, n1yas34a: 1440, nd80ywu: 1440,
    nrbga5m: 2520, n1ogvejs: 2880, n1qzl4hr: 3240, n10g2bbj: 3600, nv84jxp: 3960, nh71je6: 4320,
    ntu78d0: 4320, n162mama: 4320, n3tz9qd: 5760, n1nv0ztz: 5760, n1yb3fgn: 6120, n105patq: 6120,
};

/** A pointer drawn into the page, since a headless browser draws none. */
const CURSOR = () => {
    const install = () => {
        if (document.getElementById('__demo_cursor')) return;
        const c = document.createElement('div');
        c.id = '__demo_cursor';
        c.innerHTML =
            '<svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 20 L7 15.5 L10.5 23 L13.5 21.6 L10 14.3 L16.5 14.3 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        Object.assign(c.style, {
            position: 'fixed', left: '0', top: '0', width: '22px', height: '26px', zIndex: '2147483647',
            pointerEvents: 'none', transform: 'translate(-100px,-100px)', transition: 'none',
        });
        const ring = document.createElement('div');
        ring.id = '__demo_ring';
        Object.assign(ring.style, {
            position: 'fixed', left: '0', top: '0', width: '26px', height: '26px', marginLeft: '-13px', marginTop: '-13px',
            borderRadius: '50%', background: 'rgba(66, 99, 235, 0.28)', zIndex: '2147483646', pointerEvents: 'none',
            opacity: '0', transform: 'translate(-100px,-100px) scale(0.6)', transition: 'opacity 160ms, scale 160ms',
        });
        document.documentElement.append(ring, c);
        let x = -100, y = -100, down = false;
        const place = () => {
            c.style.transform = `translate(${x - 2}px, ${y - 2}px)`;
            ring.style.transform = `translate(${x}px, ${y}px) scale(${down ? 1 : 0.6})`;
            ring.style.opacity = down ? '1' : '0';
        };
        window.addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; place(); }, true);
        window.addEventListener('pointerdown', (e) => { x = e.clientX; y = e.clientY; down = true; place(); }, true);
        window.addEventListener('pointerup', () => { down = false; place(); }, true);
        // Two fingertips for a pinch, while the pointer stands aside.
        const tips = [0, 1].map(() => {
            const t = document.createElement('div');
            Object.assign(t.style, {
                position: 'fixed', left: '0', top: '0', width: '34px', height: '34px', marginLeft: '-17px', marginTop: '-17px',
                borderRadius: '50%', background: 'rgba(66, 99, 235, 0.30)', border: '2px solid rgba(66, 99, 235, 0.65)',
                zIndex: '2147483646', pointerEvents: 'none', display: 'none',
            });
            document.documentElement.append(t);
            return t;
        });
        const touch = (e) => {
            tips.forEach((t, i) => {
                const p = e.touches[i];
                t.style.display = p ? 'block' : 'none';
                if (p) t.style.transform = `translate(${p.clientX}px, ${p.clientY}px)`;
            });
            c.style.opacity = e.touches.length ? '0' : '1';
        };
        for (const kind of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) window.addEventListener(kind, touch, true);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    const browser = await chromium.launch({
        // The expert is reached through the session's proxy; the dev server is local.
        proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
    });
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
    await context.addInitScript(CURSOR);
    if (EXPERT) {
        const key = process.env.EXPERT_KEY;
        if (!key) throw new Error('EXPERT_KEY is not set');
        await context.addInitScript((k) => localStorage.setItem('mpm-desk.expert-key', k), key);
        // The SDK sends the key as `Authorization: Bearer`, which the API refuses from a browser
        // ("x-api-key header is required"); the recording hands it over as `x-api-key` instead.
        await context.route('https://api.anthropic.com/**', (route) => {
            const headers = { ...route.request().headers() };
            const bearer = /^Bearer (.+)$/.exec(headers.authorization ?? '');
            if (bearer && !headers['x-api-key']) {
                delete headers.authorization;
                headers['x-api-key'] = bearer[1];
            }
            return route.continue({ headers });
        });
    }
    const page = await context.newPage();
    globalThis.__page = page;
    page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 300)));
    page.on('console', (m) => {
        if (m.type() === 'error' && !/No MPM part found/.test(m.text())) console.log('console.error:', m.text().slice(0, 300));
    });
    page.on('response', (r) => {
        if (r.url().includes('anthropic.com')) console.log('anthropic', r.status(), r.url().slice(0, 80));
    });

    // ---------------------------------------------------------------- screencast
    const cdp = await context.newCDPSession(page);
    let mode = 'live';
    let n = 0;
    const frames = [];
    cdp.on('Page.screencastFrame', async (f) => {
        const file = `f${String(n++).padStart(6, '0')}.jpg`;
        fs.writeFileSync(`${OUT}/frames/${file}`, Buffer.from(f.data, 'base64'));
        frames.push({ file, t: Date.now() / 1000 - t0 / 1000 });
        // While the expert is being waited for, a few frames a second are plenty: they are sped up.
        if (mode === 'wait') await sleep(400);
        cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    const startCast = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 1 });

    // ---------------------------------------------------------------- pointer
    let at = { x: W / 2, y: H / 2 };
    const moveTo = async (x, y, ms = 450) => {
        const steps = Math.max(8, Math.round(ms / 16));
        const from = at;
        for (let i = 1; i <= steps; i++) {
            const k = i / steps;
            const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
            await sleep(ms / steps);
        }
        at = { x, y };
    };
    const click = async (x, y, opts = {}) => {
        await moveTo(x, y, opts.ms ?? 500);
        await sleep(120);
        if (opts.shift) {
            await page.keyboard.down('Shift');
            await sleep(80);
        }
        await page.mouse.down();
        await sleep(90);
        await page.mouse.up();
        if (opts.shift) await page.keyboard.up('Shift');
        await sleep(200);
    };
    const drag = async (x0, y0, x1, y1, ms = 900) => {
        await moveTo(x0, y0, 500);
        await sleep(150);
        await page.mouse.down();
        const steps = Math.round(ms / 16);
        for (let i = 1; i <= steps; i++) {
            await page.mouse.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
            await sleep(16);
        }
        at = { x: x1, y: y1 };
        await sleep(150);
        await page.mouse.up();
        await sleep(250);
    };
    /** Two fingers on the roll, moving apart from `d0` to `d1` pixels around (cx, cy). */
    const pinch = async (cx, cy, d0, d1, ms) => {
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
        const points = (d) => [{ x: cx - d / 2, y: cy - d * 0.12 }, { x: cx + d / 2, y: cy + d * 0.12 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(d0) });
        await sleep(180);
        const steps = Math.round(ms / 16);
        for (let i = 1; i <= steps; i++) {
            const k = i / steps;
            const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(d0 + (d1 - d0) * e) });
            await sleep(16);
        }
        await sleep(150);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    };
    const type = async (text) => {
        for (const ch of text) {
            await page.keyboard.type(ch);
            await sleep(55 + Math.random() * 60);
        }
    };

    // ---------------------------------------------------------------- the roll
    /** Where the notes are drawn now: left edge and vertical middle of each, by id. */
    const notesNow = () =>
        page.$$eval('[data-layer="notes"] [data-note]', (els) =>
            els.map((e) => {
                const r = e.getBoundingClientRect();
                return { id: e.getAttribute('data-note'), x: r.left, w: r.width, y: r.top + r.height / 2 };
            }),
        );
    const rollBox = () => page.locator('[data-layer="roll"]').boundingBox();

    // The line under the roll is there only when something is wrong.
    const status = async () => ((await page.locator('[data-status]').count()) ? page.locator('[data-status]').textContent() : '');
    const states = () => page.$$eval('[data-layer="remarks"] [data-remark], [data-layer="lanes"] [data-remark]', (els) => els.map((e) => [e.getAttribute('data-remark'), e.getAttribute('data-state')]));

    /** Waits until no remark is being read by the expert. */
    const settle = async (label) => {
        mark('wait-start', { label });
        mode = 'wait';
        const begun = Date.now();
        let last = '';
        for (;;) {
            await sleep(1000);
            const s = await status();
            const st = await states();
            const pending = st.filter(([, state]) => state === 'pending').length;
            if (s !== last) { console.log('   status:', s); last = s; }
            const laying = await page.locator('[aria-label="Laying out the roll"]').count();
            if (pending === 0 && laying === 0) break;
            if (Date.now() - begun > 15 * 60 * 1000) { console.log('   gave up waiting'); break; }
        }
        mode = 'live';
        mark('wait-end', { label, states: await states() });
    };

    // ---------------------------------------------------------------- the session
    await startCast();
    mark('open');
    await page.goto(URL);
    await page.getByText('Open existing project').waitFor({ timeout: 60000 });
    await sleep(800);
    const open = page.getByText('Open existing project');
    const ob = await open.boundingBox();
    const chooser = page.waitForEvent('filechooser');
    await click(ob.x + ob.width / 2, ob.y + ob.height / 2);
    await (await chooser).setFiles([`${DIR}/transcription.mei`, `${DIR}/work.json`]);
    await page.getByText('Aspects').waitFor({ timeout: 60000 });
    await page.getByText(/\d+ calls/).waitFor({ timeout: 60000 });
    await sleep(1200);

    const describeItem = page.getByText('Describe').first();
    const db = await describeItem.boundingBox();
    await click(db.x + db.width / 2, db.y + db.height / 2);
    // The desk opens on its board; the demo is written on the roll. The pointer goes back to where
    // it was, over the roll once the aspect list is hidden: the wheel below scrolls what is under it.
    await page.getByRole('button', { name: 'Roll', exact: true }).click({ timeout: 60000 });
    await page.mouse.move(db.x + db.width / 2, db.y + db.height / 2);
    await page.waitForSelector('[data-describe-roll]', { timeout: 60000 });
    // Laying out the roll shows as a thin progress bar.
    await page.waitForFunction(() => !document.querySelector('[aria-label="Laying out the roll"]') && document.querySelector('[data-layer="notes"] [data-note]'), null, { timeout: 120000 });
    // The aspect list has done its part: out of the picture, before the video starts.
    await page.addStyleTag({ content: '[data-aspect-select] { display: none !important; }' });
    await sleep(200);
    mark('describe'); // the video starts here
    await sleep(800);

    // Zoom in on the opening.
    // Pinch the opening open with two fingers, from the default zoom to about 2.6 times it.
    const upbeat = (await notesNow()).find((n) => n.id === 'npk4lw6');
    await pinch(upbeat.x + 40, (await rollBox()).y + 300, 70, 182, 550);
    await sleep(300);
    // And back to the very start, so that bar 1 stays in view once the tempo is fitted.
    for (let i = 0; i < 12; i++) {
        await page.mouse.wheel(-40, 0);
        await sleep(25);
    }
    await sleep(600);
    mark('ready', { zoom: await page.locator('[aria-label="Zoom"]').getAttribute('aria-valuenow') });

    const roll = await rollBox();
    console.log('roll box', roll);

    let made = 0;
    for (const remark of REMARKS) {
        if (made >= ONLY) break;
        made++;
        mark('remark', { text: remark.text });
        const notes = await notesNow();
        const byId = new Map(notes.map((n) => [n.id, n]));
        const onsetX = (tick) => {
            const ids = Object.entries(ONSETS).filter(([, t]) => t === tick).map(([id]) => id);
            const xs = ids.map((id) => byId.get(id)?.x).filter((x) => x !== undefined);
            return { min: Math.min(...xs), max: Math.max(...xs) };
        };
        if (remark.kind === 'piece') {
            // A click on empty paper begins a remark about the whole piece, written where it was.
            // Over the start of bar 1, above the melody and below where the spans are dragged.
            await click(onsetX(720).min + 20, roll.y + 125, { ms: 600 });
            await sleep(300);
            await type(remark.text);
        } else if (remark.kind === 'span') {
            const onsets = [...new Set(Object.values(ONSETS))].filter((t) => t >= remark.from && t < remark.to);
            const first = onsetX(onsets[0]);
            const last = onsetX(onsets[onsets.length - 1]);
            const next = onsetX(remark.to);
            const x0 = first.min + 2;
            const x1 = Math.max(last.max + 12, next.min - 5);
            // Along an empty stretch high above the notes.
            const y = roll.y + 70 + (made % 3) * 10;
            await drag(x0, y, x1, y + 2, 900);
            await sleep(300);
            await type(remark.text);
        } else if (remark.kind === 'notes') {
            // The first clicked, the others added with Shift.
            // Where each note is now: an answer arriving meanwhile may have moved it.
            for (const [i, id] of remark.notes.entries()) {
                const n = (await notesNow()).find((m) => m.id === id);
                // With Shift held the pen, which may stand over this note, lets the click through.
                await click(n.x + 10, n.y, { shift: i > 0, ms: i > 0 ? 450 : 600 });
            }
            await sleep(300);
            console.log('   selected:', await page.locator('[data-pen] input, [data-pen] textarea').first().getAttribute('placeholder').catch(() => '?'));
            await type(remark.text);
        }
        console.log('   writing:', await status());
        await sleep(500);
        await page.keyboard.press('Enter');
        await sleep(150);
        if (remark.settle || made === Math.min(ONLY, REMARKS.length)) {
            // Move the pointer out of the way, wait for the expert, then let the roll be looked at.
            await moveTo(roll.x + 1010, roll.y + 490, 350);
            await sleep(800);
            if (EXPERT) await settle(remark.settle ? remark.text : 'the rest');
            else await sleep(1500);
            await sleep(2500);
        } else {
            await sleep(700);
        }
    }

    // What two of the remarks became: their cards, called up one after the other.
    for (const text of [say('steady tempo', 'auf Halbtakte'), say('late melody note', 'spätem Melodieton')]) {
        const words = page.locator('[data-words], [data-layer="lanes"] [data-remark]').filter({ hasText: text }).first();
        const box = await words.boundingBox().catch(() => null);
        if (!box) continue;
        mark('card', { text });
        await click(box.x + Math.min(box.width / 2, 60), box.y + box.height / 2, { ms: 700 });
        await page.locator('[data-remark-card]').waitFor({ timeout: 5000 }).catch(() => {});
        await moveTo(roll.x + 1010, roll.y + 490, 500);
        await sleep(5500);
        await page.keyboard.press('Escape');
        await sleep(1200);
    }

    mark('end');
    await sleep(3000);
    await cdp.send('Page.stopScreencast');
    await page.screenshot({ path: `${OUT}/final.png` });
    fs.writeFileSync(`${OUT}/events.json`, JSON.stringify({ events, frames }, null, 1));
    console.log('frames', frames.length);
    await browser.close();
})().catch(async (e) => {
    console.error(e);
    try {
        await globalThis.__page?.screenshot({ path: `${OUT}/error.png` });
    } catch {
        // Nothing more to show.
    }
    fs.writeFileSync(`${OUT}/events.json`, JSON.stringify({ events, error: String(e) }, null, 1));
    process.exit(1);
});
