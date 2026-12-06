const express = require('express');
const multer = require('multer');
const fs = require('fs');
const pdfParseModule = require('pdf-parse');
const { generateStudyResponse } = require('../services/aiService');

const router = express.Router();
const upload = multer({ dest: 'uploads/' });

// Store uploaded notes text per session in memory
const sessionNotesStore = {};

async function extractTextFromPdf(dataBuffer) {
  // Support both pdf-parse v1 (function) and v2+ (PDFParse class)
  if (typeof pdfParseModule === 'function') {
    const data = await pdfParseModule(dataBuffer);
    return data.text || '';
  }
  if (pdfParseModule && typeof pdfParseModule.PDFParse === 'function') {
    const parser = new pdfParseModule.PDFParse({ data: dataBuffer });
    const result = await parser.getText();
    await parser.destroy?.();
    return result.text || '';
  }
  throw new Error('pdf-parse module format not recognized');
}

router.post('/upload', upload.single('notesFile'), async (req, res) => {
  try {
    const sessionId = req.body.sessionId || req.query.sessionId;
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    let extractedText = '';
    const isPdf =
      req.file.mimetype === 'application/pdf' ||
      req.file.originalname.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      const dataBuffer = fs.readFileSync(req.file.path);
      extractedText = await extractTextFromPdf(dataBuffer);
    } else {
      extractedText = fs.readFileSync(req.file.path, 'utf-8');
    }

    // Clean up temp file
    if (fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    if (!extractedText || !extractedText.trim()) {
      return res.status(400).json({
        error: 'Is PDF se text nahi nikal paya (shayad scanned image PDF hai).',
      });
    }

    if (sessionId) {
      sessionNotesStore[sessionId] = extractedText;
    }

    console.log(`✅ PDF parsed for ${sessionId}: ${extractedText.length} chars`);
    res.json({
      success: true,
      fileName: req.file.originalname,
      charCount: extractedText.length,
    });
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    console.error('Upload error:', err);
    res.status(500).json({ error: err.message || 'Failed to process notes file' });
  }
});

router.post('/chat', async (req, res) => {
  try {
    const { sessionId, prompt, action, hasNotes } = req.body;
    const savedNotes = sessionId ? sessionNotesStore[sessionId] : '';
    const notesText = hasNotes && savedNotes ? savedNotes : '';

    if (hasNotes && !notesText) {
      return res.status(400).json({
        error: 'Uploaded PDF ka text server memory mein nahi mila. Kripya PDF dubara upload karein.',
      });
    }

    const result = await generateStudyResponse({
      prompt,
      action,
      notesText,
    });

    res.json(result);
  } catch (err) {
    console.error('Chat AI error:', err);
    res.status(500).json({ error: err.message || 'AI request failed' });
  }
});

module.exports = router;