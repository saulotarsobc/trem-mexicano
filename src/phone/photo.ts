// Keep one bounded canvas and the compressed JPEG, never an extra RGBA snapshot.
export function drawPhoto(canvas: HTMLCanvasElement, source: CanvasImageSource, width: number, height: number) {
  if (!width || !height) throw new Error('Foto sem dimensões')
  const scale = Math.min(1, 1280 / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
}

export async function loadPhoto(file: Blob, canvas: HTMLCanvasElement) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  image.decoding = 'async'
  try {
    // Read the oriented dimensions without explicitly requesting a full decode.
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = reject
      image.src = url
    })
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (Math.max(width, height) <= 1280) {
      drawPhoto(canvas, image, width, height)
      return
    }
    const scale = 1280 / Math.max(width, height)
    image.removeAttribute('src')
    const reduced = await createImageBitmap(file, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'medium',
      imageOrientation: 'from-image',
    })
    try {
      drawPhoto(canvas, reduced, reduced.width, reduced.height)
    } finally {
      reduced.close()
    }
  } finally {
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

export function compressPhoto(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob)
    else reject(new Error('Foto indisponível'))
  }, 'image/jpeg', 0.94))
}
