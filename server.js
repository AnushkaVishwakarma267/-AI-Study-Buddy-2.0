require('dotenv').config();
const express = require('express');
const path = require('path');

const aiRoutes = require('./routes/aiRoutes');
const authRoutes = require('./routes/authRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Mount AI Study routes at /api/study
app.use('/api/study', aiRoutes);
app.use('/api/auth', authRoutes);

app.listen(PORT, () => {
  console.log(`🚀 AI Study Buddy running at http://localhost:${PORT}`);
});