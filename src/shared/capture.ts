import { scoreTiles, type Detection } from './vision'

export function paintCapture(context: CanvasRenderingContext2D, frame: ImageData, detection: Detection, contrast: boolean) {
  const view = contrast ? new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height) : frame
  if (contrast) {
    for (let i = 0; i < view.data.length; i += 4) {
      const minChannel = Math.min(view.data[i], view.data[i + 1], view.data[i + 2])
      const shade = (minChannel - 55) * 1.65
      view.data[i] = view.data[i + 1] = view.data[i + 2] = shade
    }
  }
  context.putImageData(view, 0, 0)
  return paintMarks(context, detection)
}

export function paintMarks(context: CanvasRenderingContext2D, detection: Detection) {
  const frame = context.canvas
  context.fillStyle = 'rgba(63, 239, 116, 0.48)'
  for (const { x, y, radius } of detection.pips) {
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
  }
  context.save()
  context.lineJoin = 'round'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const scores = scoreTiles(detection)
  for (const { corners, center, total, uncertain } of scores) {
    const color = uncertain ? '#ffcf52' : '#57ef99'
    const [a, , , d] = corners
    const size = Math.min(Math.hypot(a.x - d.x, a.y - d.y) * 0.29, Math.max(16, frame.width * 0.038))
    context.beginPath()
    context.moveTo(a.x, a.y)
    for (const corner of corners.slice(1)) context.lineTo(corner.x, corner.y)
    context.closePath()
    const thickness = Math.max(1.5, frame.width / 400)
    context.lineWidth = thickness * 1.8
    context.strokeStyle = '#102e25'
    context.stroke()
    context.lineWidth = thickness
    context.strokeStyle = color
    context.stroke()

    context.beginPath()
    context.arc(center.x, center.y, size * 0.79, 0, Math.PI * 2)
    context.fillStyle = '#102e25'
    context.fill()
    context.stroke()
    context.font = `bold ${size}px "Segoe UI", sans-serif`
    context.fillStyle = color
    context.fillText(String(total), center.x, center.y + size * 0.05)
  }
  context.restore()
  return scores
}

export function describeCapture(scores: ReturnType<typeof scoreTiles>, count: number) {
  const points = `${count} ${count === 1 ? 'ponto' : 'pontos'}`
  if (!scores.length) return `${points} na imagem. Confira as marcações antes de aplicar.`
  const extra = count - scores.reduce((sum, tile) => sum + tile.total, 0)
  const review = scores.some(tile => tile.uncertain) ? ' Confira as peças em amarelo.' : ''
  const outside = extra ? ` Marcas fora dos contornos incluídas no total: ${extra}.` : ''
  return `${points} no total. ${scores.length} ${scores.length === 1 ? 'peça identificada' : 'peças identificadas'}.${review}${outside}`
}
