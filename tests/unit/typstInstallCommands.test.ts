import { describe, expect, it } from 'vitest';
import {
  detectHostOs,
  getTypstInstallCommands,
} from '../../src/core/typst/typstInstallCommands.ts';

describe('typstInstallCommands', () => {
  it('detects host OS from Tauri platform info with userAgent fallback', () => {
    expect(detectHostOs('windows', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('windows');
    expect(detectHostOs('macos', 'Mozilla/5.0 (Windows NT 10.0)')).toBe('macos');
    expect(detectHostOs('linux', 'Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe('linux');
    expect(detectHostOs('darwin', null)).toBe('macos');

    expect(detectHostOs(null, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(detectHostOs(null, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macos');
    expect(detectHostOs(null, 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64)')).toBe('linux');
    expect(detectHostOs(null, null)).toBe('linux');
  });

  it('returns OS-specific primary command and deduplicated alternatives', () => {
    const win = getTypstInstallCommands('windows');
    expect(win.primary.command).toBe('winget install Typst.Typst');
    expect(win.alternatives.map((o) => o.id)).toEqual(['scoop', 'cargo', 'homebrew']);

    const mac = getTypstInstallCommands('macos');
    expect(mac.primary.command).toBe('brew install typst');
    expect(mac.alternatives.map((o) => o.id)).toEqual(['cargo', 'winget']);

    const linux = getTypstInstallCommands('linux');
    expect(linux.primary.command).toBe('cargo install --locked typst-cli');
    expect(linux.alternatives.map((o) => o.id)).toEqual(['homebrew', 'winget']);

    for (const plan of [win, mac, linux]) {
      const commands = [plan.primary.command, ...plan.alternatives.map((a) => a.command)];
      expect(new Set(commands).size).toBe(commands.length);
    }
  });
});
