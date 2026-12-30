import { mkdir, writeFile, rename, access } from 'node:fs/promises'
import { join, basename } from 'node:path'

const revision = '6b7c523703ae26e39be4b03774966f8571c7f523'
const directory = '.models'
await mkdir(directory, { recursive: true })
for (const file of [
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/text_model_quantized.onnx',
  'onnx/vision_model_quantized.onnx',
]) {
  const target = join(directory, basename(file))
  try {
    await access(target)
    continue
  } catch {}
  console.log('Downloading ' + file)
  const result = await fetch(
    'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/' + revision + '/' + file,
    { signal: AbortSignal.timeout(300000) },
  )
  if (!result.ok) throw new Error('Model download returned ' + result.status)
  await writeFile(target + '.part', result.body)
  await rename(target + '.part', target)
}
console.log('Local CLIP screening is ready.')
