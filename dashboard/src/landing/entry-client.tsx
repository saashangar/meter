import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { Landing } from './Landing';
import '../styles/fonts.css';
import './landing.css';

const root = document.getElementById('root')!;
const page = (
  <StrictMode>
    <Landing />
  </StrictMode>
);
// the build fills #root with the page; the dev server leaves it empty
if (root.firstElementChild) hydrateRoot(root, page);
else createRoot(root).render(page);
