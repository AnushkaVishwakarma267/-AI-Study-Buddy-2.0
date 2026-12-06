// ==================== APP STATE & VAULTS ====================
const state = {
  activeView: 'chat',
  sessionId: 'sess_' + Math.random().toString(36).substring(2, 9),
  uploadedNotesName: null,
  sessions: JSON.parse(localStorage.getItem('studybuddy_sessions') || '[]'),
  quizVault: JSON.parse(localStorage.getItem('studybuddy_quizzes') || JSON.stringify([
    {
      id: 'q_sample_1',
      title: 'Node.js & Express Basics',
      source: 'Sample Deck',
      score: '2 / 2',
      date: 'Today',
      questions: [
        { question: 'Where should API keys be stored safely?', options: ['Frontend JS', '.env file', 'HTML meta tag'], answerIndex: 1 },
        { question: 'Which middleware handles PDF uploads in Express?', options: ['multer', 'cors', 'dotenv'], answerIndex: 0 }
      ]
    }
  ])),
  notesVault: JSON.parse(localStorage.getItem('studybuddy_notes') || JSON.stringify([
    {
      id: 'n_sample_1',
      fileName: 'Express_Architecture.pdf',
      date: 'Today',
      summary: 'Express separates routing (routes/) from AI logic (services/) for clean, scalable backend design.'
    }
  ])),
  revisionPlans: JSON.parse(localStorage.getItem('studybuddy_revisions') || JSON.stringify([
    {
      id: 'r_sample_1',
      title: 'Backend 3-Day Sprint',
      tasks: [
        { text: 'Day 1: Setup Express server & static public folder', done: true },
        { text: 'Day 2: Connect multer + pdf-parse for PDF notes', done: false },
        { text: 'Day 3: Connect Gemini API for live AI responses', done: false }
      ]
    }
  ]))
};

// ==================== DOM ELEMENTS ====================
const sidebar = document.getElementById('sidebar');
const toggleSidebarBtn = document.getElementById('toggleSidebarBtn');
const recentsRailBtn = document.getElementById('recentsRailBtn');
const newSessionBtn = document.getElementById('newSessionBtn');
const navItems = document.querySelectorAll('.nav-item[data-view]');
const workspaceViews = document.querySelectorAll('.workspace-view');
const activeViewPill = document.getElementById('activeViewPill');
const sessionIdDisplay = document.getElementById('sessionIdDisplay');
const historyList = document.getElementById('historyList');

const chatFeed = document.getElementById('chatFeed');
const welcomeScreen = document.getElementById('welcomeScreen');
const messagesContainer = document.getElementById('messagesContainer');
const studyPromptInput = document.getElementById('studyPromptInput');
const notesFileInput = document.getElementById('notesFileInput');
const attachmentsBar = document.getElementById('attachmentsBar');
const sendStudyBtn = document.getElementById('sendStudyBtn');

const plusMenuBtn = document.getElementById('plusMenuBtn');
const plusPopover = document.getElementById('plusPopover');

// ==================== SIDEBAR EXPAND / COLLAPSE ====================
toggleSidebarBtn.addEventListener('click', () => {
  sidebar.classList.toggle('expanded');
});

recentsRailBtn.addEventListener('click', () => {
  sidebar.classList.add('expanded');
});

const viewMeta = {
  chat: { icon: 'fa-comment-dots', label: 'Study Chat' },
  quizzes: { icon: 'fa-trophy', label: 'Tests & Quizzes' },
  notes: { icon: 'fa-file-pdf', label: 'PDFs & Notes' },
  revision: { icon: 'fa-calendar-check', label: 'Revision Plan' }
};

function switchView(viewName) {
  state.activeView = viewName;
  navItems.forEach(btn => btn.classList.toggle('active', btn.dataset.view === viewName));
  workspaceViews.forEach(sec => sec.classList.toggle('active', sec.id === `view-${viewName}`));

  const meta = viewMeta[viewName];
  activeViewPill.innerHTML = `<i class="fa-solid ${meta.icon}"></i><span>${meta.label}</span>`;

  if (viewName === 'quizzes') renderQuizVault();
  if (viewName === 'notes') renderNotesVault();
  if (viewName === 'revision') renderRevisionVault();
}

navItems.forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

