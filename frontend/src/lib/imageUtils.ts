/**
 * 文件说明：前端单据图片自适应压缩工具（专为 Neon 免费版 PostgreSQL 优化：保持单据文字清晰可读，同时将单张体积稳定控制在 ~60–110 KB，轻松容纳 1,000–4,000+ 张图片）
 */

const MAX_DATA_URL_CHARS = 150000; // ~110 KB 二进制（Base64 约 150 KB 字符），1,000 张仅占 ~110–140 MB

export async function fileToCompressedDataUrl(
  file: File,
  maxDimension = 960,
  quality = 0.68
): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    return '';
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  if (!rawDataUrl || typeof window === 'undefined') return rawDataUrl;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to decode image.'));
      image.src = rawDataUrl;
    });

    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return rawDataUrl;

    // 阶梯压缩：优先保持 960px 清晰度，若仍偏大则逐步降低质量/尺寸直到满足 Neon 轻量上限
    const attempts: Array<{ dim: number; q: number }> = [
      { dim: maxDimension, q: quality },
      { dim: maxDimension, q: 0.56 },
      { dim: 800, q: 0.5 },
      { dim: 680, q: 0.45 },
    ];

    let best = rawDataUrl;
    for (const step of attempts) {
      const scale = Math.min(1, step.dim / Math.max(w, h));
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const candidate = canvas.toDataURL('image/jpeg', step.q);
      if (candidate.length < best.length) {
        best = candidate;
      }
      if (best.length <= MAX_DATA_URL_CHARS) {
        return best;
      }
    }

    return best;
  } catch {
    return rawDataUrl;
  }
}

export function downloadDocumentImage(imageSrc: string, baseName = 'document') {
  if (!imageSrc || typeof document === 'undefined') return;
  const mimeMatch = imageSrc.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,/);
  const rawExt = mimeMatch ? mimeMatch[1].toLowerCase() : 'jpg';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const safeBase =
    String(baseName || 'document')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'document';

  const link = document.createElement('a');
  link.href = imageSrc;
  link.download = `${safeBase}.${ext}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
