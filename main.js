/* ======================= utils ======================= */
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
const mapRange = (t, a, b, A, B) => A + ((clamp(t, a, b) - a) * (B - A)) / (b - a);

/* 把字串穩定映射到 0..1（用於位置/旋轉的穩定亂數） */
function hash01(str) {
  let h = 2166136261 >>> 0;                 // FNV-1a
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; // 擴散
  return (h >>> 0) / 4294967295;
}

/* ======================= 首螢：主圖固定，第二張隨捲動上來；先不顯示介紹 ======================= */
(() => {
    const scrolly = document.getElementById("scrolly");
    const titleEl = document.getElementById("title");
    const heroEl  = document.getElementById("hero");
    const hero2El = document.getElementById("hero2");
    const introEl = document.getElementById("intro"); // 先關著不用
  
    let activated = false;
  
    // 可調參數（只要改這些值就能微調節奏）
    const s1           = 0.30;  // 標題退場的進度點（0~1）
    const titleStartVh = 15;    // 標題初始 top
    const titleEndVh   = -22;   // 標題離場 top
  
    const heroTopVh    = 18;    // 主圖固定在此（不再隨捲動）
    const hero2StartVh = 100;   // 第二張一開始在視窗外
    const hero2EndVh   = 45;    // 第二張上來後停在哪（數字越小越靠上）
  
    function onScroll(){
      const vh   = innerHeight;
      const rect = scrolly.getBoundingClientRect();
      const total = scrolly.offsetHeight - vh;
      const p = clamp((vh - rect.top - vh) / total, 0, 1); // 0..1
  
      // 1) 標題：0→s1 內往上消失
      if (p < s1){
        const y = mapRange(p, 0, s1, titleStartVh, titleEndVh);
        titleEl.style.top = `${y}vh`;
        titleEl.style.opacity = "1";
      } else {
        titleEl.style.top = `${titleEndVh}vh`;
        titleEl.style.opacity = "0";
      }
  
      // 2) 主圖：固定在原位（不隨捲動）
      heroEl.style.top = `${heroTopVh}vh`;
      heroEl.style.opacity = "1";
  
      // 3) 第二張圖：隨捲動由下往上（從 120vh 漸進到 60vh）
      const riseStart = s1;      // 從標題退場後開始上升（你要更早上來可把這個設更小）
      const riseEnd   = 0.95;    // 幾乎到首螢末端才到定位
      const t = clamp((p - riseStart) / (riseEnd - riseStart), 0, 1);
      const y2 = hero2StartVh + (hero2EndVh - hero2StartVh) * t;
      hero2El.style.top = `${y2}vh`;
      hero2El.style.opacity = "1";
  
      // 4) 首螢完成 → 啟動拼貼
      if (p >= 1 && !activated){
        activated = true;
        document.body.classList.add("collage-ready");
        document.dispatchEvent(new Event("collage:activate"));
      }
    }
  
    addEventListener("scroll", onScroll, { passive:true });
    addEventListener("resize", onScroll);
    onScroll();
  })();

