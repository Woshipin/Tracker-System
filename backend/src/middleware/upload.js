/**
 * 文件说明：收据与收入单据内存上传安全中间件（含扩展名白名单、MIME 校验、文件名清理与二进制魔数签名真实内容校验）
 */

const path = require('path');
const multer = require('multer');

// 1. 允许上传的 MIME 类型与文件扩展名白名单
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.pdf']);

// 2. 清理原始文件名，防止路径穿越或特殊控制字符
function sanitizeFilename(originalName = 'receipt') {
  const base = path.basename(String(originalName || 'receipt')).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'receipt.bin';
}

// 3. 检测文件二进制头部魔数（Magic Bytes），彻底拦截将 HTML/脚本/可执行文件伪装成图片或 PDF 的攻击
function hasValidFileMagicSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return false;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return true;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return true;
  }

  // PDF: %PDF- (25 50 44 46 2D)
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return true;
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
    buffer.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }

  // HEIC / HEIF ISO Base Media Box: ....ftyp(heic|heix|hevc|mif1|msf1)
  if (buffer.length >= 12 && buffer.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.slice(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif'].includes(brand)) {
      return true;
    }
  }

  return false;
}

// 4. Multer 内存上传实例（限制单文件最大 8 MB，绝不落地可执行临时文件）
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024, // 8 MB
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    file.originalname = sanitizeFilename(file.originalname);
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) || (ext && !ALLOWED_EXTENSIONS.has(ext))) {
      const err = new Error('Unsupported File Format. Please Upload JPG, PNG, WebP, HEIC, Or PDF.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

// 5. 上传后真实二进制内容校验中间件（在扣减 AI 配额前执行）
function validateUploadedFileContent(req, res, next) {
  if (!req.file) {
    return next();
  }
  if (!hasValidFileMagicSignature(req.file.buffer)) {
    return res.status(400).json({
      error: 'Invalid Or Corrupted File Content. Uploaded File Signature Does Not Match JPG, PNG, WebP, HEIC, Or PDF.',
    });
  }
  return next();
}

// 6. 语音录制音频内存上传实例（支持任何浏览器录音格式 webm/mp4/ogg/wav/m4a，最大 10 MB）
const ALLOWED_AUDIO_MIME_PREFIXES = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'video/webm',
];

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    file.originalname = sanitizeFilename(file.originalname || 'voice.webm');
    const baseMime = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_MIME_PREFIXES.includes(baseMime)) {
      const err = new Error('Unsupported Audio Format. Please Record Using Microphone (WebM, MP4, OGG, WAV).');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

upload.audio = audioUpload;
upload.validateUploadedFileContent = validateUploadedFileContent;
upload.hasValidFileMagicSignature = hasValidFileMagicSignature;
upload.sanitizeFilename = sanitizeFilename;

module.exports = upload;
