import ffmpeg from 'ffmpeg-static'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const execute = promisify(execFile)
const invalid = () =>
  Object.assign(new Error('Choose a playable MP4, MOV or WebM video up to 40 MB.'), { http: 400 })
let active = 0
export async function prepareClip(bytes, scan = false) {
  // Restrict demuxers to normal camera files. Discard all audio, subtitles,
  // embedded metadata and chapters, and never retain the original upload.
  const format =
    bytes.subarray(4, 8).toString() === 'ftyp'
      ? 'mov'
      : bytes.subarray(0, 4).toString('hex') === '1a45dfa3'
        ? 'matroska'
        : null
  if (!format) throw invalid()
  if (active >= 2)
    throw Object.assign(new Error('Video processing is busy. Try again shortly.'), { http: 429 })
  const dir = await mkdtemp(join(tmpdir(), 'civiclens-clip-'))
  active++
  try {
    const source = join(dir, 'upload'),
      target = join(dir, 'clip.mp4'),
      poster = join(dir, 'frame.jpg')
    await writeFile(source, bytes, { mode: 0o600 })
    const common = [
      '-nostdin',
      '-loglevel',
      'error',
      '-protocol_whitelist',
      'file',
      '-threads',
      '2',
    ]
    const options = { windowsHide: true, timeout: 35000, maxBuffer: 1024 * 1024 }
    const { stdout } = await execute(
      ffmpeg,
      [
        ...common,
        '-f',
        format,
        '-i',
        source,
        '-map',
        '0:v:0',
        '-t',
        '30',
        '-map_metadata',
        '-1',
        '-map_chapters',
        '-1',
        '-an',
        '-sn',
        '-dn',
        '-vf',
        'fps=20,scale=w=min(960\\,iw):h=min(960\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1',
        '-vcodec',
        'libx264',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'veryfast',
        '-crf',
        '25',
        '-maxrate',
        '2200k',
        '-bufsize',
        '4400k',
        '-movflags',
        '+faststart',
        '-progress',
        'pipe:1',
        target,
      ],
      options,
    )
    // The saved clip is constant 20 fps. Read its frame count and extract
    // exact whole-second frames from this same timeline for review and playback.
    const count = Number([...stdout.matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1])
    if (!count || count > 600) throw invalid()
    const output = scan ? join(dir, 'frame-%02d.jpg') : poster
    const mode = scan
      ? [
          '-vf',
          'select=not(mod(n\\,20)),scale=384:384:force_original_aspect_ratio=decrease',
          '-fps_mode',
          'vfr',
          '-frames:v',
          '30',
        ]
      : ['-frames:v', '1']
    await execute(ffmpeg, [...common, '-i', target, ...mode, '-q:v', '3', output], options)
    const frames = await Promise.all(
      (await readdir(dir))
        .filter((name) => name.endsWith('.jpg'))
        .sort()
        .map((name) => readFile(join(dir, name))),
    )
    const video = await readFile(target)
    if (!video.length || !frames[0]?.length) throw invalid()
    return { video, frame: frames[0], frames, duration: count / 20 }
  } catch {
    throw invalid()
  } finally {
    active--
    await rm(dir, { force: true, recursive: true })
  }
}