/* ======================= 拼貼：排版（穩定、左右分散、不重疊）+ 視差 + 顯示 ======================= */
(() => {
  const canvas   = document.getElementById("collageCanvas");
  const photos   = Array.from(canvas.querySelectorAll(".photo"));
  const viewport = canvas.parentElement;

  function layout() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const vpW = viewport.clientWidth;
    const vpH = viewport.clientHeight;

    // 滑鼠可帶來的最大位移（確保位置都在可探索範圍內）
    const maxShiftX = Math.max(0, (w - vpW) / 2);
    const maxShiftY = Math.max(0, (h - vpH) / 2);

    // 參數（只影響排布，不動其他互動）
    const N = photos.length;
    const cols = 4;                        // 固定 4 欄（和你原本一致）
    const rows = Math.ceil(N / cols);      // 依數量自動算列數，避免擠在固定 3 列
    const cellW = w / cols, cellH = h / rows;

    const MIN_GAP      = 28;   // 圖與圖之間的最小距離（調大更不靠近）
    const ITER         = 12;   // 擠開迭代次數（看到重疊就加大）
    const EDGE_SPREAD  = 0.26; // 左右分散程度（0~0.4 建議）
    const BASE_JITTER  = 0.28; // 每格內的隨機抖動強度（穩定）

    // 建立節點資料
    const nodes = photos.map((el, i) => {
      const wEl = el.clientWidth  || parseFloat(getComputedStyle(el).width)  || 200;
      const hEl = el.clientHeight || parseFloat(getComputedStyle(el).height) || 200;
      const halfW = wEl / 2, halfH = hEl / 2;

      // 安全框（中心必須在這裡，才能確保能被滑鼠完整帶入視窗）
      const minX = maxShiftX + halfW;
      const maxX = w - (maxShiftX + halfW);
      const minY = maxShiftY + halfH;
      const maxY = h - (maxShiftY + halfH);

      // 每張圖的穩定種子：優先用 img src，否則用 index
      const key = el.querySelector('img')?.getAttribute('src') || String(i);
      const s1 = hash01(key + ':x'); // 0..1
      const s2 = hash01(key + ':y'); // 0..1

      // 所在格位（不 wrap 到 3 列）
      const c = i % cols;
      const r = Math.floor(i / cols);

      // 基礎位置：格中心 + 穩定抖動
      let x = (c + 0.5) * cellW + (s1 - 0.5) * cellW * BASE_JITTER;
      let y = (r + 0.5) * cellH + (s2 - 0.5) * cellH * BASE_JITTER;

      // 左右分散：外側欄更靠左右，但仍會夾回安全框
      const colCenter = (cols - 1) / 2;                 // 1.5（當 cols=4）
      const bias = (c - colCenter) / (colCenter || 1);  // -1..1
      const safeW = Math.max(0, maxX - minX);
      x += bias * safeW * EDGE_SPREAD * 0.5;

      // 夾回安全框
      x = clamp(x, minX, maxX);
      y = clamp(y, minY, maxY);

      // 防重疊半徑
      const rad = Math.max(halfW, halfH) + MIN_GAP;

      return { el, x, y, minX, maxX, minY, maxY, rad, seed: key };
    });

    // 輕量擠開：兩兩檢查，重疊就各退一半；每步都夾回安全框
    for (let k = 0; k < ITER; k++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          let dist = Math.hypot(dx, dy) || 0.0001;
          const need = a.rad + b.rad;

          if (dist < need) {
            const push = (need - dist) * 0.5;
            const ux = dx / dist, uy = dy / dist;
            a.x = clamp(a.x - ux * push, a.minX, a.maxX);
            a.y = clamp(a.y - uy * push, a.minY, a.maxY);
            b.x = clamp(b.x + ux * push, b.minX, b.maxX);
            b.y = clamp(b.y + uy * push, b.minY, b.maxY);
          }
        }
      }
    }

    // 寫回 DOM（旋轉也用穩定 seed）
    nodes.forEach((n) => {
      const rot = (hash01(n.seed + ':rot') - 0.5) * 6; // -3°..3°
      n.el.style.left = `${n.x}px`;
      n.el.style.top  = `${n.y}px`;
      n.el.style.setProperty("--rot", `${rot}deg`);
      n.el.style.transformOrigin = "50% 50%";
      n.el.style.translate = "-50% -50%";
    });
  }

  function enableParallax(){
    const maxShift = () => ({
      x: (canvas.clientWidth  - viewport.clientWidth )/2,
      y: (canvas.clientHeight - viewport.clientHeight)/2
    });
    let max = maxShift();

    function moveAt(cx,cy){
      const r = viewport.getBoundingClientRect();
      const nx = clamp((cx-r.left)/r.width,0,1);
      const ny = clamp((cy-r.top )/r.height,0,1);
      const tx = (nx-.5)*-2*max.x, ty = (ny-.5)*-2*max.y;
      canvas.style.transform = `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px))`;
    }
    viewport.addEventListener("mousemove", e=>moveAt(e.clientX,e.clientY), {passive:true});
    viewport.addEventListener("touchmove", e=>{const t=e.touches[0]; if(t) moveAt(t.clientX,t.clientY)}, {passive:true});
    new ResizeObserver(()=>{max=maxShift()}).observe(viewport);
    new ResizeObserver(()=>{max=maxShift()}).observe(canvas);
  }

  // 只有在「首螢完成」事件後，才開始逐一顯示
  function startReveal(){
    const io = new IntersectionObserver((ents)=>{
      ents.forEach(e=>{
        if(e.isIntersecting){
          const el = e.target;
          const idx = photos.indexOf(el);
          el.style.transitionDelay = `${(idx%6)*70}ms`;
          el.classList.add("is-visible");
          io.unobserve(el);
        }
      });
    }, { root: viewport, rootMargin: "10% 10%", threshold: .05 });
    photos.forEach(p=>io.observe(p));
  }

  // 初始化：先排一次；等圖片解碼完再「定稿」一次，避免尺寸 0 造成位移差
  const ro = new ResizeObserver(layout); ro.observe(canvas); ro.observe(viewport);
  layout();
  (async () => {
    try {
      await Promise.all(
        photos.map(p => p.querySelector('img')?.decode?.().catch(()=>{}))
      );
    } catch(_) {}
    layout();
  })();

  enableParallax();

  // 首螢結束 → 啟動 reveal
  document.addEventListener("collage:activate", startReveal);
})();

