import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { Landing } from './Landing';

/** The landing as HTML, for the build to put inside index.html. */
export function render() {
  return renderToString(
    <StrictMode>
      <Landing />
    </StrictMode>,
  );
}
