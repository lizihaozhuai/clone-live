import { LIMITS, base64DecodedBytes, validateImageRef } from './contract.ts';

export type ImageSel =
  | { type: 'preset'; src: string; label?: string }
  | { type: 'data'; src: string; label: string }
  | { type: 'url'; src: string; label?: string };

const presetCache = new Map<string, string>();

/** 把同源示例图片转成 base64 data URI（Vidu API 无法访问本机相对地址） */
async function fetchAsDataUri(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`读取示例图片失败（HTTP ${res.status}）`);
  const blob = await res.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取示例图片失败'));
    reader.readAsDataURL(blob);
  });
}

/** 解析成最终发给 Vidu 的 image 字符串（URL 或 data URI） */
export async function resolveImage(sel: ImageSel): Promise<string> {
  if (sel.type === 'url' || sel.type === 'data') return sel.src;
  const cached = presetCache.get(sel.src);
  if (cached) return cached;
  const data = await fetchAsDataUri(sel.src);
  const err = validateImageRef(data);
  if (err) throw new Error(err);
  presetCache.set(sel.src, data);
  return data;
}

/** 把本地图片压缩成符合接口要求的 base64 data URI（最长边 1280，JPEG 0.88） */
export async function compressImageFile(file: File): Promise<{ dataUri: string; width: number; height: number }> {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error('仅支持 PNG / JPG / WebP 图片');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('图片超过 25 MB，请先压缩后再上传');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解码这张图片，请换一张'));
      el.src = objectUrl;
    });

    const ratio = img.naturalWidth / img.naturalHeight;
    if (!Number.isFinite(ratio) || ratio < 1 / 4 || ratio > 4) {
      throw new Error('参考图宽高比需在 1:4 ～ 4:1 之间');
    }

    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前浏览器不支持图片处理');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    let dataUri = canvas.toDataURL('image/jpeg', 0.88);
    // 极端情况下再降一档质量，保证解码后 < 10 MiB
    let quality = 0.88;
    while (base64DecodedBytes(dataUri) > LIMITS.imageBytes && quality > 0.4) {
      quality -= 0.12;
      dataUri = canvas.toDataURL('image/jpeg', Math.max(0.4, quality));
    }
    const err = validateImageRef(dataUri);
    if (err) throw new Error(err);
    return { dataUri, width: w, height: h };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function imagePreviewSrc(sel: ImageSel | null): string {
  return sel ? sel.src : '';
}
