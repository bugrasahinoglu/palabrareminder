// PalabraReminder web sürümü: öğrenme kuralları. PalabraCore'daki Swift kodunun (Scheduler, TestSession, TextMarks,
// Bulk) karşılığıdır; davranış aynı kalmalı. Ekranla ilgili hiçbir şey burada yok (bkz. app.js).
// Günler yerel saatle "YYYY-AA-GG" metnidir; metin karşılaştırması gün sırasını verir.
var Core = (function () {
  'use strict';

  const THRESHOLD = 3;          // üç "Biliyorum" kartı öğrenir
  const MAINT_DAYS = 30;        // öğrenilen kart 30 gün sonra bir kez daha sorulur
  const MAINT_PASS_DAYS = 90;   // bilinirse 90 gün sonra yine
  const PRACTICE_SIZE = 10;
  const DEFAULT_CAP = 20;

  // ---- Günler ----
  const pad = (n) => String(n).padStart(2, '0');
  function dayOf(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
  function addDays(day, n) {
    const [y, m, d] = day.split('-').map(Number);
    return dayOf(new Date(y, m - 1, d + n, 12));
  }
  function daysBetween(a, b) {
    const [y1, m1, d1] = a.split('-').map(Number);
    const [y2, m2, d2] = b.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  }
  const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  function relativeDay(day, today) {
    if (!day) return '';
    const n = daysBetween(today, day);
    if (n < 0) return 'bugün';
    if (n === 0) return 'bugün';
    if (n === 1) return 'yarın';
    if (n < 7) return `${n} gün sonra`;
    const [, m, d] = day.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}`;
  }

  // ---- Merdiven ----
  const RATINGS = ['dontKnow', 'partial', 'know'];
  const RATING_LABEL = { know: 'Biliyorum', partial: 'Kısmen', dontKnow: 'Bilmiyorum' };
  const STEP_LABEL = { recognize: 'Tanıma', produce: 'Üretme', maintenance: 'Bakım' };
  const STATUS_LABEL = { active: 'Aktif', reserve: 'Yedek', learned: 'Öğrenilen', archived: 'Arşiv', draft: 'Taslak' };

  const gapAfter = (streak) => (streak <= 1 ? 1 : 3);

  function stepOf(c) {
    if (c.status === 'learned') return 'maintenance';
    return c.streak >= THRESHOLD - 1 ? 'produce' : 'recognize';
  }

  function isDue(c, today, maintenance) {
    if (c.status === 'active' && c.due && c.due <= today) return true;
    if (maintenance && c.status === 'learned' && c.checkOn && c.checkOn <= today) return true;
    return false;
  }

  /** Kartı değiştirir, sonucu döner: advanced, reset, learned, kept, relapsed. */
  function apply(c, rating, today) {
    if (c.status === 'learned') {
      if (rating === 'know') {
        c.checkOn = addDays(today, MAINT_PASS_DAYS);
        return 'kept';
      }
      // Bakımda hatırlanmayan kart yedeğin başına döner.
      Object.assign(c, { status: 'reserve', streak: 0, fails: c.fails + 1, due: null, learnedOn: null, checkOn: null, star: true });
      return 'relapsed';
    }
    if (rating === 'know') {
      c.streak += 1;
      if (c.streak >= THRESHOLD) {
        Object.assign(c, { status: 'learned', streak: THRESHOLD, learnedOn: today, checkOn: addDays(today, MAINT_DAYS), due: null, hard: false });
        return 'learned';
      }
      c.due = addDays(today, gapAfter(c.streak));
      return 'advanced';
    }
    c.streak = 0;
    c.fails += 1;
    c.due = addDays(today, 1);
    return 'reset';
  }

  /** Yedek sırası: öne alınanlar önce, sonra eklenme sırası. Dizideki konumları döner. */
  function reserveQueueIndices(cards) {
    return cards.map((c, i) => i)
      .filter((i) => cards[i].status === 'reserve')
      .sort((a, b) => {
        const x = cards[a], y = cards[b];
        if (!!x.star !== !!y.star) return x.star ? -1 : 1;
        if (x.sort !== y.sort) return x.sort - y.sort;
        return a - b;
      });
  }

  /** Aktif sayısı cap'e ulaşana kadar yedekten kart alır; yeni aktiflerin uid'leri. */
  function promote(cards, cap, today) {
    const promoted = [];
    let active = cards.filter((c) => c.status === 'active').length;
    for (const i of reserveQueueIndices(cards)) {
      if (active >= cap) break;
      Object.assign(cards[i], { status: 'active', streak: 0, fails: 0, due: addDays(today, 1), activatedOn: today, star: false });
      promoted.push(cards[i].uid);
      active += 1;
    }
    return promoted;
  }

  function dueToday(cards, today, maintenance) {
    return cards.filter((c) => isDue(c, today, maintenance));
  }

  /** Değerlendirme düğmesinin altındaki açıklama. */
  function preview(c, r, practice) {
    if (practice) return 'Merdiveni etkilemez';
    if (c.status === 'learned') {
      return r === 'know' ? 'Öğrenilenlerde kalır, 90 gün sonra yine sorulur' : 'Yedeğin başına döner';
    }
    if (r === 'know') {
      const s = c.streak + 1;
      return s >= THRESHOLD ? 'Öğrenildi; yerine yedekten kart gelir'
        : `Merdiven ${s}/${THRESHOLD}, sonraki test ${s === 1 ? 'yarın' : '3 gün sonra'}`;
    }
    return r === 'dontKnow' ? 'Merdiven sıfırlanır, kart daha sık görünür' : 'Merdiven sıfırlanır, yarın yeniden';
  }

  function shuffle(list, random) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const LADDER = ['status', 'streak', 'due', 'fails', 'hard', 'star', 'learnedOn', 'checkOn', 'activatedOn', 'sort'];
  const ladderOf = (c) => JSON.stringify(LADDER.map((k) => (c[k] === undefined ? null : c[k])));

  /**
   * Bugünün testi: sırası gelen aktif kartlar karışık sırayla, ardından bakımdaki öğrenilmiş kartlar. Serbest tekrar
   * 10 aktif kartı tanıma yönünde sorar ve merdiveni etkilemez. Asıl kart dizisi üzerinde çalışır; geri alınabilir.
   */
  class TestSession {
    constructor(cards, { today, cap, maintenance, practice = false, random = Math.random }) {
      this.cards = cards;
      this.today = today;
      this.cap = cap;
      this.practice = practice;
      this.index = 0;
      this.results = { know: 0, partial: 0, dontKnow: 0 };
      this.graduated = [];
      this.undoStack = [];
      if (practice) {
        this.queue = shuffle(cards.filter((c) => c.status === 'active'), random).slice(0, PRACTICE_SIZE).map((c) => c.uid);
      } else {
        const due = cards.filter((c) => c.status === 'active' && c.due && c.due <= today);
        const maint = maintenance
          ? cards.map((c, i) => [c, i])
            .filter(([c]) => c.status === 'learned' && c.checkOn && c.checkOn <= today)
            .sort((a, b) => (a[0].checkOn === b[0].checkOn ? a[1] - b[1] : (a[0].checkOn < b[0].checkOn ? -1 : 1)))
            .map(([c]) => c)
          : [];
        this.queue = shuffle(due, random).concat(maint).map((c) => c.uid);
      }
    }
    get total() { return this.queue.length; }
    get isEmpty() { return this.queue.length === 0; }
    get isFinished() { return this.index >= this.queue.length; }
    get canUndo() { return this.undoStack.length > 0; }
    card(uid) { return this.cards.find((c) => c.uid === uid); }
    get current() { return this.isFinished ? null : this.card(this.queue[this.index]); }
    stepOf(c) { return this.practice ? 'recognize' : stepOf(c); }

    grade(rating) {
      if (this.isFinished) throw new Error('Test bitti.');
      const uid = this.queue[this.index];
      const c = this.card(uid);
      if (!c) { this.index += 1; return { uid, rating, outcome: null, promoted: [] }; }
      const before = {};
      for (const x of this.cards) before[x.uid] = ladderOf(x);
      this.undoStack.push({ index: this.index, results: { ...this.results }, graduated: this.graduated.length,
        states: Object.fromEntries(this.cards.map((x) => [x.uid, LADDER.map((k) => x[k])])) });
      const step = this.stepOf(c);
      let outcome = null, promoted = [];
      if (!this.practice) {
        outcome = apply(c, rating, this.today);
        if (outcome === 'learned' || outcome === 'relapsed') promoted = promote(this.cards, this.cap, this.today);
        if (outcome === 'learned') this.graduated.push(uid);
      }
      this.results[rating] += 1;
      this.index += 1;
      const changed = this.cards.filter((x) => before[x.uid] !== ladderOf(x)).map((x) => x.uid);
      return { uid, rating, step, outcome, promoted, changed };
    }

    undo() {
      const snap = this.undoStack.pop();
      if (!snap) return false;
      for (const c of this.cards) {
        const s = snap.states[c.uid];
        if (s) LADDER.forEach((k, i) => { c[k] = s[i]; });
      }
      this.index = snap.index;
      this.results = snap.results;
      this.graduated.length = snap.graduated;
      return true;
    }

    dueOn(day) { return this.cards.filter((c) => c.status === 'active' && c.due === day).length; }
  }

  // ---- Örnek cümle işaretleri ----
  const BRACKET = /\[([^\]]+)\]/g;
  const hasMarks = (s) => /\[[^\]]+\]/.test(s || '');
  const plain = (s) => (s || '').replace(BRACKET, '$1');
  function parseMarks(s) {
    const out = [];
    let pos = 0;
    for (const m of (s || '').matchAll(BRACKET)) {
      if (m.index > pos) out.push({ text: s.slice(pos, m.index), marked: false });
      out.push({ text: m[1], marked: true });
      pos = m.index + m[0].length;
    }
    if (pos < (s || '').length) out.push({ text: s.slice(pos), marked: false });
    return out;
  }
  const gap = (marked) => marked.split(/\s+/).filter(Boolean).map((w) => '_'.repeat(Math.max(3, w.length))).join(' ');
  const hint = (expr) => expr.split(/\s+/).filter(Boolean).map((w) => w[0] + '_'.repeat(w.length - 1)).join(' ');

  // Vurgu ve büyük harf duyarsız karşılaştırma. Uzunluğu korur (işaretler asıl metne aynı konumda konur).
  function foldSame(s) {
    return Array.from(s).map((ch) => {
      const f = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
      return f.length === 1 ? f : ch.toLowerCase();
    }).join('');
  }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /**
   * Örnek cümlede ifadeyi bulup köşeli parantezle işaretler. Çekimleri tanıyan tam sürüm Mac'te (Spanish.swift);
   * burada ifadenin aynen geçtiği yer, fiilin kökü (dejar → dejo, dejé…) ve dönüşlü fiil zamiri aranır. Bulamazsa
   * cümleyi değiştirmez.
   */
  function markExample(expr, example) {
    if (!example || hasMarks(example)) return example;
    const text = example.normalize('NFC');
    const folded = foldSame(text);
    const words = foldSame(expr.trim()).split(/\s+/).filter(Boolean);
    if (!words.length) return example;
    const variants = [];
    variants.push(words.map(escapeRe));
    // Fiil kökü: ilk kelime mastar ise (-ar/-er/-ir/-arse…), kökten sonra harf gelebilir.
    const m = words[0].match(/^(.{2,}?)(ar|er|ir)(se)?$/);
    if (m) {
      const rest = words.slice(1).map(escapeRe);
      const stem = escapeRe(m[1]) + '\\p{L}*';
      variants.push([(m[3] ? '(?:(?:me|te|se|nos|os)\\s+)?' : '') + stem, ...rest]);
    }
    for (const parts of variants) {
      const re = new RegExp('(?<!\\p{L})(' + parts.join(')(\\s+)(') + ')(?!\\p{L})', 'iu');
      const hit = folded.match(re);
      if (hit) {
        const start = hit.index, end = start + hit[0].length;
        return text.slice(0, start) + '[' + text.slice(start, end) + ']' + text.slice(end);
      }
    }
    return example;
  }

  // ---- Sözcük türleri ----
  const TYPES = ['fiil', 'dönüşlü fiil', 'isim', 'sıfat', 'zarf', 'kalıp', 'bağlaç', 'edat'];
  const TYPE_ES = { 'fiil': 'verbo', 'dönüşlü fiil': 'verbo pronominal', 'isim': 'sustantivo', 'sıfat': 'adjetivo',
    'zarf': 'adverbio', 'kalıp': 'expresión', 'bağlaç': 'conjunción', 'edat': 'preposición' };
  const typeLabel = (t) => TYPE_ES[(t || '').trim().toLocaleLowerCase('tr')] || (t || '').trim();

  function asciiFold(s) {
    return (s || '').trim().toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ü/g, 'u').replace(/ö/g, 'o')
      .replace(/\s+/g, ' ');
  }
  function normalizeType(type) {
    const t = asciiFold(type);
    if (!t) return '';
    const map = [
      [['verbo', 'verb', 'fiil', 'v'], 'fiil'],
      [['verbo pronominal', 'verbo reflexivo', 'pronominal', 'reflexivo', 'reflexive verb', 'reflexive', 'donuslu fiil', 'donuslu'], 'dönüşlü fiil'],
      [['sustantivo', 'nombre', 'noun', 'isim', 'ad'], 'isim'],
      [['adjetivo', 'adjective', 'adj', 'sifat'], 'sıfat'],
      [['adverbio', 'adverb', 'adv', 'zarf'], 'zarf'],
      [['expresion', 'locucion', 'frase hecha', 'modismo', 'idiom', 'expression', 'kalip', 'deyim'], 'kalıp'],
      [['conjuncion', 'conjunction', 'conj', 'baglac'], 'bağlaç'],
      [['preposicion', 'locucion preposicional', 'preposition', 'prep', 'edat'], 'edat'],
    ];
    for (const [names, stored] of map) if (names.includes(t)) return stored;
    return type.trim();
  }

  // ---- Kartlar ----
  const normalize = (s) => (s || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
  const searchFold = (s) => asciiFold(s);
  const title = (c) => (c.sense ? `${c.expr} (${c.sense})` : c.expr);
  /** Kısa anlam: yazılmamışsa anlamın ilk virgül ya da noktalı virgüle kadar olan kısmı. */
  function shortMeaning(c) {
    if (c.short && c.short.trim()) return c.short.trim();
    return (c.meaning || '').split(/[,;]/)[0].replace(/\.$/, '').trim();
  }
  function matches(c, query) {
    const q = searchFold(query);
    if (!q) return true;
    return searchFold(`${c.expr} ${c.sense} ${c.meaning} ${plain(c.example)} ${c.exampleTr} ${c.note}`).includes(q);
  }
  const maxSort = (cards) => cards.reduce((m, c) => Math.max(m, c.sort || 0), 0);

  function newUid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'w-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function blankCard(fields) {
    return Object.assign({ uid: newUid(), lang: 'es', expr: '', sense: '', type: '', meaning: '', short: '', example: '',
      exampleTr: '', note: '', status: 'reserve', streak: 0, fails: 0, due: null, hard: false, star: false,
      activatedOn: null, learnedOn: null, checkOn: null, sort: 0, updatedAt: new Date().toISOString() }, fields);
  }

  /** Paylaşım dosyasından (palabra-kartlar) gelen kartı web kartına çevirir; eksik alanları doldurur. */
  function fromFile(raw) {
    const c = blankCard({});
    for (const k of Object.keys(c)) if (raw[k] !== undefined && raw[k] !== null) c[k] = raw[k];
    if (raw.uid) c.uid = String(raw.uid);
    c.status = ['active', 'reserve', 'learned', 'archived', 'draft'].includes(String(raw.status).toLowerCase())
      ? String(raw.status).toLowerCase() : 'reserve';
    c.streak = Number(c.streak) || 0;
    c.fails = Number(c.fails) || 0;
    c.sort = Number(c.sort) || 0;
    return c;
  }

  /** İlk açılış: dosyadaki sırayla hepsi yedeğe, sonra ilk cap kadarı aktif (ilk testleri ertesi gün). */
  function seed(fileCards, cap, today) {
    const cards = fileCards.map(fromFile).filter((c) => c.expr && c.status !== 'draft' && c.status !== 'archived');
    cards.sort((a, b) => a.sort - b.sort);
    cards.forEach((c, i) => Object.assign(c, { status: 'reserve', streak: 0, fails: 0, due: null, star: false,
      activatedOn: null, learnedOn: null, checkOn: null, sort: i + 1 }));
    promote(cards, cap, today);
    return cards;
  }

  function exportFile(cards, cap) {
    return { format: 'palabra-kartlar', version: 1, exportedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      settings: { cap }, cards };
  }

  // ---- Toplu ekleme ----
  const BULK_HEADERS = ['ifade', 'expresion', 'expression', 'palabra', 'phrase', 'word'];
  /** Her satır: ifade | Türkçe açıklama | İspanyolca örnek | not | tür | kısa anlam | örneğin Türkçesi. */
  function parseBulk(text, cards) {
    const rows = [];
    const seen = new Set();
    const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
    lines.forEach((raw, i) => {
      let line = raw.trim();
      if (!line || line.startsWith('```')) return;
      line = line.replace(/^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+)/, '');
      const tab = line.includes('\t');
      let parts = (tab ? line.split('\t') : line.split('|')).map((p) => p.trim());
      if (!tab && line.startsWith('|')) parts.shift();
      if (!tab && line.endsWith('|') && parts.length) parts.pop();
      if (parts.every((p) => !p.replace(/[-: ]/g, ''))) return;
      const at = (k) => parts[k] || '';
      let expr = at(0), sense = '';
      const m = expr.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
      if (m) { expr = m[1].trim(); sense = m[2].trim(); }
      expr = expr.split(/\s+/).filter(Boolean).join(' ');
      if (!rows.length && BULK_HEADERS.includes(asciiFold(expr))) return;
      const row = { line: i + 1, expr, sense, meaning: at(1), example: at(2), note: at(3), type: normalizeType(at(4)),
        short: at(5), exampleTr: at(6), state: 'new', message: '' };
      const key = normalize(expr) + '|' + normalize(sense);
      if (!expr) Object.assign(row, { state: 'bad', message: 'İfade yok' });
      else if (!row.meaning || !row.example) {
        const missing = [!row.meaning && 'açıklama', !row.example && 'örnek'].filter(Boolean).join(', ');
        Object.assign(row, { state: 'bad', message: 'Eksik: ' + missing });
      } else if (seen.has(key)) Object.assign(row, { state: 'skip', message: 'Listede iki kez' });
      else {
        seen.add(key);
        const same = cards.filter((c) => normalize(c.expr) === normalize(expr));
        const match = same.find((c) => normalize(c.sense) === normalize(sense));
        if (match) Object.assign(row, { state: 'skip', message: 'Zaten kayıtlı, atlanır' });
        else if (same.length) row.message = `Yeni anlam (${same.length} anlamı kayıtlı)`;
        else row.message = 'Yeni kart';
      }
      rows.push(row);
    });
    return rows;
  }

  /** Geçerli satırları yedeğin sonuna ekler; aktif havuzda yer varsa yedekten tamamlar. */
  function addMany(cards, rows, cap, today) {
    const list = rows.filter((r) => r.state === 'new');
    for (const r of list) {
      cards.push(blankCard({ expr: r.expr, sense: r.sense, meaning: r.meaning, example: markExample(r.expr, r.example),
        note: r.note, type: r.type, short: r.short, exampleTr: r.exampleTr, sort: maxSort(cards) + 1 }));
    }
    const promoted = promote(cards, cap, today);
    return { added: list.length, promoted: promoted.length };
  }

  function prompt(words) {
    return [
      'Aşağıdaki İspanyolca ifadeler için öğrenme kartı hazırla. İspanya İspanyolcası kullan.',
      '- Her anlam ayrı satır olsun. Bir ifadenin birden fazla yaygın anlamı varsa anlamı parantezle belirt, ör. Quedar (buluşmak).',
      '- Biçim: ifade | doğal Türkçe açıklama | tek, sade, günlük bir İspanyolca örnek | karıştırılabilecek ifadeyle kısa fark notu | tür | en fazla 30 karakterlik kısa Türkçe anlam | örnek cümlenin doğal Türkçe çevirisi',
      '- İfadeyi sözlükteki temel hâliyle yaz: fiili mastar olarak (darse cuenta de), sıfatı eril tekil olarak.',
      '- Tür şunlardan biri olsun: verbo, verbo pronominal, sustantivo, adjetivo, adverbio, expresión, conjunción, preposición.',
      '- Örnek cümlede gereksiz zor kelime kullanma; ifadenin cümlede geçtiği kısmı çekimli hâliyle köşeli parantezle işaretle, ör. No [me di cuenta de] la hora.',
      '- Başlık, numara veya açıklama ekleme; yalnızca satırları yaz.',
      '',
      'İfadeler: ' + (words && words.trim() ? words.trim() : 'buraya ifadeleri yaz'),
    ].join('\n');
  }

  return {
    THRESHOLD, MAINT_DAYS, MAINT_PASS_DAYS, PRACTICE_SIZE, DEFAULT_CAP, RATINGS, RATING_LABEL, STEP_LABEL, STATUS_LABEL, TYPES,
    dayOf, addDays, daysBetween, relativeDay, gapAfter, stepOf, isDue, apply, reserveQueueIndices, promote, dueToday,
    preview, shuffle, TestSession, hasMarks, plain, parseMarks, gap, hint, markExample, typeLabel, normalizeType,
    title, shortMeaning, matches, maxSort, blankCard, fromFile, seed, exportFile, parseBulk, addMany, prompt, normalize,
  };
})();

if (typeof module !== 'undefined') module.exports = Core;
