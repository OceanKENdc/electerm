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
 */
const sharp = require('sharp')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const SRC = path.join(ROOT, 'docs', 'screenshot', '应用图标.png')

// 圆角占边长比例（0.22 ≈ iOS app icon 圆角度，"适度大圆角"）
const RADIUS_RATIO = 0.22

// 目标正方形边长（先裁源图到此尺寸，再做圆角，再缩放）
const MASTER_SIZE = 1280

// 各产物尺寸
const PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]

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

  // 构造圆角矩形 mask（白色圆角矩形，区域外透明）
  const maskSvg = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#ffffff"/>
    </svg>`
  )

  // 1. 生成圆角 master（正方形，四角透明）
  const masterDir = path.join(ROOT, 'docs', 'screenshot')
  const masterPath = path.join(masterDir, 'icon-rounded-master.png')
  await sharp(SRC)
    .extract({ left, top, width: size, height: size })
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: 'dest-in' }])
    .png()
    .toFile(masterPath)
  console.log(`[ok] master → ${path.relative(ROOT, masterPath)}`)

  // 用 master 作为缩放源（已经是圆角正方形 + 透明四角）
  const master = sharp(masterPath)

  // 2. build/icons/{N}x{N}.png
  const iconsDir = path.join(ROOT, 'build', 'icons')
  for (const s of PNG_SIZES) {
    const out = path.join(iconsDir, `${s}x${s}.png`)
    await sharp(masterPath)
      .resize(s, s, { fit: 'fill' })
      .png()
      .toFile(out)
    console.log(`[ok] ${s}x${s} → ${path.relative(ROOT, out)}`)
  }

  // 3. src/client/assets/images/*
  const assetsDir = path.join(ROOT, 'src', 'client', 'assets', 'images')

  // teleterm-round-128x128.png（窗口图标）
  await sharp(masterPath).resize(128, 128, { fit: 'fill' }).png()
    .toFile(path.join(assetsDir, 'teleterm-round-128x128.png'))
  console.log('[ok] teleterm-round-128x128.png')

  // teleterm.png（主 logo 512）
  await sharp(masterPath).resize(512, 512, { fit: 'fill' }).png()
    .toFile(path.join(assetsDir, 'teleterm.png'))
  console.log('[ok] teleterm.png')

  // teleterm-tray.png（托盘 16x16）
  await sharp(masterPath).resize(16, 16, { fit: 'fill' }).png()
    .toFile(path.join(assetsDir, 'teleterm-tray.png'))
  console.log('[ok] teleterm-tray.png')

  // teleterm-watermark.png（600x600，整体 alpha 0.15）
  // 先做一个 600 的圆角 PNG，再用 gamma 降低不透明度
  const watermarkSize = 600
  const watermarkRadius = Math.round(watermarkSize * RADIUS_RATIO)
  const watermarkMask = Buffer.from(
    `<svg width="${watermarkSize}" height="${watermarkSize}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${watermarkSize}" height="${watermarkSize}" rx="${watermarkRadius}" ry="${watermarkRadius}" fill="#ffffff"/>
    </svg>`
  )
  // 用一个半透明白色叠加层把整体压暗到 15% 不透明度
  // 做法：先 resize 到 600 圆角，再 composite 一层 rgba(0,0,0,0.85) 用 dest-in 反向？
  // 更简单：用 ensureAlpha 后，通过 modulate 不可控 alpha。
  // 采用方案：生成 600 圆角 PNG，再用 sharp 的 composite 叠一个全黑 85% 层（source-over 会让原图变暗），
  // 但那会改变颜色而非透明度。正确做法是用 raw 像素操作把 alpha 通道乘以 0.15。
  const resizedWatermark = await sharp(masterPath)
    .resize(watermarkSize, watermarkSize, { fit: 'fill' })
    .ensureAlpha()
    .composite([{ input: watermarkMask, blend: 'dest-in' }])
    .raw()
    .toBuffer()
  const channels = 4
  for (let i = 3; i < resizedWatermark.length; i += channels) {
    // 把 alpha 通道乘以 0.15（若原本就透明则保持透明）
    resizedWatermark[i] = Math.round(resizedWatermark[i] * 0.15)
  }
  await sharp(resizedWatermark, {
    raw: { width: watermarkSize, height: watermarkSize, channels }
  })
    .png()
    .toFile(path.join(assetsDir, 'teleterm-watermark.png'))
  console.log('[ok] teleterm-watermark.png')

  // 4. build/icons/icon.ico（用 png-to-ico，从多尺寸 PNG 生成）
  const { default: pngToIco } = require('png-to-ico')
  const icoSizes = [16, 32, 48, 64, 128, 256]
  const pngBuffers = await Promise.all(
    icoSizes.map(async (s) => {
      return sharp(masterPath).resize(s, s, { fit: 'fill' }).png().toBuffer()
    })
  )
  const icoBuffer = await pngToIco(pngBuffers)
  const icoPath = path.join(iconsDir, 'icon.ico')
  fs.writeFileSync(icoPath, icoBuffer)
  console.log(`[ok] icon.ico (${icoBuffer.length} bytes, sizes: ${icoSizes.join(',')})`)

  console.log('\n[done] 全部图标已重新生成（圆角 22%）')
}

main().catch((e) => {
  console.error('[error]', e)
  process.exit(1)
})
