// Local Zero-CDN Canvas Chart Engine (Chart.js-compatible subset for offline/CSP Marketplace extensions)
(function (global) {
  if (typeof global.Chart === 'function') return;

  function parseNumeric(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  class LocalChart {
    constructor(ctxOrCanvas, config = {}) {
      this.ctx = ctxOrCanvas && typeof ctxOrCanvas.getContext === 'function'
        ? ctxOrCanvas.getContext('2d')
        : ctxOrCanvas;
      this.canvas = this.ctx && this.ctx.canvas ? this.ctx.canvas : null;
      this.config = config;
      this.data = config.data || { labels: [], datasets: [] };
      this.options = config.options || {};
      this.type = config.type || 'bar';
      this.render();
    }

    update() {
      this.render();
    }

    destroy() {
      if (this.ctx && this.canvas) {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
    }

    render() {
      const ctx = this.ctx;
      const canvas = this.canvas;
      if (!ctx || !canvas || typeof ctx.clearRect !== 'function') return;

      const width = Math.max(220, (canvas.parentElement ? canvas.parentElement.clientWidth : 0) || canvas.width || 480);
      const height = Math.max(140, (canvas.parentElement ? canvas.parentElement.clientHeight : 0) || canvas.height || 220);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.display = 'block';

      ctx.clearRect(0, 0, width, height);

      const labels = Array.isArray(this.data.labels) ? this.data.labels : [];
      const datasets = Array.isArray(this.data.datasets) ? this.data.datasets : [];
      if (!datasets.length) return;

      const isCircular = this.type === 'doughnut' || this.type === 'pie';
      if (isCircular) {
        this.renderCircular(ctx, width, height, labels, datasets);
      } else {
        this.renderCartesian(ctx, width, height, labels, datasets);
      }
    }

    renderCircular(ctx, width, height, labels, datasets) {
      const ds = datasets[0] || {};
      const values = (ds.data || []).map(v => Math.max(0, Number(v) || 0));
      const total = values.reduce((a, b) => a + b, 0);
      const showLegend = this.options?.plugins?.legend?.display !== false;
      const cx = showLegend ? width * 0.36 : width * 0.5;
      const cy = height * 0.5;
      const radius = Math.max(24, Math.min(showLegend ? cx : width * 0.45, cy) - 14);
      const colors = Array.isArray(ds.backgroundColor)
        ? ds.backgroundColor
        : ['#0078d4', '#107c10', '#d13438', '#f59e0b', '#7c3aed', '#0284c7', '#64748b'];

      if (total <= 0) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = this.type === 'doughnut' ? Math.max(8, radius * 0.32) : 2;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.78, 0, Math.PI * 2);
        ctx.stroke();
        return;
      }

      let startAngle = -Math.PI / 2;
      values.forEach((val, idx) => {
        if (val <= 0) return;
        const slice = (val / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, startAngle, startAngle + slice);
        ctx.closePath();
        ctx.fillStyle = colors[idx % colors.length];
        ctx.fill();
        startAngle += slice;
      });

      if (this.type === 'doughnut') {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.58, 0, Math.PI * 2);
        ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--azure-surface')?.trim() || '#ffffff';
        ctx.fill();
      }

      if (!showLegend) return;

      // Compact right-side legend when plugin legend is enabled
      const textColor = this.options?.plugins?.legend?.labels?.color || '#64748b';
      ctx.font = '11px Segoe UI, sans-serif';
      let ly = 24;
      labels.slice(0, 7).forEach((lbl, idx) => {
        if (ly > height - 14) return;
        ctx.fillStyle = colors[idx % colors.length];
        ctx.fillRect(width * 0.66, ly - 8, 9, 9);
        ctx.fillStyle = textColor;
        ctx.fillText(`${String(lbl).slice(0, 18)} (${values[idx] || 0})`, width * 0.66 + 14, ly);
        ly += 18;
      });
    }

    renderCartesian(ctx, width, height, labels, datasets) {
      const pad = { top: 20, right: 16, bottom: 30, left: 42 };
      const plotW = Math.max(40, width - pad.left - pad.right);
      const plotH = Math.max(40, height - pad.top - pad.bottom);

      let maxVal = 0;
      datasets.forEach(ds => {
        (ds.data || []).forEach(v => {
          const n = parseNumeric(v);
          if (n !== null && n > maxVal) maxVal = n;
        });
      });
      if (maxVal <= 0) maxVal = 1;

      const textColor = this.options?.scales?.x?.ticks?.color || '#64748b';
      const gridColor = this.options?.scales?.x?.grid?.color || 'rgba(148, 163, 184, 0.25)';

      ctx.strokeStyle = gridColor;
      ctx.fillStyle = textColor;
      ctx.font = '10px Segoe UI, sans-serif';
      ctx.lineWidth = 1;

      const steps = (maxVal > 0 && maxVal <= 4 && Number.isInteger(maxVal)) ? maxVal : 4;
      for (let step = 0; step <= steps; step++) {
        const y = pad.top + plotH - (plotH * step) / steps;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
        const labelVal = Math.round((maxVal * step) / steps);
        ctx.fillText(String(labelVal), 6, y + 3);
      }

      const count = Math.max(1, labels.length);
      const slotW = plotW / count;
      const barDatasets = datasets.filter(d => (d.type || this.type) === 'bar');
      const lineDatasets = datasets.filter(d => (d.type || this.type) === 'line');

      barDatasets.forEach((ds, dsIdx) => {
        const groupW = Math.max(4, Math.min(28, (slotW * 0.72) / Math.max(1, barDatasets.length)));
        (ds.data || []).forEach((raw, idx) => {
          const val = parseNumeric(raw);
          if (val === null) return;
          const barH = (val / maxVal) * plotH;
          const x = pad.left + idx * slotW + (slotW - groupW * barDatasets.length) / 2 + dsIdx * groupW;
          const y = pad.top + plotH - barH;
          ctx.fillStyle = Array.isArray(ds.backgroundColor)
            ? ds.backgroundColor[idx % ds.backgroundColor.length]
            : (ds.backgroundColor || '#0078d4');
          ctx.fillRect(x, y, Math.max(2, groupW - 1), barH);
        });
      });

      lineDatasets.forEach((ds) => {
        ctx.beginPath();
        ctx.strokeStyle = ds.borderColor || '#0078d4';
        ctx.lineWidth = Number(ds.borderWidth) || 2;
        let started = false;
        (ds.data || []).forEach((raw, idx) => {
          const val = parseNumeric(raw);
          if (val === null) {
            started = false;
            return;
          }
          const x = pad.left + idx * slotW + slotW / 2;
          const y = pad.top + plotH - (val / maxVal) * plotH;
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        });
        ctx.stroke();
      });

      ctx.fillStyle = textColor;
      const stepLabel = Math.max(1, Math.ceil(labels.length / 8));
      labels.forEach((lbl, idx) => {
        if (idx % stepLabel !== 0) return;
        const x = pad.left + idx * slotW + 2;
        ctx.fillText(String(lbl).slice(0, 10), x, height - 10);
      });
    }
  }

  global.Chart = LocalChart;
})(window);
