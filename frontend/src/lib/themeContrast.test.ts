/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';


const theme = readFileSync('src/theme.css', 'utf8');

function luminance(hex: string) {
  const rgb = (hex.match(/[a-f0-9]{2}/gi) ?? []).map(x => parseInt(x, 16) / 255);
  return rgb.reduce((sum, channel, i) => sum + [0.2126, 0.7152, 0.0722][i] *
    (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4), 0);
}

const colorPairs = [
  ['text', 'surface'], ['text', 'raised'], ['text', 'accent-soft'],
  ['muted', 'surface'], ['muted', 'raised'], ['muted', 'accent-soft'], ['subtle', 'raised'],
  ['accent-ink', 'surface'], ['accent-ink', 'accent-soft'], ['accent-text', 'accent'],
  ['success', 'success-soft'], ['danger', 'danger-soft'], ['warning', 'warning-soft'],
] as const;

describe.each([
  ['light', /:root\s*\{([^}]+)\}/],
  ['dark', /:root\[data-theme="dark"\]\s*\{([^}]+)\}/],
] as const)('%s theme text contrast', (_name, selector) => {
  const palette = theme.match(selector)?.[1] ?? '';
  const values = new Map([...palette.matchAll(/--ui-([a-z-]+):\s*(#[a-f0-9]{6});/gi)].map(([, key, color]) => [key, color]));
  it.each(colorPairs)('%s on %s meets 4.5:1', (fg, bg) => {
    expect(values.has(fg)).toBe(true);
    expect(values.has(bg)).toBe(true);
    const sorted = [luminance(values.get(fg)!), luminance(values.get(bg)!)].sort((a, b) => b - a);
    expect((sorted[0] + 0.05) / (sorted[1] + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});

it('keeps lobby colors in the lobby instead of applying global theme-specific patches', () => {
  expect(theme).not.toMatch(/:root\[data-theme=(?:"light"|'light'|light)\][^\n{]*\.prejoin-lobby/);
});
