// PalabraReminder web sürümü: ekranlar. Kurallar core.js'te. Kartlar yalnızca bu cihazda (localStorage) durur.
(function () {
  'use strict';

  const VERSION = '0.1.0';
  const KEY = 'palabra-web-v1';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const app = $('#app');

  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

  let state = null;
  let view = 'today';
  let poolTab = 'active';
  let poolQuery = '';
  let session = null;      // çalışan test
  let revealed = false;
  let hintShown = false;
  let sheetCard = null;    // açık alt sayfadaki kart

  // ---- Gün ----
  // Denemek için adrese ?bugun=2026-12-25 eklenebilir.
  function today() {
    const p = new URLSearchParams(location.search).get('bugun');
    return /^\d{4}-\d{2}-\d{2}$/.test(p || '') ? p : Core.dayOf(new Date());
  }
  function longDate(day) {
    const [y, m, d] = day.split('-').map(Number);
    return new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
  }

  // ---- Kayıt ----
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      toast('Kaydedilemedi: tarayıcı depolaması dolu ya da kapalı.');
    }
  }
  const cards = () => state.cards;
  const cap = () => state.settings.cap;
  const byUid = (uid) => state.cards.find((c) => c.uid === uid);
  const touch = (c) => { c.updatedAt = new Date().toISOString(); };

  async function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (raw && Array.isArray(raw.cards)) {
      state = raw;
    } else {
      const res = await fetch('kartlar.json', { cache: 'no-cache' });
      const file = await res.json();
      const c = (file.settings && file.settings.cap) || Core.DEFAULT_CAP;
      state = { v: 1, cards: Core.seed(file.cards || [], c, today()), seededOn: today(), installHidden: false,
        lastBackup: null, rotation: { order: [], i: 0 } };
      state.settings = { cap: c };
    }
    state.settings = Object.assign({ cap: Core.DEFAULT_CAP, maintenance: true, voice: '', rate: 0.9 }, state.settings);
    state.rotation = state.rotation || { order: [], i: 0 };
    save();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  // ---- Bugünün kartı (aktif kartlar karışık sırayla döner) ----
  function todayCard() {
    const active = cards().filter((c) => c.status === 'active');
    if (!active.length) return null;
    const r = state.rotation;
    const ids = new Set(active.map((c) => c.uid));
    const valid = r.order.length === ids.size && r.order.every((u) => ids.has(u));
    if (!valid) {
      const cur = r.order[r.i];
      r.order = Core.shuffle(active, Math.random).map((c) => c.uid);
      const k = r.order.indexOf(cur);
      if (k > 0) [r.order[0], r.order[k]] = [r.order[k], r.order[0]];
      r.i = 0;
      save();
    }
    return byUid(r.order[r.i % r.order.length]);
  }

  // ---- Parçalar ----
  const ICON = {
    speak: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  };

  function exampleHtml(s, gapped) {
    return Core.parseMarks(s).map((p) => (p.marked
      ? (gapped ? `<span class="gap">${esc(Core.gap(p.text))}</span>` : `<b>${esc(p.text)}</b>`)
      : esc(p.text))).join('');
  }

  function ladderText(c) {
    const t = today();
    if (c.status === 'active') {
      const step = Core.STEP_LABEL[Core.stepOf(c)].toLocaleLowerCase('tr');
      return `Merdiven ${c.streak}/${Core.THRESHOLD} · sonraki test ${Core.relativeDay(c.due, t)} (${step})`;
    }
    if (c.status === 'learned') {
      return `Öğrenildi${c.learnedOn ? ' (' + Core.relativeDay(c.learnedOn, t).replace('bugün', 'bugün') + ')' : ''} · bakım tekrarı ${Core.relativeDay(c.checkOn, t)}`;
    }
    if (c.status === 'reserve') {
      const q = Core.reserveQueueIndices(cards()).map((i) => cards()[i].uid).indexOf(c.uid) + 1;
      return `Yedekte, sırası ${q}${c.star ? ' (öne alındı)' : ''}`;
    }
    return Core.STATUS_LABEL[c.status] || '';
  }

  function cardHtml(c, opts = {}) {
    const type = Core.typeLabel(c.type);
    return `
      <article class="card">
        <div class="head">
          <div>
            <div class="expr">${esc(c.expr)}</div>
            ${c.sense ? `<div class="sense">${esc(c.sense)}</div>` : ''}
          </div>
          <button class="icon-btn" data-act="speak" data-uid="${esc(c.uid)}" aria-label="Sesli oku">${ICON.speak}</button>
        </div>
        ${type ? `<span class="chip">${esc(type)}</span>` : ''}
        <p class="meaning">${esc(c.meaning)}</p>
        ${c.example ? `<p class="example">${exampleHtml(c.example)}</p>` : ''}
        ${c.exampleTr ? `<p class="example-tr">${esc(c.exampleTr)}</p>` : ''}
        ${c.note ? `<p class="note">${esc(c.note)}</p>` : ''}
        ${opts.ladder ? `<p class="ladder">${esc(ladderText(c))}</p>` : ''}
      </article>`;
  }

  function installBox() {
    if (standalone || state.installHidden) return '';
    const how = isIOS
      ? 'Safari\'de alttaki <b>Paylaş</b> düğmesine (kare ve yukarı ok) dokun, sonra <b>Ana Ekrana Ekle</b>.'
      : 'Tarayıcının menüsünden <b>Ana ekrana ekle</b> ya da <b>Uygulamayı yükle</b>.';
    return `
      <section class="box soft">
        <h3>Ana ekrana ekle</h3>
        <p class="small">${how} Uygulama gibi tam ekran açılır; kartların ve ilerlemen bu telefonda saklanır.
        ${isIOS ? 'Ana ekrana eklenmezse Safari, bir hafta açılmayan sitelerin verisini silebilir.' : ''}</p>
        <div class="row" style="margin-top:10px"><span class="spacer"></span><button class="link" data-act="hideInstall">Gizle</button></div>
      </section>`;
  }

  // ---- Bugün ----
  function renderToday() {
    const t = today();
    const due = Core.dueToday(cards(), t, state.settings.maintenance);
    const tomorrow = cards().filter((c) => c.status === 'active' && c.due === Core.addDays(t, 1)).length;
    const c = todayCard();
    const minutes = Math.max(1, Math.round((due.length * 12) / 60));
    app.innerHTML = `
      <h1>Bugün</h1>
      <p class="sub">${esc(longDate(t))}</p>
      ${installBox()}
      <section class="box">
        <h3>Bugünün testi</h3>
        ${due.length
          ? `<p class="muted"><b style="color:var(--text)">${due.length} kart</b> sırada · yaklaşık ${minutes} dakika</p>
             <button class="btn primary block" style="margin-top:12px" data-act="startTest">Teste başla</button>`
          : `<p class="muted">Bugün sırası gelen kart yok.${tomorrow ? ` Yarın ${tomorrow} kart sırada.` : ''}</p>
             <button class="btn block" style="margin-top:12px" data-act="startPractice">Serbest tekrar</button>`}
      </section>
      ${c ? `
        <h2>Aktif kartlardan biri</h2>
        ${cardHtml(c, { ladder: true })}
        <div class="row"><button class="btn block" data-act="nextCard">Sonraki kart</button></div>`
        : `<section class="box"><p class="muted">Aktif kart yok. Havuz'dan kart ekleyebilirsin.</p></section>`}`;
  }

  // ---- Test ----
  function stepSummary(list) {
    const n = { recognize: 0, produce: 0, maintenance: 0 };
    list.forEach((c) => { n[Core.stepOf(c)] += 1; });
    return [n.recognize && `${n.recognize} tanıma`, n.produce && `${n.produce} üretme`, n.maintenance && `${n.maintenance} bakım`]
      .filter(Boolean).join(', ');
  }

  function renderTestHome() {
    const t = today();
    const due = Core.dueToday(cards(), t, state.settings.maintenance);
    const tomorrow = cards().filter((c) => c.status === 'active' && c.due === Core.addDays(t, 1)).length;
    const active = cards().filter((c) => c.status === 'active').length;
    app.innerHTML = `
      <h1>Test</h1>
      <p class="sub">${esc(longDate(t))}</p>
      <section class="box">
        ${due.length
          ? `<div class="big-count">${due.length}</div><p class="muted">kart sırada: ${esc(stepSummary(due))}</p>
             <button class="btn primary block" style="margin-top:14px" data-act="startTest">Teste başla</button>`
          : `<h3>Bugün sırası gelen kart yok</h3><p class="muted">Yarın: ${tomorrow} kart</p>`}
      </section>
      <section class="box">
        <h3>Serbest tekrar</h3>
        <p class="muted small">Aktif kartlardan ${Math.min(Core.PRACTICE_SIZE, active)} tanesi karışık sorulur. Merdiveni etkilemez.</p>
        <button class="btn block" style="margin-top:12px" data-act="startPractice" ${active ? '' : 'disabled'}>Serbest tekrar</button>
      </section>
      <section class="box">
        <h3>Merdiven nasıl işler?</h3>
        <p class="muted small">Aktif olan kart ertesi gün tanınır (İspanyolcası görünür, anlamını hatırlarsın), bir gün sonra yine
        tanınır, üç gün sonra üretilir (Türkçesi görünür, İspanyolcasını hatırlarsın). Üç kez "Biliyorum" diyen kart öğrenilir,
        yerine yedekten yenisi gelir. "Kısmen" ya da "Bilmiyorum" merdiveni başa alır ve kart ertesi gün yine sorulur.
        ${state.settings.maintenance ? 'Öğrenilen kart 30 gün sonra bir kez daha sorulur; bilinirse 90 gün sonra yine.' : ''}</p>
      </section>`;
  }

  function startSession(practice) {
    session = new Core.TestSession(cards(), { today: today(), cap: cap(), maintenance: state.settings.maintenance, practice });
    if (session.isEmpty) {
      session = null;
      toast(practice ? 'Aktif kart yok.' : 'Bugün sırası gelen kart yok.');
      return;
    }
    revealed = false;
    hintShown = false;
    view = 'test';
    render();
  }

  function renderSession() {
    const s = session;
    if (s.isFinished) return renderFinished();
    const c = s.current;
    const step = s.stepOf(c);
    const pct = Math.round((s.index / s.total) * 100);
    let q = '';
    if (step === 'produce') {
      q = `
        <p class="question-label">İspanyolcası ne?</p>
        <p class="meaning" style="font-size:22px;font-weight:600;margin-top:0">${esc(c.meaning)}</p>
        ${c.example ? `<p class="example">${exampleHtml(c.example, !revealed)}</p>` : ''}
        ${c.exampleTr && !revealed ? `<p class="example-tr">${esc(c.exampleTr)}</p>` : ''}
        ${!revealed ? (hintShown ? `<p class="hintline">${esc(Core.hint(c.expr))}</p>`
          : '<button class="link" data-act="hint">İpucu</button>') : ''}`;
    } else {
      q = `
        <p class="question-label">Anlamı ne?</p>
        <div class="head" style="display:flex;gap:12px"><div style="flex:1">
          <div class="expr">${esc(c.expr)}</div></div>
          <button class="icon-btn" data-act="speak" data-uid="${esc(c.uid)}" aria-label="Sesli oku">${ICON.speak}</button></div>
        ${Core.typeLabel(c.type) ? `<span class="chip">${esc(Core.typeLabel(c.type))}</span>` : ''}
        ${c.example ? `<p class="example">${exampleHtml(c.example)}</p>` : ''}`;
    }
    const answer = !revealed ? '' : (step === 'produce' ? `
        <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
        <div class="row"><div class="grow"><div class="expr">${esc(c.expr)}</div>${c.sense ? `<div class="sense">${esc(c.sense)}</div>` : ''}</div>
        <button class="icon-btn" data-act="speak" data-uid="${esc(c.uid)}" aria-label="Sesli oku">${ICON.speak}</button></div>
        ${c.exampleTr ? `<p class="example-tr" style="margin-top:8px">${esc(c.exampleTr)}</p>` : ''}
        ${c.note ? `<p class="note">${esc(c.note)}</p>` : ''}` : `
        <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
        ${c.sense ? `<p class="sense">${esc(c.sense)}</p>` : ''}
        <p class="meaning" style="font-size:21px;font-weight:600">${esc(c.meaning)}</p>
        ${c.exampleTr ? `<p class="example-tr">${esc(c.exampleTr)}</p>` : ''}
        ${c.note ? `<p class="note">${esc(c.note)}</p>` : ''}`);
    app.innerHTML = `
      <div class="test-top">
        <button class="link" data-act="quitTest">Bitir</button>
        <span class="pos">${s.index + 1} / ${s.total} · ${esc(Core.STEP_LABEL[step])}</span>
        <button class="link" data-act="undo" ${s.canUndo ? '' : 'disabled'}>Geri al</button>
      </div>
      <div class="progress"><i style="width:${pct}%"></i></div>
      ${s.practice ? '<p class="muted small" style="text-align:center">Serbest tekrar · merdiveni etkilemez</p>' : ''}
      <section class="card">${q}${answer}</section>
      ${!revealed
        ? '<button class="btn primary block" data-act="reveal">Cevabı göster</button>'
        : `<div class="grades">${['know', 'partial', 'dontKnow'].map((r) => `
            <button class="grade ${r}" data-act="grade" data-r="${r}">
              <b>${Core.RATING_LABEL[r]}</b><span>${esc(Core.preview(c, r, s.practice))}</span>
            </button>`).join('')}</div>`}`;
  }

  function renderFinished() {
    const s = session;
    const r = s.results;
    const learned = s.graduated.map((u) => byUid(u)).filter(Boolean);
    const tomorrow = s.dueOn(Core.addDays(s.today, 1));
    app.innerHTML = `
      <h1>${s.practice ? 'Serbest tekrar bitti' : 'Bugünün testi bitti'}</h1>
      <section class="box">
        <p><b>${r.know}</b> biliyorum · <b>${r.partial}</b> kısmen · <b>${r.dontKnow}</b> bilmiyorum</p>
        ${learned.length ? `<p style="margin-top:12px"><b>Öğrenilen kartlar</b></p>
          <ul class="result-list">${learned.map((c) => `<li>${esc(Core.title(c))}</li>`).join('')}</ul>
          <p class="muted small" style="margin-top:6px">Yerlerine yedekten yeni kartlar geldi; ilk testleri yarın.</p>` : ''}
        ${s.practice ? '' : `<p class="muted" style="margin-top:12px">Yarın ${tomorrow} kart sırada.</p>`}
      </section>
      <div class="row">
        <button class="btn" data-act="undo" ${s.canUndo ? '' : 'disabled'}>Son cevabı geri al</button>
        <button class="btn primary grow" data-act="quitTest">Tamam</button>
      </div>`;
  }

  // ---- Havuz ----
  function poolList() {
    const t = today();
    let list = cards().filter((c) => c.status === poolTab);
    if (poolTab === 'reserve') list = Core.reserveQueueIndices(cards()).map((i) => cards()[i]);
    else if (poolTab === 'active') list.sort((a, b) => (a.due || '').localeCompare(b.due || '') || a.sort - b.sort);
    else if (poolTab === 'learned') list.sort((a, b) => (b.learnedOn || '').localeCompare(a.learnedOn || ''));
    list = list.filter((c) => Core.matches(c, poolQuery));
    if (!list.length) {
      return `<div class="empty">${poolQuery ? 'Eşleşen kart yok.' : {
        active: 'Aktif kart yok.', reserve: 'Yedekte kart yok. Yeni kart ekleyebilirsin.',
        learned: 'Henüz öğrenilen kart yok. Üç kez bilinen kart buraya gelir.', archived: 'Arşiv boş.' }[poolTab]}</div>`;
    }
    return list.map((c, i) => {
      let meta = '';
      if (c.status === 'active') meta = `${c.streak}/${Core.THRESHOLD} · ${Core.relativeDay(c.due, t)}`;
      else if (c.status === 'reserve') meta = (c.star ? '★ ' : '') + `${i + 1}.`;
      else if (c.status === 'learned') meta = `bakım ${Core.relativeDay(c.checkOn, t)}`;
      return `<button class="item" data-act="openCard" data-uid="${esc(c.uid)}">
        <div><div class="t">${esc(Core.title(c))}</div><div class="s">${esc(Core.shortMeaning(c))}</div></div>
        <span class="meta">${esc(meta)}</span></button>`;
    }).join('');
  }

  function renderPool() {
    const n = (st) => cards().filter((c) => c.status === st).length;
    const tabs = [['active', 'Aktif'], ['reserve', 'Yedek'], ['learned', 'Öğrenilen'], ['archived', 'Arşiv']];
    app.innerHTML = `
      <h1>Havuz</h1>
      <p class="sub">${n('active')} / ${cap()} aktif · ${n('reserve')} yedek · ${n('learned')} öğrenilen</p>
      <div class="row">
        <button class="btn primary small" data-act="addCard">+ Kart ekle</button>
        <button class="btn small" data-act="bulk">Toplu ekle</button>
      </div>
      <div class="segmented">${tabs.map(([k, l]) => `<button class="${poolTab === k ? 'on' : ''}" data-act="poolTab" data-k="${k}">${l}</button>`).join('')}</div>
      <input class="search" type="search" placeholder="Ara: İspanyolca ya da Türkçe" value="${esc(poolQuery)}" id="poolSearch" autocomplete="off">
      <div class="list" id="poolList">${poolList()}</div>`;
    $('#poolSearch').addEventListener('input', (e) => { poolQuery = e.target.value; $('#poolList').innerHTML = poolList(); });
  }

  function raeLink(c) {
    let w = (c.expr || '').trim().split(/\s+/)[0] || '';
    w = w.replace(/^(.{2,}(?:ar|er|ir))se$/i, '$1').toLocaleLowerCase('es');
    return `https://dle.rae.es/${encodeURIComponent(w)}`;
  }

  function openCard(uid) {
    const c = byUid(uid);
    if (!c) return;
    sheetCard = uid;
    const act = [];
    if (c.status === 'active') act.push(['toReserve', 'Yedeğe al']);
    if (c.status === 'reserve') act.push(['activate', 'Şimdi aktif yap'], ['star', c.star ? 'Öne almayı kaldır' : 'Yedekte öne al']);
    if (c.status === 'learned') act.push(['relearn', 'Yeniden öğren']);
    if (c.status === 'archived') act.push(['unarchive', 'Arşivden çıkar (yedeğe)']);
    openSheet(`
      ${cardHtml(c, { ladder: true })}
      <div class="stack">
        <div class="row">
          <button class="btn grow" data-act="editCard">Düzenle</button>
          <a class="btn grow" href="${raeLink(c)}" target="_blank" rel="noopener">RAE sözlüğü</a>
        </div>
        ${act.map(([a, l]) => `<button class="btn block" data-act="${a}">${l}</button>`).join('')}
        <button class="btn block" data-act="feedbackCard">Bu kart için geri bildirim</button>
        ${c.status !== 'archived' ? '<button class="link" style="display:block;margin:6px auto 0;color:var(--dont)" data-act="archive">Arşive kaldır</button>' : ''}
      </div>`);
  }

  function cardForm(c) {
    const isNew = !c;
    c = c || Core.blankCard({});
    const types = Core.TYPES.map((t) => `<option value="${esc(t)}" ${c.type === t ? 'selected' : ''}>${esc(Core.typeLabel(t))}</option>`).join('');
    openSheet(`
      <h1>${isNew ? 'Kart ekle' : 'Kartı düzenle'}</h1>
      <form id="cardForm" autocomplete="off">
        <label class="field"><span>İspanyolca ifade *</span><input class="input" name="expr" required value="${esc(c.expr)}" placeholder="ör. Echar de menos" autocapitalize="sentences"></label>
        <label class="field"><span>Anlam etiketi (çok anlamlı ifadede, isteğe bağlı)</span><input class="input" name="sense" value="${esc(c.sense)}" placeholder="ör. buluşmak"></label>
        <label class="field"><span>Tür</span><select class="input" name="type"><option value="">—</option>${types}</select></label>
        <label class="field"><span>Türkçe anlam *</span><textarea class="input" name="meaning" required placeholder="ör. Birini ya da bir şeyi özlemek.">${esc(c.meaning)}</textarea></label>
        <label class="field"><span>Kısa anlam (isteğe bağlı)</span><input class="input" name="short" value="${esc(c.short)}" placeholder="ör. özlemek"></label>
        <label class="field"><span>İspanyolca örnek — ifadeyi [köşeli parantezle] işaretleyebilirsin</span><textarea class="input" name="example" placeholder="ör. [Echo de menos] a mi familia.">${esc(c.example)}</textarea></label>
        <label class="field"><span>Örneğin Türkçesi</span><input class="input" name="exampleTr" value="${esc(c.exampleTr)}"></label>
        <label class="field"><span>Not</span><textarea class="input" name="note" style="min-height:60px">${esc(c.note)}</textarea></label>
        <button class="btn primary block" style="margin-top:18px" type="submit">${isNew ? 'Yedeğe ekle' : 'Kaydet'}</button>
        ${isNew ? '<p class="muted small" style="margin-top:8px">Yeni kart yedeğin sonuna girer; aktif havuzda yer varsa hemen aktif olur.</p>' : ''}
      </form>`);
    $('#cardForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target).entries());
      for (const k of Object.keys(f)) f[k] = f[k].trim();
      if (!f.expr || !f.meaning) { toast('İfade ve Türkçe anlam gerekli.'); return; }
      const dup = cards().find((x) => x.uid !== c.uid && Core.normalize(x.expr) === Core.normalize(f.expr) && Core.normalize(x.sense) === Core.normalize(f.sense));
      if (dup) { toast('Bu ifade bu anlamla zaten kayıtlı. Farklı anlamsa anlam etiketi yaz.'); return; }
      f.example = Core.markExample(f.expr, f.example);
      if (isNew) {
        const card = Core.blankCard(Object.assign(f, { sort: Core.maxSort(cards()) + 1 }));
        cards().push(card);
        const p = Core.promote(cards(), cap(), today());
        save();
        closeSheet();
        toast(p.includes(card.uid) ? 'Kart eklendi ve aktif oldu; ilk testi yarın.' : 'Kart yedeğe eklendi.');
      } else {
        Object.assign(c, f);
        touch(c);
        save();
        closeSheet();
        toast('Kaydedildi.');
      }
      if (f.example && !Core.hasMarks(f.example)) setTimeout(() => toast('Örnekte ifade bulunamadı; testte boşluk doldurma için köşeli parantezle işaretleyebilirsin.'), 2600);
      render();
    });
  }

  function bulkSheet() {
    openSheet(`
      <h1>Toplu ekle</h1>
      <p class="small muted">Her satır bir kart: <b>ifade | Türkçe açıklama | İspanyolca örnek | not | tür | kısa anlam | örneğin Türkçesi</b>.
      Not ve sonrası isteğe bağlı. Excel ya da Numbers'tan kopyalanan satırlar ve sohbet botlarının tabloları da olur.</p>
      <section class="box">
        <h3>Sohbet botuna hazırlat</h3>
        <p class="small muted">Öğrenmek istediğin ifadeleri yaz, istemi kopyala, ChatGPT ya da Claude'a yapıştır; verdiği satırları aşağıya yapıştır.</p>
        <input class="input" id="bulkWords" placeholder="ör. ponerse al día, tener en cuenta, aprovechar" style="margin-top:10px">
        <button class="btn block" style="margin-top:10px" data-act="copyPrompt">İstemi kopyala</button>
      </section>
      <textarea class="input mono" id="bulkText" placeholder="Echar de menos | Birini ya da bir şeyi özlemek. | [Echo de menos] a mi familia. | Extrañar da aynı anlamdadır. | expresión"></textarea>
      <div id="bulkPreview"></div>
      <button class="btn primary block" style="margin-top:14px" data-act="bulkAdd" id="bulkAdd" disabled>Ekle</button>`);
    const update = () => {
      const rows = Core.parseBulk($('#bulkText').value, cards());
      const ok = rows.filter((r) => r.state === 'new').length;
      $('#bulkPreview').innerHTML = rows.length ? `<section class="box">${rows.map((r) => `
        <div class="bulk-row ${r.state}"><span class="state">${{ new: 'Eklenecek', bad: 'Hatalı', skip: 'Atlanacak' }[r.state]}</span>
        · ${esc(r.expr ? (r.sense ? `${r.expr} (${r.sense})` : r.expr) : `satır ${r.line}`)} <span class="muted">— ${esc(r.message)}</span></div>`).join('')}</section>` : '';
      const btn = $('#bulkAdd');
      btn.disabled = !ok;
      btn.textContent = ok ? `${ok} kartı yedeğe ekle` : 'Ekle';
    };
    $('#bulkText').addEventListener('input', update);
  }

  // ---- Ayarlar ----
  function renderSettings() {
    const voices = esVoices();
    app.innerHTML = `
      <h1>Ayarlar</h1>
      <h2>Öğrenme</h2>
      <section class="box">
        <div class="setting">
          <div class="grow"><div>Aktif kart sayısı</div><div class="muted small">Aynı anda döngüde olan kart. Artırınca yedekten tamamlanır.</div></div>
          <div class="stepper"><button class="btn small" data-act="cap" data-d="-1">−</button><b>${cap()}</b><button class="btn small" data-act="cap" data-d="1">+</button></div>
        </div>
        <div class="setting">
          <div class="grow"><div>Bakım tekrarı</div><div class="muted small">Öğrenilen kart 30 gün sonra, bilinirse 90 gün sonra yine sorulur.</div></div>
          <label class="switch"><input type="checkbox" id="maintenance" ${state.settings.maintenance ? 'checked' : ''}><i></i></label>
        </div>
      </section>
      <h2>Sesli okuma</h2>
      <section class="box">
        <label class="field" style="margin-top:0"><span>Ses (İspanya İspanyolcası)</span>
          <select class="input" id="voice"><option value="">Otomatik (en iyisi)</option>${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${state.settings.voice === v.voiceURI ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        ${voices.length ? '' : '<p class="muted small" style="margin-top:6px">Bu cihazda İspanyolca ses bulunamadı; tarayıcının varsayılanı kullanılır. iPhone\'da Ayarlar › Erişilebilirlik › Seslendirilen İçerik › Sesler › İspanyolca\'dan daha iyi bir ses indirebilirsin.</p>'}
        <label class="field"><span>Hız: <b id="rateVal">${state.settings.rate.toFixed(2).replace('.', ',')}</b></span>
          <input type="range" min="0.6" max="1.1" step="0.05" value="${state.settings.rate}" id="rate"></label>
        <button class="btn block" style="margin-top:12px" data-act="testVoice">Sesi dene</button>
      </section>
      <h2>Kelimeler ve yedek</h2>
      <section class="box stack">
        <p class="small muted">Kartların yalnızca bu cihazda, bu tarayıcıda saklanır. Telefon değiştirirken ya da arada bir yedek al.
        ${state.lastBackup ? `Son yedek: ${esc(longDate(state.lastBackup))}.` : 'Henüz yedek alınmadı.'}</p>
        <button class="btn block" data-act="exportCards">Kartları dosyaya kaydet</button>
        <button class="btn block" data-act="importCards">Dosyadan geri yükle</button>
        <input type="file" id="importFile" accept=".json,application/json" hidden>
      </section>
      <h2>Geri bildirim</h2>
      <section class="box">
        <p class="small muted">Hata, eksik ya da yanlış çeviri, öneri… Yazdığını WhatsApp, Mesajlar ya da e-postayla gönderebilirsin.</p>
        <button class="btn primary block" style="margin-top:12px" data-act="feedback">Geri bildirim yaz</button>
      </section>
      <h2>Uygulama</h2>
      <section class="box stack small">
        <p>PalabraReminder web · sürüm ${VERSION}${standalone ? ' · ana ekrandan açıldı' : ''}</p>
        <p class="muted">Web sürümü bildirim göndermez; günlük test için uygulamayı açman yeterli. Kilit ekranı kartı ve widget'lar
        yalnızca iPhone uygulamasında var.</p>
        <button class="link" style="color:var(--dont);padding-left:0" data-act="reset">Her şeyi sıfırla</button>
      </section>`;
    $('#maintenance').addEventListener('change', (e) => { state.settings.maintenance = e.target.checked; save(); });
    $('#voice').addEventListener('change', (e) => { state.settings.voice = e.target.value; save(); });
    $('#rate').addEventListener('input', (e) => {
      state.settings.rate = Number(e.target.value);
      $('#rateVal').textContent = state.settings.rate.toFixed(2).replace('.', ',');
      save();
    });
    $('#importFile').addEventListener('change', importCards);
  }

  // ---- Ses ----
  function esVoices() {
    if (!('speechSynthesis' in window)) return [];
    return speechSynthesis.getVoices().filter((v) => /^es[-_]ES$/i.test(v.lang));
  }
  function bestVoice() {
    const list = esVoices();
    const chosen = list.find((v) => v.voiceURI === state.settings.voice);
    if (chosen) return chosen;
    const score = (v) => (/premium|enhanced|mejorad|neural|natural/i.test(v.name) ? 4 : 0)
      + (/m[oó]nica|marisol|lucia|lucía/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
    return list.sort((a, b) => score(b) - score(a))[0] || null;
  }
  function speak(text) {
    if (!('speechSynthesis' in window)) { toast('Bu tarayıcı sesli okumayı desteklemiyor.'); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-ES';
    const v = bestVoice();
    if (v) u.voice = v;
    u.rate = state.settings.rate;
    speechSynthesis.speak(u);
  }
  if ('speechSynthesis' in window) {
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', () => { if (view === 'settings') render(); });
  }

  // ---- Yedek ----
  function exportCards() {
    const data = JSON.stringify(Core.exportFile(cards(), cap()), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const name = `palabra-kartlar-${today()}.json`;
    const file = typeof File === 'function' ? new File([blob], name, { type: 'application/json' }) : null;
    const done = () => { state.lastBackup = today(); save(); if (view === 'settings') render(); };
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'PalabraReminder kartları' }).then(done).catch(() => {});
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    done();
  }

  function importCards(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    f.text().then((text) => {
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.cards)) throw new Error('kart yok');
      if (data.format && !String(data.format).startsWith('palabra-kartlar')) throw new Error('biçim');
      const list = data.cards.map(Core.fromFile).filter((c) => c.expr);
      if (!confirm(`${list.length} kartlık dosya yüklensin mi? Bu cihazdaki ${cards().length} kartın ve ilerlemen bununla değişir.`)) return;
      state.cards = list;
      if (data.settings && data.settings.cap) state.settings.cap = Number(data.settings.cap) || state.settings.cap;
      Core.promote(state.cards, cap(), today());
      state.rotation = { order: [], i: 0 };
      save();
      render();
      toast(`${list.length} kart yüklendi.`);
    }).catch(() => toast('Dosya okunamadı. PalabraReminder kart dosyası (palabra-kartlar…json) seç.'));
  }

  // ---- Geri bildirim ----
  function feedbackSheet(card) {
    openSheet(`
      <h1>Geri bildirim</h1>
      ${card ? `<p class="muted">Kart: <b>${esc(Core.title(card))}</b></p>` : ''}
      <textarea class="input" id="fbText" style="min-height:150px" placeholder="${card ? 'Bu kartta ne yanlış ya da eksik? (anlam, örnek, çeviri…)' : 'Ne beğendin, ne zorladı, ne eklensin?'}"></textarea>
      <button class="btn primary block" style="margin-top:12px" data-act="sendFeedback">Gönder…</button>
      <p class="muted small" style="margin-top:8px">Paylaş penceresi açılır; WhatsApp, Mesajlar ya da e-postayı seç.</p>`);
    $('#fbText').dataset.card = card ? card.uid : '';
    setTimeout(() => $('#fbText').focus(), 250);
  }
  async function sendFeedback() {
    const box = $('#fbText');
    const msg = box.value.trim();
    if (!msg) { toast('Önce bir şey yaz.'); return; }
    const card = box.dataset.card ? byUid(box.dataset.card) : null;
    const info = `PalabraReminder geri bildirimi (web ${VERSION}, ${standalone ? 'ana ekran' : 'tarayıcı'})`;
    const text = [info, card ? `Kart: ${Core.title(card)} — ${card.meaning}` : '', '', msg].filter((x, i) => x || i === 2).join('\n');
    if (navigator.share) {
      try { await navigator.share({ text }); closeSheet(); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Panoya kopyalandı; mesaja yapıştırabilirsin.'); closeSheet(); } catch (e) { toast('Paylaşılamadı; metni elle kopyala.'); }
  }

  // ---- Alt sayfa ve bildirim ----
  function openSheet(html) {
    const s = $('#sheet');
    $('.sheet-body', s).innerHTML = html;
    s.hidden = false;
    $('.sheet-body', s).scrollTop = 0;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    $('#sheet').hidden = true;
    document.body.style.overflow = '';
    sheetCard = null;
  }
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  // ---- Eylemler ----
  const actions = {
    tab(el) { view = el.dataset.tab; if (view !== 'test') session = null; render(); window.scrollTo(0, 0); },
    hideInstall() { state.installHidden = true; save(); render(); },
    nextCard() { state.rotation.i = (state.rotation.i + 1) % Math.max(1, state.rotation.order.length); save(); render(); },
    speak(el) {
      const c = byUid(el.dataset.uid);
      if (c) speak(c.example ? `${c.expr}. ${Core.plain(c.example)}` : c.expr);
    },
    startTest() { startSession(false); },
    startPractice() { startSession(true); },
    reveal() { revealed = true; render(); },
    hint() { hintShown = true; render(); },
    grade(el) {
      session.grade(el.dataset.r);
      save();
      revealed = false;
      hintShown = false;
      render();
      window.scrollTo(0, 0);
    },
    undo() { if (session && session.undo()) { save(); revealed = true; render(); } },
    quitTest() { session = null; render(); },
    poolTab(el) { poolTab = el.dataset.k; render(); },
    openCard(el) { openCard(el.dataset.uid); },
    closeSheet() { closeSheet(); },
    addCard() { cardForm(null); },
    editCard() { cardForm(byUid(sheetCard)); },
    bulk() { bulkSheet(); },
    copyPrompt() {
      const text = Core.prompt($('#bulkWords').value);
      navigator.clipboard.writeText(text).then(() => toast('İstem kopyalandı; sohbet botuna yapıştır.'))
        .catch(() => { $('#bulkText').value = text; toast('Kopyalanamadı; istem kutuya yazıldı.'); });
    },
    bulkAdd() {
      const rows = Core.parseBulk($('#bulkText').value, cards());
      const r = Core.addMany(cards(), rows, cap(), today());
      save();
      closeSheet();
      render();
      toast(`${r.added} kart yedeğe eklendi${r.promoted ? `; ${r.promoted} tanesi hemen aktif oldu` : ''}.`);
    },
    toReserve() {
      const c = byUid(sheetCard);
      Object.assign(c, { status: 'reserve', streak: 0, due: null, star: false, sort: Core.maxSort(cards()) + 1 });
      touch(c);
      Core.promote(cards(), cap(), today());
      save(); closeSheet(); render(); toast('Kart yedeğin sonuna alındı.');
    },
    activate() {
      const c = byUid(sheetCard);
      if (cards().filter((x) => x.status === 'active').length >= cap()) {
        toast(`Aktif havuz dolu (${cap()}). Önce bir kartı yedeğe al ya da Ayarlar'dan sayıyı artır.`);
        return;
      }
      c.star = true;
      Core.promote(cards(), cap(), today());
      touch(c);
      save(); closeSheet(); render(); toast('Kart aktif oldu; ilk testi yarın.');
    },
    star() {
      const c = byUid(sheetCard);
      c.star = !c.star;
      touch(c);
      save(); openCard(c.uid); render();
    },
    relearn() {
      const c = byUid(sheetCard);
      Object.assign(c, { status: 'reserve', streak: 0, learnedOn: null, checkOn: null, star: true });
      touch(c);
      Core.promote(cards(), cap(), today());
      save(); closeSheet(); render(); toast('Kart yedeğin başına alındı.');
    },
    unarchive() {
      const c = byUid(sheetCard);
      Object.assign(c, { status: 'reserve', streak: 0, due: null, sort: Core.maxSort(cards()) + 1 });
      touch(c);
      Core.promote(cards(), cap(), today());
      save(); closeSheet(); render(); toast('Kart yedeğe alındı.');
    },
    archive() {
      const c = byUid(sheetCard);
      if (!confirm(`"${Core.title(c)}" arşive kaldırılsın mı? Arşiv sekmesinden geri alabilirsin.`)) return;
      Object.assign(c, { status: 'archived', due: null, star: false });
      touch(c);
      Core.promote(cards(), cap(), today());
      save(); closeSheet(); render(); toast('Kart arşive kaldırıldı.');
    },
    feedbackCard() { feedbackSheet(byUid(sheetCard)); },
    feedback() { feedbackSheet(null); },
    sendFeedback() { sendFeedback(); },
    cap(el) {
      const n = Math.min(40, Math.max(5, cap() + Number(el.dataset.d)));
      if (n === cap()) return;
      state.settings.cap = n;
      Core.promote(cards(), n, today());
      save(); render();
    },
    testVoice() { speak('Echo de menos a mi familia.'); },
    exportCards() { exportCards(); },
    importCards() { $('#importFile').click(); },
    reset() {
      if (!confirm('Tüm kartlar ve ilerlemen silinip baştaki 76 kart yeniden yüklensin mi? Bu geri alınamaz.')) return;
      localStorage.removeItem(KEY);
      location.reload();
    },
  };

  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { actions.tab(tab); return; }
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el); }
  });

  // Klavye (bilgisayarda): boşluk cevabı gösterir, 1/2/3 değerlendirir.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#sheet').hidden) { closeSheet(); return; }
    if (!session || session.isFinished || !$('#sheet').hidden || /input|textarea|select/i.test(e.target.tagName)) return;
    if (!revealed && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); actions.reveal(); }
    else if (revealed && ['1', '2', '3'].includes(e.key)) actions.grade({ dataset: { r: { 1: 'know', 2: 'partial', 3: 'dontKnow' }[e.key] } });
  });

  function render() {
    document.querySelectorAll('.tabbar [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === view));
    document.body.classList.toggle('testing', !!session);
    if (view === 'today') renderToday();
    else if (view === 'test') (session ? renderSession() : renderTestHome());
    else if (view === 'pool') renderPool();
    else renderSettings();
  }

  // Gün değişince (uygulama arkada açık kalmışsa) ekranı yenile.
  let shownDay = null;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state && shownDay !== today() && !session) { shownDay = today(); render(); }
  });

  load().then(() => { shownDay = today(); render(); }).catch((e) => {
    app.innerHTML = `<section class="box"><h3>Açılamadı</h3><p class="muted">${esc(e.message || e)}</p></section>`;
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
