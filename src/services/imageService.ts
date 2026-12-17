import type { DeluxeProgram } from '../types/recipe';
import { isNativeAndroid } from './updateService';

export interface PexelsPhotoResult {
  id: string;
  url: string;
  thumbnail: string;
  title: string;
  photographer: string;
}

export interface PexelsSearchResponse {
  configured: boolean;
  photos: PexelsPhotoResult[];
  error?: string;
}

export interface WebImageResult {
  id: string;
  url: string;
  thumbnail: string;
  title: string;
  source: string;
}

export interface WebImageSearchResponse {
  engine: 'google' | 'web';
  hasGoogleEngine: boolean;
  photos: WebImageResult[];
  error?: string;
}

const REMOTE_API_BASE =
  import.meta.env.VITE_API_BASE_URL || 'https://creami-atelier.vercel.app';

function getPhotosProxyUrl(query: string): string {
  const base = isNativeAndroid() ? `${REMOTE_API_BASE}/api/photos` : '/api/photos';
  return `${base}?q=${encodeURIComponent(query.trim())}`;
}

function getWebImagesProxyUrl(query: string, mode: 'exact' | 'icecream'): string {
  const base = isNativeAndroid() ? `${REMOTE_API_BASE}/api/web-images` : '/api/web-images';
  return `${base}?q=${encodeURIComponent(query.trim())}&mode=${mode}`;
}

/**
 * Matches any recipe title/ingredients to the best cohesive editorial photo
 * from our 13 built-in artisanal Creami Atelier photos (0ms, works offline).
 */
export function pickBestCuratedPhoto(text: string, program?: DeluxeProgram): string {
  const s = text.toLowerCase();
  if (/oreo|cookie|galleta|krisp|cereal|marshmallow|malvavisco|stracciatella/.test(s)) {
    return '/images/cookies-cream.jpg';
  }
  if (/matcha|t[eé] verde|green tea/.test(s)) {
    return '/images/matcha-gelato.jpg';
  }
  if (/menta|mint|hierbabuena/.test(s)) {
    return '/images/mint-choc-chip.jpg';
  }
  if (/tiramis|mascarpone|amaretto/.test(s)) {
    return '/images/tiramisu-gelato.jpg';
  }
  if (/caf[eé]|espresso|latte|mocha|moka|creamiccino|capuccino|frapp/.test(s) || program === 'Creamiccino') {
    return '/images/creamiccino-coffee.jpg';
  }
  if (/pistach/.test(s)) {
    return '/images/pistachio-gelato.jpg';
  }
  if (/man[ií]|cacahuate|peanut|pb2|pl[aá]tano|banana|caramel|dulce de leche|cajeta|avellana|churro|canela/.test(s)) {
    return '/images/peanut-butter-caramel.jpg';
  }
  if (/chocolate|cacao|brownie|fudge|nutella|choco/.test(s)) {
    return '/images/chocolate-protein.jpg';
  }
  if (/mora|frambuesa|ar[aá]ndano|berry|berries|frutos rojos|cereza|zarzamora|uva|sand[ií]a/.test(s)) {
    return '/images/berries-sorbet.jpg';
  }
  if (/fresa|frutilla|strawberry|cheesecake|pay de queso/.test(s)) {
    return '/images/strawberry-cheesecake.jpg';
  }
  if (/pi[ñn]a|pineapple|dole|lim[oó]n|lemon|c[ií]trico|naranja|maracuy|passion/.test(s) || program === 'Slushi') {
    return '/images/lemon-pineapple.jpg';
  }
  if (/mango|durazno|melocot[oó]n|papaya|tropical/.test(s) || program === 'Sorbet') {
    return '/images/mango-sorbet.jpg';
  }
  return '/images/vanilla-bean.jpg';
}

/**
 * Searches professional royalty-free Pexels food photography via Vercel /api/photos.
 */
export async function searchPexelsPhotos(query: string): Promise<PexelsSearchResponse> {
  if (!query.trim()) {
    return { configured: true, photos: [] };
  }
  try {
    const res = await fetch(getPhotosProxyUrl(query), {
      headers: { Accept: 'application/json' },
    });
    const data = (await res.json()) as PexelsSearchResponse;
    return {
      configured: Boolean(data.configured),
      photos: Array.isArray(data.photos) ? data.photos : [],
      error: data.error,
    };
  } catch {
    return {
      configured: false,
      photos: [],
      error: 'No se pudo conectar con el buscador de fotos.',
    };
  }
}

/**
 * Searches specific product, brand, or ice cream photos on Google / Web via /api/web-images.
 */
export async function searchWebImages(
  query: string,
  mode: 'exact' | 'icecream' = 'exact'
): Promise<WebImageSearchResponse> {
  if (!query.trim()) {
    return { engine: 'web', hasGoogleEngine: false, photos: [] };
  }
  try {
    const res = await fetch(getWebImagesProxyUrl(query, mode), {
      headers: { Accept: 'application/json' },
    });
    const data = (await res.json()) as WebImageSearchResponse;
    return {
      engine: data.engine === 'google' ? 'google' : 'web',
      hasGoogleEngine: Boolean(data.hasGoogleEngine),
      photos: Array.isArray(data.photos) ? data.photos : [],
      error: data.error,
    };
  } catch {
    return {
      engine: 'web',
      hasGoogleEngine: false,
      photos: [],
      error: 'No se pudo conectar con el buscador de imágenes web.',
    };
  }
}

/**
 * Compresses a camera or gallery image file to a lightweight JPEG data URL (~60-90 KB)
 * so it syncs smoothly to Firebase Firestore across all devices.
 */
export function compressImageFile(file: File, maxDim = 800, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no soportado.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
