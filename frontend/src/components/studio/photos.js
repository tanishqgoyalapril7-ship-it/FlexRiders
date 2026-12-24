/** Phone photos are 3-8 MB; the studio stores a resized JPEG (sharp enough on any screen, fast to load). */
export async function resizeJpeg(file, maxSide = 2000, quality = 0.88) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error(`${file.name} isn't a photo this browser can read (use JPG or PNG).`));
      i.src = url;
    });
    const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * s);
    canvas.height = Math.round(img.naturalHeight * s);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Loads a studio photo URL (signed link, or admin-only API route in local development). */
export async function loadPhoto(url, needsAuth, getObjectUrl) {
  const src = needsAuth ? await getObjectUrl(url) : url;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The photo couldn't be loaded."));
    img.src = src;
  });
}
