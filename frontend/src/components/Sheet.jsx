import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Ortak alt sayfa (Ekle, Program yükle, profil, ⋯ menüsü). React Native'de Modal (animationType="slide") karşılığıdır.
// - Açılınca odak başlığa (h2/h3, tabIndex=-1) ya da ilk düğmeye gider; Tab içeride döner.
// - Esc, katmana dokunmak ve içerideki Kapat/Vazgeç (onClose) kapatır.
// - Açıkken arka plan kaymaz ve uygulama kökü etkisizdir (inert); kapanınca odak açan düğmeye döner.
//   iPhone Safari dokunulan düğmeye odak vermediği için açan düğme returnFocusRef ile verilir.
// Alt menü varken katman menünün üstünde biter; menü görünür ve dokunulabilir kalır (index.css, Görev 14c ve 17b).
export default function Sheet({ labelledBy, onClose, returnFocusRef, className = '', children }) {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const root = document.getElementById('root');
    const html = document.documentElement;
    const prev = { html: html.style.overflow, body: document.body.style.overflow };
    html.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    if (root) root.inert = true;
    const opener = returnFocusRef?.current ?? null;
    const panel = ref.current;
    (panel.querySelector('h2, h3') ?? panel.querySelector(FOCUSABLE) ?? panel).focus({ preventScroll: true });

    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      html.style.overflow = prev.html;
      document.body.style.overflow = prev.body;
      if (root) root.inert = false;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    // Yalnızca açılış ve kapanışta çalışır (açan düğme açılış anında alınır; ref nesnesi değişmez)
  }, [returnFocusRef]);

  // Dokunmatik: (1) Arka plan kaymaz. iPhone Safari overflow:hidden'a rağmen katmana, menüye ya da kaydırılamayan bir yere
  // dokunup çekince arkadaki sayfayı kaydırır (esner); sonra dokunuşlar kayar, "Kapat"a basınca alttaki düğme (ör. Excel)
  // açılır. Bu yüzden sayfa açıkken, sayfanın içindeki kaydırılabilir alanlar dışında parmak hareketi engellenir.
  // (2) Aşağı çekip kapatma: üstteki çizgiden ya da başlıktan aşağı çekilince sayfa parmağı izler; yeterince çekilir ya da
  // hızlı fiskelenirse kapanır, yoksa yerine döner. Çekmenin sonundaki dokunuş düğmeye basmış sayılmaz.
  // Tam ekran sayfada (çizgi gizli) çekip kapatma yoktur.
  useEffect(() => {
    const panel = ref.current;
    let drag = null;
    let blockClickUntil = 0;

    // Dokunulan yerden yukarı doğru bu yönde kaydırılabilir bir alan var mı (form alanları kendi hareketini yönetir).
    // Sayfa kökü (html, body) sayılmaz: sayfa açıkken kaymaması gereken odur.
    const canScroll = (target, vertical) => {
      for (let el = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
        if (el.matches?.('input, textarea, select')) return true;
        const st = getComputedStyle(el);
        if (vertical ? (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 1)
          : (/(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1)) return true;
      }
      return false;
    };
    const grabVisible = () => {
      const grab = panel.querySelector(':scope > .sheet-grab');
      return !!grab && getComputedStyle(grab).display !== 'none';
    };

    const onStart = (e) => {
      if (e.touches.length !== 1) { drag = null; return; }
      const t = e.touches[0];
      const handle = panel.contains(e.target) && !e.target.closest('.sheet-body, input, textarea, select') && grabVisible();
      drag = { x: t.clientX, y: t.clientY, dy: 0, handle, active: false, axis: null, times: [[t.clientY, e.timeStamp]] };
    };
    const onMove = (e) => {
      if (!drag || e.touches.length !== 1) return; // iki parmak: yakınlaştırma serbest
      const t = e.touches[0];
      const dx = t.clientX - drag.x, dy = t.clientY - drag.y;
      if (!drag.axis && Math.hypot(dx, dy) > 6) drag.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
      if (drag.handle && !drag.active && drag.axis === 'y' && dy > 6) {
        drag.active = true;
        drag.y = t.clientY;
        panel.style.animation = 'none';
        panel.style.transition = 'none';
      }
      if (drag.active) {
        if (e.cancelable) e.preventDefault();
        drag.dy = Math.max(0, t.clientY - drag.y);
        panel.style.transform = `translateY(${drag.dy}px)`;
        drag.times.push([t.clientY, e.timeStamp]);
        if (drag.times.length > 5) drag.times.shift();
        return;
      }
      // Sayfanın içindeki kaydırılabilir alan (liste, tablo, yazı kutusu) kendisi kayar; başka her yerde arka plan kaymasın.
      // Üst üste iki sayfa açıksa üstteki de kendi alanını kaydırabilsin diye yalnızca bu sayfaya bakılmaz.
      const inside = !!e.target.closest?.('.sheet') && drag.axis && canScroll(e.target, drag.axis === 'y');
      if (!inside && e.cancelable) e.preventDefault();
    };
    const onEnd = () => {
      const d = drag;
      drag = null;
      if (!d?.active) return;
      blockClickUntil = Date.now() + 400;
      const [[y0, t0]] = d.times, [y1, t1] = d.times[d.times.length - 1];
      const speed = t1 > t0 ? (y1 - y0) / (t1 - t0) : 0; // px/ms, aşağı pozitif
      const close = d.dy > Math.min(140, panel.offsetHeight * 0.3) || (speed > 0.4 && d.dy > 24);
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      panel.style.transition = reduce ? 'none' : 'transform .2s ease-out';
      if (close) {
        panel.style.transform = 'translateY(110%)';
        if (reduce) onCloseRef.current();
        else setTimeout(() => onCloseRef.current(), 180);
      } else {
        panel.style.transform = '';
      }
    };
    // Çekmenin sonunda parmağın altında kalan düğmeye tıklanmış sayılmasın
    const onClick = (e) => {
      if (Date.now() < blockClickUntil) { e.preventDefault(); e.stopPropagation(); }
    };

    document.addEventListener('touchstart', onStart, { passive: true, capture: true });
    document.addEventListener('touchmove', onMove, { passive: false, capture: true });
    document.addEventListener('touchend', onEnd, { capture: true });
    document.addEventListener('touchcancel', onEnd, { capture: true });
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('touchstart', onStart, { capture: true });
      document.removeEventListener('touchmove', onMove, { capture: true });
      document.removeEventListener('touchend', onEnd, { capture: true });
      document.removeEventListener('touchcancel', onEnd, { capture: true });
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  // Odak tuzağı: Tab ve Shift+Tab sayfanın içinde döner
  function onKeyDown(e) {
    if (e.key !== 'Tab') return;
    const items = [...ref.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (items.length === 0) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !ref.current.contains(active) || active === ref.current.querySelector('h2, h3'))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !ref.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div className="sheet-layer" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={`sheet ${className}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} onKeyDown={onKeyDown}>
        <div className="sheet-grab" aria-hidden="true" />
        {children}
      </div>
    </div>,
    document.body,
  );
}
