import type { CostRate } from 'meter-core';
import type { IconName } from '../ui/icons';

// The five kinds of agent the calculators know, with example provider prices.
// The landing page and the app's calculator read the same table.

type Range = [min: number, max: number, step: number, start: number];
export interface Kind {
  /** The short name the landing page uses */
  short: string;
  name: string;
  icon: IconName;
  unit: string;
  one: string;
  usageLabel: string;
  price: [min: number, max: number, start: number];
  go: Range;
  both: [price: number, included: number, rate: number];
  usage: Range;
  costs: CostRate[];
}

const per = (name: string, rate: number): CostRate => ({ name, rate, per: 'unit' });
const flat = (name: string, rate: number): CostRate => ({ name, rate, per: 'month' });

export const KINDS: Record<string, Kind> = {
  voice: { short: 'Voice', name: 'Voice agent', icon: 'phone', unit: 'minutes', one: 'minute', usageLabel: 'Minutes each one talks',
    price: [29, 599, 149], go: [0.05, 1, 0.01, 0.4], both: [49, 500, 0.25], usage: [50, 3000, 10, 700],
    costs: [per('Phone minutes', 0.013), per('Speech to text', 0.0077), per('Model', 0.045), per('Text to speech', 0.05)] },
  chat: { short: 'Chatbot', name: 'Chatbot', icon: 'chat', unit: 'chats', one: 'chat', usageLabel: 'Chats each one gets',
    price: [19, 399, 99], go: [0.005, 0.5, 0.005, 0.1], both: [29, 500, 0.06], usage: [100, 8000, 50, 1500],
    costs: [per('Model', 0.021), per('Search their docs', 0.004), flat('Nightly site re-reads', 22), flat('Hosting', 4)] },
  image: { short: 'Image', name: 'Image gen', icon: 'image', unit: 'images', one: 'image', usageLabel: 'Images each one makes',
    price: [9, 299, 49], go: [0.01, 0.6, 0.005, 0.15], both: [19, 150, 0.1], usage: [20, 3000, 10, 400],
    costs: [per('Generation', 0.039), per('Upscaling', 0.012), per('Safety check', 0.001), per('Storage', 0.002)] },
  code: { short: 'Coding', name: 'Coding agent', icon: 'code', unit: 'runs', one: 'run', usageLabel: 'Runs each one starts',
    price: [49, 999, 299], go: [0.5, 12, 0.1, 3.5], both: [99, 30, 3], usage: [5, 500, 1, 90],
    costs: [per('Model', 1.35), per('Sandbox', 0.18), per('Failed tries', 0.31)] },
  support: { short: 'Support', name: 'Support bot', icon: 'buoy', unit: 'tickets', one: 'ticket', usageLabel: 'Tickets each one sends',
    price: [29, 799, 199], go: [0.05, 2, 0.01, 0.6], both: [79, 300, 0.45], usage: [50, 4000, 10, 600],
    costs: [per('Model', 0.064), per('Search past tickets', 0.009), per('Handoffs to a person', 0.14), flat('Help centre re-reads', 9)] },
};