// ==================== PLUS (+) POPOVER MENU ====================
plusMenuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  plusMenuBtn.classList.toggle('active');
  plusPopover.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (!plusPopover.contains(e.target) && e.target !== plusMenuBtn) {
    plusMenuBtn.classList.remove('active');
    plusPopover.classList.remove('open');
  }
});

// ==================== FILE UPLOAD ====================
notesFileInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  plusMenuBtn.classList.remove('active');
  plusPopover.classList.remove('open');

  attachmentsBar.style.display = 'flex';
  attachmentsBar.innerHTML = `
    <div class="file-pill">
      <i class="fa-solid fa-spinner fa-spin"></i>
      <span>Uploading ${escapeHTML(file.name)}...</span>
    </div>
  `;

  const formData = new FormData();
  formData.append('sessionId', state.sessionId); // sessionId pehle append karein
  formData.append('notesFile', file);

  try {
    const res = await fetch(`/api/study/upload?sessionId=${encodeURIComponent(state.sessionId)}`, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'PDF upload failed');
    }

    markBackendLive();
    state.uploadedNotesName = file.name;

    attachmentsBar.innerHTML = `
      <div class="file-pill">
        <i class="fa-solid fa-circle-check" style="color:#4ade80;"></i>
        <span>${escapeHTML(file.name)} (Ready)</span>
        <button type="button" id="removeFileBtn" title="Remove file"><i class="fa-solid fa-xmark"></i></button>
      </div>
    `;

    document.getElementById('removeFileBtn').addEventListener('click', () => {
      state.uploadedNotesName = null;
      notesFileInput.value = '';
      attachmentsBar.style.display = 'none';
    });
  } catch (err) {
    state.uploadedNotesName = null;
    notesFileInput.value = '';
    attachmentsBar.innerHTML = `
      <div class="file-pill" style="border-color:#ef4444; color:#fca5a5;">
        <i class="fa-solid fa-triangle-exclamation"></i>
        <span>${escapeHTML(err.message)}</span>
        <button type="button" onclick="attachmentsBar.style.display='none'"><i class="fa-solid fa-xmark"></i></button>
      </div>
    `;
  }
});

