// Static frame of the site's rippling pixel background. data-t sets the frame, data-a scales opacity.
document.querySelectorAll("canvas.px").forEach((canvas) => {
  const W = 1080, H = 1080, CELL = 20, SIZE = 14;
  const t = Number(canvas.dataset.t || 3), amp = Number(canvas.dataset.a || 1);
  const dpr = 2;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = Math.sin(x * 0.18 + t * 0.6) + Math.sin(y * 0.22 - t * 0.45) +
      Math.sin((x + y) * 0.11 + t * 0.3) + Math.sin(Math.hypot(x - cols / 2, y) * 0.25 - t * 0.8);
    const n = (v + 4) / 8;
    if (n < 0.55) continue;
    ctx.fillStyle = `rgba(74,222,128,${((n - 0.55) * 0.5 * amp).toFixed(3)})`;
    ctx.fillRect(x * CELL, y * CELL, SIZE, SIZE);
  }
});
