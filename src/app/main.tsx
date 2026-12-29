// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import '@fontsource-variable/literata/index.css';
import '@fontsource-variable/literata/wght-italic.css';
import '@fontsource-variable/noto-serif-devanagari/index.css';
import '@fontsource-variable/schibsted-grotesk/index.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { connect } from './backend.ts';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App backend={connect()} />
  </StrictMode>,
);