// ==================== STUDY CHAT & ACTIONS ====================
async function handleStudyRequest(promptText, actionType = 'chat') {
  const text = promptText.trim();
  if (!text && !state.uploadedNotesName) return;

  plusMenuBtn.classList.remove('active');
  plusPopover.classList.remove('open');
  welcomeScreen.style.display = 'none';
  chatFeed.classList.add('has-messages');

  const actionLabels = {
    summary: `📄 Summarize Notes${state.uploadedNotesName ? ` (${state.uploadedNotesName})` : ''}`,
    quiz: `📝 Generate MCQ Test${state.uploadedNotesName ? ` (${state.uploadedNotesName})` : ''}`,
    revision: `📅 Create Revision Plan${state.uploadedNotesName ? ` (${state.uploadedNotesName})` : ''}`
  };

  const userDisplayMsg =
    actionType !== 'chat'
      ? (text ? `${actionLabels[actionType]}: ${text}` : actionLabels[actionType])
      : (text || `Uploaded ${state.uploadedNotesName}`);

  appendUserMessage(userDisplayMsg);
  studyPromptInput.value = '';
  studyPromptInput.style.height = 'auto';

  saveSessionTitle(text || state.uploadedNotesName || actionLabels[actionType]);
  const loaderId = appendTypingLoader();

  try {
    const response = await fetch('/api/study/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: state.sessionId,
        prompt: text,
        action: actionType,
        hasNotes: Boolean(state.uploadedNotesName)
      })
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Server returned ${response.status}`);

    markBackendLive();
    removeLoader(loaderId);

    if (data.quiz) {
      saveQuizToVault(text || state.uploadedNotesName || 'Generated Test', data.source, data.quiz);
      appendQuizMessage(data.quiz, data.source);
    } else {
      if (actionType === 'summary') {
        saveNoteToVault(state.uploadedNotesName || 'Notes Summary', data.reply);
      }
      appendAIMessage(data.reply, data.source, actionType);
    }
  } catch (err) {
    removeLoader(loaderId);
    appendAIMessage(
      `<strong>Error:</strong> <code>${escapeHTML(err.message)}</code>`
    );
  }
}

sendStudyBtn.addEventListener('click', () => handleStudyRequest(studyPromptInput.value, 'chat'));
studyPromptInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleStudyRequest(studyPromptInput.value, 'chat');
  }
});

document.querySelectorAll('.quick-action').forEach(btn => {
  btn.addEventListener('click', () => {
    const action = btn.dataset.action;
    const typedText = studyPromptInput.value.trim();

    plusMenuBtn.classList.remove('active');
    plusPopover.classList.remove('open');

    // Agar na PDF uploaded hai aur na topic likha hai, toh prompt focus karke hint dein
    if (!state.uploadedNotesName && !typedText) {
      const placeholders = {
        summary: 'Kis topic ko summarize karna hai likhein (ya pehle + se PDF upload karein)...',
        quiz: 'Kis topic par MCQ Test chahiye likhein (ya pehle + se PDF upload karein)...',
        revision: 'Kis chapter/exam ka Revision Plan chahiye likhein (ya pehle + se PDF upload karein)...'
      };
      studyPromptInput.placeholder = placeholders[action];
      studyPromptInput.focus();
      return;
    }

    handleStudyRequest(typedText, action);
  });
});
// ==================== UI RENDERERS ====================
function appendUserMessage(text) {
  const row = document.createElement('div');
  row.className = 'msg-row user';
  row.innerHTML = `<div class="msg-bubble">${escapeHTML(text)}</div>`;
  messagesContainer.appendChild(row);
  scrollToBottom();
}

function appendAIMessage(htmlContent, sourceText = null, actionType = null) {
  const row = document.createElement('div');
  row.className = 'msg-row ai';
  const sourceBadge = sourceText
    ? `<div class="sources-badge"><i class="fa-solid fa-book-bookmark"></i> ${escapeHTML(sourceText)}</div>`
    : '';

  let deepLink = '';
  if (actionType === 'summary') {
    deepLink = `<div style="margin-top:0.75rem;"><button class="deep-link-btn" onclick="switchView('notes')">Open PDFs & Notes →</button></div>`;
  } else if (actionType === 'revision') {
    deepLink = `<div style="margin-top:0.75rem;"><button class="deep-link-btn" onclick="switchView('revision')">Open Revision Plan →</button></div>`;
  }

  row.innerHTML = `
    <div class="msg-avatar"><i class="fa-solid fa-comment-dots"></i></div>
    <div class="msg-bubble">
      ${sourceBadge}
      <div>${htmlContent}</div>
      ${deepLink}
    </div>
  `;
  messagesContainer.appendChild(row);
  scrollToBottom();
}

function appendQuizMessage(questions, sourceText = null) {
  const row = document.createElement('div');
  row.className = 'msg-row ai';
  const quizId = 'quiz_' + Date.now();
  const sourceBadge = sourceText
    ? `<div class="sources-badge"><i class="fa-solid fa-book-bookmark"></i> ${escapeHTML(sourceText)}</div>`
    : '';

  const questionsHTML = questions.map((q, qIdx) => `
    <div class="quiz-question-card" data-ans="${q.answerIndex}">
      <h4>Q${qIdx + 1}. ${escapeHTML(q.question)}</h4>
      <div class="quiz-options">
        ${q.options.map((opt, oIdx) => `
          <label class="quiz-option" data-oidx="${oIdx}">
            <input type="radio" name="${quizId}_q${qIdx}" value="${oIdx}" />
            <span>${escapeHTML(opt)}</span>
          </label>
        `).join('')}
      </div>
    </div>
  `).join('');

  row.innerHTML = `
    <div class="msg-avatar"><i class="fa-solid fa-comment-dots"></i></div>
    <div class="msg-bubble">
      ${sourceBadge}
      <div class="quiz-wrapper" id="${quizId}">
        ${questionsHTML}
        <div class="quiz-footer-actions">
          <button class="submit-quiz-btn" type="button">Submit Test</button>
          <button class="deep-link-btn" type="button" onclick="switchView('quizzes')">All Tests →</button>
        </div>
      </div>
    </div>
  `;

  messagesContainer.appendChild(row);

  const wrapper = document.getElementById(quizId);
  const submitBtn = wrapper.querySelector('.submit-quiz-btn');

  submitBtn.addEventListener('click', () => {
    let score = 0;
    const cards = wrapper.querySelectorAll('.quiz-question-card');

    cards.forEach(card => {
      const correctIdx = Number(card.dataset.ans);
      const selected = card.querySelector('input:checked');
      const options = card.querySelectorAll('.quiz-option');

      options.forEach(opt => {
        const idx = Number(opt.dataset.oidx);
        if (idx === correctIdx) opt.classList.add('correct');
        if (selected && Number(selected.value) === idx && idx !== correctIdx) opt.classList.add('wrong');
        opt.querySelector('input').disabled = true;
      });

      if (selected && Number(selected.value) === correctIdx) score++;
    });

    if (state.quizVault.length > 0) {
      state.quizVault[0].score = `${score} / ${questions.length}`;
      localStorage.setItem('studybuddy_quizzes', JSON.stringify(state.quizVault));
    }

    submitBtn.remove();
    const banner = document.createElement('div');
    banner.className = 'quiz-score-banner';
    banner.innerHTML = `<i class="fa-solid fa-trophy"></i> Score: ${score} / ${questions.length}`;
    wrapper.prepend(banner);
  });

  scrollToBottom();
}

// ==================== VAULT STORAGE & RENDERERS ====================
function saveQuizToVault(title, source, questions) {
  state.quizVault.unshift({
    id: 'q_' + Date.now(),
    title: title.slice(0, 40),
    source: source || 'Study Chat',
    score: 'Pending',
    date: new Date().toLocaleDateString(),
    questions
  });
  localStorage.setItem('studybuddy_quizzes', JSON.stringify(state.quizVault));
  updateVaultBadges();
}

function saveNoteToVault(fileName, summaryText) {
  state.notesVault.unshift({
    id: 'n_' + Date.now(),
    fileName,
    date: new Date().toLocaleDateString(),
    summary: summaryText.replace(/<[^>]*>/g, '').slice(0, 150) + '...'
  });
  localStorage.setItem('studybuddy_notes', JSON.stringify(state.notesVault));
  updateVaultBadges();
}

function saveRevisionPlan(title, tasks) {
  state.revisionPlans.unshift({
    id: 'r_' + Date.now(),
    title: title.slice(0, 38),
    tasks
  });
  localStorage.setItem('studybuddy_revisions', JSON.stringify(state.revisionPlans));
}

function renderQuizVault() {
  document.getElementById('quizVaultGrid').innerHTML = state.quizVault.map((q, idx) => `
    <div class="vault-card">
      <div>
        <div class="vault-card-top">
          <span>${escapeHTML(q.date)}</span>
          <span class="score-tag">${escapeHTML(q.score)}</span>
        </div>
        <h3 style="margin-top:0.55rem;">${escapeHTML(q.title)}</h3>
        <p>${q.questions.length} Questions • ${escapeHTML(q.source)}</p>
      </div>
      <button class="deep-link-btn" onclick="retakeQuiz(${idx})">
        <i class="fa-solid fa-rotate-right"></i> Retake Test
      </button>
    </div>
  `).join('');
}

window.retakeQuiz = function(idx) {
  const quiz = state.quizVault[idx];
  switchView('chat');
  welcomeScreen.style.display = 'none';
  chatFeed.classList.add('has-messages');
  appendQuizMessage(quiz.questions, `Retaking: ${quiz.title}`);
};

function renderNotesVault() {
  document.getElementById('notesVaultGrid').innerHTML = state.notesVault.map(n => `
    <div class="vault-card">
      <div>
        <div class="vault-card-top">
          <span><i class="fa-solid fa-file-pdf"></i> ${escapeHTML(n.date)}</span>
        </div>
        <h3 style="margin-top:0.55rem;">${escapeHTML(n.fileName)}</h3>
        <p>${escapeHTML(n.summary)}</p>
      </div>
      <button class="deep-link-btn" onclick="switchView('chat')">Ask Questions →</button>
    </div>
  `).join('');
}

function renderRevisionVault() {
  document.getElementById('revisionVaultGrid').innerHTML = state.revisionPlans.map((plan, pIdx) => `
    <div class="vault-card">
      <div>
        <div class="vault-card-top"><span>Study Checklist</span></div>
        <h3 style="margin-top:0.45rem;">${escapeHTML(plan.title)}</h3>
        <div style="margin-top:0.6rem;">
          ${plan.tasks.map((t, tIdx) => `
            <label class="checklist-item">
              <input type="checkbox" ${t.done ? 'checked' : ''} onchange="toggleRevisionTask(${pIdx}, ${tIdx})" />
              <span>${escapeHTML(t.text)}</span>
            </label>
          `).join('')}
        </div>
      </div>
    </div>
  `).join('');
}

window.toggleRevisionTask = function(pIdx, tIdx) {
  state.revisionPlans[pIdx].tasks[tIdx].done = !state.revisionPlans[pIdx].tasks[tIdx].done;
  localStorage.setItem('studybuddy_revisions', JSON.stringify(state.revisionPlans));
};

// ==================== HELPERS ====================
function appendTypingLoader() {
  const id = 'loader_' + Date.now();
  const row = document.createElement('div');
  row.className = 'msg-row ai';
  row.id = id;
  row.innerHTML = `
    <div class="msg-avatar"><i class="fa-solid fa-comment-dots"></i></div>
    <div class="msg-bubble"><div class="typing-dots"><span></span><span></span><span></span></div></div>
  `;
  messagesContainer.appendChild(row);
  scrollToBottom();
  return id;
}

function removeLoader(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

function saveSessionTitle(title) {
  if (!state.sessions.find(s => s.id === state.sessionId)) {
    state.sessions.unshift({ id: state.sessionId, title: title.slice(0, 28) });
    localStorage.setItem('studybuddy_sessions', JSON.stringify(state.sessions.slice(0, 15)));
    renderHistory();
  }
}

function renderHistory() {
  sessionIdDisplay.textContent = state.sessionId;
  historyList.innerHTML = state.sessions.length
    ? state.sessions.map(s => `
        <div class="history-item ${s.id === state.sessionId ? 'active' : ''}">
          <i class="fa-regular fa-message"></i>
          <span>${escapeHTML(s.title)}</span>
        </div>
      `).join('')
    : `<div style="font-size:0.75rem; color:var(--text-dim); padding:0.4rem;">No recent chats</div>`;
}

function updateVaultBadges() {
  document.getElementById('quizCountLabel').textContent = `${state.quizVault.length} saved tests`;
  document.getElementById('notesCountLabel').textContent = `${state.notesVault.length} uploaded files`;
}

newSessionBtn.addEventListener('click', () => {
  state.sessionId = 'sess_' + Math.random().toString(36).substring(2, 9);
  state.uploadedNotesName = null;
  attachmentsBar.style.display = 'none';
  messagesContainer.innerHTML = '';
  welcomeScreen.style.display = 'block';
  chatFeed.classList.remove('has-messages');
  switchView('chat');
  renderHistory();
});

function markBackendLive() {
  const badge = document.getElementById('backendStatus');
  badge.classList.add('live');
  badge.innerHTML = `<span class="chip-dot"></span> Live AI Connected`;
}

function scrollToBottom() {
  chatFeed.scrollTop = chatFeed.scrollHeight;
}

function escapeHTML(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

studyPromptInput.addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = this.scrollHeight + 'px';
});

renderHistory();
updateVaultBadges();

// ==================== GMAIL & GOOGLE AUTHENTICATION ====================
let currentAuthMode = 'login';
let pendingOtpEmail = '';
let loggedInUser = null;

function getAuthToken() {
  return localStorage.getItem('studybuddy_token');
}

function updateTopbarAuthUI() {
  const btn = document.getElementById('openAuthBtn');
  const label = document.getElementById('authBtnLabel');
  if (!btn || !label) return;

  if (loggedInUser) {
    label.textContent = `${loggedInUser.name} (Logout)`;
    btn.style.background = 'rgba(255,255,255,0.08)';
    btn.style.borderColor = 'rgba(139,92,246,0.5)';
  } else {
    label.textContent = 'Sign In';
    btn.style.background = 'linear-gradient(135deg,#8b5cf6,#6366f1)';
  }
}

function handleAuthBtnClick() {
  if (loggedInUser) {
    if (confirm(`Logged in as ${loggedInUser.email}. Logout karna chahte hain?`)) {
      localStorage.removeItem('studybuddy_token');
      loggedInUser = null;
      updateTopbarAuthUI();
    }
  } else {
    openAuthModal('login');
  }
}

function openAuthModal(mode = 'login') {
  document.getElementById('authModal').style.display = 'flex';
  switchAuthTab(mode);
}

function closeAuthModal() {
  document.getElementById('authModal').style.display = 'none';
  document.getElementById('authFeedback').textContent = '';
}

function toggleAuthPassword() {
  const input = document.getElementById('authPassInput');
  const icon = document.getElementById('passEyeIcon');
  if (input.type === 'password') {
    input.type = 'text';
    icon.className = 'fa-regular fa-eye-slash';
  } else {
    input.type = 'password';
    icon.className = 'fa-regular fa-eye';
  }
}

function switchAuthTab(mode) {
  currentAuthMode = mode;
  document.getElementById('authFeedback').textContent = '';
  document.getElementById('authOtpForm').style.display = 'none';
  document.getElementById('authMainForm').style.display = 'flex';

  const isSignUp = mode === 'signup';
  const nameWrap = document.getElementById('authNameWrap');
  const nameInput = document.getElementById('authNameInput');
  nameWrap.style.display = isSignUp ? 'flex' : 'none';
  nameInput.required = isSignUp;

  document.getElementById('authModalTitle').textContent = isSignUp ? 'Create Account' : 'Welcome Back';
  document.getElementById('authModalSub').textContent = isSignUp
    ? 'Sign up with your Name, Gmail & Password'
    : 'Login with your verified Gmail account';
  document.getElementById('authActionBtn').textContent = isSignUp ? 'Verify Gmail via OTP' : 'Login';

  document.getElementById('tabLoginBtn').classList.toggle('active', !isSignUp);
  document.getElementById('tabSignupBtn').classList.toggle('active', isSignUp);
}
async function handleAuthSubmit(e) {
  e.preventDefault();
  const feedback = document.getElementById('authFeedback');
  feedback.style.color = '#f87171';
  feedback.textContent = '';

  const name = document.getElementById('authNameInput').value.trim();
  const email = document.getElementById('authEmailInput').value.trim();
  const password = document.getElementById('authPassInput').value;

  const url = currentAuthMode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await res.json();

    if (!res.ok) {
      feedback.textContent = data.error || 'Authentication failed';
      return;
    }

    if (data.requiresOtp) {
      pendingOtpEmail = data.email;
      document.getElementById('authMainForm').style.display = 'none';
      document.getElementById('authOtpForm').style.display = 'flex';
      feedback.style.color = '#4ade80';
      feedback.textContent = 'OTP sent! Check your Gmail inbox or VS Code terminal.';
      return;
    }

    localStorage.setItem('studybuddy_token', data.token);
    loggedInUser = data.user;
    updateTopbarAuthUI();
    closeAuthModal();
  } catch (err) {
    feedback.textContent = 'Server se connect nahi ho paya.';
  }
}

async function handleOtpSubmit(e) {
  e.preventDefault();
  const feedback = document.getElementById('authFeedback');
  feedback.style.color = '#f87171';
  feedback.textContent = '';

  const otp = document.getElementById('authOtpCode').value.trim();
  try {
    const res = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingOtpEmail, otp }),
    });
    const data = await res.json();

    if (!res.ok) {
      feedback.textContent = data.error || 'Invalid OTP';
      return;
    }

    localStorage.setItem('studybuddy_token', data.token);
    loggedInUser = data.user;
    updateTopbarAuthUI();
    closeAuthModal();
  } catch {
    feedback.textContent = 'OTP verify karte waqt error aaya.';
  }
}

async function handleGoogleCredential(response) {
  const feedback = document.getElementById('authFeedback');
  try {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: response.credential }),
    });
    const data = await res.json();
    if (!res.ok) {
      feedback.textContent = data.error || 'Google login failed';
      return;
    }
    localStorage.setItem('studybuddy_token', data.token);
    loggedInUser = data.user;
    updateTopbarAuthUI();
    closeAuthModal();
  } catch {
    feedback.textContent = 'Google Sign-In error.';
  }
}

async function initAuthSystem() {
  // 1. Check saved session
  const token = getAuthToken();
  if (token) {
    try {
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        loggedInUser = data.user;
      } else {
        localStorage.removeItem('studybuddy_token');
      }
    } catch {}
  }
  updateTopbarAuthUI();

  // 2. Render Google button if GOOGLE_CLIENT_ID is configured
  try {
    const cfgRes = await fetch('/api/auth/config');
    const cfg = await cfgRes.json();
    if (cfg.googleClientId && window.google?.accounts?.id) {
      google.accounts.id.initialize({
        client_id: cfg.googleClientId,
        callback: handleGoogleCredential,
      });
      google.accounts.id.renderButton(document.getElementById('googleBtnContainer'), {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        width: 340,
      });
    } else {
      document.getElementById('googleBtnContainer').style.display = 'none';
      document.getElementById('authDivider').style.display = 'none';
    }
  } catch {}
}

window.addEventListener('DOMContentLoaded', initAuthSystem);