/* Elevate Estates — Scene Video Studio render engine
   Plain global script (no modules). Exposes window.VSEngine.
   Renders a template (ordered scene slots) + agent clips into one 1080×1920 video
   in the browser: canvas for picture, Web Audio for music / SFX / voiceover,
   MediaRecorder for export. */
(function () {
  'use strict';

  var W = 1080, H = 1920, FPS = 30;
  var SAFE_X = 90;
  var C = {
    brown: '#7A5230', oak: '#4E3219', tan: '#A87850', linen: '#EDE8E0',
    sand: '#DDD5C8', off: '#FAF7F3', esp: '#2E1F0E', wa: '#25D366',
    okBg: '#EAF3DE', okFg: '#3B6D11', refBg: '#EFE3D5', refFg: '#4E3219', refBd: '#D4B89A'
  };
  var F_DISPLAY = '"Playfair Display", Georgia, serif';
  var F_BODY = '"Nunito Sans", system-ui, Arial, sans-serif';
  var F_AR = '"Almarai", Tahoma, sans-serif';
  var AR_RE = /[؀-ۿ]/;

  var TRANSITIONS = {
    cut: 'Cut', fade: 'Fade', slide: 'Slide up', wipe: 'Brand wipe', zoom: 'Soft zoom', leak: 'Light leak'
  };
  var SFX = { none: 'None', 'builtin:swoosh': 'Soft swoosh', 'builtin:chime': 'Chime', 'builtin:shimmer': 'Shimmer', 'builtin:pop': 'Pop' };
  var TDUR = 0.6;
  // Sounds an agent can put on a subtitle word (files in sfx/, see sfx/LICENSES.md).
  // peak = seconds from the start of the file to its loudest moment; the sound
  // starts that much early so the hit lands on the word.
  var WORD_SFX = [
    { id: 'whoosh', en: 'Whoosh', ar: 'ووش', peak: .09 }, { id: 'swish', en: 'Swish', ar: 'سويش', peak: .09 },
    { id: 'morph', en: 'Morph whoosh', ar: 'ووش ناعم', peak: .07 }, { id: 'paper', en: 'Paper swish', ar: 'ورق', peak: .63 },
    { id: 'pop', en: 'Pop', ar: 'بوب', peak: .01 }, { id: 'bounce', en: 'Bouncy pop', ar: 'بوب نطّاط', peak: .01 },
    { id: 'tap', en: 'Tap', ar: 'نقرة', peak: 0 }, { id: 'pen', en: 'Pen click', ar: 'قلم', peak: .23 },
    { id: 'pin', en: 'Pin drop', ar: 'دبوس', peak: 0 }, { id: 'message', en: 'Message sent', ar: 'رسالة', peak: .16 },
    { id: 'chime', en: 'Success chime', ar: 'رنّة نجاح', peak: 0 }, { id: 'cash', en: 'Cash register', ar: 'صندوق المال', peak: .12 },
    { id: 'stamp', en: 'Stamp', ar: 'ختم', peak: .01 }, { id: 'door', en: 'Door opens', ar: 'باب', peak: .2 },
    { id: 'impact', en: 'Low impact', ar: 'ضربة', peak: .01 }, { id: 'seatbelt', en: 'Click', ar: 'كليك', peak: .24 },
    { id: 'tick', en: 'Clock ticking', ar: 'ساعة', peak: .27 }, { id: 'typing', en: 'Typing', ar: 'كتابة', peak: 0 },
    { id: 'signal', en: 'Turn signal', ar: 'غمّاز', peak: .04 }
  ];

  // ---------- easing / helpers ----------
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function easeOut(p) { p = clamp(p, 0, 1); return 1 - Math.pow(1 - p, 3); }
  function easeInOut(p) { p = clamp(p, 0, 1); return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
  function inOut(lt, dur, fi, fo) { // fade in over fi, out over fo at end
    return clamp(Math.min(lt / fi, (dur - lt) / fo), 0, 1);
  }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function font(ctx, text, weight, size, display) {
    var ar = AR_RE.test(text || '');
    ctx.font = (ar ? (weight >= 700 ? 800 : weight) : weight) + ' ' + size + 'px ' + (ar ? F_AR : (display ? F_DISPLAY : F_BODY));
    ctx.direction = ar ? 'rtl' : 'ltr';
    return ar;
  }
  function text(ctx, s, x, y, opts) {
    opts = opts || {};
    var ar = font(ctx, s, opts.weight || 400, opts.size || 40, opts.display);
    ctx.fillStyle = opts.color || '#fff';
    ctx.textBaseline = opts.baseline || 'alphabetic';
    ctx.textAlign = opts.align || (ar ? 'right' : 'left');
    var tx = x;
    if (ar && !opts.align) tx = W - x; // mirror for Arabic
    if (opts.spacing && 'letterSpacing' in ctx) ctx.letterSpacing = opts.spacing + 'px';
    ctx.fillText(s, tx, y);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    return ctx.measureText(s).width;
  }
  function wrap(ctx, s, maxW) {
    var words = String(s || '').split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    });
    if (cur) lines.push(cur);
    return lines;
  }
  var TYPE_AR = { Apartment: 'شقة', Duplex: 'دوبلكس', Penthouse: 'بنتهاوس', Villa: 'فيلا', Chalet: 'شاليه', Studio: 'ستوديو',
    Office: 'مكتب', Shop: 'محل', Warehouse: 'مستودع', Building: 'بناية', Land: 'أرض' };
  var T = {
    en: { sale: 'FOR SALE', rent: 'FOR RENT', month: ' / month', bed: ' Bed', bath: ' Bath', terrace: 'Terrace ', ref: 'REFERENCE NUMBER', cta: 'Find your next space.' },
    ar: { sale: 'للبيع', rent: 'للإيجار', month: ' شهرياً', bed: ' غرف نوم', bath: ' حمّام', terrace: 'تراس ', ref: 'رقم المرجع', cta: 'لاقي مساحتك الجديدة.' }
  };
  function isAr(l) { return (l && l.lang) === 'ar'; }
  function tr(l, k) { return T[isAr(l) ? 'ar' : 'en'][k]; }
  function typeName(l) { return isAr(l) ? (TYPE_AR[l.type] || l.type || '') : (l.type || ''); }
  function fmtPrice(l) {
    var n = Number(String(l.price || '').replace(/[^\d.]/g, ''));
    if (!n) return '';
    var s = '$' + n.toLocaleString('en-US');
    return l.offer === 'rent' ? s + tr(l, 'month') : s;
  }
  var NO_BEDS = { Office: 1, Shop: 1, Warehouse: 1, Land: 1, Building: 1 };
  function specs(l) {
    var out = [], ar = isAr(l);
    if (!NO_BEDS[l.type]) {
      if (+l.beds) out.push(ar ? l.beds + (+l.beds === 1 ? ' غرفة نوم' : tr(l, 'bed')) : l.beds + tr(l, 'bed'));
      if (+l.baths) out.push(l.baths + tr(l, 'bath'));
    }
    // In Arabic, isolate "145 m²" left-to-right so the number stays before m²
    // instead of being pulled to the right by the surrounding Arabic text.
    var m2 = function (n) { return ar ? '⁦' + n + ' m²⁩' : n + ' m²'; };
    if (+l.size) out.push(m2(l.size));
    if (+l.terrace) out.push(tr(l, 'terrace') + m2(l.terrace));
    return out;
  }
  function slotCaption(s, l) { return isAr(l) ? (s.caption_ar != null && s.caption_ar !== '' ? s.caption_ar : (s.caption || '')) : (s.caption || ''); }
  function loadImg(src) {
    return new Promise(function (res) {
      if (!src) return res(null);
      var i = new Image(); i.crossOrigin = 'anonymous';
      i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = src;
    });
  }
  function once(el, ev, ms) {
    return new Promise(function (res) {
      var done = false;
      function f() { if (done) return; done = true; el.removeEventListener(ev, f); res(); }
      el.addEventListener(ev, f);
      setTimeout(f, ms || 8000);
    });
  }

  // ---------- built-in sound effects (synthesised, soft and calm) ----------
  function synth(ac, kind) {
    var sr = ac.sampleRate, dur = { 'builtin:swoosh': .7, 'builtin:chime': 2.2, 'builtin:shimmer': 1.6, 'builtin:pop': .18 }[kind] || .5;
    var n = Math.floor(sr * dur), buf = ac.createBuffer(2, n, sr);
    var L = buf.getChannelData(0), R = buf.getChannelData(1), i, t, v;
    if (kind === 'builtin:swoosh') {
      var lp = 0, lp2 = 0;
      for (i = 0; i < n; i++) {
        t = i / n;
        var env = Math.pow(Math.sin(Math.PI * Math.pow(t, .7)), 2);
        var cut = .02 + .22 * Math.sin(Math.PI * t);
        lp += cut * ((Math.random() * 2 - 1) - lp); lp2 += cut * (lp - lp2);
        v = lp2 * env * 1.1;
        L[i] = v * (1 - t * .6); R[i] = v * (.4 + t * .6);
      }
    } else if (kind === 'builtin:chime') {
      var fr = [659.25, 987.77, 1318.5, 1975.5], amp = [.22, .14, .09, .04];
      for (i = 0; i < n; i++) {
        t = i / sr; v = 0;
        for (var k = 0; k < fr.length; k++) v += amp[k] * Math.sin(2 * Math.PI * fr[k] * t) * Math.exp(-t * (2.2 + k));
        v *= Math.min(1, t / .006);
        L[i] = v; R[i] = v * .9;
      }
    } else if (kind === 'builtin:shimmer') {
      var f2 = [1568, 2093, 2637, 3136];
      for (i = 0; i < n; i++) {
        t = i / sr; v = 0;
        for (var j = 0; j < f2.length; j++) {
          var on = clamp((t - j * .12) / .02, 0, 1);
          v += .06 * on * Math.sin(2 * Math.PI * f2[j] * t) * Math.exp(-Math.max(0, t - j * .12) * 3);
        }
        L[i] = v * (1 + .3 * Math.sin(t * 30)); R[i] = v * (1 - .3 * Math.sin(t * 30));
      }
    } else { // pop
      var ph = 0;
      for (i = 0; i < n; i++) {
        t = i / sr; ph += 2 * Math.PI * (520 - 260 * (t / dur)) / sr;
        v = .35 * Math.sin(ph) * Math.exp(-t * 28) * Math.min(1, t / .002);
        L[i] = v; R[i] = v;
      }
    }
    return buf;
  }

  // ---------- subtitles ----------
  // Group transcribed words into short on-screen lines: break at sentence or
  // clause punctuation, at a pause, or when the line gets long or slow.
  function buildCues(words, maxEnd) {
    var cues = [], cur = null, PUNCT = /[.!?؟،,;:…]$/;
    (words || []).forEach(function (w) {
      var txt = String(w.text || '').trim(); if (!txt) return;
      var gap = cur ? w.start - cur.end : 0;
      // a sentence's last word may stretch the line rather than sit alone on the next
      var ends = PUNCT.test(txt), limit = (AR_RE.test(txt) ? 20 : 24) + (ends ? 8 : 0);
      if (cur && (gap > .5 || cur.text.length + 1 + txt.length > limit || w.end - cur.start > (ends ? 3 : 2.4))) { cues.push(cur); cur = null; }
      if (!cur) cur = { start: w.start, end: w.end, text: txt, words: [] };
      else { cur.text += ' ' + txt; cur.end = w.end; }
      cur.words.push({ text: txt, start: Math.round(w.start * 100) / 100 });
      if (PUNCT.test(txt)) { cues.push(cur); cur = null; }
    });
    if (cur) cues.push(cur);
    // linger a little after the last word, without overlapping the next line
    cues.forEach(function (c, i) {
      var next = cues[i + 1] ? cues[i + 1].start : (maxEnd || c.end + .4);
      c.end = Math.min(next, c.end + .35);
      c.start = Math.round(c.start * 100) / 100; c.end = Math.round(c.end * 100) / 100;
    });
    return cues;
  }

  // ---------- engine ----------
  function create(canvas, opts) {
    opts = opts || {};
    canvas.width = W; canvas.height = H;
    var out = canvas.getContext('2d');
    var layerA = document.createElement('canvas'), layerB = document.createElement('canvas');
    layerA.width = layerB.width = W; layerA.height = layerB.height = H;
    var la = layerA.getContext('2d'), lb = layerB.getContext('2d');

    var ac = null, imgs = {}, segs = [], total = 0, state = null, cfg = null, listing = {}, framing = 'fill';
    var buffers = {}, mediaSources = new WeakMap(), assetCache = {};
    var running = null, loadGen = 0;

    function audio() {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      return ac;
    }
    function assetUrl(path) {
      if (!path) return null;
      if (/^(https?:|blob:|data:)/.test(path)) return path;
      return (opts.assetBase || '') + path;
    }
    async function decode(src) {
      if (!src) return null;
      if (buffers[src]) return buffers[src];
      try {
        var ab = src instanceof Blob ? await src.arrayBuffer() : await (await fetch(src)).arrayBuffer();
        var b = await new Promise(function (res, rej) { audio().decodeAudioData(ab, res, rej); });
        if (!(src instanceof Blob)) buffers[src] = b;
        return b;
      } catch (e) { console.warn('audio decode failed', src, e); return null; }
    }
    function sfxPeak(key) {
      var w = key && key.indexOf('word:') === 0 && WORD_SFX.find(function (x) { return x.id === key.slice(5); });
      return w ? w.peak : 0;
    }
    async function sfxBuffer(key) {
      if (!key || key === 'none') return null;
      if (key.indexOf('builtin:') === 0) return buffers[key] || (buffers[key] = synth(audio(), key));
      if (key.indexOf('asset:') === 0) return decode(assetUrl(key.slice(6)));
      if (key.indexOf('word:') === 0) return decode((opts.sfxBase || 'sfx/') + key.slice(5) + '.mp3');
      return null;
    }
    function makeVideo(src, muted) {
      var v = document.createElement('video');
      v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
      v.muted = !!muted; if (!/^blob:/.test(src)) v.crossOrigin = 'anonymous';
      v.src = src;
      v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
      document.body.appendChild(v);
      return v;
    }
    async function loadVideo(src, muted) {
      var v = makeVideo(src, muted);
      if (v.readyState < 2) await once(v, 'loadeddata', 15000);
      if (v.error) throw new Error('VIDEO_ERROR:' + (v.error.code || 0));
      return v;
    }
    async function seek(v, t) {
      if (!v) return;
      t = clamp(t, 0, Math.max(0, (v.duration || 0) - .05));
      if (Math.abs(v.currentTime - t) < .02 && v.readyState >= 2) return;
      v.currentTime = t; await once(v, 'seeked', 5000);
    }

    // ---- load project ----
    async function load(p) {
      var lcfg = p.template.config || p.template;
      var keepSound = !!lcfg.keep_clip_sound;
      if (!imgs.iconWhite) {
        var r = await Promise.all([loadImg(opts.logos && opts.logos.iconWhite), loadImg(opts.logos && opts.logos.logoCream), loadImg(opts.logos && opts.logos.waIcon)]);
        imgs.iconWhite = r[0]; imgs.logoCream = r[1]; imgs.wa = r[2];
      }
      try { await Promise.all([
        document.fonts.load('700 60px "Playfair Display"'), document.fonts.load('italic 400 60px "Playfair Display"'),
        document.fonts.load('400 40px "Nunito Sans"'), document.fonts.load('700 40px "Nunito Sans"'),
        document.fonts.load('600 40px "Nunito Sans"'), document.fonts.load('800 40px "Almarai"')]); } catch (e) {}

      var gen = ++loadGen, ns = []; var t = 0;
      var slots = lcfg.slots || [], media = p.media || {}, L = p.listing || {};
      // Talking tour: the agent's one talking take is shown on camera at the start
      // (intro) and end (outro); its sound runs unbroken underneath, and the room
      // clips fill the middle. Until the take is added, rooms play as normal scenes.
      var talkSlot = slots.find(function (s) { return s.kind === 'talk'; });
      var talk = talkSlot && media[talkSlot.id] && media[talkSlot.id].src ? media[talkSlot.id] : null;
      var talkInfo = null, shortfall = 0;

      function baseSeg(s, m, extra) {
        m = m || {};
        var seg = {
          slot: s, kind: s.kind === 'talk' ? 'clip' : s.kind, start: t, dur: +s.duration || 3,
          caption: m.caption != null ? m.caption : slotCaption(s, L),
          trim: +m.trim || 0, transition: s.transition || 'fade', sfx: s.sfx || 'none', motion: s.motion || 'push',
          tdur: (ns.length === 0 || s.transition === 'cut') ? 0 : TDUR, video: null, tvideo: null, rate: 1, overlay: null
        };
        seg.keepSound = s.sound != null ? !!s.sound : keepSound;
        return Object.assign(seg, extra || {});
      }
      async function addSeg(seg) {
        ns.push(seg);
        if (seg.transition.indexOf('asset:') === 0 && ns.length > 1) {
          try {
            seg.tvideo = await loadVideo(assetUrl(seg.transition.slice(6)), true);
            seg.tdur = clamp(seg.tvideo.duration || 1, .4, 2);
          } catch (e) { seg.transition = 'fade'; seg.tdur = TDUR; }
        }
        t += seg.dur;
      }

      try {
      for (var i = 0; i < slots.length; i++) {
        var s = slots[i], m = media[s.id] || {};
        if (gen !== loadGen) break;
        if (s.kind === 'talk') {
          if (!talk) continue;
          var v1 = await loadVideo(talk.src, true), tlen = v1.duration || 0;
          var broll = [];
          for (var b = 0; b < slots.length; b++) {
            var bs = slots[b], bm = media[bs.id];
            if (bs.kind !== 'clip' || !bm || !bm.src) continue;
            var bv = await loadVideo(bm.src, true);
            broll.push({ slot: bs, m: bm, v: bv, w: +bs.duration || 3, cap: Math.max(.5, (bv.duration || 0) - (+bm.trim || 0) - TDUR) });
          }
          var intro = broll.length ? clamp(+talk.intro || 0, .5, tlen) : tlen;
          var outro = broll.length ? clamp(+talk.outro || tlen, intro, tlen) : tlen;
          if (outro - intro < .5) { intro = tlen; outro = tlen; broll.forEach(function (x) { disposeVideos([{ video: x.v }]); }); broll = []; }
          talkInfo = { start: t, dur: tlen };
          await addSeg(baseSeg(s, { caption: '' }, { video: v1, dur: intro, keepSound: false, motion: 'none', overlay: 'agent', noName: true }));
          shortfall = distribute(broll, outro - intro);
          for (var j = 0; j < broll.length; j++) {
            var x = broll[j];
            await addSeg(baseSeg(x.slot, x.m, { video: x.v, dur: x.d, rate: x.rate || 1, keepSound: false }));
          }
          if (broll.length && tlen - outro > .3) {
            var v2 = await loadVideo(talk.src, true);
            await addSeg(baseSeg(s, { caption: '' }, { video: v2, trim: outro, dur: tlen - outro, keepSound: false, motion: 'none', overlay: 'agent', noName: true, transition: 'fade', sfx: 'none' }));
          }
          continue;
        }
        if (s.kind === 'clip') {
          if (talk || !m.src) continue; // under the talk, or an optional slot left empty
          var seg = baseSeg(s, m);
          seg.video = await loadVideo(m.src, !seg.keepSound);
          // "use full clip length": e.g. the agent talking to camera, capped at the slot's seconds
          if (s.fit_clip && seg.video.duration) seg.dur = clamp(seg.video.duration - seg.trim, 1, +s.duration || 12);
          await addSeg(seg);
          continue;
        }
        await addSeg(baseSeg(s, m));
      }
      for (var k = 0; k < ns.length && gen === loadGen; k++) {
        ns[k].tailT = ns[k + 1] ? ns[k + 1].tdur : 0;
        if (ns[k].video) await seek(ns[k].video, ns[k].trim);
        ns[k].sfxBuf = await sfxBuffer(ns[k].sfx);
      }
      var st = {
        music: (p.music !== undefined ? p.music : lcfg.music) ? await decode(assetUrl(p.music !== undefined ? p.music : lcfg.music)) : null,
        vo: !talk && p.voiceover ? await decode(p.voiceover) : null,
        talk: null, talkInfo: talkInfo,
        subs: talk && p.subtitles && p.subtitles.length && lcfg.subtitles !== false ? p.subtitles : null
      };
      if (talk) {
        // a sound the studio recorded from the take (phones that can't decode the
        // video file) starts audioOffset seconds before the video's own clock
        st.talk = await decode(talk.audio || talk.src);
        if (!st.talk) throw new Error('TALK_AUDIO');
        st.talkOffset = talk.audio ? Math.max(0, +talk.audioOffset || 0) : 0;
        st.wordSfx = [];
        var picks = (st.subs && p.wordSfx) || [];
        for (var q = 0; q < picks.length; q++) {
          var wb = await sfxBuffer(picks[q].key);
          if (wb) st.wordSfx.push({ at: +picks[q].at || 0, buf: wb, peak: sfxPeak(picks[q].key) });
        }
      }
      if (gen !== loadGen) throw new Error('SUPERSEDED');
      } catch (err) { disposeVideos(ns); throw err; }
      var old = segs; segs = ns; total = t; state = st;
      cfg = lcfg; listing = L; framing = p.framing || 'fill';
      if (old !== ns) disposeVideos(old);
      return { duration: total, segments: segs.length, shortfall: shortfall, talk: talkInfo };
    }

    // Share the middle of the talk across the room clips by their template seconds.
    // A clip shorter than its share gives the rest to the others; if all the footage
    // together is still too short, every clip slows down (to half speed at most).
    // Returns the seconds still uncovered after that.
    function distribute(items, M) {
      if (!items.length) return 0;
      var free = items.slice(), left = M;
      items.forEach(function (i) { i.d = 0; i.rate = 1; });
      while (free.length) {
        var wsum = free.reduce(function (a, i) { return a + i.w; }, 0);
        var over = free.filter(function (i) { return left * i.w / wsum > i.cap; });
        if (!over.length) { free.forEach(function (i) { i.d = left * i.w / wsum; }); break; }
        over.forEach(function (i) { i.d = i.cap; left -= i.cap; free.splice(free.indexOf(i), 1); });
      }
      var sum = items.reduce(function (a, i) { return a + i.d; }, 0);
      if (M - sum < .05) return 0;
      var f = M / sum;
      items.forEach(function (i) { i.d *= f; i.rate = Math.max(.5, 1 / f); });
      return Math.max(0, M - sum * 2);
    }

    function disposeVideos(list) {
      (list || segs).forEach(function (s) {
        [s.video, s.tvideo].forEach(function (v) {
          if (!v) return; try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (e) {}
        });
      });
    }

    // ---- drawing ----
    function drawVideo(g, v, scale) {
      if (!v || v.readyState < 2) {
        // mid-seek: reuse the last good frame instead of flashing a blank screen
        if (v && v._hold) { g.drawImage(v._hold, 0, 0, W, H); return; }
        g.fillStyle = C.esp; g.fillRect(0, 0, W, H); return;
      }
      var vw = v.videoWidth || W, vh = v.videoHeight || H;
      var cover = Math.max(W / vw, H / vh), contain = Math.min(W / vw, H / vh);
      if (framing === 'fit') {
        g.save(); g.filter = 'blur(36px) brightness(.7)';
        var bw = vw * cover * 1.1, bh = vh * cover * 1.1;
        g.drawImage(v, (W - bw) / 2, (H - bh) / 2, bw, bh); g.restore();
        g.filter = 'none';
        var sw = vw * contain * scale, sh = vh * contain * scale;
        g.drawImage(v, (W - sw) / 2, (H - sh) / 2, sw, sh);
      } else {
        var w = vw * cover * scale, h = vh * cover * scale;
        g.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
      }
      v._n = (v._n || 0) + 1;
      if (v._n % 6 === 1) {
        if (!v._hold) { v._hold = document.createElement('canvas'); v._hold.width = W / 2; v._hold.height = H / 2; }
        try { v._hold.getContext('2d').drawImage(g.canvas, 0, 0, W / 2, H / 2); } catch (e) {}
      }
    }
    function bug(g, a) {
      if (!imgs.iconWhite || a <= 0) return;
      var w = 84, h = w * imgs.iconWhite.height / imgs.iconWhite.width;
      g.globalAlpha = .7 * a; g.drawImage(imgs.iconWhite, isAr(listing) ? W - SAFE_X - w : SAFE_X, 250, w, h); g.globalAlpha = 1;
    }
    // draw a string in a fixed direction; x is the start edge (left for LTR, right for RTL)
    function put(g, str, x, y, o) {
      var ar = AR_RE.test(str);
      g.font = (o.weight || 400) + ' ' + o.size + 'px ' + (ar || o.ar ? F_AR : (o.display ? F_DISPLAY : F_BODY));
      g.direction = o.rtl ? 'rtl' : 'ltr'; g.textAlign = o.align || (o.rtl ? 'right' : 'left'); g.textBaseline = 'alphabetic';
      g.fillStyle = o.color || '#fff';
      if ('letterSpacing' in g) g.letterSpacing = (ar ? 0 : (o.spacing || 0)) + 'px';
      g.fillText(str, x, y);
      var w = g.measureText(str).width;
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      g.direction = 'ltr';
      return w;
    }
    function measure(g, str, o) {
      var ar = AR_RE.test(str);
      g.font = (o.weight || 400) + ' ' + o.size + 'px ' + (ar || o.ar ? F_AR : (o.display ? F_DISPLAY : F_BODY));
      if ('letterSpacing' in g) g.letterSpacing = (ar ? 0 : (o.spacing || 0)) + 'px';
      var w = g.measureText(str).width; if ('letterSpacing' in g) g.letterSpacing = '0px';
      return w;
    }
    function refWidth(g) { var ref = (listing.ref || '').trim(); return ref ? Math.max(measure(g, ref, { weight: 700, size: 46, spacing: 4 }), 300) + 72 : 0; }
    // x = left edge of the block
    function refBlock(g, x, y, a) {
      var ref = (listing.ref || '').trim(); if (!ref) return 0;
      var R = isAr(listing), w = refWidth(g);
      g.globalAlpha = a;
      rr(g, x, y, w, 132, 18); g.fillStyle = C.refBg; g.fill(); g.lineWidth = 2; g.strokeStyle = C.refBd; g.stroke();
      if (R) put(g, tr(listing, 'ref'), x + w - 36, y + 48, { weight: 700, size: 24, color: C.brown, rtl: true });
      else put(g, tr(listing, 'ref'), x + 36, y + 46, { weight: 700, size: 20, color: C.brown, spacing: 4 });
      put(g, ref, R ? x + w - 36 : x + 36, y + 104, { weight: 700, size: 46, color: C.refFg, spacing: 4, align: R ? 'right' : 'left' });
      g.globalAlpha = 1;
      return w;
    }
    function listingOverlay(g, lt, dur) {
      var R = isAr(listing), X = R ? W - SAFE_X : SAFE_X;
      var a = inOut(lt, dur + .2, .5, .5);
      var grad = g.createLinearGradient(0, 900, 0, H);
      grad.addColorStop(0, 'rgba(46,31,14,0)'); grad.addColorStop(.45, 'rgba(46,31,14,.72)'); grad.addColorStop(1, 'rgba(46,31,14,.9)');
      g.globalAlpha = a; g.fillStyle = grad; g.fillRect(0, 900, W, H - 900); g.globalAlpha = 1;
      function item(i) { var p = easeOut((lt - .15 - i * .12) / .55); return { a: p * a, dy: (1 - p) * 40 }; }
      // stacked top-down; the reference block follows whatever line ends the stack
      var y = 1010, it, last;
      // badge
      it = item(0); g.globalAlpha = it.a;
      var rent = listing.offer === 'rent', badge = tr(listing, rent ? 'rent' : 'sale');
      var bo = R ? { weight: 700, size: 28, rtl: true } : { weight: 700, size: 24, spacing: 4 };
      var bw = measure(g, badge, bo) + 56, bx = R ? X - bw : X;
      rr(g, bx, y + it.dy, bw, 52, 26); g.fillStyle = rent ? C.refBg : C.okBg; g.fill();
      bo.color = rent ? C.refFg : C.okFg;
      put(g, badge, R ? X - 28 : X + 28, y + (R ? 36 : 35) + it.dy, bo);
      // type label + area headline
      it = item(1); g.globalAlpha = it.a;
      var tn = typeName(listing);
      put(g, R ? tn : String(tn || 'Property').toUpperCase(), X, y + 112 + it.dy, R ? { weight: 700, size: 32, color: '#E3CDB4', rtl: true } : { weight: 700, size: 26, color: '#E3CDB4', spacing: 5 });
      var head = listing.area || tn || '', hs = 104, ho = { weight: 700, size: hs, display: true, ar: R, rtl: R, color: C.off };
      while (measure(g, head, ho) > W - 2 * SAFE_X && ho.size > 60) ho.size -= 6;
      put(g, head, X, y + 220 + it.dy, ho); last = y + 220;
      // price (digits stay Western)
      it = item(2); g.globalAlpha = it.a;
      var price = fmtPrice(listing);
      if (price) { put(g, price, X, y + 300 + it.dy, { weight: 700, size: 60, color: C.off, rtl: R, ar: R }); last = y + 300; }
      // specs
      it = item(3); g.globalAlpha = it.a;
      var sp = specs(listing).join('   ·   ');
      if (sp) { last = y + (price ? 368 : 300); put(g, sp, X, last + it.dy, { weight: R ? 700 : 600, size: R ? 34 : 36, color: 'rgba(250,247,243,.88)', rtl: R, ar: R }); }
      g.globalAlpha = 1;
      it = item(4);
      // 44px below the last baseline clears descenders (g, y, Arabic tails)
      refBlock(g, R ? X - refWidth(g) : X, last + 44 + it.dy, it.a);
    }
    function captionOverlay(g, caption, lt, dur, bottom) {
      if (!caption) return;
      var p = easeOut((lt - .2) / .5), a = Math.min(p, clamp((dur - lt) / .35, 0, 1));
      if (a <= 0) return;
      var ar = font(g, caption, 700, 68, true);
      var lines = wrap(g, caption, W - 2 * SAFE_X - 90).slice(0, 2);
      var tw = Math.max.apply(null, lines.map(function (l) { return g.measureText(l).width; }));
      var bh = 64 + lines.length * 84, by = (bottom || 1420) - bh + (1 - p) * 30, bw = tw + 96;
      var bx = ar ? W - SAFE_X - bw : SAFE_X;
      g.globalAlpha = a;
      rr(g, bx, by, bw, bh, 18); g.fillStyle = 'rgba(46,31,14,.72)'; g.fill();
      g.fillStyle = C.tan; g.fillRect(ar ? bx + bw - 6 : bx, by + 18, 6, bh - 36);
      g.fillStyle = C.off; g.textBaseline = 'alphabetic'; g.textAlign = ar ? 'right' : 'left';
      lines.forEach(function (l, i) { g.fillText(l, ar ? bx + bw - 48 : bx + 48, by + 32 + 66 + i * 84); });
      g.globalAlpha = 1;
    }
    // agent lower third (brand: panel + Warm Tan bar, name bold, area caps) + CTA line above it
    function agentOverlay(g, seg, lt) {
      var R = isAr(listing), dur = seg.dur;
      captionOverlay(g, seg.caption, lt, dur, 1230);
      if (seg.noName) return; // talking tours: the agent is on camera, no name strip
      var name = (listing.agent_name || '').trim(); if (!name) return;
      var p = easeOut((lt - .35) / .5), a = Math.min(p, clamp((dur - lt) / .35, 0, 1)); if (a <= 0) return;
      var sub = ['ELEVATE ESTATES', (listing.agent_area || '').toUpperCase()].filter(Boolean).join('  ·  ');
      var nw = measure(g, name, { weight: 700, size: 50 }), sw = measure(g, sub, { weight: 700, size: 22, spacing: 4 });
      var w = Math.max(nw, sw) + 90, h = 132, y = 1440 + (1 - p) * 24, x = R ? W - SAFE_X - w : SAFE_X;
      g.globalAlpha = a;
      rr(g, x, y, w, h, 12); g.fillStyle = 'rgba(46,31,14,.85)'; g.fill();
      g.fillStyle = C.tan; g.fillRect(R ? x + w - 6 : x, y + 16, 6, h - 32);
      put(g, name, R ? x + w - 40 : x + 40, y + 64, { weight: 700, size: 50, color: C.off, rtl: R && AR_RE.test(name), align: R ? 'right' : 'left' });
      put(g, sub, R ? x + w - 40 : x + 40, y + 104, { weight: 700, size: 22, spacing: 4, color: '#C9A27E', align: R ? 'right' : 'left' });
      g.globalAlpha = 1;
    }
    function brandBg(g) {
      g.fillStyle = C.brown; g.fillRect(0, 0, W, H);
      var rg = g.createRadialGradient(W / 2, H * .38, 80, W / 2, H * .45, H * .75);
      rg.addColorStop(0, 'rgba(168,120,80,.35)'); rg.addColorStop(1, 'rgba(46,31,14,.55)');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    function logo(g, cx, y, w, a) {
      if (!imgs.logoCream) { text(g, 'Elevate Estates', cx, y + 60, { display: true, weight: 700, size: 64, color: C.off, align: 'center' }); return 90; }
      var h = w * imgs.logoCream.height / imgs.logoCream.width;
      g.globalAlpha = a; g.drawImage(imgs.logoCream, cx - w / 2, y, w, h); g.globalAlpha = 1;
      return h;
    }
    function titleCard(g, seg, lt) {
      brandBg(g);
      var R = isAr(listing), p = easeOut(lt / .8);
      logo(g, W / 2, 330 - (1 - p) * 30, 300, p);
      var q = easeOut((lt - .25) / .7), dy = (1 - q) * 50;
      g.globalAlpha = q;
      var lbl = [tr(listing, listing.offer === 'rent' ? 'rent' : 'sale'), R ? typeName(listing) : String(listing.type || '').toUpperCase()].filter(Boolean).join('  ·  ');
      put(g, lbl, W / 2, 820 + dy, { weight: 700, size: R ? 36 : 30, color: '#E3CDB4', spacing: 6, align: 'center', rtl: R });
      var head = seg.caption || listing.area || typeName(listing) || 'New listing';
      var ho = { weight: R ? 800 : 700, size: 120, display: true, ar: R, color: C.off, align: 'center', rtl: R };
      g.font = ho.weight + ' 120px ' + (R || AR_RE.test(head) ? F_AR : F_DISPLAY);
      wrap(g, head, W - 2 * SAFE_X).slice(0, 2).forEach(function (l, i) { put(g, l, W / 2, 980 + dy + i * 140, ho); });
      var price = fmtPrice(listing);
      if (price) put(g, price, W / 2, 1180 + dy, { weight: 600, size: 58, color: C.off, align: 'center', rtl: R, ar: R });
      g.globalAlpha = 1;
    }
    function ctaCard(g, seg, lt) {
      brandBg(g);
      var p = easeOut(lt / .8);
      var lh = logo(g, W / 2, 400 - (1 - p) * 40, 420, p);
      var q = easeOut((lt - .3) / .7), dy = (1 - q) * 40;
      g.globalAlpha = q;
      var line = seg.caption || tr(listing, 'cta'), lar = AR_RE.test(line);
      var lo = { weight: lar ? 800 : 700, size: lar ? 72 : 78, display: true, color: C.off, align: 'center', rtl: lar };
      g.font = lo.weight + ' ' + lo.size + 'px ' + (lar ? F_AR : F_DISPLAY);
      var ls = wrap(g, line, W - 2 * SAFE_X - 40).slice(0, 3);
      var y0 = 400 + lh + 170 + dy, lhh = lar ? 110 : 96;
      ls.forEach(function (l, i) { put(g, l, W / 2, y0 + i * lhh, lo); });
      g.direction = 'ltr';
      g.globalAlpha = 1;
      var r = easeOut((lt - .55) / .6), y1 = y0 + ls.length * lhh + 40 + (1 - r) * 30;
      if ((listing.ref || '').trim()) { refBlock(g, (W - refWidth(g)) / 2, y1, r); y1 += 180; }
      var s = easeOut((lt - .8) / .6);
      if ((listing.whatsapp || '').trim()) {
        g.globalAlpha = s;
        var wa = listing.whatsapp.trim();
        font(g, wa, 700, 44); var tw = g.measureText(wa).width, pw = tw + 150, px = (W - pw) / 2;
        rr(g, px, y1, pw, 96, 48); g.fillStyle = C.wa; g.fill();
        drawWaIcon(g, px + 58, y1 + 48, 26);
        text(g, wa, px + 100, y1 + 63, { weight: 700, size: 44, color: '#fff', align: 'left' });
        y1 += 140; g.globalAlpha = 1;
      }
      g.globalAlpha = s;
      text(g, (listing.website || 'elevateestateslb.com'), W / 2, Math.min(y1 + 40, 1560), { weight: 600, size: 38, color: '#E3CDB4', spacing: 2, align: 'center' });
      g.globalAlpha = 1;
    }
    function drawWaIcon(g, cx, cy, r) {
      g.save(); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 5;
      g.beginPath(); g.arc(cx, cy, r, .75 * Math.PI, 2.6 * Math.PI); g.stroke();
      g.beginPath(); g.moveTo(cx - r * .72, cy + r * .68); g.lineTo(cx - r * 1.05, cy + r * 1.05); g.lineTo(cx - r * .3, cy + r * .95); g.fill();
      g.beginPath(); g.arc(cx, cy, r * .42, 0, Math.PI * 2); g.globalAlpha *= .9; g.fill(); g.restore();
    }

    function drawSeg(g, seg, lt) {
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
      if (seg.kind === 'clip') {
        var scale = seg.motion === 'push' ? 1 + .07 * clamp(lt / (seg.dur + seg.tailT), 0, 1) : 1;
        drawVideo(g, seg.video, scale);
        bug(g, 1);
        var ov = seg.overlay || seg.slot.overlay;
        if (ov === 'listing') listingOverlay(g, lt, seg.dur);
        // with subtitles on, the room tag moves up so the subtitle keeps its place below it
        else if (ov === 'caption') captionOverlay(g, seg.caption, lt, seg.dur, state && state.subs && state.talkInfo ? 1230 : undefined);
        else if (ov === 'agent') agentOverlay(g, seg, lt);
      } else if (seg.kind === 'title') titleCard(g, seg, lt);
      else ctaCard(g, seg, lt);
    }

    function segAt(t) {
      for (var i = segs.length - 1; i >= 0; i--) if (t >= segs[i].start) return i;
      return 0;
    }
    function compose(t) {
      composeScenes(t);
      if (segs.length) drawSubs(out, clamp(t, 0, total - 1e-3));
    }
    // Subtitles of the talking take. They sit above whatever the current scene
    // shows at the bottom (listing card, agent name, room caption), never under it.
    function drawSubs(g, t) {
      var ti = state && state.talkInfo, cues = state && state.subs;
      if (!ti || !cues) return;
      var tt = t - ti.start; if (tt < 0 || tt > ti.dur) return;
      var cue = null;
      for (var i = 0; i < cues.length; i++) if (tt >= cues[i].start && tt < cues[i].end) { cue = cues[i]; break; }
      var str = cue && String(cue.text || '').trim(); if (!str) return;
      var a = clamp(Math.min((tt - cue.start) / .12, (cue.end - tt) / .12), 0, 1);
      var seg = segs[segAt(t)], ov = seg.overlay || seg.slot.overlay;
      // ~70% down the frame, under the room tag; above the listing card when it shows
      var bottom = ov === 'listing' ? 950 : 1372;
      var ar = AR_RE.test(str), size = 62, lines;
      for (;;) {
        g.font = '800 ' + size + 'px ' + (ar ? F_AR : F_BODY);
        lines = wrap(g, str, W - 2 * SAFE_X - 40);
        if (lines.length <= 2 || size <= 44) break;
        size -= 4;
      }
      lines = lines.slice(0, 3);
      var lh = Math.round(size * 1.28), y0 = bottom - (lines.length - 1) * lh;
      g.save();
      g.globalAlpha = a; g.direction = ar ? 'rtl' : 'ltr'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      // plain white text, no box or outline: a wide soft shadow keeps it readable
      // on white walls, a tight one keeps the letter edges crisp
      g.fillStyle = '#fff';
      g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 18; g.shadowOffsetY = 3;
      lines.forEach(function (l, k) { g.fillText(l, W / 2, y0 + k * lh); });
      g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 4; g.shadowOffsetY = 1.5;
      lines.forEach(function (l, k) { g.fillText(l, W / 2, y0 + k * lh); });
      g.restore();
    }
    function composeScenes(t) {
      if (!segs.length) { out.fillStyle = C.linen; out.fillRect(0, 0, W, H); return; }
      t = clamp(t, 0, total - 1e-3);
      var i = segAt(t), cur = segs[i], lt = t - cur.start, prev = segs[i - 1];
      if (!prev || lt >= cur.tdur || cur.tdur === 0) { drawSeg(out, cur, lt); return; }
      var p = lt / cur.tdur, e = easeInOut(p);
      drawSeg(la, prev, t - prev.start);
      drawSeg(lb, cur, lt);
      out.globalAlpha = 1; out.globalCompositeOperation = 'source-over';
      var tr = cur.transition;
      if (tr === 'slide') {
        out.drawImage(layerA, 0, -e * H * .35); out.fillStyle = 'rgba(46,31,14,' + (.5 * e) + ')'; out.fillRect(0, 0, W, H);
        out.drawImage(layerB, 0, (1 - e) * H);
      } else if (tr === 'wipe') {
        out.drawImage(layerA, 0, 0);
        var x = e * (W + 120);
        out.save(); out.beginPath(); out.rect(0, 0, x - 60, H); out.clip(); out.drawImage(layerB, 0, 0); out.restore();
        out.fillStyle = C.brown; out.fillRect(x - 60, 0, 34, H); out.fillStyle = C.tan; out.fillRect(x - 26, 0, 8, H);
      } else if (tr === 'zoom') {
        out.drawImage(layerA, 0, 0);
        var s = 1.12 - .12 * e; out.globalAlpha = e;
        out.drawImage(layerB, (W - W * s) / 2, (H - H * s) / 2, W * s, H * s); out.globalAlpha = 1;
      } else if (tr === 'leak') {
        out.drawImage(layerA, 0, 0); out.globalAlpha = e; out.drawImage(layerB, 0, 0); out.globalAlpha = 1;
        var k = Math.sin(Math.PI * p);
        var g1 = out.createRadialGradient(W * (.2 + .6 * p), H * .3, 0, W * (.2 + .6 * p), H * .3, H * .7);
        g1.addColorStop(0, 'rgba(255,214,160,' + (.75 * k) + ')'); g1.addColorStop(.5, 'rgba(168,120,80,' + (.35 * k) + ')'); g1.addColorStop(1, 'rgba(168,120,80,0)');
        out.globalCompositeOperation = 'screen'; out.fillStyle = g1; out.fillRect(0, 0, W, H); out.globalCompositeOperation = 'source-over';
      } else if (tr.indexOf('asset:') === 0 && cur.tvideo) {
        out.drawImage(p < .5 ? layerA : layerB, 0, 0);
        out.globalCompositeOperation = 'screen';
        drawVideo(out, cur.tvideo, 1);
        out.globalCompositeOperation = 'source-over';
      } else { // fade
        out.drawImage(layerA, 0, 0); out.globalAlpha = e; out.drawImage(layerB, 0, 0); out.globalAlpha = 1;
      }
    }

    // ---- still frame at time t (seeks clips) ----
    async function drawAt(t) {
      if (running) return;
      var i = segAt(t), list = [segs[i], segs[i - 1]];
      for (var k = 0; k < list.length; k++) {
        var s = list[k]; if (!s || !s.video) continue;
        await seek(s.video, s.trim + clamp(t - s.start, 0, s.dur + s.tailT) * (s.rate || 1));
      }
      var cur = segs[i];
      if (cur && cur.tvideo) await seek(cur.tvideo, clamp(t - cur.start, 0, cur.tdur));
      compose(t);
    }

    // ---- real-time play / record ----
    function pickMime() {
      // H.264 first so the file plays everywhere (iPhone, Instagram); AAC audio where the browser has it.
      var c = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4D0028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a', 'video/mp4;codecs=avc1.640028,opus', 'video/mp4;codecs=avc1.42E01F,opus', 'video/mp4',
        'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
      for (var i = 0; i < c.length; i++) if (window.MediaRecorder && MediaRecorder.isTypeSupported(c[i])) return c[i];
      return '';
    }
    function unlock() { var a = audio(); if (a.state !== 'running') a.resume(); return a; }

    function play(o) {
      o = o || {};
      if (running) stop();
      var a = unlock();
      var master = a.createGain(), dest = null, rec = null, chunks = [], mime = '';
      master.gain.value = 1;
      if (o.record) { dest = a.createMediaStreamDestination(); master.connect(dest); }
      else master.connect(a.destination);
      var nodes = [];
      var lead = .25, t0 = a.currentTime + lead;
      var musicGain = null;

      if (state.music) {
        var ms = a.createBufferSource(); ms.buffer = state.music; ms.loop = true;
        musicGain = a.createGain();
        var vol = cfg.music_volume != null ? +cfg.music_volume : .55;
        var bed = state.vo ? vol * .35 : vol;
        var fadeAt = Math.max(.7, total - 1.6), level = bed;
        musicGain.gain.setValueAtTime(0, t0);
        musicGain.gain.linearRampToValueAtTime(bed, t0 + .6);
        if (state.vo) { // swell back up once the voiceover ends
          var voEnd = .4 + state.vo.duration;
          if (voEnd + .8 < fadeAt) { musicGain.gain.setValueAtTime(bed, t0 + voEnd); musicGain.gain.linearRampToValueAtTime(vol, t0 + voEnd + .8); level = vol; }
        }
        musicGain.gain.setValueAtTime(level, t0 + fadeAt);
        musicGain.gain.linearRampToValueAtTime(0, t0 + total);
        var duck = a.createGain(); duck.gain.setValueAtTime(1, t0);
        if (state.talk && state.talkInfo) { // music drops under the whole talk
          var ta = state.talkInfo.start, tb = ta + state.talkInfo.dur;
          duck.gain.setValueAtTime(1, t0 + ta); duck.gain.linearRampToValueAtTime(.25, t0 + ta + .4);
          duck.gain.setValueAtTime(.25, t0 + tb - .1); duck.gain.linearRampToValueAtTime(1, t0 + tb + .6);
        }
        segs.forEach(function (s) { // music drops while someone talks on camera
          if (!s.video || !s.keepSound || !s.slot.sound) return;
          duck.gain.setValueAtTime(1, t0 + s.start); duck.gain.linearRampToValueAtTime(.22, t0 + s.start + .4);
          duck.gain.setValueAtTime(.22, t0 + s.start + s.dur - .1); duck.gain.linearRampToValueAtTime(1, t0 + s.start + s.dur + .5);
        });
        ms.connect(musicGain); musicGain.connect(duck); duck.connect(master); ms.start(t0); ms.stop(t0 + total + .1); nodes.push(ms);
      }
      if (state.talk && state.talkInfo) {
        // the talk's own sound, unbroken from intro to outro, lightly cleaned:
        // cut low rumble, then even out loud and quiet words
        var ts = a.createBufferSource(); ts.buffer = state.talk;
        var hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 80;
        var comp = a.createDynamicsCompressor();
        comp.threshold.value = -24; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = .005; comp.release.value = .25;
        var tg = a.createGain(); tg.gain.value = 1.15;
        ts.connect(hp); hp.connect(comp); comp.connect(tg); tg.connect(master);
        ts.start(t0 + state.talkInfo.start, state.talkOffset || 0); ts.stop(t0 + total); nodes.push(ts);
      }
      if (state.wordSfx && state.talkInfo) {
        state.wordSfx.forEach(function (w) {
          var at = state.talkInfo.start + w.at - w.peak; if (at < 0 || at >= total) return;
          var ws = a.createBufferSource(); ws.buffer = w.buf; var wg = a.createGain(); wg.gain.value = .6;
          ws.connect(wg); wg.connect(master); ws.start(t0 + at); nodes.push(ws);
        });
      }
      if (state.vo) {
        var vs = a.createBufferSource(); vs.buffer = state.vo; var vg = a.createGain(); vg.gain.value = 1;
        vs.connect(vg); vg.connect(master); vs.start(t0 + .4); vs.stop(t0 + total); nodes.push(vs);
      }
      segs.forEach(function (s) {
        if (!s.sfxBuf) return;
        var b = a.createBufferSource(); b.buffer = s.sfxBuf; var sg = a.createGain();
        sg.gain.value = s.sfx.indexOf('asset:') === 0 ? .9 : (s.sfx === 'builtin:swoosh' ? .55 : .5);
        b.connect(sg); sg.connect(master); b.start(t0 + Math.max(0, s.start - (s.tdur ? .08 : 0))); nodes.push(b);
      });
      var clipGains = [];
      segs.forEach(function (s) {
        if (!s.video || !s.keepSound) return;
        var src = mediaSources.get(s.video);
        if (!src) { try { src = a.createMediaElementSource(s.video); mediaSources.set(s.video, src); } catch (e) { return; } }
        var gn = a.createGain(); gn.gain.value = 0;
        var end = s.start + s.dur + s.tailT, vol2 = s.slot.sound ? 1 : (state.vo || state.music ? .45 : .9);
        gn.gain.setValueAtTime(0, t0 + s.start); gn.gain.linearRampToValueAtTime(vol2, t0 + s.start + Math.max(.15, s.tdur));
        gn.gain.setValueAtTime(vol2, t0 + end - Math.max(.15, s.tailT)); gn.gain.linearRampToValueAtTime(0, t0 + end);
        try { src.disconnect(); } catch (e) {}
        src.connect(gn); gn.connect(master); clipGains.push(gn);
      });

      if (o.record) {
        var stream = canvas.captureStream(FPS);
        dest.stream.getAudioTracks().forEach(function (tr) { stream.addTrack(tr); });
        mime = pickMime();
        rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: o.bitrate || 6000000, audioBitsPerSecond: 160000 });
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      }

      var thumb = null, raf = 0, stopped = false;
      var promise = new Promise(function (resolve, reject) {
        running = { stop: function () { finish(true); } };
        function cleanup() {
          cancelAnimationFrame(raf); clearTimeout(raf);
          segs.forEach(function (s) { if (s.video) s.video.pause(); if (s.tvideo) s.tvideo.pause(); });
          nodes.forEach(function (n) { try { n.stop(); } catch (e) {} });
          try { master.disconnect(); } catch (e) {}
          running = null;
        }
        function finish(cancel) {
          if (stopped) return; stopped = true;
          if (rec && rec.state !== 'inactive') {
            rec.onstop = function () {
              cleanup();
              if (cancel) return resolve({ cancelled: true });
              var type = (mime || 'video/webm').split(';')[0];
              resolve({ blob: new Blob(chunks, { type: type }), mime: type, thumb: thumb, duration: total });
            };
            rec.stop();
          } else { cleanup(); resolve({ cancelled: !!cancel, duration: total }); }
        }
        function grabThumb() {
          try { canvas.toBlob(function (b) { thumb = b; }, 'image/jpeg', .82); } catch (e) {}
        }
        var thumbAt = Math.min(2.2, total * .3), lastProg = -1;
        function tick() {
          if (stopped) return;
          var t = a.currentTime - t0;
          if (t >= total) { compose(total - 1e-3); return setTimeout(function () { finish(false); }, 120); }
          var tt = Math.max(0, t);
          // drive videos
          segs.forEach(function (s, idx) {
            var v = s.video; if (!v) return;
            var from = s.start - (idx === 0 ? .2 : .1), to = s.start + s.dur + s.tailT;
            if (tt >= from && tt < to) {
              var rate = s.rate || 1, want = s.trim + Math.max(0, tt - s.start) * rate;
              if (v.paused && !v.ended) { var pp = v.play(); if (pp && pp.catch) pp.catch(function () {}); }
              // stay in sync by nudging speed; only hard-seek if far off (a seek blanks frames)
              var drift = want - v.currentTime;
              if (!v.seeking && Math.abs(drift) > 1.2 && want < (v.duration || 1e9) - .1) { v.currentTime = want; v.playbackRate = rate; }
              else if (!v.seeking) v.playbackRate = Math.abs(drift) < .04 ? rate : clamp(rate * (1 + drift * 1.5), .5, 1.6);
            } else if (!v.paused) v.pause();
            // pre-roll the next clip
            if (v.paused && tt < from && from - tt < 1.5 && Math.abs(v.currentTime - s.trim) > .05 && !v.seeking) v.currentTime = s.trim;
            var tv = s.tvideo;
            if (tv) {
              if (tt >= s.start && tt < s.start + s.tdur) { if (tv.paused) { tv.currentTime = Math.max(0, tt - s.start); var q = tv.play(); if (q && q.catch) q.catch(function () {}); } }
              else if (!tv.paused) tv.pause();
            }
          });
          compose(tt);
          if (!thumb && tt >= thumbAt) grabThumb();
          var prog = Math.floor(tt / total * 100);
          if (o.onProgress && prog !== lastProg) { lastProg = prog; o.onProgress(tt / total, tt); }
          raf = document.hidden && o.record ? setTimeout(tick, 1000 / FPS) : requestAnimationFrame(tick);
        }
        compose(0);
        if (rec) rec.start(500);
        tick();
      });
      return promise;
    }
    function stop() { if (running) running.stop(); }

    return {
      W: W, H: H,
      unlock: unlock, load: load, drawAt: drawAt, play: play, stop: stop,
      get duration() { return total; },
      get segments() { return segs.map(function (s) { return { id: s.slot.id, label: s.slot.label, start: s.start, dur: s.dur }; }); },
      isRunning: function () { return !!running; },
      dispose: function () { disposeVideos(segs); },
      previewSfx: async function (key) {
        var a = unlock(), b = await sfxBuffer(key); if (!b) return;
        var s = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start();
      }
    };
  }

  window.VSEngine = { WORD_SFX: WORD_SFX, buildCues: buildCues, create: create, TRANSITIONS: TRANSITIONS, SFX: SFX, W: W, H: H, fmtPrice: fmtPrice, specs: specs, slotCaption: slotCaption, typeName: typeName };
})();
