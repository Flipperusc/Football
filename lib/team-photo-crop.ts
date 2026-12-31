export type PhotoCrop = { left: number; top: number; width: number; height: number };

export function fullPhoto(image: HTMLImageElement): PhotoCrop {
  return { left: 0, top: 0, width: image.naturalWidth, height: image.naturalHeight };
}

export function clamp(value: number, max: number) {
  return Math.min(Math.max(value, 0), max);
}

// x and y range from 0 to 1 across the available travel, like CSS object-position.
export function cropPhoto(source: PhotoCrop, ratio: number, zoom = 1, x = 0.5, y = 0.5): PhotoCrop {
  const width = Math.max(1, Math.round(Math.min(source.width, source.height * ratio) / zoom));
  const height = Math.max(1, Math.round(Math.min(source.height, source.width / ratio) / zoom));
  return {
    width, height,
    left: source.left + Math.round((source.width - width) * clamp(x, 1)),
    top: source.top + Math.round((source.height - height) * clamp(y, 1))
  };
}

export function photoPosition(source: PhotoCrop, crop: PhotoCrop) {
  return {
    width: `${100 * source.width / crop.width}%`,
    height: `${100 * source.height / crop.height}%`,
    left: `${-100 * crop.left / crop.width}%`,
    top: `${-100 * crop.top / crop.height}%`
  };
}