/* ======================= Pixelate：隨機跳等級版（可關/可調） ======================= */
function enablePixelationRandom(selector = '.photo img', opt = {}) {
  const {
    levels = [0.06, 0.08, 0.12, 0.18, 0.26, 0.38, 0.55, 0.8, 1], // 由粗到清晰
    dwellMinMs = 900,
    dwellMaxMs = 2200,
    pauseOnHover = true,
    root = document.querySelector('.collage-viewport') || null,
  } = opt;

  const imgs = Array.from(document.querySelectorAll(selector));
  if (!imgs.length) return;

  function ensureCanvas(img) {
    let c = img.parentElement.querySelector('canvas.pixel-canvas');
    if (!c) {
      c = document.createElement('canvas');
      c.className = 'pixel-canvas';
      img.parentElement.appendChild(c);
    }
    return c;
  }

  imgs.forEach((img) => {
    const canvas = ensureCanvas(img);
    const ctx = canvas.getContext('2d', { alpha: true });
    const buf = document.createElement('canvas');
    const bctx = buf.getContext('2d', { alpha: true });
    try { img.crossOrigin = 'anonymous'; } catch (e) {}

    let w = 0, h = 0;
    let timer = 0, running = false, hover = false;
    let prevIdx = Math.floor(Math.random() * levels.length);

    function resize() {
      const box = img.getBoundingClientRect();
      w = Math.max(1, Math.floor(img.clientWidth || box.width));
      h = Math.max(1, Math.floor(img.clientHeight || box.height));
      canvas.width = w; canvas.height = h;
    }

    function draw(amount) {
      if (!w || !h) return;
      const bw = Math.max(1, (w * amount) | 0);
      const bh = Math.max(1, (h * amount) | 0);

      bctx.imageSmoothingEnabled = false;
      ctx.imageSmoothingEnabled = false;

      const ir = img.naturalWidth / img.naturalHeight || 1;
      const cr = w / h;
      let sx, sy, sw, sh;
      if (ir > cr) { sh = img.naturalHeight; sw = sh * cr; sx = (img.naturalWidth - sw) / 2; sy = 0; }
      else         { sw = img.naturalWidth;  sh = sw / cr;  sx = 0;                    sy = (img.naturalHeight - sh) / 2; }

      buf.width = bw; buf.height = bh;
      bctx.clearRect(0, 0, bw, bh);
      bctx.drawImage(img, sx, sy, sw, sh, 0, 0, bw, bh);

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(buf, 0, 0, bw, bh, 0, 0, w, h);
    }

    function hop() {
      if (!running) return;

      if (pauseOnHover && hover) {
        draw(1);
        timer = setTimeout(hop, 120);
        return;
      }

      let idx;
      do { idx = Math.floor(Math.random() * levels.length); } while (idx === prevIdx && levels.length > 1);
      prevIdx = idx;

      draw(levels[idx]);

      const dwell = dwellMinMs + Math.random() * (dwellMaxMs - dwellMinMs);
      timer = setTimeout(hop, dwell);
    }

    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          resize(); draw(levels[prevIdx]);
          if (!running) { running = true; hop(); }
        } else {
          running = false;
          clearTimeout(timer);
        }
      });
    }, { root, rootMargin: '5% 5%', threshold: 0.05 });

    new ResizeObserver(() => resize()).observe(img.parentElement);
    addEventListener('resize', resize);

    if (pauseOnHover) {
      img.parentElement.addEventListener('mouseenter', () => { hover = true; });
      img.parentElement.addEventListener('mouseleave', () => { hover = false; });
    }

    io.observe(img.parentElement);
  });
}

/* 啟用像素跳動（不需要就註解掉這行） */
enablePixelationRandom('.photo img', {
  levels: [0.05, 0.08, 0.12, 0.18, 0.26, 0.38, 0.55, 0.8, 1],
  dwellMinMs: 900,
  dwellMaxMs: 2200,
  pauseOnHover: true,
  root: document.querySelector('.collage-viewport')
});

/* ============= 全頁淡出後再跳轉（不影響既有功能） ============= */
(() => {
    const DURATION = 380; // 與 CSS .38s 對齊
    const links = Array.from(document.querySelectorAll('#collageCanvas .link'));
  
    function isNormalLeftClick(e, el){
      return !(
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey || e.ctrlKey || e.shiftKey || e.altKey ||
        (el.target && el.target !== '_self')
      );
    }
  
    links.forEach(a => {
      a.addEventListener('click', function(e){
        if (!isNormalLeftClick(e, this)) return;   // 新分頁/特殊點擊照常
        e.preventDefault();
        document.body.classList.add('is-fading');  // 啟動淡出
        setTimeout(() => { window.location.href = this.href; }, DURATION);
      });
    });
  })();