import type { PassageDeck } from '../types';
import { enrichDeck } from './facets';

export interface RuntimeDeckPayload {
  decks: PassageDeck[];
  injected: boolean;
  mode: 'single' | 'library';
}

export function loadRuntimeDecks(fallbackDecks: PassageDeck[]): RuntimeDeckPayload {
  const el = document.getElementById('fw-decks');
  if (el && el.textContent) {
    const raw = el.textContent.trim();
    if (raw && raw !== '__FW_DECKS_JSON__') {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const decks = (parsed as PassageDeck[]).map(enrichDeck);
          return {
            decks,
            injected: true,
            mode: decks.length > 1 ? 'library' : 'single',
          };
        }
      } catch (err) {
        console.warn('[float-words] Failed to parse injected #fw-decks JSON:', err);
      }
    }
  }
  const decks = fallbackDecks.map(enrichDeck);
  return {
    decks,
    injected: false,
    mode: decks.length > 1 ? 'library' : 'single',
  };
}
