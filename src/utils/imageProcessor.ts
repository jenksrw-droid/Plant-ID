import type { PlantOrgan } from '../types.ts';

export interface ProcessedImageItem {
  id: string;
  file: File;
  previewUrl: string;
  organ: PlantOrgan;
  originalBytes: number;
  processedBytes: number;
  exifStripped: boolean;
  label: string;
}

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const ACCEPTED_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function processPlantImageFile(
  rawFile: File,
  options: { stripExif: boolean; organ?: PlantOrgan }
): Promise<ProcessedImageItem> {
  const mime = (rawFile.type || '').toLowerCase();
  if (!ACCEPTED_TYPES.has(mime) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(rawFile.name)) {
    throw new Error(`"${rawFile.name}" is not a supported image format. Use JPEG, PNG, WEBP, or HEIC.`);
  }
  if (rawFile.size > MAX_BYTES) {
    throw new Error(`"${rawFile.name}" exceeds the 10 MB limit (${formatBytes(rawFile.size)}).`);
  }

  const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const organ: PlantOrgan = options.organ || 'auto';

  // If user opted in to keep EXIF metadata, upload original file without canvas re-encoding
  if (!options.stripExif) {
    return {
      id,
      file: rawFile,
      previewUrl: URL.createObjectURL(rawFile),
      organ,
      originalBytes: rawFile.size,
      processedBytes: rawFile.size,
      exifStripped: false,
      label: rawFile.name,
    };
  }

  // Re-encode via offscreen canvas to compress for slow mobile connections AND strip all EXIF metadata
  try {
    const bitmap = await createImageBitmap(rawFile);
    const maxDim = 1440;
    let targetW = bitmap.width;
    let targetH = bitmap.height;

    if (targetW > maxDim || targetH > maxDim) {
      if (targetW >= targetH) {
        targetH = Math.round((targetH / targetW) * maxDim);
        targetW = maxDim;
      } else {
        targetW = Math.round((targetW / targetH) * maxDim);
        targetH = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      throw new Error('Canvas unavailable');
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82)
    );

    if (!blob) {
      throw new Error('Image compression failed');
    }

    const cleanName = rawFile.name.replace(/\.[^.]+$/, '') + '.jpg';
    const compressedFile = new File([blob], cleanName, { type: 'image/jpeg' });

    return {
      id,
      file: compressedFile,
      previewUrl: URL.createObjectURL(compressedFile),
      organ,
      originalBytes: rawFile.size,
      processedBytes: compressedFile.size,
      exifStripped: true,
      label: cleanName,
    };
  } catch {
    // Fallback for formats browser cannot decode to bitmap (e.g. HEIC on desktop browsers)
    return {
      id,
      file: rawFile,
      previewUrl: URL.createObjectURL(rawFile),
      organ,
      originalBytes: rawFile.size,
      processedBytes: rawFile.size,
      exifStripped: false,
      label: rawFile.name,
    };
  }
}

export async function loadSampleImageAsFile(
  url: string,
  filename: string,
  organ: PlantOrgan
): Promise<ProcessedImageItem> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Could not load sample plant image.');
  }
  const blob = await res.blob();
  const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
  return processPlantImageFile(file, { stripExif: true, organ });
}
