/**
 * File: Multer Memory Upload Middleware for Receipt / Slip / Invoice Images
 */

const multer = require('multer');

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024, // 8 MB
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return cb(new Error('Unsupported File Format. Please Upload JPG, PNG, WebP, Or PDF.'));
    }
    return cb(null, true);
  },
});

module.exports = upload;
