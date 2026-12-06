const { GoogleGenAI } = require('@google/genai');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const BACKUP_MODEL = 'gemini-3.5-flash';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callGeminiWithRetry(contents) {
  const retryDelays = [1500, 3000, 5000]; // 1.5s, 3s, 5s automatic retry
  let lastError;

  // 1. Try PRIMARY_MODEL with automatic retries for temporary 503 spikes
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: PRIMARY_MODEL,
        contents,
      });
      return response.text;
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || '');
      const isTemporaryBusy =
        err?.status === 503 ||
        err?.status === 429 ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand');

      if (isTemporaryBusy && attempt < retryDelays.length) {
        const waitMs = retryDelays[attempt];
        console.warn(`⏳ ${PRIMARY_MODEL} busy (503). Retrying in ${waitMs}ms...`);
        await sleep(waitMs);
        continue;
      }
      break;
    }
  }

  // 2. Fallback to gemini-3.5-flash if lite is still overloaded
  try {
    console.warn(`🔄 Switching to ${BACKUP_MODEL}...`);
    const response = await ai.models.generateContent({
      model: BACKUP_MODEL,
      contents,
    });
    return response.text;
  } catch (backupErr) {
    throw lastError || backupErr;
  }
}

async function generateStudyResponse({ prompt, action, notesText }) {
  const hasNotes = notesText && notesText.trim().length > 0;
  const trimmedNotes = hasNotes ? notesText.slice(0, 25000) : '';

  if (action === 'quiz') {
    const quizPrompt = `You are an exam tutor. Generate 4 multiple-choice questions based on ${
      hasNotes ? `these study notes:\n\n${trimmedNotes}` : `this topic: "${prompt}"`
    }.
Return ONLY a valid JSON array with no markdown or extra text, in this exact format:
[
  {
    "question": "Question text here?",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "answerIndex": 0
  }
]`;

    const rawText = await callGeminiWithRetry(quizPrompt);
    const cleanJson = rawText.replace(/```json|```/gi, '').trim();
    const quizArray = JSON.parse(cleanJson);

    return {
      quiz: quizArray,
      source: hasNotes ? 'Generated from Uploaded Notes' : 'AI Study Quiz',
    };
  }

  let taskInstruction =
    'Answer the student clearly using clean HTML formatting (<p>, <ul>, <li>, <strong>, <code>) without markdown backticks.';

  if (action === 'summary') {
    taskInstruction =
      'Summarize the key concepts, definitions, and exam takeaways into clear HTML bullet points (<ul><li><strong>...</strong>: ...</li></ul>).';
  } else if (action === 'revision') {
    taskInstruction =
      'Create a structured, actionable step-by-step study revision plan with time blocks using clean HTML (<p>, <ul>, <li>, <strong>).';
  }

  const fullPrompt = `${taskInstruction}

${hasNotes ? `STUDENT'S UPLOADED NOTES:\n${trimmedNotes}\n\n` : ''}STUDENT'S REQUEST: ${prompt || 'Summarize my notes.'}`;

  const rawText = await callGeminiWithRetry(fullPrompt);
  const cleanHtml = rawText.replace(/```html|```/gi, '').trim();

  return {
    reply: cleanHtml,
    source: hasNotes ? 'Based on Uploaded Study Notes' : null,
  };
}

module.exports = { generateStudyResponse };