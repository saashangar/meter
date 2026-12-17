import { createContext, useContext } from 'react';
import type { MeterSource } from './source';

export const SourceContext = createContext<MeterSource | null>(null);

export function useSource(): MeterSource {
  const source = useContext(SourceContext);
  if (!source) throw new Error('useSource needs a SourceContext provider');
  return source;
}
