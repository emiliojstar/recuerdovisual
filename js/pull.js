// Deslizar hacia abajo desde arriba para actualizar (como en las apps nativas)
const TH = 80;
export function initPull(onRefresh) {
  const ind = document.createElement("div");
  ind.id = "ptr"; ind.innerHTML = '<span></span>';
  document.body.appendChild(ind);
  let y0 = null, dy = 0, busy = false;
  const set = (d, spin) => {
    ind.style.transform = `translate(-50%, ${Math.min(d, 110) - 46}px)`;
    ind.style.opacity = Math.min(1, d / TH);
    ind.firstChild.style.transform = spin ? "" : `rotate(${d * 4}deg)`;
    ind.classList.toggle("go", !!spin);
  };
  addEventListener("touchstart", e => {
    if (busy || scrollY > 0 || document.querySelector(".sheet")) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  addEventListener("touchmove", e => {
    if (y0 === null) return;
    dy = (e.touches[0].clientY - y0) * 0.5;
    if (dy > 0 && scrollY <= 0) set(dy); else if (dy <= 0) { y0 = null; set(0); }
  }, { passive: true });
  addEventListener("touchend", async () => {
    if (y0 === null) return; y0 = null;
    if (dy >= TH) { busy = true; set(TH, true); try { await onRefresh(); } finally { busy = false; set(0); } } else set(0);
    dy = 0;
  }, { passive: true });
}
