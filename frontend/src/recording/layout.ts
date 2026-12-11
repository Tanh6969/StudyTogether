export function isHuman(identity: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identity);
}

export function initials(name: string) {
  return Array.from(name.trim().split(/\s+/).slice(-2).map(word => Array.from(word)[0] ?? '').join('')).join('').toLocaleUpperCase('vi') || '?';
}

export function columns(count: number) {
  return Math.max(1, Math.ceil(Math.sqrt(count * 16 / 10)));
}
