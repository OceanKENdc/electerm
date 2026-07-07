/**
 * 从源图标生成圆角版本的所有尺寸/格式图标。
 *
 * 用法：node build/bin/generate-rounded-icons.cjs
 *
 * 源图：docs/screenshot/应用图标.png（非正方形，带完整背景）
 * 产物：
 *   - build/icons/{16..1024}x{16..1024}.png（Linux 各尺寸）
 *   - build/icons/icon.ico（Windows，含多尺寸）
 *   - src/client/assets/images/teleterm-round-128x128.png（窗口图标）
 *   - src/client/assets/images/teleterm.png（主 logo 512）
 *   - src/client/assets/images/teleterm-watermark.png（半透明水印 600）
 *   - src/client/assets/images/teleterm-tray.png（托盘 16）
 *
 * 圆角策略：先居中裁切到正方形，再用 SVG 圆角矩形 mask（dest-in）
 * 把四角变成透明。圆角半径默认为边长的 22%（接近 iOS squircle）。
 * master 只解码一次缓存为 buffer，所有尺寸从同一 buffer 缩放，避免重复磁盘 I/O。
 */
const sharp = require('sharp')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const SRC = path.join(ROOT, 'docs', 'screenshot', '应用图标.png')

// 圆角占边长比例（0.22 ≈ iOS app icon 圆角度，"适度大圆角"）
const RADIUS_RATIO = 0.22

// 各产物尺寸
const PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]

// 构造圆角矩形 mask（白色圆角矩形，区域外透明）
function roundedMaskSvg (size, radius) {
  return Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#ffffff"/>
    </svg>`
  )
}

async function main () {
  const meta = await sharp(SRC).metadata()
  const w = meta.width
  const h = meta.height
  if (w !== 1324 || h !== 1280) {
    console.warn(`[warn] 源图尺寸为 ${w}x${h}，预期 1324x1280，裁切坐标可能需要调整`)
  }
  // 居中裁切到正方形
  const size = Math.min(w, h)
  const left = Math.floor((w - size) / 2)
  const top = Math.floor((h - size) / 2)
  const radius = Math.round(size * RADIUS_RATIO)
  console.log(`[info] 源图 ${w}x${h} → 裁切 ${size}x${size} (left=${left}, top=${top})，圆角半径 ${radius}px (${(RADIUS_RATIO * 100).toFixed(0)}%)`)

  // 生成圆角 master 到 buffer（只解码一次，后续全部复用，不落盘中间产物）
  const masterBuf = await sharp(SRC)
    .extract({ left, top, width: size, height: size })
    .ensureAlpha()
    .composite([{ input: roundedMaskSvg(size, radius), blend: 'dest-in' }])
    .png()
    .toBuffer()

  const iconsDir = path.join(ROOT, 'build', 'icons')
  const assetsDir = path.join(ROOT, 'src', 'client', 'assets', 'images')

  // 从 master buffer 缩放到指定尺寸并写文件
  const writeResized = async (target, s) => {
    await sharp(masterBuf).resize(s, s, { fit: 'fill' }).png().toFile(target)
  }

  // 1. build/icons/{N}x{N}.png
  for (const s of PNG_SIZES) {
    await writeResized(path.join(iconsDir, `${s}x${s}.png`), s)
    console.log(`[ok] ${s}x${s}`)
  }

  // 2. src/client/assets/images/*
  await writeResized(path.join(assetsDir, 'teleterm-round-128x128.png'), 128)
  console.log('[ok] teleterm-round-128x128.png')
  await writeResized(path.join(assetsDir, 'teleterm.png'), 512)
  console.log('[ok] teleterm.png')
  await writeResized(path.join(assetsDir, 'teleterm-tray.png'), 16)
  console.log('[ok] teleterm-tray.png')

  // 3. teleterm-watermark.png：缩放到 600,再把整体 alpha 乘以 0.15
  //    master 已带圆角 alpha,resize 后保持,故只需降低不透明度,无需再次遮罩
  const watermarkSize = 600
  const watermarkRaw = await sharp(masterBuf)
    .resize(watermarkSize, watermarkSize, { fit: 'fill' })
    .ensureAlpha() // 保证 raw 输出为 RGBA 4 通道,下面按 channels=4 遍历 alpha
    .raw()
    .toBuffer()
  const channels = 4
  for (let i = 3; i < watermarkRaw.length; i += channels) {
    watermarkRaw[i] = Math.round(watermarkRaw[i] * 0.15)
  }
  await sharp(watermarkRaw, {
    raw: { width: watermarkSize, height: watermarkSize, channels }
  })
    .png()
    .toFile(path.join(assetsDir, 'teleterm-watermark.png'))
  console.log('[ok] teleterm-watermark.png')

  // 4. build/icons/icon.ico（png-to-ico,从多尺寸 PNG buffer 生成）
  const { default: pngToIco } = require('png-to-ico')
  const icoSizes = [16, 32, 48, 64, 128, 256]
  const pngBuffers = await Promise.all(
    icoSizes.map((s) => sharp(masterBuf).resize(s, s, { fit: 'fill' }).png().toBuffer())
  )
  const icoBuffer = await pngToIco(pngBuffers)
  fs.writeFileSync(path.join(iconsDir, 'icon.ico'), icoBuffer)
  console.log(`[ok] icon.ico (${icoBuffer.length} bytes, sizes: ${icoSizes.join(',')})`)

  console.log('\n[done] 全部图标已重新生成（圆角 22%）')
}

main().catch((e) => {
  console.error('[error]', e)
  process.exit(1)
})
