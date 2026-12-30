import { existsSync, readFileSync } from 'node:fs'
import sharp from 'sharp'

const modelFile = (name) => '.models/' + name + '_model_quantized.onnx'
export const visionReady = () => ['text', 'vision'].every((name) => existsSync(modelFile(name)))
const prompts = {
  Roads: ['a pothole in a damaged asphalt road', 'a broken, cracked sidewalk or street'],
  Lighting: ['a streetlight on a pole outdoors', 'a broken street lamp at night'],
  Waste: [
    'an overflowing trash bin and bags of garbage',
    'litter and garbage dumped on the roadside',
  ],
  Drainage: [
    'a clogged storm drain grate blocked with leaves',
    'a flooded street with a blocked gutter',
  ],
  Water: ['water leaking from a broken water supply pipe', 'a leaking tap spraying water'],
  Other: [
    'a park bench, a street sign or other street furniture',
    'a normal street without any damage',
    'an unrelated photograph indoors',
    'a document or screenshot',
    'a portrait of a person',
  ],
}
const normalize = (vector) => {
  const norm = Math.hypot(...vector) || 1
  return Array.from(vector, (x) => x / norm)
}
export function cosine(a, b) {
  return a.reduce((sum, v, i) => sum + v * b[i], 0)
}
let loaded
async function load() {
  const { default: ort } = await import('onnxruntime-node')
  const { Tokenizer } = await import('@huggingface/tokenizers')
  const json = (f) => JSON.parse(readFileSync('.models/' + f + '.json', 'utf8'))
  const tokenizer = new Tokenizer(json('tokenizer'), json('tokenizer_config'))
  const options = { intraOpNumThreads: 2, interOpNumThreads: 1 }
  const text = await ort.InferenceSession.create(modelFile('text'), options)
  const labels = []
  try {
    for (const [category, items] of Object.entries(prompts)) {
      for (const prompt of items) {
        const { ids } = tokenizer.encode('a photo of ' + prompt)
        const result = await text.run({
          input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        })
        labels.push({ category, vector: normalize(result.text_embeds.data) })
      }
    }
  } finally {
    await text.release()
  }
  const vision = await ort.InferenceSession.create(modelFile('vision'), options)
  return { ort, vision, labels }
}
export async function screenPhoto(image) {
  loaded ??= load().catch((error) => {
    loaded = null
    throw error
  })
  const { ort, vision, labels } = await loaded
  const width = 224,
    area = width * width
  const rgb = await sharp(image)
    .removeAlpha()
    .toColourspace('srgb')
    .resize(width, width, { fit: 'cover', kernel: 'cubic' })
    .raw()
    .toBuffer()
  const pixels = new Float32Array(area * 3)
  const mean = [0.48145466, 0.4578275, 0.40821073],
    std = [0.26862954, 0.26130258, 0.27577711]
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < area; i++) pixels[area * k + i] = (rgb[i * 3 + k] / 255 - mean[k]) / std[k]
  const result = await vision.run({
    pixel_values: new ort.Tensor('float32', pixels, [1, 3, width, width]),
  })
  const vector = normalize(result.image_embeds.data)
  const best = labels
    .map((l) => ({ category: l.category, similarity: cosine(l.vector, vector) }))
    .sort((a, b) => b.similarity - a.similarity)[0]
  return { vector, category: best.category }
}
